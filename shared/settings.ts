import { defineRpc, defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

const titleFormat = `统一规范要求：
🧩功能 · 🎨设计 · 🐛修复 · ⚡优化 · 🚀发布 · 🧭探索 · 📝文档 · 🔎研究（格式：emoji ｜类型｜主题）`;

// Leave room for the format when migrating an existing 4,000-character template.
export const maxPromptLength = 4000 + 2 + titleFormat.length;

export function withTitleFormat(prompt: string): string {
	return prompt.includes(titleFormat) ? prompt : `${prompt}\n\n${titleFormat}`;
}

export const profiles = {
	tab: {
		label: "Tab 命名",
		cooldown: 15,
		turns: 3,
		prompt: withTitleFormat(
			"用简体中文写一个具体的任务标题。聚焦这个会话当前得到用户确认的目标，保留关键产品名、组件或编号。优先写清动作和对象。",
		),
	},
	workspace: {
		label: "Workspace 命名",
		cooldown: 45,
		turns: 4,
		prompt: withTitleFormat(
			"用简体中文总结整个工作区的共同目标。综合每个 Tab 的原始目标与最新进展，兼顾相关的实现、排查和验证工作。多个任务没有共同主题时，概括这些任务所属的项目或工作方向。避免用最近一个 Tab 的局部任务代替整个工作区。",
		),
	},
} as const;

export type Scope = keyof typeof profiles;

function namingProfile(scope: Scope) {
	const defaults = profiles[scope];
	return z.object({
		enabled: z.boolean().default(false),
		provider: z.string().trim().max(100).default(""),
		model: z.string().trim().max(200).default(""),
		thinkingOptionId: z.string().trim().max(100).default(""),
		prompt: z
			.string()
			.trim()
			.min(1)
			.max(maxPromptLength)
			.default(defaults.prompt),
		cooldownMinutes: z
			.number()
			.int()
			.min(1)
			.max(1440)
			.default(defaults.cooldown),
		minTurns: z.number().int().min(1).max(30).default(defaults.turns),
	});
}

export const settingsSchema = z
	.object({
		tab: namingProfile("tab").prefault({}),
		workspace: namingProfile("workspace").prefault({}),
		replaceExisting: z.boolean().default(false),
	})
	.superRefine((value, ctx) => {
		for (const scope of ["tab", "workspace"] as const) {
			const profile = value[scope];
			if (profile.enabled && (!profile.provider || !profile.model)) {
				ctx.addIssue({
					code: "custom",
					path: [scope, "model"],
					message: `${profiles[scope].label}需要选择服务和模型。`,
				});
			}
		}
	});

export const namingSettings = defineSettings({
	id: "preferences",
	scope: "host",
	version: 2,
	schema: settingsSchema,
	migrate(values, fromVersion) {
		if (fromVersion !== 1) return values;
		const { tab, workspace, ...settings } = settingsSchema.parse(values);
		return {
			...settings,
			tab: { ...tab, prompt: withTitleFormat(tab.prompt) },
			workspace: { ...workspace, prompt: withTitleFormat(workspace.prompt) },
		};
	},
});

export type Settings = z.output<typeof settingsSchema>;
export type Profile = Settings[Scope];

const choice = z.object({
	id: z.string(),
	label: z.string(),
	isDefault: z.boolean(),
});
export const listModels = defineRpc({
	name: "naming.models",
	input: z.object({ refresh: z.boolean().default(false) }),
	output: z.array(
		z.object({
			id: z.string(),
			label: z.string(),
			models: z.array(choice.extend({ thinking: z.array(choice) })),
		}),
	),
});
export type Provider = z.output<typeof listModels.output>[number];
