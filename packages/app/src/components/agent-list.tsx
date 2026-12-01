import { pullRequestNumberRanges } from "@getpaseo/protocol/pull-request";
import { PullRequestStateIcon } from "@/git/pull-request-state-icon";
import { MarkdownLinkText } from "@/components/markdown/link-text";
import { LinearIssueLinks } from "@/components/linear-issue-links";
import { LinearIcon } from "@/components/icons/linear-icon";
import {
  View,
  Text,
  Pressable,
  RefreshControl,
  FlatList,
  type ListRenderItem,
  type PressableStateCallbackType,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCallback, useMemo, useState, type ReactElement } from "react";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { isDelegatedAgent } from "@getpaseo/protocol/agent-labels";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { ModalPortal } from "@/components/ui/modal-portal";
import { useIsCompactFormFactor } from "@/constants/layout";
import { isWeb } from "@/constants/platform";
import {
  OverlayLayerProvider,
  useGlobalWebOverlayLayer,
  useWebOverlayRegistration,
} from "@/lib/overlay-root";
import { useTimeAgo } from "@/hooks/use-time-ago";
import { type AggregatedAgent } from "@/hooks/use-aggregated-agents";
import { useSessionStore } from "@/stores/session-store";
import {
  Archive,
  Folder,
  GitBranch,
  LayoutPanelLeft,
  Network,
  Server,
  Split,
} from "lucide-react-native";
import { useProviderIcon } from "@/components/provider-icons";
import { WorkspaceTabIcon } from "@/screens/workspace/workspace-tab-presentation";
import { deriveSidebarStateBucket } from "@/utils/sidebar-agent-state";
import { STATUS_BUCKET_LABELS } from "@/hooks/sidebar-status-view-model";
import type { SurfaceBackdrop } from "@/styles/surface-backdrop";
import { navigateToAgent } from "@/utils/navigate-to-agent";
import { confirmRunningAgentArchive, useArchiveAgent } from "@/hooks/use-archive-agent";
import { HighlightedText } from "@/components/ui/highlighted-text";
import { formatSessionCost, resolveAgentCostBreakdown } from "@/components/agent-cost";
import { formatThinkingOptionLabel } from "@/agent-controls/labels";
import { ProjectIconView } from "@/components/project-icon-view";
import type { Theme } from "@/styles/theme";
import { StatusBadge } from "@/components/ui/status-badge";
import type { TextSearch } from "@getpaseo/protocol/search/query";
import type { HistoryFields } from "@/components/sessions/preferences";
import { formatTurnCount } from "@/utils/format-turn-count";
import { pathBaseName } from "@/utils/path";
import { resolveProjectPlacement } from "@/utils/project-placement";

const mutedIconMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });
const refreshColorMapping = (theme: Theme) => ({
  tintColor: theme.colors.foregroundMuted,
  colors: [theme.colors.foregroundMuted],
});
const ThemedLinear = withUnistyles(LinearIcon);
const ThemedArchive = withUnistyles(Archive);
const ThemedNetwork = withUnistyles(Network);
const ThemedFolder = withUnistyles(Folder);
const ThemedBranch = withUnistyles(GitBranch);
const ThemedSplit = withUnistyles(Split);
const ThemedServer = withUnistyles(Server);
const ThemedLayoutPanelLeft = withUnistyles(LayoutPanelLeft);
const ThemedRefreshControl = withUnistyles(RefreshControl);

interface AgentListProps {
  agents: AggregatedAgent[];
  isRefreshing?: boolean;
  onRefresh?: () => void;
  selectedAgentId?: string;
  onAgentSelect?: () => void;
  listFooterComponent?: ReactElement | null;
  showAttentionIndicator?: boolean;
  fields: HistoryFields;
  search?: TextSearch;
}

type DateSectionKey = "today" | "yesterday" | "thisWeek" | "thisMonth" | "older";

const DATE_SECTION_ORDER = [
  "today",
  "yesterday",
  "thisWeek",
  "thisMonth",
  "older",
] as const satisfies readonly DateSectionKey[];

type FlatListItem =
  | { type: "header"; key: string; section: DateSectionKey }
  | { type: "agent"; key: string; agent: AggregatedAgent };

