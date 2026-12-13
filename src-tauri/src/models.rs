use serde::{Deserialize, Serialize};

/// 单个模型的参考单价配置（单位：USD / 百万 Token）
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelPricing {
    /// 模型标识或前缀匹配键（如 "gemini-4-neon"）
    pub model_pattern: String,
    /// 新增输入单价（USD / 1M tokens）
    pub input_per_million: f64,
    /// 缓存读取单价（USD / 1M tokens）
    pub cache_read_per_million: f64,
    /// 输出单价（USD / 1M tokens）
    pub output_per_million: f64,
}

fn default_true() -> bool {
    true
}

fn default_budget_metric() -> String {
    "none".to_string()
}

fn default_language() -> String {
    "zh-CN".to_string()
}

fn default_quota_metric() -> String {
    "cost".to_string()
}

/// 本地 5 小时窗口与自然周参考额度配置（纯本地估算，非官方配额）
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuotaSettings {
    /// 折算口径："cost"（默认，参考估算费用 USD）| "tokens"（总 Token）
    #[serde(default = "default_quota_metric")]
    pub metric: String,
    /// 单次 5 小时参考满额（<= 0 表示未配置）
    #[serde(default, rename = "window5hLimit")]
    pub window_5h_limit: f64,
    /// 自然周参考满额（<= 0 表示未配置）
    #[serde(default)]
    pub weekly_limit: f64,
}

impl Default for QuotaSettings {
    fn default() -> Self {
        Self {
            metric: default_quota_metric(),
            window_5h_limit: 0.0,
            weekly_limit: 0.0,
        }
    }
}

/// 本地预算软上限提醒配置
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BudgetSettings {
    /// 每日上限指标："none" | "tokens" | "cost"
    #[serde(default = "default_budget_metric")]
    pub daily_metric: String,
    /// 每日上限数值（<= 0 等价于禁用）
    #[serde(default)]
    pub daily_limit: f64,
    /// 每月上限指标："none" | "tokens" | "cost"
    #[serde(default = "default_budget_metric")]
    pub monthly_metric: String,
    /// 每月上限数值（<= 0 等价于禁用）
    #[serde(default)]
    pub monthly_limit: f64,
    /// 达到 80% / 100% 时是否弹出系统原生桌面通知
    #[serde(default = "default_true")]
    pub enable_system_notification: bool,
}

impl Default for BudgetSettings {
    fn default() -> Self {
        Self {
            daily_metric: "none".to_string(),
            daily_limit: 0.0,
            monthly_metric: "none".to_string(),
            monthly_limit: 0.0,
            enable_system_notification: true,
        }
    }
}

/// Qoder 模型自定义别名与渠道模式标注
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct QoderModelAlias {
    /// 原始模型标识（如 UUID、auto、dfmodel 等）
    pub model_key: String,
    /// 用户自定义显示名称（为空时回退默认清洗名）
    #[serde(default)]
    pub display_name: String,
    /// 渠道模式标签："tokenplan" | "free" | "official" | "custom" | "unclassified"
    #[serde(default)]
    pub plan_mode: String,
}

