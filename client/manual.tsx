import { type PluginScreenProps, useRpc } from "@getpaseo/plugin/client";
import { SettingsAction, SettingsCard } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import {
	getManualNaming,
	type ManualTarget,
	manualTarget,
	startManualNaming,
} from "../shared/manual";

type Theme = PluginScreenProps["theme"];

function ManualJob({
	initialJobId,
	target,
	theme,
}: {
	initialJobId: string;
	target: ManualTarget;
	theme: Theme;
}) {
	const [jobId, setJobId] = useState(initialJobId);
	const getStatus = useRpc(getManualNaming);
	const start = useRpc(startManualNaming);
	const status = useQuery({
		queryKey: ["manual-title", jobId],
		queryFn: () => getStatus({ jobId }),
		retry: false,
		refetchInterval: ({ state }) => {
			const result = state.data;
			return result?.status === "queued" || result?.status === "running"
				? 800
				: false;
		},
	});
	const retry = useMutation({
		mutationFn: () => start(target),
		onSuccess: ({ jobId }) => setJobId(jobId),
	});
	const result = status.data;
	if (status.isError) {
		return (
			<SettingsCard>
				<SettingsAction
					label="读取命名状态失败"
					error={status.error.message}
					actionLabel="重新读取"
					disabled={status.isFetching}
					onPress={() => void status.refetch()}
				/>
			</SettingsCard>
		);
	}
	if (result?.status === "failed" && !retry.isPending) {
		return (
			<SettingsCard>
				<SettingsAction
					label="命名失败"
					error={retry.error?.message ?? result.message}
					actionLabel="重试"
					onPress={() => retry.mutate()}
				/>
			</SettingsCard>
		);
	}
	if (result?.status === "done") {
		return (
			<View style={{ gap: 8 }}>
				<Text
					accessibilityLiveRegion="polite"
					style={{ color: theme.colors.foreground }}
				>
					{result.changed ? "标题已更新" : "保留当前标题"}
				</Text>
				{result.title && (
					<Text
						style={{
							color: theme.colors.foreground,
							fontSize: 18,
							fontWeight: "600",
						}}
					>
						{result.title}
					</Text>
				)}
			</View>
		);
	}
	return (
		<View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
			<ActivityIndicator color={theme.colors.foregroundMuted} />
			<Text
				accessibilityLiveRegion="polite"
				style={{ color: theme.colors.foreground }}
			>
				{result?.status === "queued"
					? "等待当前命名任务完成…"
					: "正在生成标题…"}
			</Text>
		</View>
	);
}

export function ManualNamingScreen({ params, theme }: PluginScreenProps) {
	const parsed = manualTarget.safeParse(params);
	const jobId = params.jobId;
	return (
		<View style={{ padding: 20, gap: 12 }}>
			{parsed.success && jobId ? (
				<ManualJob
					key={jobId}
					initialJobId={jobId}
					target={parsed.data}
					theme={theme}
				/>
			) : (
				<Text style={{ color: theme.colors.foreground }}>
					请从 Command Center 发起手动命名。
				</Text>
			)}
		</View>
	);
}
