import { invoke } from "@tauri-apps/api/core";

export interface ModelPricing {
  modelPattern: string;
  inputPerMillion: number;
  cacheReadPerMillion: number;
  outputPerMillion: number;
}

export type BudgetMetric = "none" | "tokens" | "cost";

export interface BudgetSettings {
  dailyMetric: BudgetMetric;
  dailyLimit: number;
  monthlyMetric: BudgetMetric;
  monthlyLimit: number;
  enableSystemNotification: boolean;
}

export interface BudgetPeriodStatus {
  enabled: boolean;
  metric: BudgetMetric;
  limit: number;
  used: number;
  ratio: number;
  level: "normal" | "warning" | "exceeded";
  periodKey: string;
}

export interface BudgetStatusResponse {
  daily: BudgetPeriodStatus;
  monthly: BudgetPeriodStatus;
}

export type QuotaMetric = "cost" | "tokens";

export interface QuotaSettings {
  metric: QuotaMetric;
  window5hLimit: number;
  weeklyLimit: number;
}

export interface QuotaWindowItem {
  startAt: string;
  endAt: string;
  startMs: number;
  endMs: number;
  isActive: boolean;
  calls: number;
  totalTokens: number;
  estimatedCostUsd: number;
  usedValue: number;
  ratio: number | null;
}

export interface CurrentQuotaWindow {
  active: boolean;
  startAt: string | null;
  endAt: string | null;
  remainingSeconds: number;
  calls: number;
  totalTokens: number;
  estimatedCostUsd: number;
  usedValue: number;
  ratio: number | null;
}

export interface TodayQuotaStatus {
  date: string;
  windowCount: number;
  calls: number;
  totalTokens: number;
  estimatedCostUsd: number;
  usedValue: number;
  ratio: number | null;
}

export interface WeeklyQuotaStatus {
  weekKey: string;
  startDate: string;
  endDate: string;
  calls: number;
  totalTokens: number;
  estimatedCostUsd: number;
  usedValue: number;
  ratio: number | null;
}

export interface QuotaCalibrationSuggestion {
  peakWindow5hCostUsd: number;
  peakWindow5hTokens: number;
  peakWindow5hRange: string | null;
  peakWeeklyCostUsd: number;
  peakWeeklyTokens: number;
  peakWeekKey: string | null;
}

export interface DailyQuotaRow {
  date: string;
  windowCount: number;
  calls: number;
  totalTokens: number;
  estimatedCostUsd: number;
  usedValue: number;
  ratio: number | null;
}

export interface QuotaSummaryResponse {
  metric: QuotaMetric;
  window5hLimit: number;
  weeklyLimit: number;
  window5hConfigured: boolean;
  weeklyConfigured: boolean;
  effectiveWindow5hLimit: number;
  effectiveWeeklyLimit: number;
  window5hIsAuto: boolean;
  weeklyIsAuto: boolean;
  currentWindow: CurrentQuotaWindow;
  today: TodayQuotaStatus;
  currentWeek: WeeklyQuotaStatus;
  calibration: QuotaCalibrationSuggestion;
  dailyQuota: DailyQuotaRow[];
  recentWindows: QuotaWindowItem[];
}

export type ExportFormat =
  | "csv-sessions"
  | "csv-projects"
  | "csv-models"
  | "markdown";

export interface ExportResult {
  path: string;
  format: string;
  rows: number;
}

export type AppLanguage = "zh-CN" | "en-US";

export type AgentSource = "antigravity" | "qoder";

export interface QoderModelAlias {
  modelKey: string;
  displayName: string;
  planMode: string;
}

export interface AppSettings {
  customDataDir: string | null;
  qoderDataDir: string | null;
  qoderEnabled: boolean;
  qoderModelAliases: QoderModelAlias[];
  theme: "system" | "light" | "dark" | string;
  language: AppLanguage | string;
  showEstimatedCost: boolean;
  closeToTray: boolean;
  autoWatchEnabled: boolean;
  launchAtLogin: boolean;
  startMinimized: boolean;
  autoCheckUpdates: boolean;
  budget: BudgetSettings;
  quota: QuotaSettings;
  modelPricing: ModelPricing[];
}