function deriveDateSectionKey(lastActivityAt: Date): DateSectionKey {
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterdayStart = new Date(todayStart.getTime() - 24 * 60 * 60 * 1000);
  const activityStart = new Date(
    lastActivityAt.getFullYear(),
    lastActivityAt.getMonth(),
    lastActivityAt.getDate(),
  );

  if (activityStart.getTime() >= todayStart.getTime()) {
    return "today";
  }
  if (activityStart.getTime() >= yesterdayStart.getTime()) {
    return "yesterday";
  }

  const diffTime = todayStart.getTime() - activityStart.getTime();
  const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
  if (diffDays <= 7) {
    return "thisWeek";
  }
  if (diffDays <= 30) {
    return "thisMonth";
  }
  return "older";
}

function formatDateSectionLabel(t: TFunction, section: DateSectionKey): string {
  switch (section) {
    case "today":
      return t("agentList.dateSections.today");
    case "yesterday":
      return t("agentList.dateSections.yesterday");
    case "thisWeek":
      return t("agentList.dateSections.thisWeek");
    case "thisMonth":
      return t("agentList.dateSections.thisMonth");
    case "older":
      return t("agentList.dateSections.older");
  }
}

function SessionRowBadges({
  pendingPermissionCount,
  showAttention,
}: {
  pendingPermissionCount: number;
  showAttention: boolean;
}) {
  const { t } = useTranslation();
  return (
    <>
      {pendingPermissionCount > 0 ? (
        <StatusBadge
          label={t("agentList.badges.pending", { count: pendingPermissionCount })}
          variant="warning"
        />
      ) : null}
      {showAttention ? (
        <StatusBadge label={t("agentList.badges.attention")} variant="error" />
      ) : null}
    </>
  );
}

function SessionRow({
  agent,
  search,
  isMobile,
  selectedAgentId,
  showAttentionIndicator,
  fields,
  onPress,
  onLongPress,
}: {
  agent: AggregatedAgent;
  search?: TextSearch;
  isMobile: boolean;
  selectedAgentId?: string;
  showAttentionIndicator: boolean;
  fields: HistoryFields;
  onPress: (agent: AggregatedAgent) => void;
  onLongPress: (agent: AggregatedAgent) => void;
}) {
  const { t } = useTranslation();
  const agentKey = `${agent.serverId}:${agent.id}`;
  const isSelected = selectedAgentId === agentKey;
  const pendingPermissionCount = agent.pendingPermissionCount ?? 0;
  const titleRanges = useMemo(() => search?.ranges(agent.title ?? "") ?? [], [search, agent.title]);

  const pressableStyle = useCallback(
    ({ pressed, hovered = false }: PressableStateCallbackType & { hovered?: boolean }) => [
      styles.row,
      isSelected && styles.rowSelected,
      Boolean(hovered) && styles.rowHovered,
      pressed && styles.rowPressed,
    ],
    [isSelected],
  );

  const handlePress = useCallback(() => onPress(agent), [onPress, agent]);
  const handleLongPress = useCallback(() => onLongPress(agent), [onLongPress, agent]);

  const subagentIcon = useMemo(() => <ThemedNetwork size={12} uniProps={mutedIconMapping} />, []);
  const archivedIcon = useMemo(() => <ThemedArchive size={12} uniProps={mutedIconMapping} />, []);
  const showAttention = showAttentionIndicator && Boolean(agent.requiresAttention);

  return (
    <Pressable
      style={pressableStyle}
      onPress={handlePress}
      onLongPress={handleLongPress}
      accessibilityRole="button"
      testID={`agent-row-${agent.serverId}-${agent.id}`}
    >
      {({ hovered = false, pressed }: PressableStateCallbackType & { hovered?: boolean }) => (
        <View style={styles.rowContent}>
          <View style={styles.rowTitleRow}>
            {fields.provider ? (
              <SessionRowIcon
                agent={agent}
                showStatus={fields.status}
                backdrop={getSessionRowBackdrop({ hovered, pressed, isSelected })}
              />
            ) : null}
            <HighlightedText
              text={agent.title || t("agentList.fallbackTitle")}
              ranges={titleRanges}
              style={styles.sessionTitle}
              numberOfLines={isMobile ? 2 : 1}
              testID={`agent-row-title-${agent.serverId}-${agent.id}`}
            />
            <View style={styles.rowEnd}>
              <SessionRowBadges
                pendingPermissionCount={pendingPermissionCount}
                showAttention={showAttention}
              />
              {fields.lastActivity ? <AgentActivityTime date={agent.lastActivityAt} /> : null}
            </View>
          </View>
          {fields.workspaceName ? <SessionRowWorkspaceName agent={agent} search={search} /> : null}
          <View style={styles.rowMetaRow}>
            <SessionRowContext agent={agent} fields={fields} search={search} />
            <SessionRowModel agent={agent} fields={fields} />
            {fields.subagent && isDelegatedAgent(agent) ? (
              <StatusBadge
                label={t("agentList.badges.subagent")}
                leading={subagentIcon}
                size="xs"
                style={styles.archivedBadge}
              />
            ) : null}
            {fields.status && agent.archivedAt ? (
              <StatusBadge
                label={t("agentList.badges.archived")}
                leading={archivedIcon}
                size="xs"
                style={styles.archivedBadge}
              />
            ) : null}
          </View>
        </View>
      )}
    </Pressable>
  );
}

