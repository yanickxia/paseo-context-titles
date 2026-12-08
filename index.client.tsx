import type { PluginClientContext } from "@getpaseo/plugin/client";
import { SettingsScreen } from "./client/settings";

export default function contribute(client: PluginClientContext) {
	return client.addSettingsScreen({
		id: "naming",
		title: "自动命名",
		icon: "Sparkles",
		Component: SettingsScreen,
	});
}
