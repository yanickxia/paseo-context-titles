import type { PluginServerContext } from "@getpaseo/plugin/server";
import { getManualNaming, startManualNaming } from "./shared/manual";
import { listModels, namingSettings } from "./shared/settings";
import { listProviders } from "./server/model";
import { createNaming } from "./server/naming";
import { isMeaningful } from "./server/policy";
import { userText } from "./server/source";

export default function contribute(server: PluginServerContext) {
	const settings = server.registerSettings(namingSettings);
	async function readSettings() {
		const state = await settings.read();
		return state.status === "ready" ? state : null;
	}

	const naming = createNaming(readSettings);
	server.handle(startManualNaming, (target, { paseo }) =>
		naming.startManual(target, paseo),
	);
	server.handle(getManualNaming, ({ jobId }) => naming.manualStatus(jobId));
	server.handle(listModels, ({ refresh }, { paseo }) =>
		listProviders(paseo, refresh),
	);
	const off = server.addHook(
		"agent.turn.after",
		async ({ agent, turnId, outcome }, { paseo }) => {
			if (
				outcome.kind !== "completed" ||
				agent.background ||
				agent.parentAgentId ||
				!agent.workspaceId ||
				!turnId
			)
				return;
			const state = await readSettings();
			if (
				!state ||
				(!state.values.tab.enabled && !state.values.workspace.enabled)
			)
				return;
			const page = await paseo.agents.ref(agent.id).timeline.refetch({
				direction: "tail",
				limit: 1,
				projection: "canonical",
				wholeTurns: true,
			});
			if (!page.error && isMeaningful(userText(page.entries, turnId))) {
				naming.enqueue(agent.workspaceId, paseo, { agentId: agent.id, turnId });
			}
		},
	);
	return () => {
		off();
		naming.stop();
	};
}