function SessionRowWorkspaceName({
  agent,
  search,
}: {
  agent: AggregatedAgent;
  search?: TextSearch;
}) {
  const workspaceName = agent.projectPlacement?.workspaceName ?? "";
  const ranges = useMemo(() => search?.ranges(workspaceName) ?? [], [search, workspaceName]);
  if (!workspaceName) return null;
  return (
    <View style={styles.workspaceNameRow}>
      <ThemedLayoutPanelLeft
        size={14}
        uniProps={mutedIconMapping}
        style={styles.workspaceNameIcon}
      />
      <HighlightedText
        text={workspaceName}
        ranges={ranges}
        style={styles.workspaceNameText}
        testID={`agent-row-workspace-name-${agent.serverId}-${agent.id}`}
      />
    </View>
  );
}

function getSessionRowBackdrop({
  hovered,
  pressed,
  isSelected,
}: {
  hovered: boolean;
  pressed: boolean;
  isSelected: boolean;
}): SurfaceBackdrop {
  if (pressed) return "surface2";
  if (hovered) return "surface1";
  return isSelected ? "surface2" : "surface0";
}

function SessionRowIcon({
  agent,
  showStatus,
  backdrop,
}: {
  agent: AggregatedAgent;
  showStatus: boolean;
  backdrop: SurfaceBackdrop;
}) {
  const icon = useProviderIcon(agent.provider, agent.serverId);
  const bucket = deriveSidebarStateBucket({
    status: agent.turn.phase === "open" ? "running" : agent.status,
    requiresAttention: agent.requiresAttention,
    attentionReason: agent.attentionReason,
    pendingPermissionCount: agent.pendingPermissionCount,
  });
  const statusBucket = showStatus ? bucket : null;
  const presentation = useMemo(() => ({ icon, statusBucket }), [icon, statusBucket]);
  return (
    <View
      role="status"
      accessibilityLabel={showStatus ? STATUS_BUCKET_LABELS[bucket] : undefined}
      testID={`agent-row-icon-${agent.serverId}-${agent.id}`}
    >
      <WorkspaceTabIcon presentation={presentation} backdrop={backdrop} />
    </View>
  );
}

function SessionRowBranchIcon({ isWorktree }: { isWorktree: boolean }) {
  const { t } = useTranslation();
  const Icon = isWorktree ? ThemedSplit : ThemedBranch;
  return (
    <Icon
      size={14}
      uniProps={mutedIconMapping}
      accessibilityLabel={isWorktree ? t("settings.customizations.gitWorktree") : undefined}
    />
  );
}