export interface SettingsResponse {
  settings: AppSettings;
  defaultDataDir: string;
  effectiveDataDir: string;
  dataDirValid: boolean;
  hasMetadataDb: boolean;
  defaultQoderDataDir: string;
  effectiveQoderDataDir: string;
  qoderDirValid: boolean;
}

export interface SyncSummary {
  totalFiles: number;
  parsedFiles: number;
  skippedFiles: number;
  removedFiles: number;
  skippedBadLines: number;
  metadataAvailable: boolean;
  elapsedMs: number;
  dataDir: string;
}

export interface UsageMetrics {
  calls: number;
  inputTokens: number;
  cacheReadTokens: number;
  totalInputTokens: number;
  outputTokens: number;
  totalTokens: number;
  cacheHitRate: number;
  estimatedCostUsd: number;
  toolCalls: number;
}

export interface TrendPoint {
  bucket: string;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  totalTokens: number;
  calls: number;
  estimatedCostUsd: number;
}

export interface OverviewResponse {
  summary: UsageMetrics;
  sessionCount: number;
  activeDays: number;
  trend: TrendPoint[];
}

export interface ProjectUsage {
  projectName: string;
  projectPath: string;
  sessionCount: number;
  metrics: UsageMetrics;
}

export interface ModelUsage {
  model: string;
  metrics: UsageMetrics;
  pricingMatched: boolean;
}

export interface SessionChildRow {
  conversationId: string;
  agentName: string;
  isSideQuestion: boolean;
  nestingDepth: number;
  models: string[];
  lastActiveAt: string;
  metrics: UsageMetrics;
}

export interface SessionQuotaSlice {
  windowStartAt: string;
  windowEndAt: string;
  usedValue: number;
  deltaRatio: number;
  windowEndUsedRatio: number;
  remainingRatio: number;
}

export interface SessionQuotaUsage {
  fiveHour: SessionQuotaSlice[];
  weekly: SessionQuotaSlice[];
}

export interface SessionRow {
  conversationId: string;
  title: string;
  projectName: string;
  projectPath: string;
  models: string[];
  lastActiveAt: string;
  localDate: string;
  logSizeBytes: number;
  subagentCount: number;
  sideQuestionCount: number;
  totalMetrics: UsageMetrics;
  ownMetrics: UsageMetrics;
  children: SessionChildRow[];
  quotaUsage: SessionQuotaUsage | null;
}

export interface ProjectDetailResponse {
  projectName: string;
  projectPath: string;
  summary: UsageMetrics;
  sessionCount: number;
  activeDays: number;
  trend: TrendPoint[];
  sessions: SessionRow[];
}

export interface SessionTurnDetail {
  seq: number;
  createdAt: string;
  model: string;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  toolCallsCount: number;
  toolNames: string[];
  status: string;
}

export interface SessionDetailResponse {
  conversationId: string;
  title: string;
  projectName: string;
  projectPath: string;
  agentName: string;
  isSideQuestion: boolean;
  logPath: string;
  logExists: boolean;
  summary: UsageMetrics;
  turns: SessionTurnDetail[];
}

export type BillingPeriod = "day" | "month";

export interface BillingPeriodRow {
  bucket: string;
  sessionCount: number;
  metrics: UsageMetrics;
  tokenDeltaRatio: number | null;
  costDeltaRatio: number | null;
  isPeak: boolean;
  fiveHourRatio: number | null;
  weeklyRatio: number | null;
}

export interface BillingSummaryResponse {
  period: BillingPeriod;
  summary: UsageMetrics;
  activePeriods: number;
  avgTokensPerPeriod: number;
  avgCostPerPeriod: number;
  peakBucket: string | null;
  peakTokens: number;
  peakCostUsd: number;
  rows: BillingPeriodRow[];
}

