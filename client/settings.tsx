import {
	type PluginSurfaceProps,
	useRpc,
	useSettings,
	useTranslation,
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
import { messages } from "./messages";

const englishPrompts: Record<Scope, string> = {
	tab: withTitleFormat(
		"Write a concise English title for the current goal of this conversation. Name the action and the concrete subject. Preserve important product names and issue IDs.",
	),
	workspace: withTitleFormat(
		"Write a concise English title for the common goal of the workspace. Consider all supplied tabs, their original goals and their recent work. Prefer the shared project or workstream where tasks differ.",
	),
};

export function SettingsScreen({ theme }: PluginSurfaceProps) {
	const { t } = useTranslation(messages);
	const state = useSettings(namingSettings);
	const [saved, setSaved] = useState(false);
	if (state.status === "loading") {
		return (
			<Text style={{ color: theme.colors.foregroundMuted }}>
				{t("loadingSettings")}
			</Text>
		);
	}
	if (state.status !== "ready") {
		return (
			<SettingsSection title={t("settings")}>
				<SettingsCard>
					<SettingsAction
						label={t("settingsFailed")}
						error={state.error}
						actionLabel={t("retry")}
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
	const { t } = useTranslation(messages);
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
							return t("cooldownError", { scope: t(scope) });
						if (field === "minTurns")
							return t("turnsError", { scope: t(scope) });
						if (field === "prompt")
							return t("promptError", {
								scope: t(scope),
								max: maxPromptLength,
							});
						if (field === "model") return t("modelError", { scope: t(scope) });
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
				<SettingsSection title={t("hostModels")}>
					<SettingsCard>
						{loadError ? (
							<SettingsAction
								label={t("modelsFailed")}
								error={loadError}
								actionLabel={t("retry")}
								onPress={() => void providerQuery.refetch()}
							/>
						) : (
							<SettingsRow label={t("loadingModels")} />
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
			<SettingsSection title={t("existing")}>
				<SettingsCard>
					<SettingsSwitch
						label={t("replace")}
						hint={t("replaceHint")}
						value={draft.replaceExisting}
						onValueChange={(replaceExisting) => update({ replaceExisting })}
					/>
					<SettingsAction
						label={t(saved && !dirty ? "saved" : "saveSettings")}
						hint={t("saveHint")}
						error={issues || error}
						actionLabel={t(saving ? "saving" : "save")}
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
	unavailable: string,
) {
	const list = available.map(({ id, label }) => ({ value: id, label }));
	const missing = value && !available.some((item) => item.id === value);
	if (missing) list.unshift({ value, label: unavailable });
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
	const { t } = useTranslation(messages);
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
	const label = t(scope);
	const description = t(
		scope === "tab" ? "tabDescription" : "workspaceDescription",
	);
	const thresholdHint = t(
		scope === "tab" ? "tabThreshold" : "workspaceThreshold",
	);
	const patch = (change: Partial<DraftProfile>) =>
		onChange({ ...profile, ...change });

	return (
		<SettingsSection title={label}>
			<SettingsCard>
				<SettingsSwitch
					label={t("auto")}
					hint={description}
					value={profile.enabled}
					onValueChange={(enabled) => patch({ enabled })}
				/>
				<SettingsSelect
					label={t("provider")}
					value={profile.provider}
					options={options(
						providers,
						profile.provider,
						t("pickProvider"),
						t("unavailable", { value: profile.provider }),
					)}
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
					label={t("model")}
					value={profile.model}
					options={options(
						models,
						profile.model,
						t("pickModel"),
						t("unavailable", { value: profile.model }),
					)}
					onValueChange={(id) => patch({ model: id, thinkingOptionId: "" })}
				/>
				{(thinking.length > 0 || profile.thinkingOptionId) && (
					<SettingsSelect
						label={t("thinking")}
						value={profile.thinkingOptionId}
						options={options(
							thinking,
							profile.thinkingOptionId,
							t("defaultModel"),
							t("unavailable", { value: profile.thinkingOptionId }),
						)}
						onValueChange={(thinkingOptionId) => patch({ thinkingOptionId })}
					/>
				)}
				<SettingsSelect
					label={t("template")}
					value={preset}
					options={[
						{ label: t("chinese"), value: "zh" },
						{ label: "English", value: "en" },
						{ label: t("custom"), value: "custom" },
					]}
					onValueChange={(id) => {
						setCustomTemplate(id === "custom");
						if (id === "zh") patch({ prompt: defaults.prompt });
						if (id === "en") patch({ prompt: english });
					}}
				/>
				<View style={{ paddingHorizontal: 16, paddingVertical: 12, gap: 8 }}>
					<Text style={{ color: theme.colors.foreground, fontSize: 14 }}>
						{t("templateContent")}
					</Text>
					<TextInput
						accessibilityLabel={t("field", {
							scope: label,
							label: t("templateContent"),
						})}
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
				<SettingsRow label={t("cooldown")} hint={t("cooldownHint")}>
					<NumberInput
						label={t("field", { scope: label, label: t("cooldown") })}
						value={profile.cooldownMinutes}
						onChange={(cooldownMinutes) => patch({ cooldownMinutes })}
						theme={theme}
					/>
				</SettingsRow>
				<SettingsRow label={t("turns")} hint={thresholdHint}>
					<NumberInput
						label={t("field", { scope: label, label: t("turns") })}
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