/// 应用持久化设置
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    /// 自定义 Antigravity 数据目录（为空则自动探测默认目录）
    pub custom_data_dir: Option<String>,
    /// 自定义 Qoder 数据目录（为空则自动探测默认 ~/.qoder/projects）
    #[serde(default)]
    pub qoder_data_dir: Option<String>,
    /// 是否启用 Qoder 统计与后台文件监听（默认开启）
    #[serde(default = "default_true")]
    pub qoder_enabled: bool,
    /// Qoder 模型别名与模式标注（如阿里云 TokenPlan / 免费模型）
    #[serde(default)]
    pub qoder_model_aliases: Vec<QoderModelAlias>,
    /// 界面主题："system" | "light" | "dark"
    pub theme: String,
    /// 界面语言："zh-CN" | "en-US"
    #[serde(default = "default_language")]
    pub language: String,
    /// 是否在看板中显示参考费用估算
    pub show_estimated_cost: bool,
    /// 关闭主窗口时是否最小化到系统托盘（默认开启）
    #[serde(default = "default_true")]
    pub close_to_tray: bool,
    /// 是否开启后台文件系统实时监听自动同步（默认开启）
    #[serde(default = "default_true")]
    pub auto_watch_enabled: bool,
    /// 是否开机自动启动（默认关闭）
    #[serde(default)]
    pub launch_at_login: bool,
    /// 开机自启时是否静默最小化到系统托盘（默认开启）
    #[serde(default = "default_true")]
    pub start_minimized: bool,
    /// 启动应用时是否自动静默检查新版本（仅访问自有 GitHub Releases latest.json，默认开启）
    #[serde(default = "default_true")]
    pub auto_check_updates: bool,
    /// 本地预算软上限配置
    #[serde(default)]
    pub budget: BudgetSettings,
    /// 本地 5 小时与自然周参考额度配置
    #[serde(default)]
    pub quota: QuotaSettings,
    /// 静态模型单价表（允许用户自定义修改或新增）
    pub model_pricing: Vec<ModelPricing>,
}

/// 设置接口返回（附加当前生效目录与探测状态）
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsResponse {
    pub settings: AppSettings,
    pub default_data_dir: String,
    pub effective_data_dir: String,
    pub data_dir_valid: bool,
    pub has_metadata_db: bool,
    pub default_qoder_data_dir: String,
    pub effective_qoder_data_dir: String,
    pub qoder_dir_valid: bool,
}

/// 增量同步扫描结果摘要
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncSummary {
    pub total_files: usize,
    pub parsed_files: usize,
    pub skipped_files: usize,
    pub removed_files: usize,
    pub skipped_bad_lines: usize,
    pub metadata_available: bool,
    pub elapsed_ms: u64,
    pub data_dir: String,
}

/// 通用 Token 与费用汇总指标
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageMetrics {
    pub calls: u64,
    pub input_tokens: u64,
    pub cache_read_tokens: u64,
    pub total_input_tokens: u64,
    pub output_tokens: u64,
    pub total_tokens: u64,
    /// 缓存命中率（0.0 ~ 1.0）
    pub cache_hit_rate: f64,
    pub estimated_cost_usd: f64,
    pub tool_calls: u64,
}

impl UsageMetrics {
    /// 累加单条模型调用事件
    pub fn add_event(
        &mut self,
        input_tokens: u64,
        cache_read_tokens: u64,
        output_tokens: u64,
        estimated_cost_usd: f64,
        tool_calls: u64,
    ) {
        self.calls += 1;
        self.input_tokens += input_tokens;
        self.cache_read_tokens += cache_read_tokens;
        self.output_tokens += output_tokens;
        self.estimated_cost_usd += estimated_cost_usd;
        self.tool_calls += tool_calls;
    }

    /// 根据基础计数重算派生指标（总输入、总 Token、缓存命中率）
    pub fn finalize(&mut self) {
        self.total_input_tokens = self.input_tokens + self.cache_read_tokens;
        self.total_tokens = self.total_input_tokens + self.output_tokens;
        self.cache_hit_rate = if self.total_input_tokens > 0 {
            self.cache_read_tokens as f64 / self.total_input_tokens as f64
        } else {
            0.0
        };
    }
}

/// 时间趋势图单点数据
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrendPoint {
    /// 日期键（按粒度分别为 YYYY-MM-DD / YYYY-Www / YYYY-MM）
    pub bucket: String,
    pub input_tokens: u64,
    pub cache_read_tokens: u64,
    pub output_tokens: u64,
    pub total_tokens: u64,
    pub calls: u64,
    pub estimated_cost_usd: f64,
}

/// 总览看板返回体
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OverviewResponse {
    pub summary: UsageMetrics,
    pub session_count: u64,
    pub active_days: u64,
    pub trend: Vec<TrendPoint>,
}