function SessionRowContext({
  agent,
  fields,
  search,
}: {
  agent: AggregatedAgent;
  fields: HistoryFields;
  search?: TextSearch;
}) {
  const placement = resolveProjectPlacement({
    projectPlacement: agent.projectPlacement,
    cwd: agent.cwd,
  });
  const projectName = agent.projectPlacement?.projectName ?? "";
  const branch = placement.checkout.currentBranch ?? "";
  const folderName = pathBaseName(placement.checkout.worktreeRoot ?? placement.checkout.cwd);
  const showProject = fields.project && Boolean(projectName);
  const showWorkspace = fields.workspace && Boolean(folderName);
  const showBranch = fields.branch && Boolean(branch);
  const ranges = useMemo(
    () => ({
      workspace: search?.ranges(folderName) ?? [],
      branch: search?.ranges(branch) ?? [],
      project: search?.ranges(projectName) ?? [],
    }),
    [search, folderName, branch, projectName],
  );
  return (
    <>
      {showProject ? (
        <View style={styles.metaItem}>
          <ProjectIconView
            iconDataUri={null}
            initial={projectName.charAt(0).toUpperCase()}
            projectViewKey={agent.projectPlacement?.projectKey ?? agent.cwd}
            size={14}
            textStyle={styles.projectIconText}
          />
          <HighlightedText
            text={projectName}
            ranges={ranges.project}
            style={styles.sessionMetaText}
            numberOfLines={1}
            testID={`agent-row-project-${agent.serverId}-${agent.id}`}
          />
        </View>
      ) : null}
      {showWorkspace ? (
        <View style={styles.metaItem}>
          <ThemedFolder size={14} uniProps={mutedIconMapping} />
          <HighlightedText
            text={folderName}
            ranges={ranges.workspace}
            style={styles.sessionMetaText}
            numberOfLines={1}
            testID={`agent-row-workspace-${agent.serverId}-${agent.id}`}
          />
        </View>
      ) : null}
      {showBranch ? (
        <View style={styles.metaItem}>
          <SessionRowBranchIcon isWorktree={Boolean(placement.checkout.mainRepoRoot)} />
          <HighlightedText
            text={branch}
            ranges={ranges.branch}
            style={styles.sessionMetaText}
            numberOfLines={1}
            testID={`agent-row-branch-${agent.serverId}-${agent.id}`}
          />
        </View>
      ) : null}
      {fields.pullRequest && agent.workspacePullRequest ? (
        <View
          style={styles.metaItem}
          testID={`agent-row-pull-request-${agent.serverId}-${agent.id}`}
        >
          <PullRequestStateIcon state={agent.workspacePullRequest.state} size={14} />
          <MarkdownLinkText href={agent.workspacePullRequest.url} style={styles.sessionMetaText}>
            <HighlightedText
              text={String(agent.workspacePullRequest.number)}
              ranges={pullRequestNumberRanges({
                number: agent.workspacePullRequest.number,
                forge: agent.workspacePullRequest.forge,
                search,
              })}
            />
          </MarkdownLinkText>
        </View>
      ) : null}
      {fields.linearIssues && agent.workspaceLinearIssues?.length ? (
        <View
          style={styles.metaItem}
          testID={`agent-row-linear-issues-${agent.serverId}-${agent.id}`}
        >
          <ThemedLinear size={14} uniProps={mutedIconMapping} />
          <Text style={styles.sessionMetaText} numberOfLines={1}>
            <LinearIssueLinks
              issues={agent.workspaceLinearIssues}
              style={styles.sessionMetaText}
              search={search}
            />
          </Text>
        </View>
      ) : null}
      {fields.host ? (
        <View style={styles.metaItem}>
          <ThemedServer size={14} uniProps={mutedIconMapping} />
          <Text style={styles.sessionMetaText} numberOfLines={1}>
            {agent.serverLabel}
          </Text>
        </View>
      ) : null}
    </>
  );
}

function SessionRowModel({ agent, fields }: { agent: AggregatedAgent; fields: HistoryFields }) {
  const { t } = useTranslation();
  const model = fields.model ? (agent.model ?? t("sessions.filters.unknownModel")) : undefined;
  const effort =
    fields.effort && agent.thinkingOptionId
      ? formatThinkingOptionLabel({ id: agent.thinkingOptionId })
      : undefined;
  const turns = fields.turns ? formatTurnCount(agent.turnCount) : undefined;
  const label = [model, effort, turns].filter(Boolean).join(" · ");

  if (!label && !fields.cost) return null;

  return (
    <View style={styles.metaItem}>
      <Text style={styles.sessionMetaText}>
        {label}
        {fields.cost ? <SessionRowCost agent={agent} prefix={Boolean(label)} /> : null}
      </Text>
    </View>
  );
}

