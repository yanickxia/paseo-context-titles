import type { PluginCommandCapabilities } from "@getpaseo/plugin/client";
import {
	getManualNaming,
	type ManualTarget,
	startManualNaming,
} from "../shared/manual";

function waitForStatus(signal: AbortSignal): Promise<void> {
	if (signal.aborted) return Promise.resolve();
	return new Promise((resolve) => {
		const finish = () => {
			clearTimeout(timer);
			signal.removeEventListener("abort", finish);
			resolve();
		};
		const timer = setTimeout(finish, 800);
		signal.addEventListener("abort", finish, { once: true });
	});
}

export async function runManualNaming(
	target: ManualTarget,
	rpc: PluginCommandCapabilities["rpc"],
	signal: AbortSignal,
): Promise<void> {
	try {
		const { jobId } = await rpc(startManualNaming, target);
		while (!signal.aborted) {
			const result = await rpc(getManualNaming, { jobId });
			if (result.status === "done") return;
			if (result.status === "failed") throw new Error(result.message);
			await waitForStatus(signal);
		}
	} catch (error) {
		if (!signal.aborted) throw error;
	}
}
