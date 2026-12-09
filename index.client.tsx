import type { PluginClientContext } from "@getpaseo/plugin/client";
import { runManualNaming } from "./client/manual";
import { messages } from "./client/messages";
import { registerNamingMenu } from "./client/naming-menu";
import { SettingsScreen } from "./client/settings";
import type { ManualTarget } from "./shared/manual";

export default function contribute(client: PluginClientContext) {
	const lifetime = new AbortController();
	async function start(target: ManualTarget) {
		const finish = menu.showProgress(target.workspaceId);
		try {
			await runManualNaming(target, client.rpc, lifetime.signal);
		} finally {
			finish();
		}
	}
	const menu = registerNamingMenu(client, start);
	const settings = client.addSettingsScreen({
		id: "naming",
		title: messages.message("settings"),
		icon: "Sparkles",
		Component: SettingsScreen,
	});
	const tab = client.addCommandCenterItem({
		id: "name-tab",
		title: messages.message("commandTab"),
		icon: "Sparkles",
		keywords: ["rename tab", "retitle", "重命名", "会话标题"],
		context: "agent",
		onSelect: (context) =>
			start({
				scope: "tab",
				workspaceId: context.workspace.id,
				agentId: context.agent.id,
			}),
	});
	const workspace = client.addCommandCenterItem({
		id: "name-workspace",
		title: messages.message("commandWorkspace"),
		icon: "Sparkles",
		keywords: ["rename workspace", "retitle", "重命名", "工作区标题"],
		context: "workspace",
		onSelect: (context) =>
			start({ scope: "workspace", workspaceId: context.workspace.id }),
	});
	return () => {
		lifetime.abort();
		menu.remove();
		workspace();
		tab();
		settings();
	};
}