function SessionRowCost({ agent, prefix }: { agent: AggregatedAgent; prefix: boolean }) {
  const { t } = useTranslation();
  const usage = agent.lastUsage;
  const breakdown = resolveAgentCostBreakdown({
    totalCostUsd: usage?.totalCostUsd,
    subagentCostUsd: usage?.subagentCostUsd,
    paseoSubagentCostUsd: usage?.paseoSubagentCostUsd,
    totalCostUnavailable: usage?.totalCostUnavailable,
  });
  const costValue = breakdown?.totalCostUsd ?? usage?.totalCostUsd;
  const cost =
    costValue === undefined || agent.lastUsage?.totalCostUnavailable
      ? null
      : formatSessionCost(costValue);
  const estimated = usage?.totalCostEstimated || usage?.paseoSubagentCostEstimated;
  return (
    <>
      {prefix ? " · " : undefined}
      <Text
        accessibilityLabel={
          estimated && cost ? t("sessions.filters.estimatedCost", { cost }) : undefined
        }
      >
        {cost ? `${estimated ? "~" : ""}${cost}` : t("sessions.filters.costUnavailable")}
      </Text>
    </>
  );
}

function AgentActivityTime({ date }: { date: Date }) {
  const label = useTimeAgo(date);
  return (
    <Text style={styles.activityTime} numberOfLines={1}>
      {label}
    </Text>
  );
}