export type DatePreset = "today" | "7d" | "14d" | "30d" | "all" | "custom";
export type Granularity = "hour" | "day" | "week" | "month";

export interface QoderSyncSummary {
  dirDetected: boolean;
  totalFiles: number;
  parsedFiles: number;
  skippedFiles: number;
  removedFiles: number;
  skippedBadLines: number;
  totalEvents: number;
  elapsedMs: number;
  dataDir: string;
}

export interface QoderBreakdownItem {
  key: string;
  label: string;
  subtitle: string;
  planMode: string;
  sessions: number;
  metrics: UsageMetrics;
  shareRatio: number;
  callShareRatio: number;
  credits: number;
  realTokens: number;
  estimatedTokens: number;
  hasEstimated: boolean;
  hasTokenUsage: boolean;
  pricingMatched: boolean;
}

export interface QoderOverviewResponse {
  dirDetected: boolean;
  totals: UsageMetrics;
  realTokens: number;
  estimatedTokens: number;
  hasEstimated: boolean;
  totalCredits: number;
  tokenReportedCalls: number;
  totalSessions: number;
  subagentSessions: number;
  activeDays: number;
  pricingMatched: boolean;
  dailySeries: TrendPoint[];
  topProjects: QoderBreakdownItem[];
  topModels: QoderBreakdownItem[];
}

export interface QoderBreakdownResponse {
  dirDetected: boolean;
  totals: UsageMetrics;
  realTokens: number;
  estimatedTokens: number;
  hasEstimated: boolean;
  totalCredits: number;
  projects: QoderBreakdownItem[];
  models: QoderBreakdownItem[];
}

export interface QoderSubagentSummary {
  sessionId: string;
  shortId: string;
  primaryModel: string;
  planMode: string;
  logSizeBytes: number;
  startedAtMs: number;
  lastActivityMs: number;
  metrics: UsageMetrics;
  credits: number;
  hasTokenUsage: boolean;
  hasEstimated: boolean;
  pricingMatched: boolean;
}

export interface QoderSessionRow {
  sessionId: string;
  shortId: string;
  localDate: string;
  projectName: string;
  projectPath: string;
  primaryModel: string;
  planMode: string;
  models: string[];
  startedAtMs: number;
  lastActivityMs: number;
  logSizeBytes: number;
  metrics: UsageMetrics;
  credits: number;
  hasTokenUsage: boolean;
  hasEstimated: boolean;
  pricingMatched: boolean;
  subagentCount: number;
  subagents: QoderSubagentSummary[];
}

export interface QoderSessionQuery {
  project?: string | null;
  model?: string | null;
  page?: number;
  pageSize?: number;
}

export interface QoderSessionsResponse {
  dirDetected: boolean;
  total: number;
  page: number;
  pageSize: number;
  items: QoderSessionRow[];
  availableProjects: string[];
  availableModels: string[];
}

export interface QoderSessionCallEvent {
  eventKey: string;
  timestampMs: number;
  isSubagent: boolean;
  subagentShortId: string | null;
  modelDisplay: string;
  planMode: string;
  inputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  outputTokens: number;
  totalTokens: number;
  credits: number;
  hasTokenUsage: boolean;
  isEstimated: boolean;
  contextUsageRatio: number | null;
  estimatedCostUsd: number;
  pricingMatched: boolean;
}

export interface QoderSessionDetailResponse {
  sessionId: string;
  shortId: string;
  projectName: string;
  projectPath: string;
  primaryModel: string;
  planMode: string;
  startedAtMs: number;
  lastActivityMs: number;
  logSizeBytes: number;
  metrics: UsageMetrics;
  credits: number;
  hasTokenUsage: boolean;
  hasEstimated: boolean;
  pricingMatched: boolean;
  events: QoderSessionCallEvent[];
}

