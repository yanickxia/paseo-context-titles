import { createHash } from "node:crypto";
import { z } from "zod";
import type { Profile } from "../shared/settings";

export const recordSchema = z.object({
	title: z.string().nullable().optional(),
	pendingTitle: z.string().optional(),
	locked: z.boolean().default(false),
	fingerprint: z.string().optional(),
	checkedAt: z.number().optional(),
	failedAt: z.number().optional(),
	turns: z.number().default(0),
	seen: z.array(z.string()).default([]),
	tabs: z.array(z.string()).default([]),
	newTab: z.boolean().default(false),
});

export type NameRecord = z.output<typeof recordSchema>;
export const emptyRecord = (): NameRecord => recordSchema.parse({});
export type Decision = { action: "keep" } | { action: "rename"; title: string };

export function fingerprint(text: string): string {
	return createHash("sha256").update(text).digest("hex");
}

export function isMeaningful(text: string): boolean {
	const normalized = text
		.normalize("NFKC")
		.toLowerCase()
		.replace(/[\p{P}\p{Z}\s]/gu, "");
	if (!normalized) return false;
	return !/^(ok|okay|yes|sure|thanks|thankyou|goon|continue|proceed|lgtm|hi|hello|好的?|继续|可以|收到|谢谢|辛苦了|嗯+|对的?|是的?|没问题|开始吧|你好|哈喽)$/.test(
		normalized,
	);
}

export function markTurn(record: NameRecord, turnId: string): boolean {
	if (record.seen.includes(turnId)) return false;
	record.seen = [...record.seen.slice(-31), turnId];
	record.turns += 1;
	return true;
}

export function evaluationTime(
	record: NameRecord,
	profile: Profile,
	now: number,
): number | null {
	if (record.locked || record.turns === 0) return null;
	if (
		record.checkedAt !== undefined &&
		record.turns < profile.minTurns &&
		!record.newTab
	)
		return null;
	const cooldownUntil =
		record.checkedAt === undefined
			? now
			: record.checkedAt + profile.cooldownMinutes * 60_000;
	const retryAfter =
		record.failedAt === undefined ? now : record.failedAt + 120_000;
	return Math.max(now, cooldownUntil, retryAfter);
}

export function preserveTitle(
	record: NameRecord,
	current: string | null,
	replaceExisting: boolean,
): boolean {
	if (record.pendingTitle === current) record.title = current;
	delete record.pendingTitle;
	if (record.title !== undefined && record.title !== current)
		record.locked = true;
	if (record.title === undefined && current && !replaceExisting) return true;
	return record.locked;
}

export function parseDecision(raw: string): Decision {
	const text = raw.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1");
	const parsed = z
		.discriminatedUnion("action", [
			z.object({ action: z.literal("keep") }),
			z.object({
				action: z.literal("rename"),
				title: z.string().trim().min(1),
			}),
		])
		.parse(JSON.parse(text));
	if (parsed.action === "keep") return parsed;
	if (
		/[\p{Cc}\u2028\u2029]/u.test(parsed.title) ||
		Array.from(parsed.title).length > 60
	) {
		throw new Error("命名模型需要返回不超过 60 字的单行标题。");
	}
	return parsed;
}
