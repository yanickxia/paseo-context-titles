import type {
	PluginClientContext,
	PluginCommandCapabilities,
} from "@getpaseo/plugin/client";
import { ManualNamingScreen } from "./client/manual";
import { registerNamingMenu } from "./client/naming-menu";
import { SettingsScreen } from "./client/settings";
import { type ManualTarget, startManualNaming } from "./shared/manual";

const screenId = "manual-naming";

async function start(
	target: ManualTarget,
	{ rpc, openScreen }: PluginCommandCapabilities,
) {
	const { jobId } = await rpc(startManualNaming, target);
	openScreen({ screenId, params: { ...target, jobId } });
}

export default function contribute(client: PluginClientContext) {
	const settings = client.addSettingsScreen({
		id: "naming",
		title: "命名设置",
		icon: "Sparkles",
		Component: SettingsScreen,
	});
	const screen = client.addScreen({
		id: screenId,
		title: (params) =>
			params.scope === "tab" ? "手动命名当前 Tab" : "手动命名当前 Workspace",
		Component: ManualNamingScreen,
	});
	const tab = client.addCommandCenterItem({
		id: "name-tab",
		title: "Context Titles · 手动命名当前 Tab",
		icon: "Sparkles",
		keywords: ["rename tab", "retitle", "重命名", "会话标题"],
		context: "agent",
		onSelect: (context) =>
			start(
				{
					scope: "tab",
					workspaceId: context.workspace.id,
					agentId: context.agent.id,
				},
				context,
			),
	});
	const workspace = client.addCommandCenterItem({
		id: "name-workspace",
		title: "Context Titles · 手动命名当前 Workspace",
		icon: "Sparkles",
		keywords: ["rename workspace", "retitle", "重命名", "工作区标题"],
		context: "workspace",
		onSelect: (context) =>
			start(
				{
					scope: "workspace",
					workspaceId: context.workspace.id,
				},
				context,
			),
	});
	const removeNamingMenu = registerNamingMenu(client, (target) =>
		start(target, client),
	);
	return () => {
		removeNamingMenu();
		workspace();
		tab();
		screen();
		settings();
	};
}
