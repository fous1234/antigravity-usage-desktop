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

/// 应用持久化设置
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    /// 自定义 Antigravity 数据目录（为空则自动探测默认目录）
    pub custom_data_dir: Option<String>,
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
    pub subagent_count: usize,
    pub side_question_count: usize,
    /// 包含主会话与全部子会话在内的合并指标
    pub total_metrics: UsageMetrics,
    /// 仅主会话自身指标
    pub own_metrics: UsageMetrics,
    /// 展开后展示的子智能体与侧边追问列表
    pub children: Vec<SessionChildRow>,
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
