import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const manualTarget = z.discriminatedUnion("scope", [
	z.object({
		scope: z.literal("tab"),
		workspaceId: z.string().min(1),
		agentId: z.string().min(1),
	}),
	z.object({ scope: z.literal("workspace"), workspaceId: z.string().min(1) }),
]);
export type ManualTarget = z.output<typeof manualTarget>;

const jobId = z.uuid();
const jobStatus = z.discriminatedUnion("status", [
	z.object({ status: z.literal("queued") }),
	z.object({ status: z.literal("running") }),
	z.object({
		status: z.literal("done"),
		title: z.string().nullable(),
		changed: z.boolean(),
	}),
	z.object({ status: z.literal("failed"), message: z.string() }),
]);
export type ManualStatus = z.output<typeof jobStatus>;

export const startManualNaming = defineRpc({
	name: "manual.start",
	input: manualTarget,
	output: z.object({ jobId }),
});

export const getManualNaming = defineRpc({
	name: "manual.status",
	input: z.object({ jobId }),
	output: jobStatus,
});
