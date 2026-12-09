import { randomUUID } from "node:crypto";
import type { ManualStatus, ManualTarget } from "../shared/manual";
import type { Settings } from "../shared/settings";
import { generateDecision } from "./model";
import type { PaseoApi } from "./paseo";
import {
	emptyRecord,
	evaluationTime,
	fingerprint,
	markTurn,
	preserveTitle,
} from "./policy";
import { type NamingState, openState } from "./state";
import { activeWorkspace, type TitleSubject, titleSubject } from "./subject";

export type Turn = { agentId: string; turnId: string };
type Batch = {
	workspaceId: string;
	paseo: PaseoApi;
	turns: Turn[];
	tabChecks: Set<string>;
	workspaceCheck: boolean;
};
type Preferences = { values: Settings; revision: string };
type ManualRequest = { jobId: string; target: ManualTarget; paseo: PaseoApi };
type Job = { result: ManualStatus; finishedAt?: number };

function targetKey(target: ManualTarget): string {
	return target.scope === "tab"
		? `tab:${target.workspaceId}/${target.agentId}`
		: `workspace:${target.workspaceId}`;
}

const errorText = (error: unknown) =>
	error instanceof Error ? error.message : String(error);

export function createNaming(readSettings: () => Promise<Preferences | null>) {
	const store = openState();
	const waiting = new Map<string, Batch>();
	const deadlines = new Map<
		string,
		{ at: number; timer: ReturnType<typeof setTimeout> }
	>();
	const manualRequests = new Map<string, ManualRequest>();
	const jobs = new Map<string, Job>();
	let activeManual: { key: string; jobId: string } | undefined;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let processing = false;
	let stopped = false;

	async function evaluate({
		subject,
		workspaceId,
		paseo,
		preferences,
		state,
		stale,
		manual = false,
	}: {
		subject: TitleSubject;
		workspaceId: string;
		paseo: PaseoApi;
		preferences: Preferences;
		state: NamingState;
		stale(): boolean;
		manual?: boolean;
	}): Promise<{ title: string | null; changed: boolean } | null> {
		const unavailable = (message: string) => {
			if (manual) throw new Error(message);
			return null;
		};
		const record = state[subject.scope][subject.id];
		const profile = preferences.values[subject.scope];
		const input = await subject.context();
		if (input.tabs.length === 0)
			return unavailable("没有可用于命名的已完成对话。");
		if (stale()) return unavailable("对话已更新，请重新尝试。");

		const content = JSON.stringify(input);
		const hash = fingerprint(JSON.stringify([profile, content]));
		if (!manual && hash === record.fingerprint) {
			record.turns = 0;
			record.newTab = false;
			await store.save(state);
			return { title: subject.title, changed: false };
		}

		const result = await generateDecision(
			paseo,
			workspaceId,
			subject.scope,
			profile,
			subject.title,
			content,
			manual,
		);
		if (stale()) return unavailable("对话已更新，请重新尝试。");
		const latestSettings = await readSettings();
		if (latestSettings?.revision !== preferences.revision)
			return unavailable("命名设置已更新，请重新尝试。");
		const latest = await subject.readTitle();
		if (!latest) return unavailable("命名目标已关闭或正在更新，请重新尝试。");
		if (stale()) return unavailable("对话已更新，请重新尝试。");
		if (latest.title !== subject.title) {
			record.title = subject.title;
			record.locked = true;
			await store.save(state);
			return unavailable("生成期间标题已被修改，请重新尝试。");
		}

		const title = result.action === "rename" ? result.title : subject.title;
		const changed = title !== null && title !== subject.title;
		record.title = subject.title;
		if (changed) {
			record.pendingTitle = title;
			await store.save(state);
			if (stale()) return unavailable("对话已更新，请重新尝试。");
			await subject.rename(title);
			record.title = title;
			delete record.pendingTitle;
		}
		delete record.failedAt;
		record.checkedAt = Date.now();
		record.fingerprint = hash;
		record.turns = 0;
		record.newTab = false;
		record.tabs = input.tabs.map((tab) => tab.id);
		await store.save(state);
		return { title, changed };
	}

	function autoStale(target: ManualTarget): boolean {
		if (stopped || manualRequests.has(targetKey(target))) return true;
		const newer = waiting.get(target.workspaceId)?.turns;
		if (target.scope === "tab")
			return newer?.some((turn) => turn.agentId === target.agentId) ?? false;
		return Boolean(newer?.length);
	}

	async function autoName(
		target: ManualTarget,
		batch: Batch,
		state: NamingState,
		preferences: Preferences,
	) {
		if (autoStale(target)) return;
		const subject = await titleSubject(batch.paseo, target, false);
		if (!subject || autoStale(target)) return;
		const key = targetKey(target);
		const records = state[subject.scope];
		records[subject.id] ??= emptyRecord();
		const record = records[subject.id];
		if (
			preserveTitle(record, subject.title, preferences.values.replaceExisting)
		) {
			cancelDeadline(key);
			await store.save(state);
			return;
		}
		const now = Date.now();
		const at = evaluationTime(record, preferences.values[subject.scope], now);
		if (at === null) {
			cancelDeadline(key);
			return;
		}
		if (at > now) {
			postpone(target, at, batch);
			return;
		}
		cancelDeadline(key);

		try {
			await evaluate({
				subject,
				workspaceId: batch.workspaceId,
				paseo: batch.paseo,
				preferences,
				state,
				stale: () => autoStale(target),
			});
		} catch (error) {
			if (autoStale(target)) return;
			record.failedAt = Date.now();
			await store.save(state);
			console.warn(`[Context Titles] ${key}：${errorText(error)}`);
		}
	}

	async function run(batch: Batch) {
		const preferences = await readSettings();
		if (!preferences || stopped) return;
		const { values } = preferences;
		const { workspaceId, paseo, turns } = batch;
		if (!activeWorkspace(await paseo.workspaces.ref(workspaceId).refresh()))
			return;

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

		if (values.tab.enabled) {
			const agentIds = new Set(batch.tabChecks);
			for (const turn of turns) agentIds.add(turn.agentId);
			for (const agentId of agentIds) {
				await runManualRequests();
				await autoName(
					{ scope: "tab", workspaceId, agentId },
					batch,
					state,
					preferences,
				);
			}
		}

		if (values.workspace.enabled && (turns.length || batch.workspaceCheck)) {
			await runManualRequests();
			await autoName(
				{ scope: "workspace", workspaceId },
				batch,
				state,
				preferences,
			);
		}
	}

	async function runManualRequests() {
		for (const [key, request] of manualRequests) {
			if (stopped) return;
			manualRequests.delete(key);
			const { jobId, target, paseo } = request;
			const job = jobs.get(jobId);
			if (!job) continue;
			activeManual = { key, jobId };
			job.result = { status: "running" };
			try {
				const preferences = await readSettings();
				if (!preferences) throw new Error("请检查 Context Titles 的命名设置。");
				if (
					!activeWorkspace(
						await paseo.workspaces.ref(target.workspaceId).refresh(),
					)
				) {
					throw new Error("Workspace 已关闭或不可用。");
				}
				const subject = await titleSubject(paseo, target, true);
				if (!subject) throw new Error("命名目标已关闭或不在当前 Workspace。");

				const state = await store.read();
				const records = state[subject.scope];
				records[subject.id] ??= emptyRecord();
				const record = records[subject.id];
				preserveTitle(
					record,
					subject.title,
					preferences.values.replaceExisting,
				);
				const result = await evaluate({
					subject,
					workspaceId: target.workspaceId,
					paseo,
					preferences,
					state,
					stale: () => stopped,
					manual: true,
				});
				if (!result) throw new Error("当前无法生成标题，请重新尝试。");
				cancelDeadline(key);
				job.result = { status: "done", ...result };
			} catch (error) {
				job.result = { status: "failed", message: errorText(error) };
			} finally {
				activeManual = undefined;
				job.finishedAt = Date.now();
			}
		}
	}

	async function drain() {
		timer = undefined;
		processing = true;
		try {
			while (!stopped) {
				await runManualRequests();
				const entry = waiting.entries().next();
				if (entry.done) break;
				const [id, batch] = entry.value;
				waiting.delete(id);
				try {
					await run(batch);
				} catch (error) {
					console.warn(`[Context Titles] ${id}：${errorText(error)}`);
				}
			}
		} finally {
			processing = false;
		}
	}

	function schedule(delay: number) {
		if (processing || stopped) return;
		if (timer && delay > 0) return;
		clearTimeout(timer);
		timer = setTimeout(() => void drain(), delay);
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
		schedule(2000);
	}

	function cancelDeadline(key: string) {
		const deadline = deadlines.get(key);
		if (!deadline) return;
		clearTimeout(deadline.timer);
		deadlines.delete(key);
	}

	function postpone(
		target: ManualTarget,
		at: number,
		{ workspaceId, paseo }: Batch,
	) {
		const key = targetKey(target);
		if (deadlines.get(key)?.at === at) return;
		cancelDeadline(key);
		const timer = setTimeout(
			() => {
				deadlines.delete(key);
				queue(workspaceId, paseo, (batch) => {
					if (target.scope === "tab") batch.tabChecks.add(target.agentId);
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
		startManual(target: ManualTarget, paseo: PaseoApi) {
			const key = targetKey(target);
			const existing = manualRequests.get(key)?.jobId;
			if (existing) return { jobId: existing };
			if (activeManual?.key === key) return { jobId: activeManual.jobId };
			const expires = Date.now() - 10 * 60_000;
			for (const [id, job] of jobs) {
				if (job.finishedAt !== undefined && job.finishedAt < expires)
					jobs.delete(id);
			}
			const jobId = randomUUID();
			jobs.set(jobId, { result: { status: "queued" } });
			manualRequests.set(key, { jobId, target, paseo });
			schedule(0);
			return { jobId };
		},
		manualStatus(jobId: string): ManualStatus {
			return (
				jobs.get(jobId)?.result ?? {
					status: "failed",
					message: "命名任务已过期，请重新尝试。",
				}
			);
		},
		stop() {
			stopped = true;
			clearTimeout(timer);
			waiting.clear();
			manualRequests.clear();
			for (const key of deadlines.keys()) cancelDeadline(key);
		},
	};
}