/// 按项目/工作区统计项
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectUsage {
    pub project_name: String,
    pub project_path: String,
    pub session_count: u64,
    pub metrics: UsageMetrics,
}

/// 按模型统计项
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelUsage {
    pub model: String,
    pub metrics: UsageMetrics,
    pub pricing_matched: bool,
}

/// 子智能体或侧边追问明细
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionChildRow {
    pub conversation_id: String,
    pub agent_name: String,
    pub is_side_question: bool,
    pub nesting_depth: i64,
    pub models: Vec<String>,
    pub last_active_at: String,
    pub metrics: UsageMetrics,
}

/// 单个会话在某 5h 窗口或自然周内的参考额度切片
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionQuotaSlice {
    pub window_start_at: String,
    pub window_end_at: String,
    pub used_value: f64,
    /// 本会话（含子会话）在该窗口内的消耗占有效基准的比例
    pub delta_ratio: f64,
    /// 本会话结束时刻该窗口累计占比
    pub window_end_used_ratio: f64,
    /// 估算窗口剩余比例（0.0 ~ 1.0）
    pub remaining_ratio: f64,
}

/// 单个会话的 5h 与自然周参考额度明细
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SessionQuotaUsage {
    pub five_hour: Vec<SessionQuotaSlice>,
    pub weekly: Vec<SessionQuotaSlice>,
}

/// 按根主会话折叠后的会话明细行
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionRow {
    pub conversation_id: String,
    pub title: String,
    pub project_name: String,
    pub project_path: String,
    pub models: Vec<String>,
    pub last_active_at: String,
    /// 按本机时区归属的自然日（YYYY-MM-DD），用于按日分组展示
    pub local_date: String,
    /// 主会话及全部子会话日志文件总字节数
    pub log_size_bytes: u64,
    pub subagent_count: usize,
    pub side_question_count: usize,
    /// 包含主会话与全部子会话在内的合并指标
    pub total_metrics: UsageMetrics,
    /// 仅主会话自身指标
    pub own_metrics: UsageMetrics,
    /// 展开后展示的子智能体与侧边追问列表
    pub children: Vec<SessionChildRow>,
    /// 本会话的 5 小时窗口与自然周参考额度切片（无有效基准时为 None）
    pub quota_usage: Option<SessionQuotaUsage>,
}

/// 单个周期（日/月）的预算使用状态
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BudgetPeriodStatus {
    pub enabled: bool,
    /// "none" | "tokens" | "cost"
    pub metric: String,
    pub limit: f64,
    pub used: f64,
    /// 使用比例（0.0 ~ +inf）
    pub ratio: f64,
    /// "normal" | "warning" (>=80%) | "exceeded" (>=100%)
    pub level: String,
    /// 周期标识（日：YYYY-MM-DD，月：YYYY-MM）
    pub period_key: String,
}

/// 日/月预算综合状态返回体
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BudgetStatusResponse {
    pub daily: BudgetPeriodStatus,
    pub monthly: BudgetPeriodStatus,
}

/// 报告导出结果
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportResult {
    pub path: String,
    pub format: String,
    pub rows: usize,
}

/// 项目下钻详情响应体（独立 KPI、趋势序列与关联会话树）
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectDetailResponse {
    pub project_name: String,
    pub project_path: String,
    pub summary: UsageMetrics,
    pub session_count: usize,
    pub active_days: usize,
    pub trend: Vec<TrendPoint>,
    pub sessions: Vec<SessionRow>,
}

/// 会话逐轮调用明细（仅含结构化指标与工具名称，绝不包含对话正文）
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionTurnDetail {
    pub seq: i64,
    pub created_at: String,
    pub model: String,
    pub input_tokens: u64,
    pub cache_read_tokens: u64,
    pub output_tokens: u64,
    pub total_tokens: u64,
    pub estimated_cost_usd: f64,
    pub tool_calls_count: u64,
    pub tool_names: Vec<String>,
    pub status: String,
}

