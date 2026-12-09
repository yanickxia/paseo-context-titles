import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
	maxPromptLength,
	namingSettings,
	settingsSchema,
	withTitleFormat,
} from "../shared/settings";
import {
	evaluationTime,
	emptyRecord,
	isMeaningful,
	markTurn,
	parseDecision,
	preserveTitle,
} from "../server/policy";
import { openState } from "../server/state";

const { tab, workspace } = settingsSchema.parse({});

test("ignores acknowledgements and counts each meaningful turn once", () => {
	assert.deepEqual(
		["继续。", "OK!", "谢谢！", "", "继续实施工作区命名", "修复同步问题"].map(
			isMeaningful,
		),
		[false, false, false, false, true, true],
	);
	const record = emptyRecord();
	assert.equal(markTurn(record, "turn-1"), true);
	assert.equal(markTurn(record, "turn-1"), false);
	assert.equal(record.turns, 1);
});

test("first assessment is immediate, then checks the Tab cooldown and new turn threshold", () => {
	const record = { ...emptyRecord(), turns: 1 };
	assert.equal(evaluationTime(record, tab, 0), 0);
	record.checkedAt = 0;
	assert.equal(evaluationTime(record, tab, 15 * 60_000), null);
	record.turns = 3;
	assert.equal(evaluationTime(record, tab, 15 * 60_000 - 1), 15 * 60_000);
	assert.equal(evaluationTime(record, tab, 15 * 60_000), 15 * 60_000);
});

test("a contributing Tab can trigger an aggregate reassessment after the Workspace cooldown", () => {
	const record = { ...emptyRecord(), turns: 1, checkedAt: 0 };
	assert.equal(evaluationTime(record, workspace, 45 * 60_000), null);
	record.newTab = true;
	assert.equal(evaluationTime(record, workspace, 45 * 60_000 - 1), 45 * 60_000);
	assert.equal(evaluationTime(record, workspace, 45 * 60_000), 45 * 60_000);
});

test("preserves prior titles unless enabled, and locks an externally changed managed title", () => {
	const record = emptyRecord();
	assert.equal(preserveTitle(record, "已有标题", false), true);
	assert.equal(preserveTitle(record, "已有标题", true), false);
	record.title = "插件生成";
	assert.equal(preserveTitle(record, "手工改名", true), true);
	assert.equal(preserveTitle(record, "插件生成", true), true);
});

test("recovers a completed title write on reload and preserves the two title scopes", async () => {
	const directory = await mkdtemp(join(tmpdir(), "auto-namer-records-"));
	try {
		const store = openState(directory);
		const state = await store.read();
		state.tab["agent-1"] = {
			...emptyRecord(),
			title: "One",
			pendingTitle: "One updated",
		};
		state.workspace["workspace-1"] = {
			...emptyRecord(),
			title: "Combined",
			tabs: ["agent-1", "agent-2"],
		};
		await store.save(state);

		const restored = await openState(directory).read();
		assert.equal(
			preserveTitle(restored.tab["agent-1"], "One updated", false),
			false,
		);
		assert.equal(restored.tab["agent-1"].title, "One updated");
		assert.equal(restored.tab["agent-1"].pendingTitle, undefined);
		assert.equal(restored.workspace["workspace-1"].title, "Combined");
		assert.deepEqual(restored.workspace["workspace-1"].tabs, [
			"agent-1",
			"agent-2",
		]);
	} finally {
		await rm(directory, { recursive: true, force: true });
	}
});

test("retains stable titles and rejects unsuitable model output", () => {
	assert.deepEqual(parseDecision('{"action":"keep"}'), { action: "keep" });
	assert.deepEqual(
		parseDecision(
			'```json\n{"action":"rename","title":" 整理侧栏与命名 "}\n```',
		),
		{
			action: "rename",
			title: "整理侧栏与命名",
		},
	);
	assert.throws(() =>
		parseDecision('{"action":"rename","title":"第一行\\n第二行"}'),
	);
	assert.throws(() => parseDecision('{"action":"rename","title":"   "}'));
});

test("moves the title format into existing editable templates once", async () => {
	const longTemplate = "A".repeat(4000);
	const alreadyFormatted = withTitleFormat(
		"Summarize the work across all tabs.",
	);
	const migrated = await namingSettings.migrate?.(
		{
			tab: { prompt: longTemplate, provider: "codex", model: "chosen-model" },
			workspace: { prompt: alreadyFormatted },
			replaceExisting: true,
		},
		1,
	);
	const settings = settingsSchema.parse(migrated);
	assert.equal(settings.tab.prompt, withTitleFormat(longTemplate));
	assert.equal(settings.tab.prompt.length, maxPromptLength);
	assert.equal(settings.workspace.prompt, alreadyFormatted);
	assert.equal(settings.tab.model, "chosen-model");
	assert.equal(settings.replaceExisting, true);

	const edited = settingsSchema.parse({
		...settings,
		tab: { ...settings.tab, prompt: "Use an unprefixed title" },
	});
	assert.equal(edited.tab.prompt, "Use an unprefixed title");
});
