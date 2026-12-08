import type { PaseoAgent, PaseoApi, PaseoWorkspace } from "@getpaseo/client";
import { isMeaningful } from "./policy";

type Page = Awaited<
	ReturnType<ReturnType<PaseoApi["agents"]["ref"]>["timeline"]["refetch"]>
>;
type Entry = Page["entries"][number];
type TranscriptLine = { role: "user" | "assistant"; text: string };

function check(page: Page, epoch = page.epoch) {
	if (page.error || page.staleCursor || page.epoch !== epoch) {
		throw new Error("会话正在更新，无法读取一致的上下文。");
	}
}

export function userText(entries: Entry[], turnId: string): string {
	return entries
		.flatMap(({ item, turnId: entryTurnId }) => {
			if (entryTurnId !== turnId || item.type !== "user_message") return [];
			return [item.text];
		})
		.join("\n");
}

function excerpt(text: string, size: number): string {
	if (text.length <= size) return text.trim();
	return `${text.slice(0, Math.floor(size * 0.75)).trimEnd()}…${text.slice(-Math.floor(size * 0.25)).trimStart()}`;
}

function collect(entries: Entry[], runningTurnId?: string): TranscriptLine[] {
	const lines: TranscriptLine[] = [];
	for (const { item, turnId } of entries) {
		if (runningTurnId && turnId === runningTurnId) continue;
		if (item.type === "user_message" && isMeaningful(item.text)) {
			lines.push({ role: "user", text: item.text });
		} else if (item.type === "assistant_message" && item.text.trim()) {
			const previous = lines.at(-1);
			if (previous?.role === "assistant") previous.text += item.text;
			else lines.push({ role: "assistant", text: item.text });
		}
	}
	return lines;
}

export type TabContext = { id: string; goal: string; recent: TranscriptLine[] };

export async function readTab(
	paseo: PaseoApi,
	agent: PaseoAgent,
	maxChars: number,
): Promise<TabContext | null> {
	const timeline = paseo.agents.ref(agent.id).timeline;
	const tail = await timeline.refetch({
		direction: "tail",
		limit: 100,
		projection: "canonical",
		wholeTurns: true,
	});
	check(tail);
	const open = agent.activeTurn?.turnId;
	const recent = collect(tail.entries, open);
	let first = recent.find((line) => line.role === "user");
	if (tail.hasOlder) {
		const head = await timeline.refetch({
			direction: "after",
			cursor: { epoch: tail.epoch, seq: tail.window.minSeq - 1 },
			limit: 80,
			projection: "canonical",
		});
		check(head, tail.epoch);
		first =
			collect(head.entries, open).find((line) => line.role === "user") ?? first;
	}
	if (!first) return null;

	const goal = excerpt(first.text, Math.floor(maxChars * 0.27));
	const recentBudget = maxChars - goal.length;
	const userLines = recent.filter((line) => line.role === "user");
	const recentStart = userLines.at(-3);
	const visible = recentStart
		? recent.slice(recent.indexOf(recentStart))
		: recent.slice(recent.findIndex((line) => line.role === "user"));
	const lines = visible.slice(-6);
	const each = Math.floor(recentBudget / Math.max(lines.length, 1));
	return {
		id: agent.id,
		goal,
		recent: lines.map(({ role, text }) => ({
			role,
			text: excerpt(text, each),
		})),
	};
}

export async function workspaceAgents(
	paseo: PaseoApi,
	workspace: PaseoWorkspace,
): Promise<PaseoAgent[]> {
	const limit = 16;
	const agents: PaseoAgent[] = [];
	let cursor: string | undefined;
	do {
		const page = await paseo.agents.list({
			filter: { projectKeys: [workspace.projectId], includeArchived: false },
			sort: [{ key: "updated_at", direction: "desc" }],
			page: { limit: 100, cursor },
		});
		for (const { agent } of page.entries) {
			if (
				agent.workspaceId === workspace.id &&
				!agent.background &&
				!agent.archivedAt
			)
				agents.push(agent);
		}
		cursor = page.pageInfo.nextCursor ?? undefined;
	} while (cursor && agents.length < limit);
	return agents.slice(0, limit);
}