/** 后端 Tauri Command 强类型封装 */
export const api = {
  scanAndSync: (forceRebuild = false) =>
    invoke<SyncSummary>("scan_and_sync", { forceRebuild }),
  getOverview: (
    startDate: string | null,
    endDate: string | null,
    granularity: Granularity,
  ) =>
    invoke<OverviewResponse>("get_overview", {
      startDate,
      endDate,
      granularity,
    }),
  getBillingBreakdown: (
    startDate: string | null,
    endDate: string | null,
    period: BillingPeriod,
  ) =>
    invoke<BillingSummaryResponse>("get_billing_breakdown", {
      startDate,
      endDate,
      period,
    }),
  getQuotaSummary: (startDate: string | null, endDate: string | null) =>
    invoke<QuotaSummaryResponse>("get_quota_summary", { startDate, endDate }),
  getProjectBreakdown: (startDate: string | null, endDate: string | null) =>
    invoke<ProjectUsage[]>("get_project_breakdown", { startDate, endDate }),
  getProjectDetail: (
    projectPath: string,
    startDate: string | null,
    endDate: string | null,
    granularity: Granularity,
  ) =>
    invoke<ProjectDetailResponse>("get_project_detail", {
      projectPath,
      startDate,
      endDate,
      granularity,
    }),
  getModelBreakdown: (startDate: string | null, endDate: string | null) =>
    invoke<ModelUsage[]>("get_model_breakdown", { startDate, endDate }),
  getSessions: (
    startDate: string | null,
    endDate: string | null,
    search: string | null,
    sortBy: "time" | "tokens",
  ) =>
    invoke<SessionRow[]>("get_sessions", {
      startDate,
      endDate,
      search,
      sortBy,
    }),
  getSessionDetail: (
    conversationId: string,
    startDate: string | null,
    endDate: string | null,
  ) =>
    invoke<SessionDetailResponse>("get_session_detail", {
      conversationId,
      startDate,
      endDate,
    }),
  revealSessionLog: (conversationId: string) =>
    invoke<void>("reveal_session_log", { conversationId }),
  getSettings: () => invoke<SettingsResponse>("get_settings"),
  saveSettings: (newSettings: AppSettings) =>
    invoke<SettingsResponse>("save_settings", { newSettings }),
  resetDefaultPricing: () => invoke<ModelPricing[]>("reset_default_pricing"),
  getBudgetStatus: () => invoke<BudgetStatusResponse>("get_budget_status"),
  exportReport: (
    startDate: string | null,
    endDate: string | null,
    format: ExportFormat,
    outputPath: string,
    lang = "zh-CN",
  ) =>
    invoke<ExportResult>("export_report", {
      startDate,
      endDate,
      format,
      outputPath,
      lang,
    }),
  refreshQoderUsage: (forceRebuild = false) =>
    invoke<QoderSyncSummary>("refresh_qoder_usage", { forceRebuild }),
  getQoderOverview: (
    startDate: string | null,
    endDate: string | null,
    granularity: Granularity = "day",
  ) =>
    invoke<QoderOverviewResponse>("get_qoder_overview", {
      startDate,
      endDate,
      granularity,
    }),
  getQoderBreakdown: (startDate: string | null, endDate: string | null) =>
    invoke<QoderBreakdownResponse>("get_qoder_breakdown", {
      startDate,
      endDate,
    }),
  getQoderSessions: (
    startDate: string | null,
    endDate: string | null,
    query?: QoderSessionQuery,
  ) =>
    invoke<QoderSessionsResponse>("get_qoder_sessions", {
      startDate,
      endDate,
      query: query ?? null,
    }),
  getQoderSessionDetail: (sessionId: string) =>
    invoke<QoderSessionDetailResponse>("get_qoder_session_detail", {
      sessionId,
    }),
  exportQoderReport: (
    startDate: string | null,
    endDate: string | null,
    format: "json" | "csv",
    outputPath: string,
  ) =>
    invoke<ExportResult>("export_qoder_report", {
      startDate,
      endDate,
      format,
      outputPath,
    }),
};