/// 会话详情抽屉响应体
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionDetailResponse {
    pub conversation_id: String,
    pub title: String,
    pub project_name: String,
    pub project_path: String,
    pub agent_name: String,
    pub is_side_question: bool,
    pub log_path: String,
    pub log_exists: bool,
    pub summary: UsageMetrics,
    pub turns: Vec<SessionTurnDetail>,
}

/// 按日/按月账单明细单行
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BillingPeriodRow {
    /// 周期标识（日：YYYY-MM-DD，月：YYYY-MM）
    pub bucket: String,
    pub session_count: u64,
    pub metrics: UsageMetrics,
    /// 相对上一有记录周期的总 Token 环比变化率（例如 0.25 表示 +25%）
    pub token_delta_ratio: Option<f64>,
    /// 相对上一有记录周期的估算费用环比变化率
    pub cost_delta_ratio: Option<f64>,
    /// 是否为当前查询区间内总 Token 峰值周期
    pub is_peak: bool,
    /// 该周期累计 5 小时参考额度占比（支持单日/单月累加超过 1.0）
    pub five_hour_ratio: Option<f64>,
    /// 该周期累计自然周参考额度占比
    pub weekly_ratio: Option<f64>,
}

/// 独立账单明细视图响应体
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BillingSummaryResponse {
    /// "day" | "month"
    pub period: String,
    pub summary: UsageMetrics,
    pub active_periods: u64,
    pub avg_tokens_per_period: u64,
    pub avg_cost_per_period: f64,
    pub peak_bucket: Option<String>,
    pub peak_tokens: u64,
    pub peak_cost_usd: f64,
    /// 按周期倒序排列（最新日期/月份在前）
    pub rows: Vec<BillingPeriodRow>,
}

/// 单个活动触发式 5 小时窗口明细
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuotaWindowItem {
    pub start_at: String,
    pub end_at: String,
    pub start_ms: i64,
    pub end_ms: i64,
    pub is_active: bool,
    pub calls: u64,
    pub total_tokens: u64,
    pub estimated_cost_usd: f64,
    pub used_value: f64,
    pub ratio: Option<f64>,
}

/// 当前活跃 5 小时窗口状态
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CurrentQuotaWindow {
    pub active: bool,
    pub start_at: Option<String>,
    pub end_at: Option<String>,
    pub remaining_seconds: u64,
    pub calls: u64,
    pub total_tokens: u64,
    pub estimated_cost_usd: f64,
    pub used_value: f64,
    pub ratio: Option<f64>,
}

/// 今日累计 5 小时参考额度状态（支持单日多窗口累加超过 100%）
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TodayQuotaStatus {
    pub date: String,
    pub window_count: u64,
    pub calls: u64,
    pub total_tokens: u64,
    pub estimated_cost_usd: f64,
    pub used_value: f64,
    pub ratio: Option<f64>,
}

/// 当前自然周参考额度状态（周一至周日，按本机时区）
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeeklyQuotaStatus {
    pub week_key: String,
    pub start_date: String,
    pub end_date: String,
    pub calls: u64,
    pub total_tokens: u64,
    pub estimated_cost_usd: f64,
    pub used_value: f64,
    pub ratio: Option<f64>,
}

/// 历史峰值一键校准建议（同时提供估算费用与总 Token 两种口径峰值）
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuotaCalibrationSuggestion {
    #[serde(rename = "peakWindow5hCostUsd")]
    pub peak_window_5h_cost_usd: f64,
    #[serde(rename = "peakWindow5hTokens")]
    pub peak_window_5h_tokens: u64,
    #[serde(rename = "peakWindow5hRange")]
    pub peak_window_5h_range: Option<String>,
    pub peak_weekly_cost_usd: f64,
    pub peak_weekly_tokens: u64,
    pub peak_week_key: Option<String>,
}

