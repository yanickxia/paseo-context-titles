import type { PaseoApi } from "@getpaseo/client";
import type { Scope, Settings } from "../shared/settings";
import { generateDecision, renameTab } from "./model";
import {
	evaluationTime,
	emptyRecord,
	fingerprint,
	markTurn,
	preserveTitle,
} from "./policy";
import { readTab, type TabContext, workspaceAgents } from "./source";
import { openState } from "./state";

export type Turn = { agentId: string; turnId: string };
type Batch = {
	workspaceId: string;
	paseo: PaseoApi;
	turns: Turn[];
	tabChecks: Set<string>;
	workspaceCheck: boolean;
};
type Subject = {
	scope: Scope;
	id: string;
	title: string | null;
	context(): Promise<{ tabs: TabContext[]; project?: string }>;
	readTitle(): Promise<{ title: string | null } | null>;
	rename(title: string): Promise<unknown>;
	stale(): boolean;
};

export function createNaming(
	readSettings: () => Promise<{ values: Settings; revision: string } | null>,
) {
	const store = openState();
	const waiting = new Map<string, Batch>();
	const deadlines = new Map<
		string,
		{ at: number; timer: ReturnType<typeof setTimeout> }
	>();
	let timer: ReturnType<typeof setTimeout> | undefined;
	let processing = false;
	let stopped = false;

	async function run(batch: Batch) {
		const settings = await readSettings();
		if (!settings || stopped) return;
		const { values, revision } = settings;
		const { workspaceId, paseo, turns } = batch;
		const workspace = paseo.workspaces.ref(workspaceId);
		const snapshot = await workspace.refresh();
		if (!snapshot || snapshot.background || snapshot.archivingAt) return;

		const state = await store.read();
		state.workspace[workspaceId] ??= emptyRecord();
		const workspaceRecord = state.workspace[workspaceId];
		for (const { agentId, turnId } of turns) {
			if (values.tab.enabled) {
				state.tab[agentId] ??= emptyRecord();
				markTurn(state.tab[agentId], turnId);
			}
			if (
				values.workspace.enabled &&
				markTurn(workspaceRecord, `${agentId}:${turnId}`)
			) {
				if (!workspaceRecord.tabs.includes(agentId))
					workspaceRecord.newTab = true;
			}
		}
		await store.save(state);

		async function name(subject: Subject) {
			if (stopped || subject.stale()) return;
			const profile = values[subject.scope];
			if (!profile.enabled) return;
			const records = state[subject.scope];
			records[subject.id] ??= emptyRecord();
			const record = records[subject.id];
			const key = `${subject.scope}:${subject.id}`;
			if (preserveTitle(record, subject.title, values.replaceExisting)) {
				cancelDeadline(key);
				await store.save(state);
				return;
			}
			const now = Date.now();
			const at = evaluationTime(record, profile, now);
			if (at === null) {
				cancelDeadline(key);
				return;
			}
			if (at > now) {
				postpone(key, at, subject, batch);
				return;
			}
			cancelDeadline(key);

			try {
				const input = await subject.context();
				if (input.tabs.length === 0 || stopped || subject.stale()) return;
				const content = JSON.stringify(input);
				const hash = fingerprint(JSON.stringify([profile, content]));
				if (hash === record.fingerprint) {
					record.turns = 0;
					record.newTab = false;
					await store.save(state);
					return;
				}
				const result = await generateDecision(
					paseo,
					workspaceId,
					subject.scope,
					profile,
					subject.title,
					content,
				);
				if (stopped || subject.stale()) return;
				const latestSettings = await readSettings();
				if (latestSettings?.revision !== revision || stopped || subject.stale())
					return;
				const latest = await subject.readTitle();
				if (!latest || stopped || subject.stale()) return;
				if (latest.title !== subject.title) {
					record.title = subject.title;
					record.locked = true;
					await store.save(state);
					return;
				}
				record.title = subject.title;
				if (result.action === "rename" && result.title !== subject.title) {
					record.pendingTitle = result.title;
					await store.save(state);
					if (stopped || subject.stale()) return;
					await subject.rename(result.title);
					record.title = result.title;
					delete record.pendingTitle;
				}
				delete record.failedAt;
				record.checkedAt = Date.now();
				record.fingerprint = hash;
				record.turns = 0;
				record.newTab = false;
				record.tabs = input.tabs.map((tab) => tab.id);
				await store.save(state);
			} catch (error) {
				record.failedAt = Date.now();
				await store.save(state);
				console.warn(
					`[Context Titles] ${subject.scope}/${subject.id}：${error instanceof Error ? error.message : String(error)}`,
				);
			}
		}

		if (values.tab.enabled) {
			const agentIds = new Set(batch.tabChecks);
			for (const turn of turns) agentIds.add(turn.agentId);
			for (const agentId of agentIds) {
				const agent = paseo.agents.ref(agentId);
				const current = (await agent.refresh())?.agent;
				if (!current || current.archivedAt || current.activeTurn) continue;
				await name({
					scope: "tab",
					id: agentId,
					title: current.title,
					async context() {
						const tab = await readTab(paseo, current, 4500);
						return { tabs: tab ? [tab] : [] };
					},
					async readTitle() {
						const next = (await agent.refresh())?.agent;
						return next && !next.archivedAt && !next.activeTurn
							? { title: next.title }
							: null;
					},
					rename: (title) => renameTab(agentId, title),
					stale: () =>
						waiting
							.get(workspaceId)
							?.turns.some((turn) => turn.agentId === agentId) ?? false,
				});
			}
		}

		if (values.workspace.enabled && (turns.length || batch.workspaceCheck)) {
			await name({
				scope: "workspace",
				id: workspaceId,
				title: snapshot.title ?? null,
				async context() {
					const agents = await workspaceAgents(paseo, snapshot);
					const perTab = Math.min(
						4500,
						Math.floor(18_000 / Math.max(agents.length, 1)),
					);
					const tabs: TabContext[] = [];
					for (let i = 0; i < agents.length; i += 4) {
						const group = agents.slice(i, i + 4);
						const conversations = await Promise.all(
							group.map((agent) => readTab(paseo, agent, perTab)),
						);
						tabs.push(...conversations.filter((tab) => tab !== null));
					}
					tabs.sort((a, b) => a.id.localeCompare(b.id));
					return { project: snapshot.projectDisplayName, tabs };
				},
				async readTitle() {
					const next = await workspace.refresh();
					return next && !next.archivingAt
						? { title: next.title ?? null }
						: null;
				},
				rename: (title) => workspace.setTitle(title),
				stale: () => Boolean(waiting.get(workspaceId)?.turns.length),
			});
		}
	}

	async function drain() {
		timer = undefined;
		processing = true;
		try {
			for (const [id, batch] of waiting) {
				if (stopped) break;
				waiting.delete(id);
				try {
					await run(batch);
				} catch (error) {
					console.warn(
						`[Context Titles] ${id}：${error instanceof Error ? error.message : String(error)}`,
					);
				}
			}
		} finally {
			processing = false;
		}
	}

	function queue(
		workspaceId: string,
		paseo: PaseoApi,
		update: (batch: Batch) => void,
	) {
		if (stopped) return;
		const batch = waiting.get(workspaceId) ?? {
			workspaceId,
			paseo,
			turns: [],
			tabChecks: new Set<string>(),
			workspaceCheck: false,
		};
		update(batch);
		waiting.set(workspaceId, batch);
		if (processing || timer) return;
		timer = setTimeout(() => void drain(), 2000);
	}

	function cancelDeadline(key: string) {
		const deadline = deadlines.get(key);
		if (!deadline) return;
		clearTimeout(deadline.timer);
		deadlines.delete(key);
	}

	function postpone(
		key: string,
		at: number,
		{ scope, id }: Subject,
		{ workspaceId, paseo }: Batch,
	) {
		if (deadlines.get(key)?.at === at) return;
		cancelDeadline(key);
		const timer = setTimeout(
			() => {
				deadlines.delete(key);
				queue(workspaceId, paseo, (batch) => {
					if (scope === "tab") batch.tabChecks.add(id);
					else batch.workspaceCheck = true;
				});
			},
			Math.max(0, at - Date.now()),
		);
		deadlines.set(key, { at, timer });
	}

	return {
		enqueue(workspaceId: string, paseo: PaseoApi, turn: Turn) {
			queue(workspaceId, paseo, (batch) => batch.turns.push(turn));
		},
		stop() {
			stopped = true;
			clearTimeout(timer);
			waiting.clear();
			for (const key of deadlines.keys()) cancelDeadline(key);
		},
	};
}
