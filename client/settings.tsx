import {
	type PluginSurfaceProps,
	useRpc,
	useSettings,
} from "@getpaseo/plugin/client";
import {
	SettingsAction,
	SettingsCard,
	SettingsRow,
	SettingsSection,
	SettingsSelect,
	SettingsSwitch,
} from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Text, TextInput, View } from "react-native";
import {
	listModels,
	maxPromptLength,
	namingSettings,
	type Profile,
	profiles,
	type Provider,
	type Scope,
	type Settings,
	settingsSchema,
	withTitleFormat,
} from "../shared/settings";

const englishPrompts: Record<Scope, string> = {
	tab: withTitleFormat(
		"Write a concise English title for the current goal of this conversation. Name the action and the concrete subject. Preserve important product names and issue IDs.",
	),
	workspace: withTitleFormat(
		"Write a concise English title for the common goal of the workspace. Consider all supplied tabs, their original goals and their recent work. Prefer the shared project or workstream where tasks differ.",
	),
};

export function SettingsScreen({ theme }: PluginSurfaceProps) {
	const state = useSettings(namingSettings);
	const [saved, setSaved] = useState(false);
	if (state.status === "loading") {
		return (
			<Text style={{ color: theme.colors.foregroundMuted }}>正在加载设置…</Text>
		);
	}
	if (state.status !== "ready") {
		return (
			<SettingsSection title="命名设置">
				<SettingsCard>
					<SettingsAction
						label="读取设置失败"
						error={state.error}
						actionLabel="重试"
						onPress={() => void state.reload()}
					/>
				</SettingsCard>
			</SettingsSection>
		);
	}

	return (
		<Editor
			key={state.revision}
			theme={theme}
			values={state.values}
			saving={state.saving}
			error={state.saveError}
			saved={saved}
			save={async (values) => {
				if (await state.save(values, state.revision)) setSaved(true);
			}}
		/>
	);
}

type Theme = PluginSurfaceProps["theme"];
type DraftProfile = Omit<Profile, "minTurns" | "cooldownMinutes"> & {
	minTurns: string;
	cooldownMinutes: string;
};
type Draft = Record<Scope, DraftProfile> & { replaceExisting: boolean };
function toDraft(profile: Profile): DraftProfile {
	return {
		...profile,
		minTurns: String(profile.minTurns),
		cooldownMinutes: String(profile.cooldownMinutes),
	};
}

function Editor({
	theme,
	values,
	saving,
	error,
	saved,
	save,
}: {
	theme: Theme;
	values: Settings;
	saving: boolean;
	error: string | null;
	saved: boolean;
	save(values: Settings): Promise<void>;
}) {
	const [draft, setDraft] = useState<Draft>({
		...values,
		tab: toDraft(values.tab),
		workspace: toDraft(values.workspace),
	});
	const [issues, setIssues] = useState("");
	const [dirty, setDirty] = useState(false);
	const fetchModels = useRpc(listModels);
	const providerQuery = useQuery({
		queryKey: ["naming-models"],
		queryFn: () => fetchModels({ refresh: false }),
		retry: false,
		staleTime: 60_000,
	});

	function update(next: Partial<Draft>) {
		setDraft((current) => ({ ...current, ...next }));
		setDirty(true);
		setIssues("");
	}

	async function submit() {
		const toProfile = (scope: Scope) => ({
			...draft[scope],
			minTurns: Number(draft[scope].minTurns),
			cooldownMinutes: Number(draft[scope].cooldownMinutes),
		});
		const result = settingsSchema.safeParse({
			...draft,
			tab: toProfile("tab"),
			workspace: toProfile("workspace"),
		});
		if (!result.success) {
			setIssues(
				result.error.issues
					.map((issue) => {
						const [scope, field] = issue.path;
						if (scope !== "tab" && scope !== "workspace") return issue.message;
						if (field === "cooldownMinutes")
							return `${profiles[scope].label}的冷却时间需要是 1–1440 分钟。`;
						if (field === "minTurns")
							return `${profiles[scope].label}的新增轮数需要是 1–30。`;
						if (field === "prompt")
							return `${profiles[scope].label}的模板需要有 1–${maxPromptLength} 个字符。`;
						return issue.message;
					})
					.join("\n"),
			);
			return;
		}
		await save(result.data);
	}

	const providers = providerQuery.data ?? [];
	const loadError = providerQuery.error?.message;
	return (
		<View style={{ gap: 20 }}>
			{(providerQuery.isPending || loadError) && (
				<SettingsSection title="主机模型">
					<SettingsCard>
						{loadError ? (
							<SettingsAction
								label="加载模型失败"
								error={loadError}
								actionLabel="重试"
								onPress={() => void providerQuery.refetch()}
							/>
						) : (
							<SettingsRow label="正在读取已启用的 Provider 和模型…" />
						)}
					</SettingsCard>
				</SettingsSection>
			)}
			<ProfileForm
				scope="tab"
				profile={draft.tab}
				theme={theme}
				providers={providers}
				onChange={(tab) => update({ tab })}
			/>
			<ProfileForm
				scope="workspace"
				profile={draft.workspace}
				theme={theme}
				providers={providers}
				onChange={(workspace) => update({ workspace })}
			/>
			<SettingsSection title="已有标题">
				<SettingsCard>
					<SettingsSwitch
						label="允许更新已有标题"
						hint="开启后，已有标题也可在首次评估时更新。插件开始管理后，手动改名会锁定该标题。"
						value={draft.replaceExisting}
						onValueChange={(replaceExisting) => update({ replaceExisting })}
					/>
					<SettingsAction
						label={saved && !dirty ? "设置已保存" : "保存命名设置"}
						hint="应用到当前主机。命名模型会收到对话文字摘录。"
						error={issues || error}
						actionLabel={saving ? "保存中…" : "保存"}
						disabled={saving}
						onPress={() => void submit()}
					/>
				</SettingsCard>
			</SettingsSection>
		</View>
	);
}