/// 按自然日汇总的 5 小时参考额度行
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyQuotaRow {
    pub date: String,
    pub window_count: u64,
    pub calls: u64,
    pub total_tokens: u64,
    pub estimated_cost_usd: f64,
    pub used_value: f64,
    pub ratio: Option<f64>,
}

/// 5 小时窗口与自然周参考额度综合响应体
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuotaSummaryResponse {
    /// "cost" | "tokens"
    pub metric: String,
    #[serde(rename = "window5hLimit")]
    pub window_5h_limit: f64,
    pub weekly_limit: f64,
    #[serde(rename = "window5hConfigured")]
    pub window_5h_configured: bool,
    pub weekly_configured: bool,
    /// 当前实际生效的 5h 参考上限（手动优先，未配置时自动取历史峰值）
    #[serde(rename = "effectiveWindow5hLimit")]
    pub effective_window_5h_limit: f64,
    /// 当前实际生效的自然周参考上限（手动优先，未配置时自动取历史峰值）
    pub effective_weekly_limit: f64,
    /// 5h 基准是否处于自动历史峰值估算模式
    #[serde(rename = "window5hIsAuto")]
    pub window_5h_is_auto: bool,
    /// 自然周基准是否处于自动历史峰值估算模式
    pub weekly_is_auto: bool,
    pub current_window: CurrentQuotaWindow,
    pub today: TodayQuotaStatus,
    pub current_week: WeeklyQuotaStatus,
    pub calibration: QuotaCalibrationSuggestion,
    /// 所选日期区间内按日倒序的 5 小时额度累计
    pub daily_quota: Vec<DailyQuotaRow>,
    /// 所选日期区间内按时间倒序的 5 小时窗口明细
    pub recent_windows: Vec<QuotaWindowItem>,
}

// ============================================================
// Qoder 独立统计数据结构（与 Antigravity 物理隔离）
// ============================================================

/// Qoder 增量同步扫描结果摘要
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QoderSyncSummary {
    pub dir_detected: bool,
    pub total_files: usize,
    pub parsed_files: usize,
    pub skipped_files: usize,
    pub removed_files: usize,
    pub skipped_bad_lines: usize,
    pub total_events: u64,
    pub elapsed_ms: u64,
    pub data_dir: String,
}

/// Qoder 按项目或按模型的分布统计项
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QoderBreakdownItem {
    /// 原始键（项目路径或原始模型名）
    pub key: String,
    /// 展示名（项目短名或清洗/别名后的模型名）
    pub label: String,
    /// 完整路径或原始模型标识（用于副标题与筛选）
    pub subtitle: String,
    /// 模式标签（仅模型维度有效："tokenplan" | "free" | "official" | "custom" | "unclassified"）
    pub plan_mode: String,
    pub sessions: u64,
    pub metrics: UsageMetrics,
    /// Token 占比（0.0 ~ 1.0，含真实 + 本地估算）
    pub share_ratio: f64,
    /// 调用次数占比（0.0 ~ 1.0）
    pub call_share_ratio: f64,
    /// 官方模型累计积分消耗（Credits）
    pub credits: f64,
    /// 真实上报 Token 总数
    pub real_tokens: u64,
    /// 本地估算 Token 总数
    pub estimated_tokens: u64,
    /// 是否包含本地估算成分
    pub has_estimated: bool,
    /// 是否包含至少一条上报了非零真实 Token 的记录
    pub has_token_usage: bool,
    /// 是否命中至少一条模型单价配置（用于区分 $0 与 --）
    pub pricing_matched: bool,
}