export function AgentList({
  agents,
  isRefreshing = false,
  onRefresh,
  selectedAgentId,
  onAgentSelect,
  listFooterComponent,
  showAttentionIndicator = true,
  fields,
  search,
}: AgentListProps) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [actionAgent, setActionAgent] = useState<AggregatedAgent | null>(null);
  const isMobile = useIsCompactFormFactor();
  const { archiveAgent } = useArchiveAgent();

  const actionClient = useSessionStore((state) =>
    actionAgent?.serverId ? (state.sessions[actionAgent.serverId]?.client ?? null) : null,
  );

  const isActionSheetVisible = actionAgent !== null;
  const isActionDaemonUnavailable = Boolean(actionAgent?.serverId && !actionClient);

  const handleAgentPress = useCallback(
    (agent: AggregatedAgent) => {
      if (isActionSheetVisible) {
        return;
      }

      const serverId = agent.serverId;
      const agentId = agent.id;

      onAgentSelect?.();
      navigateToAgent({
        serverId,
        agentId,
        workspaceId: agent.workspaceId,
        pin: true,
      });
    },
    [isActionSheetVisible, onAgentSelect],
  );

  const handleAgentLongPress = useCallback(
    (agent: AggregatedAgent) => {
      const isRunning = agent.status === "running";
      if (isRunning) {
        setActionAgent(agent);
        return;
      }

      const client = useSessionStore.getState().sessions[agent.serverId]?.client ?? null;
      if (!client) {
        setActionAgent(agent);
        return;
      }
      void (async () => {
        const input = { serverId: agent.serverId, agentId: agent.id };
        if (await confirmRunningAgentArchive(input)) {
          await archiveAgent(input);
        }
      })().catch(() => {});
    },
    [archiveAgent],
  );

  const handleCloseActionSheet = useCallback(() => {
    setActionAgent(null);
  }, []);

  const modalLayer = useGlobalWebOverlayLayer("modal", isWeb && isActionSheetVisible);
  const handleWebOverlayKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (event.key !== "Escape") return false;
      event.preventDefault();
      event.stopPropagation();
      handleCloseActionSheet();
      return true;
    },
    [handleCloseActionSheet],
  );
  const setWebOverlayScope = useWebOverlayRegistration({
    active: isWeb && isActionSheetVisible,
    layer: modalLayer,
    onKeyDown: handleWebOverlayKeyDown,
  });

  const handleArchiveAgent = useCallback(() => {
    if (!actionAgent || !actionClient) {
      return;
    }
    // Timeout errors are swallowed — the daemon will still process the archive
    void (async () => {
      const input = { serverId: actionAgent.serverId, agentId: actionAgent.id };
      if (await confirmRunningAgentArchive(input)) {
        await archiveAgent(input);
      }
    })().catch(() => {});
    setActionAgent(null);
  }, [actionAgent, actionClient, archiveAgent]);

  const flatItems = useMemo((): FlatListItem[] => {
    const buckets = new Map<DateSectionKey, AggregatedAgent[]>();
    for (const agent of agents) {
      const section = deriveDateSectionKey(agent.lastActivityAt);
      const existing = buckets.get(section) ?? [];
      existing.push(agent);
      buckets.set(section, existing);
    }

    const result: FlatListItem[] = [];
    for (const section of DATE_SECTION_ORDER) {
      const data = buckets.get(section);
      if (!data || data.length === 0) {
        continue;
      }
      result.push({ type: "header", key: `header:${section}`, section });
      for (const agent of data) {
        result.push({ type: "agent", key: `${agent.serverId}:${agent.id}`, agent });
      }
    }
    return result;
  }, [agents]);

  const renderItem: ListRenderItem<FlatListItem> = useCallback(
    ({ item }) => {
      if (item.type === "header") {
        return (
          <View style={styles.sectionHeading}>
            <Text style={styles.sectionTitle}>{formatDateSectionLabel(t, item.section)}</Text>
          </View>
        );
      }
      return (
        <SessionRow
          agent={item.agent}
          search={search}
          isMobile={isMobile}
          selectedAgentId={selectedAgentId}
          showAttentionIndicator={showAttentionIndicator}
          fields={fields}
          onPress={handleAgentPress}
          onLongPress={handleAgentLongPress}
        />
      );
    },
    [
      handleAgentLongPress,
      handleAgentPress,
      isMobile,
      search,
      selectedAgentId,
      showAttentionIndicator,
      fields,
      t,
    ],
  );

  const keyExtractor = useCallback((item: FlatListItem) => item.key, []);

  const sheetContainerStyle = useMemo(
    () => [styles.sheetContainer, { paddingBottom: Math.max(insets.bottom, 24) }],
    [insets.bottom],
  );
  const sheetArchiveTextStyle = useMemo(
    () => [styles.sheetArchiveText, isActionDaemonUnavailable && styles.sheetArchiveTextDisabled],
    [isActionDaemonUnavailable],
  );

  const refreshControl = useMemo(
    () =>
      onRefresh ? (
        <ThemedRefreshControl
          refreshing={isRefreshing}
          onRefresh={onRefresh}
          uniProps={refreshColorMapping}
        />
      ) : undefined,
    [onRefresh, isRefreshing],
  );

  const actionSheet = (
    <OverlayLayerProvider layer={isWeb ? modalLayer : 0}>
      <ModalPortal
        layer={modalLayer}
        visible={isActionSheetVisible}
        animationType="fade"
        transparent
        onRequestClose={handleCloseActionSheet}
        testID="agent-action-sheet"
      >
        <View
          ref={setWebOverlayScope}
          tabIndex={isWeb ? -1 : undefined}
          style={styles.sheetOverlay}
        >
          <Pressable
            style={styles.sheetBackdrop}
            onPress={handleCloseActionSheet}
            testID="agent-action-backdrop"
          />
          <View style={sheetContainerStyle}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>
              {isActionDaemonUnavailable
                ? t("agentList.archiveSheet.hostOffline")
                : t("agentList.archiveSheet.runningAgent")}
            </Text>
            <View style={styles.sheetButtonRow}>
              <Pressable
                style={[styles.sheetButton, styles.sheetCancelButton]}
                onPress={handleCloseActionSheet}
                testID="agent-action-cancel"
              >
                <Text style={styles.sheetCancelText}>{t("common.actions.cancel")}</Text>
              </Pressable>
              <Pressable
                disabled={isActionDaemonUnavailable}
                style={[styles.sheetButton, styles.sheetArchiveButton]}
                onPress={handleArchiveAgent}
                testID="agent-action-archive"
              >
                <Text style={sheetArchiveTextStyle}>{t("agentList.archiveSheet.archive")}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </ModalPortal>
    </OverlayLayerProvider>
  );

  return (
    <>
      <FlatList
        data={flatItems}
        style={styles.list}
        contentContainerStyle={styles.listContent}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        ListFooterComponent={listFooterComponent}
        refreshControl={refreshControl}
      />

      {actionSheet}
    </>
  );
}

