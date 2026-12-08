import type { PluginHandlerContext } from "@getpaseo/plugin/server";

export type PaseoApi = PluginHandlerContext["paseo"];
export type PaseoAgent = Exclude<
	Parameters<PaseoApi["agents"]["ref"]>[0],
	string
>;
export type PaseoWorkspace = Exclude<
	Parameters<PaseoApi["workspaces"]["ref"]>[0],
	string
>;