/// Qoder 总览看板响应
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QoderOverviewResponse {
    pub dir_detected: bool,
    pub totals: UsageMetrics,
    /// 真实上报 Token 总数
    pub real_tokens: u64,
    /// 本地估算 Token 总数
    pub estimated_tokens: u64,
    /// 是否包含本地估算成分
    pub has_estimated: bool,
    /// 官方模型累计积分消耗（Credits）
    pub total_credits: f64,
    /// 上报了非零真实 Token 的调用次数
    pub token_reported_calls: u64,
    pub total_sessions: u64,
    pub subagent_sessions: u64,
    pub active_days: u64,
    pub pricing_matched: bool,
    pub daily_series: Vec<TrendPoint>,
    pub top_projects: Vec<QoderBreakdownItem>,
    pub top_models: Vec<QoderBreakdownItem>,
}

/// Qoder 项目与模型双视图响应
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QoderBreakdownResponse {
    pub dir_detected: bool,
    pub totals: UsageMetrics,
    pub real_tokens: u64,
    pub estimated_tokens: u64,
    pub has_estimated: bool,
    pub total_credits: f64,
    pub projects: Vec<QoderBreakdownItem>,
    pub models: Vec<QoderBreakdownItem>,
}

/// Qoder 子智能体会话摘要
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QoderSubagentSummary {
    pub session_id: String,
    pub short_id: String,
    pub primary_model: String,
    pub plan_mode: String,
    pub log_size_bytes: u64,
    pub started_at_ms: i64,
    pub last_activity_ms: i64,
    pub metrics: UsageMetrics,
    pub credits: f64,
    pub has_token_usage: bool,
    pub has_estimated: bool,
    pub pricing_matched: bool,
}

/// Qoder 会话明细行（零对话文本）
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QoderSessionRow {
    pub session_id: String,
    pub short_id: String,
    pub local_date: String,
    pub project_name: String,
    pub project_path: String,
    pub primary_model: String,
    pub plan_mode: String,
    pub models: Vec<String>,
    pub started_at_ms: i64,
    pub last_activity_ms: i64,
    pub log_size_bytes: u64,
    pub metrics: UsageMetrics,
    pub credits: f64,
    pub has_token_usage: bool,
    pub has_estimated: bool,
    pub pricing_matched: bool,
    pub subagent_count: u64,
    pub subagents: Vec<QoderSubagentSummary>,
}

/// Qoder 会话列表查询条件
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QoderSessionQuery {
    pub project: Option<String>,
    pub model: Option<String>,
    pub page: Option<u32>,
    pub page_size: Option<u32>,
}

/// Qoder 会话分页响应
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QoderSessionsResponse {
    pub dir_detected: bool,
    pub total: u64,
    pub page: u32,
    pub page_size: u32,
    pub items: Vec<QoderSessionRow>,
    pub available_projects: Vec<String>,
    pub available_models: Vec<String>,
}

/// Qoder 单次 LLM 调用事件（零对话文本）
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QoderSessionCallEvent {
    pub event_key: String,
    pub timestamp_ms: i64,
    pub is_subagent: bool,
    pub subagent_short_id: Option<String>,
    pub model_display: String,
    pub plan_mode: String,
    pub input_tokens: u64,
    pub cache_read_tokens: u64,
    pub cache_creation_tokens: u64,
    pub output_tokens: u64,
    pub total_tokens: u64,
    pub credits: f64,
    pub has_token_usage: bool,
    pub is_estimated: bool,
    pub context_usage_ratio: Option<f64>,
    pub estimated_cost_usd: f64,
    pub pricing_matched: bool,
}

/// Qoder 会话详情响应（逐次调用时间线，零对话文本）
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QoderSessionDetailResponse {
    pub session_id: String,
    pub short_id: String,
    pub project_name: String,
    pub project_path: String,
    pub primary_model: String,
    pub plan_mode: String,
    pub started_at_ms: i64,
    pub last_activity_ms: i64,
    pub log_size_bytes: u64,
    pub metrics: UsageMetrics,
    pub credits: f64,
    pub has_token_usage: bool,
    pub has_estimated: bool,
    pub pricing_matched: bool,
    pub events: Vec<QoderSessionCallEvent>,
}