function options<T extends { id: string; label: string }>(
	available: T[],
	value: string,
	empty: string,
) {
	const list = available.map(({ id, label }) => ({ value: id, label }));
	const missing = value && !available.some((item) => item.id === value);
	if (missing) list.unshift({ value, label: `${value}（当前不可用）` });
	return [{ label: empty, value: "" }, ...list];
}

function ProfileForm({
	scope,
	profile,
	providers,
	theme,
	onChange,
}: {
	scope: Scope;
	profile: DraftProfile;
	providers: Provider[];
	theme: Theme;
	onChange(values: DraftProfile): void;
}) {
	const provider = providers.find((entry) => entry.id === profile.provider);
	const models = provider?.models ?? [];
	const model = models.find((entry) => entry.id === profile.model);
	const thinking = model?.thinking ?? [];
	const defaults = profiles[scope];
	const english = englishPrompts[scope];
	const [customTemplate, setCustomTemplate] = useState(false);
	let preset = "custom";
	if (!customTemplate && profile.prompt === defaults.prompt) preset = "zh";
	if (!customTemplate && profile.prompt === english) preset = "en";
	const description =
		scope === "tab"
			? "使用当前 Agent 的对话。"
			: "汇总同一工作区最近活动的最多 16 个 Agent Tab。";
	const thresholdHint =
		scope === "tab"
			? "冷却结束后，累计这么多轮实质对话才重新评估。"
			: "累计这么多轮实质对话，或有新 Tab 贡献内容时，可以在冷却结束后重新评估。";
	const patch = (change: Partial<DraftProfile>) =>
		onChange({ ...profile, ...change });

	return (
		<SettingsSection title={defaults.label}>
			<SettingsCard>
				<SettingsSwitch
					label="启用自动命名"
					hint={description}
					value={profile.enabled}
					onValueChange={(enabled) => patch({ enabled })}
				/>
				<SettingsSelect
					label="Agent Provider"
					value={profile.provider}
					options={options(providers, profile.provider, "请选择服务")}
					onValueChange={(id) => {
						const available =
							providers.find((entry) => entry.id === id)?.models ?? [];
						const initial =
							available.find((entry) => entry.isDefault) ?? available[0];
						patch({
							provider: id,
							model: initial?.id ?? "",
							thinkingOptionId: "",
						});
					}}
				/>
				<SettingsSelect
					label="模型"
					value={profile.model}
					options={options(models, profile.model, "请选择模型")}
					onValueChange={(id) => patch({ model: id, thinkingOptionId: "" })}
				/>
				{(thinking.length > 0 || profile.thinkingOptionId) && (
					<SettingsSelect
						label="推理强度"
						value={profile.thinkingOptionId}
						options={options(thinking, profile.thinkingOptionId, "模型默认")}
						onValueChange={(thinkingOptionId) => patch({ thinkingOptionId })}
					/>
				)}
				<SettingsSelect
					label="标题模板"
					value={preset}
					options={[
						{ label: "简体中文", value: "zh" },
						{ label: "English", value: "en" },
						{ label: "自定义", value: "custom" },
					]}
					onValueChange={(id) => {
						setCustomTemplate(id === "custom");
						if (id === "zh") patch({ prompt: defaults.prompt });
						if (id === "en") patch({ prompt: english });
					}}
				/>
				<View style={{ paddingHorizontal: 16, paddingVertical: 12, gap: 8 }}>
					<Text style={{ color: theme.colors.foreground, fontSize: 14 }}>
						模板内容
					</Text>
					<TextInput
						accessibilityLabel={`${defaults.label}模板内容`}
						multiline
						value={profile.prompt}
						maxLength={maxPromptLength}
						onChangeText={(prompt) => {
							setCustomTemplate(true);
							patch({ prompt });
						}}
						style={{
							width: "100%",
							minHeight: 148,
							borderWidth: 1,
							borderRadius: 8,
							borderColor: theme.colors.border,
							backgroundColor: theme.colors.surface0,
							color: theme.colors.foreground,
							fontSize: 14,
							lineHeight: 22,
							padding: 12,
							textAlignVertical: "top",
						}}
					/>
				</View>
				<SettingsRow
					label="冷却时间（分钟）"
					hint="首次命名以后，两次评估之间的最短时间。"
				>
					<NumberInput
						label={`${defaults.label}冷却时间`}
						value={profile.cooldownMinutes}
						onChange={(cooldownMinutes) => patch({ cooldownMinutes })}
						theme={theme}
					/>
				</SettingsRow>
				<SettingsRow label="新增实质轮数" hint={thresholdHint}>
					<NumberInput
						label={`${defaults.label}新增实质轮数`}
						value={profile.minTurns}
						onChange={(minTurns) => patch({ minTurns })}
						theme={theme}
					/>
				</SettingsRow>
			</SettingsCard>
		</SettingsSection>
	);
}

function NumberInput({
	label,
	value,
	onChange,
	theme,
}: {
	label: string;
	value: string;
	onChange(value: string): void;
	theme: Theme;
}) {
	return (
		<TextInput
			accessibilityLabel={label}
			inputMode="numeric"
			value={value}
			onChangeText={onChange}
			maxLength={4}
			style={{
				minWidth: 50,
				borderColor: theme.colors.border,
				borderWidth: 1,
				borderRadius: 6,
				color: theme.colors.foreground,
				padding: 6,
				textAlign: "center",
			}}
		/>
	);
}