/** 格式化 Token 数量（大数自动缩写为 K / M / B） */
export function formatTokens(n: number): string {
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString("zh-CN");
}

export function formatExact(n: number): string {
  return n.toLocaleString("zh-CN");
}

export function formatPercent(ratio: number): string {
  return `${(ratio * 100).toFixed(1)}%`;
}

export function formatUsd(amount: number): string {
  if (amount === 0) return "$0.00";
  if (amount < 0.01) return `$${amount.toFixed(4)}`;
  return `$${amount.toFixed(2)}`;
}

/** 格式化相邻周期环比涨跌幅 */
export function formatDeltaRatio(ratio: number | null): string {
  if (ratio === null || !Number.isFinite(ratio)) return "—";
  const pct = ratio * 100;
  const sign = pct > 0 ? "+" : "";
  if (Math.abs(pct) >= 999) return `${sign}${Math.round(pct)}%`;
  return `${sign}${pct.toFixed(1)}%`;
}

/** 格式化 5 小时 / 周参考额度百分比（可超过 100%，如 110%） */
export function formatQuotaPercent(ratio: number | null): string {
  if (ratio === null || !Number.isFinite(ratio)) return "—";
  const pct = ratio * 100;
  if (pct >= 100) return `${Math.round(pct)}%`;
  if (pct >= 10) return `${pct.toFixed(0)}%`;
  return `${pct.toFixed(1)}%`;
}

/** 格式化倒计时剩余秒数（如 2h 15m 或 2小时15分） */
export function formatDurationShort(secs: number, isEn: boolean): string {
  const safe = Math.max(0, Math.floor(secs));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  if (hours > 0) {
    return isEn ? `${hours}h ${mins}m` : `${hours}小时${mins}分`;
  }
  const displayMins = Math.max(1, mins);
  return isEn ? `${displayMins}m` : `${displayMins}分钟`;
}

/** 从时间戳或日期字符串中提取本机 YYYY-MM-DD 日期键 */
export function extractLocalDateKey(raw: string): string {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "未知日期";
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return toLocalDateStr(parsed);
  }
  const matched = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  return matched ? matched[1] : trimmed.slice(0, 10);
}

/** 按本机本地时区返回 YYYY-MM-DD */
export function toLocalDateStr(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function computePresetRange(preset: DatePreset): {
  start: string | null;
  end: string | null;
} {
  const now = new Date();
  const today = toLocalDateStr(now);
  if (preset === "today") return { start: today, end: today };
  if (preset === "7d") {
    const d = new Date(now);
    d.setDate(d.getDate() - 6);
    return { start: toLocalDateStr(d), end: today };
  }
  if (preset === "14d") {
    const d = new Date(now);
    d.setDate(d.getDate() - 13);
    return { start: toLocalDateStr(d), end: today };
  }
  if (preset === "30d") {
    const d = new Date(now);
    d.setDate(d.getDate() - 29);
    return { start: toLocalDateStr(d), end: today };
  }
  return { start: null, end: null };
}

/** 格式化估算额度（如“约 42%”或“<1%”），对齐 Codex 视觉密度 */
export function formatApproxQuota(
  ratio: number | null | undefined,
  approxPrefix: string,
): string {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return "--";
  const pct = ratio * 100;
  if (pct <= 0) return "--";
  if (pct < 0.5) return "<1%";
  return `${approxPrefix} ${Math.round(pct)}%`;
}

/** 格式化日志文件字节数 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return idx === 0 ? `${Math.round(val)} B` : `${val.toFixed(1)} ${units[idx]}`;
}

/** 格式化 Qoder 官方 Credits 积分 */
export function formatCredits(credits: number): string {
  if (!Number.isFinite(credits) || credits <= 0) return "--";
  if (credits < 0.01) return credits.toFixed(4);
  return credits.toFixed(2);
}
