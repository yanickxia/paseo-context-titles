import type {
	PluginButtonRegistration,
	PluginClientContext,
	PluginText,
} from "@getpaseo/plugin/client";
import type { ManualTarget } from "../shared/manual";
import { messages } from "./messages";

type Directory = PluginClientContext["paseo"]["workspaces"];
type Page = Awaited<ReturnType<Directory["list"]>>;
type Workspace = Page["entries"][number];

function canName(workspace: Workspace) {
	return !workspace.background && !workspace.internal && !workspace.archivingAt;
}

export function registerNamingMenu(
	client: PluginClientContext,
	start: (target: ManualTarget) => Promise<void>,
) {
	const directory = client.paseo.workspaces;
	const buttons = new Map<string, PluginButtonRegistration<PluginText>>();
	const pending = new Map<string, number>();
	let stopped = false;
	let release = () => {};
	let updates: Map<string, boolean> | undefined;

	function show(workspaceId: string, visible: boolean) {
		const current = buttons.get(workspaceId);
		if (!visible) {
			current?.remove();
			buttons.delete(workspaceId);
			return;
		}
		if (current) return;

		const label = messages.message(
			pending.has(workspaceId) ? "naming" : "name",
		);
		const button = client.addHeaderButton({
			id: "name",
			workspaceId,
			button: {
				title: label,
				label,
				disabled: pending.has(workspaceId),
				icon: "Sparkles",
				behavior: {
					kind: "menu",
					items: [
						{
							kind: "item",
							id: "name-tab",
							title: messages.message("nameTab"),
							icon: "MessageSquare",
							behavior: {
								kind: "action",
								onPress() {
									const { tabs, focusedTabId } = client
										.workspaceLayout(workspaceId)
										.get();
									const selected = tabs.find((tab) => tab.id === focusedTabId);
									const agentId = selected?.params.agentId;
									if (
										selected?.panelId !== "paseo/agent" ||
										typeof agentId !== "string" ||
										!agentId
									) {
										throw new Error(client.i18n.t(messages, "selectTab"));
									}
									return start({ scope: "tab", workspaceId, agentId });
								},
							},
						},
						{
							kind: "item",
							id: "name-workspace",
							title: messages.message("nameWorkspace"),
							icon: "LayoutGrid",
							behavior: {
								kind: "action",
								onPress: () => start({ scope: "workspace", workspaceId }),
							},
						},
					],
				},
			},
		});
		buttons.set(workspaceId, button);
	}

	async function reconcile(firstPage: Page) {
		const live = new Map<string, boolean>();
		const present = new Set<string>();
		updates = live;
		let page = firstPage;
		try {
			while (!stopped && updates === live) {
				for (const workspace of page.entries) {
					if (live.has(workspace.id) || !canName(workspace)) continue;
					present.add(workspace.id);
					show(workspace.id, true);
				}
				const cursor = page.pageInfo.nextCursor;
				if (!cursor) {
					for (const [id, visible] of live) {
						if (visible) present.add(id);
						else present.delete(id);
					}
					for (const id of buttons.keys()) {
						if (!present.has(id)) show(id, false);
					}
					break;
				}
				page = await directory.list({ page: { limit: 200, cursor } });
			}
		} finally {
			if (updates === live) updates = undefined;
		}
	}

	function report(error: unknown) {
		if (!stopped) console.warn("[Context Titles] 无法读取工作区列表。", error);
	}

	void directory
		.list({ page: { limit: 200 }, subscribe: {} })
		.then(({ subscription }) => {
			if (stopped) {
				void subscription.release().catch(report);
				return;
			}
			const unsubscribe = subscription.subscribe({
				snapshot: (page) => void reconcile(page).catch(report),
				update(message) {
					if (stopped || message.type !== "workspace_update") return;
					const update = message.payload;
					const id = update.kind === "upsert" ? update.workspace.id : update.id;
					const visible = update.kind === "upsert" && canName(update.workspace);
					updates?.set(id, visible);
					show(id, visible);
				},
				error: report,
			});
			release = () => {
				unsubscribe();
				void subscription.release().catch(report);
			};
		})
		.catch(report);

	return {
		showProgress(workspaceId: string) {
			const count = pending.get(workspaceId) ?? 0;
			pending.set(workspaceId, count + 1);
			if (count === 0) {
				buttons.get(workspaceId)?.update({
					title: messages.message("naming"),
					label: messages.message("naming"),
					disabled: true,
				});
			}
			return () => {
				const remaining = pending.get(workspaceId) ?? 0;
				if (remaining > 1) {
					pending.set(workspaceId, remaining - 1);
					return;
				}
				pending.delete(workspaceId);
				buttons.get(workspaceId)?.update({
					title: messages.message("name"),
					label: messages.message("name"),
					disabled: false,
				});
			};
		},
		remove() {
			stopped = true;
			release();
			for (const button of buttons.values()) button.remove();
			buttons.clear();
			pending.clear();
		},
	};
}