const styles = StyleSheet.create((theme) => ({
  list: {
    flex: 1,
    minHeight: 0,
  },
  listContent: {
    paddingHorizontal: {
      xs: theme.spacing[3],
      md: theme.spacing[6],
    },
    paddingTop: theme.spacing[4],
    paddingBottom: theme.spacing[6],
    gap: theme.spacing[1],
  },
  sectionHeading: {
    marginTop: theme.spacing[2],
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[3],
    paddingHorizontal: theme.spacing[3],
    marginBottom: theme.spacing[2],
  },
  sectionTitle: {
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.medium,
    color: theme.colors.foregroundMuted,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: theme.spacing[3],
    paddingHorizontal: theme.spacing[3],
    borderRadius: {
      xs: theme.borderRadius.lg,
      md: 0,
    },
    marginBottom: {
      xs: theme.spacing[1],
      md: 0,
    },
  },
  rowContent: {
    flex: 1,
    minWidth: 0,
    gap: theme.spacing[2],
  },
  rowTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "nowrap",
    gap: theme.spacing[2],
  },
  rowMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    columnGap: theme.spacing[3],
    rowGap: theme.spacing[1],
  },
  archivedBadge: {
    // Keep the pill's padding and border outside the metadata line's height.
    marginVertical: -theme.spacing[0.5],
  },
  rowSelected: {
    backgroundColor: theme.colors.surface2,
  },
  rowHovered: {
    backgroundColor: theme.colors.surface1,
  },
  rowPressed: {
    backgroundColor: theme.colors.surface2,
  },
  sessionTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.normal,
    color: theme.colors.foreground,
  },
  workspaceNameRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: theme.spacing[1.5],
  },
  // Centers the icon on the first line when the name wraps.
  workspaceNameIcon: { marginTop: 2 },
  workspaceNameText: {
    flexShrink: 1,
    fontSize: theme.fontSize.sm,
    lineHeight: 18,
    color: theme.colors.foregroundMuted,
  },
  sessionMetaText: {
    flexShrink: 1,
    maxWidth: "100%",
    fontSize: theme.fontSize.sm,
    color: theme.colors.foregroundMuted,
  },
  metaItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1.5],
    maxWidth: "100%",
    flexShrink: 1,
  },
  rowEnd: { flexDirection: "row", alignItems: "center", gap: theme.spacing[2], flexShrink: 0 },
  activityTime: { fontSize: theme.fontSize.sm, color: theme.colors.foregroundMuted },
  projectIconText: { fontSize: 8 },
  sheetOverlay: {
    flex: 1,
    justifyContent: "flex-end",
  },
  sheetBackdrop: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(0,0,0,0.35)",
  },
  sheetContainer: {
    backgroundColor: theme.colors.surface2,
    borderTopLeftRadius: theme.borderRadius["2xl"],
    borderTopRightRadius: theme.borderRadius["2xl"],
    paddingHorizontal: theme.spacing[6],
    paddingTop: theme.spacing[4],
    gap: theme.spacing[4],
  },
  sheetHandle: {
    alignSelf: "center",
    width: 40,
    height: 4,
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.foregroundMuted,
    opacity: 0.3,
  },
  sheetTitle: {
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.semibold,
    color: theme.colors.foreground,
    textAlign: "center",
  },
  sheetButtonRow: {
    flexDirection: "row",
    gap: theme.spacing[3],
  },
  sheetButton: {
    flex: 1,
    borderRadius: theme.borderRadius.lg,
    paddingVertical: theme.spacing[4],
    alignItems: "center",
    justifyContent: "center",
  },
  sheetArchiveButton: {
    backgroundColor: theme.colors.primary,
  },
  sheetArchiveText: {
    color: theme.colors.primaryForeground,
    fontWeight: theme.fontWeight.semibold,
    fontSize: theme.fontSize.base,
  },
  sheetArchiveTextDisabled: {
    opacity: 0.5,
  },
  sheetCancelButton: {
    backgroundColor: theme.colors.surface1,
  },
  sheetCancelText: {
    color: theme.colors.foreground,
    fontWeight: theme.fontWeight.semibold,
    fontSize: theme.fontSize.base,
  },
}));
