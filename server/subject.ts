import type { ManualTarget } from "../shared/manual";
import type { Scope } from "../shared/settings";
import { renameTab } from "./model";
import type { PaseoAgent, PaseoApi, PaseoWorkspace } from "./paseo";
import { readTab, type TabContext, workspaceAgents } from "./source";

export type TitleSubject = {
	scope: Scope;
	id: string;
	title: string | null;
	context(): Promise<{ tabs: TabContext[]; project?: string }>;
	readTitle(): Promise<{ title: string | null } | null>;
	rename(title: string): Promise<unknown>;
};

export function activeWorkspace(
	workspace: PaseoWorkspace | null,
): workspace is PaseoWorkspace {
	return workspace !== null && !workspace.background && !workspace.archivingAt;
}

export async function titleSubject(
	paseo: PaseoApi,
	target: ManualTarget,
	manual: boolean,
): Promise<TitleSubject | null> {
	if (target.scope === "tab") {
		const agent = paseo.agents.ref(target.agentId);
		const usable = (value: PaseoAgent | undefined): value is PaseoAgent =>
			value !== undefined &&
			value.workspaceId === target.workspaceId &&
			!value.background &&
			!value.archivedAt &&
			(manual || !value.activeTurn);
		const current = (await agent.refresh())?.agent;
		if (!usable(current)) return null;
		return {
			scope: "tab",
			id: target.agentId,
			title: current.title,
			async context() {
				const tab = await readTab(paseo, current, 4500);
				return { tabs: tab ? [tab] : [] };
			},
			async readTitle() {
				const next = (await agent.refresh())?.agent;
				return usable(next) ? { title: next.title } : null;
			},
			rename: (title) => renameTab(target.agentId, title),
		};
	}

	const workspace = paseo.workspaces.ref(target.workspaceId);
	const snapshot = await workspace.refresh();
	if (!activeWorkspace(snapshot)) return null;
	return {
		scope: "workspace",
		id: workspace.id,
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
			return activeWorkspace(next) ? { title: next.title ?? null } : null;
		},
		rename: (title) => workspace.setTitle(title),
	};
}
