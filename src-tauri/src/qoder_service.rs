use crate::models::{
    ModelPricing, QoderBreakdownItem, QoderBreakdownResponse, QoderModelAlias,
    QoderOverviewResponse, QoderSessionCallEvent, QoderSessionDetailResponse, QoderSessionQuery,
    QoderSessionRow, QoderSessionsResponse, QoderSubagentSummary, QoderSyncSummary, TrendPoint,
    UsageMetrics,
};
use crate::settings::estimate_cost_usd;
use chrono::{DateTime, FixedOffset, Local, TimeZone, Utc};
use rusqlite::{params, Connection};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs::{self, File};
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::time::{Instant, UNIX_EPOCH};

const UNKNOWN_PROJECT_LABEL: &str = "未知项目";
const UNKNOWN_MODEL_LABEL: &str = "unknown";

/// Qoder 独立增量同步与查询服务（复用同一本地 SQLite 文件，使用独立 qoder_* 表物理隔离）
pub struct QoderService {
    cache_db_path: PathBuf,
    tz_offset_secs: Option<i32>,
}

struct QoderFileMeta {
    file_path: PathBuf,
    file_path_str: String,
    session_id: String,
    parent_session_id: String,
    is_subagent: bool,
    fallback_project: String,
    file_size: i64,
    mtime_ms: i64,
}

struct ParsedQoderEvent {
    event_key: String,
    model_raw: String,
    model_display: String,
    timestamp_ms: i64,
    local_date: String,
    input_tokens: u64,
    cache_read_tokens: u64,
    cache_creation_tokens: u64,
    output_tokens: u64,
    total_tokens: u64,
    credits: f64,
    has_token_usage: bool,
    is_estimated: bool,
    context_usage_ratio: Option<f64>,
}

struct RawEventRow {
    event_key: String,
    session_id: String,
    parent_session_id: String,
    is_subagent: bool,
    project_path: String,
    model_raw: String,
    timestamp_ms: i64,
    local_date: String,
    input_tokens: u64,
    cache_read_tokens: u64,
    cache_creation_tokens: u64,
    output_tokens: u64,
    total_tokens: u64,
    credits: f64,
    has_token_usage: bool,
    is_estimated: bool,
    context_usage_ratio: Option<f64>,
}

const DEFAULT_CONTEXT_WINDOW: u64 = 200_000;

/// 纯内存字符 Token 估算（CJK 字符按 1.5 Token/字，ASCII/代码按 0.25 Token/字符，绝不保存原文本）
pub fn estimate_tokens_from_str(text: &str) -> u64 {
    if text.is_empty() {
        return 0;
    }
    let mut cjk_count = 0_u64;
    let mut other_count = 0_u64;
    for ch in text.chars() {
        let cp = ch as u32;
        if (0x4E00..=0x9FFF).contains(&cp)
            || (0x3400..=0x4DBF).contains(&cp)
            || (0x3000..=0x303F).contains(&cp)
            || (0xFF00..=0xFFEF).contains(&cp)
        {
            cjk_count += 1;
        } else {
            other_count += 1;
        }
    }
    let est = (cjk_count as f64) * 1.5 + (other_count as f64) * 0.25;
    est.ceil() as u64
}

/// 瞬时统计 JSON message.content 的估算 Token 数（仅计算长度后立即丢弃，绝不落盘或输出文本）
fn estimate_message_content_tokens(msg: &serde_json::Map<String, Value>) -> u64 {
    let Some(content) = msg.get("content") else {
        return 0;
    };
    match content {
        Value::String(s) => estimate_tokens_from_str(s),
        Value::Array(arr) => {
            let mut sum = 0_u64;
            for item in arr {
                if let Some(s) = item.as_str() {
                    sum = sum.saturating_add(estimate_tokens_from_str(s));
                } else if let Some(obj) = item.as_object() {
                    for key in ["text", "thinking", "content"] {
                        if let Some(v) = obj.get(key) {
                            if let Some(s) = v.as_str() {
                                sum = sum.saturating_add(estimate_tokens_from_str(s));
                            } else if let Some(sub_arr) = v.as_array() {
                                for sub in sub_arr {
                                    if let Some(t) = sub.get("text").and_then(|x| x.as_str()) {
                                        sum = sum.saturating_add(estimate_tokens_from_str(t));
                                    }
                                }
                            }
                        }
                    }
                    if let Some(inp) = obj.get("input") {
                        if let Ok(serialized) = serde_json::to_string(inp) {
                            sum = sum.saturating_add(estimate_tokens_from_str(&serialized));
                        }
                    }
                }
            }
            sum
        }
        _ => 0,
    }
}

/// 推断模型默认渠道模式："custom" | "official" | "unclassified"
pub fn default_plan_mode(model_raw: &str) -> &'static str {
    let trimmed = model_raw.trim();
    if trimmed.starts_with("qoder-custom-") {
        "custom"
    } else if is_uuid_like(trimmed) {
        "unclassified"
    } else {
        "official"
    }
}

/// 结合用户自定义别名与模式标注，解析模型最终展示名与模式标签
pub fn resolve_qoder_model_identity(
    model_raw: &str,
    aliases: &[QoderModelAlias],
) -> (String, String) {
    let trimmed = model_raw.trim();
    if let Some(alias) = aliases
        .iter()
        .find(|a| a.model_key.trim().eq_ignore_ascii_case(trimmed))
    {
        let display = if alias.display_name.trim().is_empty() {
            clean_qoder_model_display(trimmed)
        } else {
            alias.display_name.trim().to_string()
        };
        let mode = if alias.plan_mode.trim().is_empty() {
            default_plan_mode(trimmed).to_string()
        } else {
            alias.plan_mode.trim().to_string()
        };
        return (display, mode);
    }
    (
        clean_qoder_model_display(trimmed),
        default_plan_mode(trimmed).to_string(),
    )
}

fn is_uuid_like(s: &str) -> bool {
    let bytes = s.as_bytes();
    if bytes.len() != 36 {
        return false;
    }
    for (i, &b) in bytes.iter().enumerate() {
        if matches!(i, 8 | 13 | 18 | 23) {
            if b != b'-' {
                return false;
            }
        } else if !b.is_ascii_hexdigit() {
            return false;
        }
    }
    true
}

/// 清洗 Qoder 模型标识：
/// - `qoder-custom-<uuid>/gpt-6.1-sol` -> `gpt-6.1-sol (自定义)`
/// - 标准 36 位 UUID（官方内部通道模型） -> `Qoder 官方模型 (<前8位>)`
pub fn clean_qoder_model_display(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return UNKNOWN_MODEL_LABEL.to_string();
    }
    if let Some(rest) = trimmed.strip_prefix("qoder-custom-") {
        if let Some((_, model_name)) = rest.split_once('/') {
            let name = model_name.trim();
            if !name.is_empty() {
                return format!("{name} (自定义)");
            }
        }
    }
    if is_uuid_like(trimmed) {
        return format!("Qoder 官方模型 ({})", &trimmed[..8]);
    }
    trimmed.to_string()
}

/// 从真实项目路径中提取可读短名称
pub fn extract_project_short_name(project_path: &str) -> String {
    let trimmed = project_path.trim().trim_end_matches(['/', '\\']);
    if trimmed.is_empty() {
        return UNKNOWN_PROJECT_LABEL.to_string();
    }
    trimmed
        .rsplit(['/', '\\'])
        .next()
        .filter(|s| !s.is_empty())
        .unwrap_or(trimmed)
        .to_string()
}

fn short_id(id: &str) -> String {
    let clean = id.trim();
    if clean.chars().count() <= 8 {
        clean.to_string()
    } else {
        clean.chars().take(8).collect()
    }
}

/// 匹配 Qoder 模型单价（依次尝试清洗后纯模型名与原始模型名，便于用户配置 `gpt-6.1`、`auto`、`dfmodel`）
fn estimate_qoder_cost(
    model_raw: &str,
    input_tokens: u64,
    cache_read_tokens: u64,
    output_tokens: u64,
    pricing: &[ModelPricing],
) -> (f64, bool) {
    let stripped = model_raw
        .strip_prefix("qoder-custom-")
        .and_then(|rest| rest.split_once('/').map(|(_, name)| name))
        .unwrap_or(model_raw);
    let (cost, matched) = estimate_cost_usd(
        stripped,
        input_tokens,
        cache_read_tokens,
        output_tokens,
        pricing,
    );
    if matched {
        return (cost, true);
    }
    estimate_cost_usd(
        model_raw,
        input_tokens,
        cache_read_tokens,
        output_tokens,
        pricing,
    )
}

impl QoderService {
    pub fn new(cache_db_path: PathBuf) -> Self {
        Self {
            cache_db_path,
            tz_offset_secs: None,
        }
    }

    pub fn with_timezone_offset(cache_db_path: PathBuf, offset_secs: i32) -> Self {
        Self {
            cache_db_path,
            tz_offset_secs: Some(offset_secs),
        }
    }

    /// 打开缓存数据库并幂等初始化独立 qoder_* 表
    fn open_cache_db(&self) -> Result<Connection, String> {
        if let Some(parent) = self.cache_db_path.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("创建缓存目录失败: {e}"))?;
        }
        let conn = Connection::open(&self.cache_db_path)
            .map_err(|e| format!("打开本地缓存数据库失败: {e}"))?;
        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = NORMAL;

            CREATE TABLE IF NOT EXISTS qoder_scanned_files (
                file_path TEXT PRIMARY KEY,
                session_id TEXT NOT NULL,
                parent_session_id TEXT NOT NULL,
                is_subagent INTEGER NOT NULL,
                project_path TEXT NOT NULL,
                file_size INTEGER NOT NULL,
                mtime_ms INTEGER NOT NULL,
                parsed_events INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS qoder_usage_events (
                event_key TEXT PRIMARY KEY,
                file_path TEXT NOT NULL,
                session_id TEXT NOT NULL,
                parent_session_id TEXT NOT NULL,
                is_subagent INTEGER NOT NULL,
                project_path TEXT NOT NULL,
                model_raw TEXT NOT NULL,
                model_display TEXT NOT NULL,
                timestamp_ms INTEGER NOT NULL,
                local_date TEXT NOT NULL,
                input_tokens INTEGER NOT NULL,
                cache_read_tokens INTEGER NOT NULL,
                cache_creation_tokens INTEGER NOT NULL,
                output_tokens INTEGER NOT NULL,
                total_tokens INTEGER NOT NULL,
                credits REAL NOT NULL DEFAULT 0,
                has_token_usage INTEGER NOT NULL DEFAULT 0,
                is_estimated INTEGER NOT NULL DEFAULT 0,
                context_usage_ratio REAL
            );

            CREATE INDEX IF NOT EXISTS idx_qoder_events_date ON qoder_usage_events(local_date);
            CREATE INDEX IF NOT EXISTS idx_qoder_events_ts ON qoder_usage_events(timestamp_ms);
            CREATE INDEX IF NOT EXISTS idx_qoder_events_session ON qoder_usage_events(parent_session_id);
            CREATE INDEX IF NOT EXISTS idx_qoder_events_project ON qoder_usage_events(project_path);
            CREATE INDEX IF NOT EXISTS idx_qoder_events_file ON qoder_usage_events(file_path);
            ",
        )
        .map_err(|e| format!("初始化 Qoder 缓存表失败: {e}"))?;

        // 向后兼容迁移（v0.7.0 / v0.7.1-alpha -> v0.7.1）：补齐缺失列并清空扫描清单以触发一次完整重扫
        let mut existing_cols: HashSet<String> = HashSet::new();
        {
            let mut stmt = conn
                .prepare("PRAGMA table_info(qoder_usage_events)")
                .map_err(|e| format!("检查 Qoder 表结构失败: {e}"))?;
            let cols = stmt
                .query_map([], |row| row.get::<_, String>(1))
                .map_err(|e| format!("读取 Qoder 表列信息失败: {e}"))?;
            for c in cols.flatten() {
                existing_cols.insert(c);
            }
        }
        let mut migrated = false;
        if !existing_cols.contains("credits") {
            conn.execute(
                "ALTER TABLE qoder_usage_events ADD COLUMN credits REAL NOT NULL DEFAULT 0",
                [],
            )
            .map_err(|e| format!("升级 Qoder 表 credits 列失败: {e}"))?;
            migrated = true;
        }
        if !existing_cols.contains("has_token_usage") {
            conn.execute(
                "ALTER TABLE qoder_usage_events ADD COLUMN has_token_usage INTEGER NOT NULL DEFAULT 0",
                [],
            )
            .map_err(|e| format!("升级 Qoder 表 has_token_usage 列失败: {e}"))?;
            migrated = true;
        }
        if !existing_cols.contains("is_estimated") {
            conn.execute(
                "ALTER TABLE qoder_usage_events ADD COLUMN is_estimated INTEGER NOT NULL DEFAULT 0",
                [],
            )
            .map_err(|e| format!("升级 Qoder 表 is_estimated 列失败: {e}"))?;
            migrated = true;
        }
        if migrated {
            conn.execute_batch("DELETE FROM qoder_scanned_files; DELETE FROM qoder_usage_events;")
                .map_err(|e| format!("重置 Qoder 旧版缓存失败: {e}"))?;
        }

        Ok(conn)
    }

    fn format_local_date(&self, timestamp_ms: i64) -> String {
        if let Some(offset_secs) = self.tz_offset_secs {
            if let Some(offset) = FixedOffset::east_opt(offset_secs) {
                if let Some(dt) = offset.timestamp_millis_opt(timestamp_ms).single() {
                    return dt.format("%Y-%m-%d").to_string();
                }
            }
        }
        if let Some(dt) = Local.timestamp_millis_opt(timestamp_ms).single() {
            return dt.format("%Y-%m-%d").to_string();
        }
        Utc.timestamp_millis_opt(timestamp_ms)
            .single()
            .map(|dt| dt.format("%Y-%m-%d").to_string())
            .unwrap_or_else(|| "1970-01-01".to_string())
    }

    fn format_local_hour_key(&self, timestamp_ms: i64) -> String {
        if let Some(offset_secs) = self.tz_offset_secs {
            if let Some(offset) = FixedOffset::east_opt(offset_secs) {
                if let Some(dt) = offset.timestamp_millis_opt(timestamp_ms).single() {
                    return dt.format("%Y-%m-%d %H:00").to_string();
                }
            }
        }
        if let Some(dt) = Local.timestamp_millis_opt(timestamp_ms).single() {
            return dt.format("%Y-%m-%d %H:00").to_string();
        }
        Utc.timestamp_millis_opt(timestamp_ms)
            .single()
            .map(|dt| dt.format("%Y-%m-%d %H:00").to_string())
            .unwrap_or_else(|| "1970-01-01 00:00".to_string())
    }

    /// 递归扫描 ~/.qoder/projects 下的全部 .jsonl 文件（仅统计文件元数据，不读取 .auth 或其他目录）
    fn collect_jsonl_files(&self, data_dir: &Path) -> Vec<QoderFileMeta> {
        let mut results = Vec::new();
        let mut stack = vec![data_dir.to_path_buf()];

        while let Some(dir) = stack.pop() {
            let Ok(entries) = fs::read_dir(&dir) else {
                continue;
            };
            for entry in entries.flatten() {
                let path = entry.path();
                let Ok(meta) = entry.metadata() else {
                    continue;
                };
                if meta.is_dir() {
                    stack.push(path);
                    continue;
                }
                let is_jsonl = path
                    .extension()
                    .and_then(|e| e.to_str())
                    .map(|e| e.eq_ignore_ascii_case("jsonl"))
                    .unwrap_or(false);
                if !is_jsonl {
                    continue;
                }

                let rel = path.strip_prefix(data_dir).unwrap_or(&path);
                let components: Vec<String> = rel
                    .components()
                    .map(|c| c.as_os_str().to_string_lossy().to_string())
                    .collect();
                let fallback_project = components
                    .first()
                    .cloned()
                    .unwrap_or_else(|| UNKNOWN_PROJECT_LABEL.to_string());

                let stem = path
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or("unknown")
                    .to_string();

                let subagent_idx = components
                    .iter()
                    .position(|c| c.eq_ignore_ascii_case("subagents"));
                let (is_subagent, parent_session_id) = match subagent_idx {
                    Some(idx) if idx > 0 => (true, components[idx - 1].clone()),
                    Some(_) => (true, stem.clone()),
                    None => (false, stem.clone()),
                };

                let mtime_ms = meta
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                    .map(|d| d.as_millis() as i64)
                    .unwrap_or(0);

                results.push(QoderFileMeta {
                    file_path_str: path.to_string_lossy().to_string(),
                    file_path: path,
                    session_id: stem,
                    parent_session_id,
                    is_subagent,
                    fallback_project,
                    file_size: meta.len() as i64,
                    mtime_ms,
                });
            }
        }
        results
    }

    /// 解析单个 Qoder JSONL 文件：仅读取 cwd 与 assistant.message.usage 数值字段，严禁读取对话文本
    fn parse_jsonl_file(
        &self,
        meta: &QoderFileMeta,
    ) -> Result<(String, Vec<ParsedQoderEvent>, usize), String> {
        let file = File::open(&meta.file_path)
            .map_err(|e| format!("读取 Qoder 日志失败 ({}): {e}", meta.file_path_str))?;
        let reader = BufReader::new(file);

        let mut detected_cwd: Option<String> = None;
        let mut events_map: BTreeMap<String, ParsedQoderEvent> = BTreeMap::new();
        let mut bad_lines = 0usize;
        // 仅在内存中维护累计上下文 Token 估算，绝不保存原文本
        let mut current_context_window: u64 = DEFAULT_CONTEXT_WINDOW;
        let mut running_context_tokens: u64 = 0;

        for (line_idx, line_res) in reader.lines().enumerate() {
            let Ok(line) = line_res else {
                bad_lines += 1;
                continue;
            };
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            if !trimmed.starts_with('{') {
                bad_lines += 1;
                continue;
            }
            // 快速预过滤：只解析 assistant / user / runtime-config 行，跳过文件历史快照与附件大行
            if detected_cwd.is_some()
                && !trimmed.contains("\"assistant\"")
                && !trimmed.contains("\"user\"")
                && !trimmed.contains("\"runtime-config\"")
            {
                continue;
            }

            let Ok(val) = serde_json::from_str::<Value>(trimmed) else {
                bad_lines += 1;
                continue;
            };

            if detected_cwd.is_none() {
                if let Some(cwd) = val.get("cwd").and_then(|v| v.as_str()) {
                    let c = cwd.trim();
                    if !c.is_empty() {
                        detected_cwd = Some(c.to_string());
                    }
                }
            }

            let row_type = val.get("type").and_then(|v| v.as_str()).unwrap_or("");
            if row_type == "runtime-config" {
                if let Some(cw) = val.get("contextWindow").and_then(|v| v.as_u64()) {
                    if cw >= 4096 {
                        current_context_window = cw;
                    }
                }
                continue;
            }

            if row_type == "user" {
                let is_compact = val
                    .get("isCompactSummary")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false)
                    || val.get("compactBoundaryUuid").is_some();
                let msg_est = val
                    .get("message")
                    .and_then(|v| v.as_object())
                    .map(estimate_message_content_tokens)
                    .unwrap_or(0);
                if is_compact {
                    running_context_tokens = msg_est.min(current_context_window);
                } else {
                    running_context_tokens = running_context_tokens
                        .saturating_add(msg_est)
                        .min(current_context_window);
                }
                continue;
            }

            if row_type != "assistant" {
                continue;
            }
            let Some(msg) = val.get("message").and_then(|v| v.as_object()) else {
                continue;
            };

            let model_raw = msg
                .get("model")
                .and_then(|v| v.as_str())
                .or_else(|| val.get("model").and_then(|v| v.as_str()))
                .unwrap_or(UNKNOWN_MODEL_LABEL)
                .trim()
                .to_string();
            // 跳过内部合成占位消息
            if model_raw.eq_ignore_ascii_case("<synthetic>") {
                continue;
            }
            let model_display = clean_qoder_model_display(&model_raw);

            let usage = msg.get("usage").and_then(|v| v.as_object());
            let raw_input = usage
                .and_then(|u| u.get("input_tokens"))
                .and_then(|v| v.as_u64())
                .unwrap_or(0);
            let cache_read = usage
                .and_then(|u| u.get("cache_read_input_tokens"))
                .and_then(|v| v.as_u64())
                .unwrap_or(0);
            let cache_creation = usage
                .and_then(|u| u.get("cache_creation_input_tokens"))
                .and_then(|v| v.as_u64())
                .unwrap_or(0);
            let raw_output = usage
                .and_then(|u| u.get("output_tokens"))
                .and_then(|v| v.as_u64())
                .unwrap_or(0);
            let credits = usage
                .and_then(|u| u.get("credits"))
                .and_then(|v| v.as_f64())
                .filter(|c| c.is_finite() && *c > 0.0)
                .unwrap_or(0.0);

            let has_token_usage = raw_input > 0 || raw_output > 0 || cache_read > 0;
            let context_usage_ratio = usage
                .and_then(|u| u.get("context_usage_ratio"))
                .and_then(|v| v.as_f64())
                .filter(|r| r.is_finite() && *r > 0.0);

            let chunk_out_est = estimate_message_content_tokens(msg);

            // 三层 Token 口径：L1 真实上报 -> L2 context_usage_ratio 估算 -> L3 累计上下文字符估算
            let (fresh_input, eff_cache_read, eff_output, total_tokens, is_estimated) =
                if has_token_usage {
                    let fi = raw_input.saturating_sub(cache_read);
                    let tt = raw_input.saturating_add(raw_output);
                    (fi, cache_read, raw_output, tt, false)
                } else if let Some(ratio) = context_usage_ratio {
                    let est_in = ((ratio * current_context_window as f64).round() as u64).max(1);
                    let est_out = chunk_out_est.max(1);
                    (est_in, 0, est_out, est_in.saturating_add(est_out), true)
                } else {
                    let est_in = running_context_tokens.max(1);
                    let est_out = chunk_out_est;
                    (est_in, 0, est_out, est_in.saturating_add(est_out), true)
                };

            // 将本分片输出估算累加进会话上下文（供下一轮 L3 估算使用）
            running_context_tokens = running_context_tokens
                .saturating_add(if has_token_usage { raw_output } else { chunk_out_est })
                .min(current_context_window);

            let timestamp_ms = val
                .get("timestamp")
                .and_then(|v| v.as_str())
                .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
                .map(|dt| dt.timestamp_millis())
                .unwrap_or(meta.mtime_ms);
            let local_date = self.format_local_date(timestamp_ms);

            // 去重键：优先 usage.request_id，其次 requestTokenAnchor.requestId，再次 message.id，最后行号
            let unique_part = usage
                .and_then(|u| u.get("request_id"))
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
                .or_else(|| {
                    val.get("requestTokenAnchor")
                        .and_then(|a| a.get("requestId"))
                        .and_then(|v| v.as_str())
                        .filter(|s| !s.trim().is_empty())
                })
                .or_else(|| {
                    msg.get("id")
                        .and_then(|v| v.as_str())
                        .filter(|s| !s.trim().is_empty())
                })
                .map(|s| s.to_string())
                .unwrap_or_else(|| format!("line-{line_idx}"));
            let event_key = format!("{}::{}", meta.session_id, unique_part);

            // 合并同一流式请求的多条分片
            if let Some(existing) = events_map.get_mut(&event_key) {
                if has_token_usage {
                    // 真实上报永远优先覆盖之前的估算或旧分片
                    if !existing.has_token_usage || total_tokens > existing.total_tokens {
                        existing.input_tokens = fresh_input;
                        existing.cache_read_tokens = eff_cache_read;
                        existing.cache_creation_tokens = cache_creation;
                        existing.output_tokens = eff_output;
                        existing.total_tokens = total_tokens;
                        existing.has_token_usage = true;
                        existing.is_estimated = false;
                    }
                } else if !existing.has_token_usage {
                    // 估算流式分片：输入取较大基准（或 L2 占比覆盖 L3），输出按分片累加
                    if context_usage_ratio.is_some() {
                        existing.input_tokens = fresh_input;
                    } else if fresh_input > existing.input_tokens {
                        existing.input_tokens = fresh_input;
                    }
                    existing.output_tokens = existing.output_tokens.saturating_add(chunk_out_est);
                    existing.total_tokens = existing
                        .input_tokens
                        .saturating_add(existing.output_tokens);
                    existing.is_estimated = true;
                }
                if credits > existing.credits {
                    existing.credits = credits;
                }
                if context_usage_ratio.is_some() {
                    existing.context_usage_ratio = context_usage_ratio;
                }
                if timestamp_ms > existing.timestamp_ms {
                    existing.timestamp_ms = timestamp_ms;
                    existing.local_date = local_date;
                }
            } else {
                let init_out = if is_estimated { eff_output.max(1) } else { eff_output };
                let init_total = fresh_input
                    .saturating_add(eff_cache_read)
                    .saturating_add(init_out);
                events_map.insert(
                    event_key.clone(),
                    ParsedQoderEvent {
                        event_key,
                        model_raw,
                        model_display,
                        timestamp_ms,
                        local_date,
                        input_tokens: fresh_input,
                        cache_read_tokens: eff_cache_read,
                        cache_creation_tokens: cache_creation,
                        output_tokens: init_out,
                        total_tokens: init_total,
                        credits,
                        has_token_usage,
                        is_estimated,
                        context_usage_ratio,
                    },
                );
            }
        }

        let project_path = detected_cwd.unwrap_or_else(|| meta.fallback_project.clone());
        Ok((project_path, events_map.into_values().collect(), bad_lines))
    }

    /// 增量或全量同步 Qoder 日志目录至独立 qoder_* 缓存表
    pub fn sync_qoder_dir(&self, data_dir: &Path, force: bool) -> Result<QoderSyncSummary, String> {
        let start = Instant::now();
        let mut conn = self.open_cache_db()?;

        if force {
            conn.execute_batch(
                "DELETE FROM qoder_usage_events; DELETE FROM qoder_scanned_files;",
            )
            .map_err(|e| format!("清空 Qoder 本地缓存失败: {e}"))?;
        }

        if !data_dir.is_dir() {
            return Ok(QoderSyncSummary {
                dir_detected: false,
                total_files: 0,
                parsed_files: 0,
                skipped_files: 0,
                removed_files: 0,
                skipped_bad_lines: 0,
                total_events: 0,
                elapsed_ms: start.elapsed().as_millis() as u64,
                data_dir: data_dir.to_string_lossy().to_string(),
            });
        }

        let discovered = self.collect_jsonl_files(data_dir);
        let mut cached_map: HashMap<String, (i64, i64)> = HashMap::new();
        {
            let mut stmt = conn
                .prepare("SELECT file_path, file_size, mtime_ms FROM qoder_scanned_files")
                .map_err(|e| format!("读取 Qoder 缓存清单失败: {e}"))?;
            let rows = stmt
                .query_map([], |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, i64>(1)?,
                        row.get::<_, i64>(2)?,
                    ))
                })
                .map_err(|e| format!("查询 Qoder 缓存清单失败: {e}"))?;
            for r in rows.flatten() {
                cached_map.insert(r.0, (r.1, r.2));
            }
        }

        let live_paths: HashSet<String> = discovered
            .iter()
            .map(|f| f.file_path_str.clone())
            .collect();

        let mut removed_files = 0usize;
        let mut parsed_files = 0usize;
        let mut skipped_files = 0usize;
        let mut skipped_bad_lines = 0usize;

        let tx = conn
            .transaction()
            .map_err(|e| format!("开启 Qoder 同步事务失败: {e}"))?;

        for old_path in cached_map.keys() {
            if !live_paths.contains(old_path) {
                tx.execute(
                    "DELETE FROM qoder_usage_events WHERE file_path = ?1",
                    params![old_path],
                )
                .map_err(|e| format!("清理已删除 Qoder 事件失败: {e}"))?;
                tx.execute(
                    "DELETE FROM qoder_scanned_files WHERE file_path = ?1",
                    params![old_path],
                )
                .map_err(|e| format!("清理已删除 Qoder 文件记录失败: {e}"))?;
                removed_files += 1;
            }
        }

        for file_meta in &discovered {
            if !force {
                if let Some((cached_size, cached_mtime)) = cached_map.get(&file_meta.file_path_str)
                {
                    if *cached_size == file_meta.file_size && *cached_mtime == file_meta.mtime_ms {
                        skipped_files += 1;
                        continue;
                    }
                }
            }

            let (project_path, events, bad_lines) = self.parse_jsonl_file(file_meta)?;
            skipped_bad_lines += bad_lines;

            tx.execute(
                "DELETE FROM qoder_usage_events WHERE file_path = ?1",
                params![file_meta.file_path_str],
            )
            .map_err(|e| format!("重置 Qoder 单文件事件失败: {e}"))?;

            {
                let mut insert_evt = tx
                    .prepare_cached(
                        "INSERT OR REPLACE INTO qoder_usage_events (
                            event_key, file_path, session_id, parent_session_id, is_subagent,
                            project_path, model_raw, model_display, timestamp_ms, local_date,
                            input_tokens, cache_read_tokens, cache_creation_tokens,
                            output_tokens, total_tokens, credits, has_token_usage, is_estimated, context_usage_ratio
                        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19)",
                    )
                    .map_err(|e| format!("准备写入 Qoder 事件失败: {e}"))?;

                for ev in &events {
                    insert_evt
                        .execute(params![
                            ev.event_key,
                            file_meta.file_path_str,
                            file_meta.session_id,
                            file_meta.parent_session_id,
                            if file_meta.is_subagent { 1 } else { 0 },
                            project_path,
                            ev.model_raw,
                            ev.model_display,
                            ev.timestamp_ms,
                            ev.local_date,
                            ev.input_tokens as i64,
                            ev.cache_read_tokens as i64,
                            ev.cache_creation_tokens as i64,
                            ev.output_tokens as i64,
                            ev.total_tokens as i64,
                            ev.credits,
                            if ev.has_token_usage { 1 } else { 0 },
                            if ev.is_estimated { 1 } else { 0 },
                            ev.context_usage_ratio,
                        ])
                        .map_err(|e| format!("写入 Qoder 事件失败: {e}"))?;
                }
            }

            tx.execute(
                "INSERT OR REPLACE INTO qoder_scanned_files (
                    file_path, session_id, parent_session_id, is_subagent,
                    project_path, file_size, mtime_ms, parsed_events
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![
                    file_meta.file_path_str,
                    file_meta.session_id,
                    file_meta.parent_session_id,
                    if file_meta.is_subagent { 1 } else { 0 },
                    project_path,
                    file_meta.file_size,
                    file_meta.mtime_ms,
                    events.len() as i64,
                ],
            )
            .map_err(|e| format!("更新 Qoder 文件索引失败: {e}"))?;

            parsed_files += 1;
        }

        tx.commit()
            .map_err(|e| format!("提交 Qoder 同步事务失败: {e}"))?;

        let total_events: i64 = conn
            .query_row("SELECT COUNT(*) FROM qoder_usage_events", [], |row| {
                row.get(0)
            })
            .unwrap_or(0);

        Ok(QoderSyncSummary {
            dir_detected: true,
            total_files: discovered.len(),
            parsed_files,
            skipped_files,
            removed_files,
            skipped_bad_lines,
            total_events: total_events.max(0) as u64,
            elapsed_ms: start.elapsed().as_millis() as u64,
            data_dir: data_dir.to_string_lossy().to_string(),
        })
    }

    fn load_events_in_range(
        &self,
        conn: &Connection,
        start_date: Option<&str>,
        end_date: Option<&str>,
    ) -> Result<Vec<RawEventRow>, String> {
        let mut sql = String::from(
            "SELECT event_key, session_id, parent_session_id, is_subagent, project_path,
                    model_raw, timestamp_ms, local_date,
                    input_tokens, cache_read_tokens, cache_creation_tokens,
                    output_tokens, total_tokens, credits, has_token_usage, is_estimated, context_usage_ratio
             FROM qoder_usage_events WHERE 1 = 1",
        );
        let mut params_vec: Vec<String> = Vec::new();
        if let Some(s) = start_date.filter(|v| !v.trim().is_empty()) {
            sql.push_str(" AND local_date >= ?");
            params_vec.push(s.trim().to_string());
        }
        if let Some(e) = end_date.filter(|v| !v.trim().is_empty()) {
            sql.push_str(" AND local_date <= ?");
            params_vec.push(e.trim().to_string());
        }
        sql.push_str(" ORDER BY timestamp_ms ASC");

        let mut stmt = conn
            .prepare(&sql)
            .map_err(|e| format!("查询 Qoder 事件失败: {e}"))?;
        let rows = stmt
            .query_map(rusqlite::params_from_iter(params_vec.iter()), |row| {
                Ok(RawEventRow {
                    event_key: row.get(0)?,
                    session_id: row.get(1)?,
                    parent_session_id: row.get(2)?,
                    is_subagent: row.get::<_, i64>(3)? != 0,
                    project_path: row.get(4)?,
                    model_raw: row.get(5)?,
                    timestamp_ms: row.get(6)?,
                    local_date: row.get(7)?,
                    input_tokens: row.get::<_, i64>(8)?.max(0) as u64,
                    cache_read_tokens: row.get::<_, i64>(9)?.max(0) as u64,
                    cache_creation_tokens: row.get::<_, i64>(10)?.max(0) as u64,
                    output_tokens: row.get::<_, i64>(11)?.max(0) as u64,
                    total_tokens: row.get::<_, i64>(12)?.max(0) as u64,
                    credits: row.get::<_, f64>(13).unwrap_or(0.0).max(0.0),
                    has_token_usage: row.get::<_, i64>(14).unwrap_or(0) != 0,
                    is_estimated: row.get::<_, i64>(15).unwrap_or(0) != 0,
                    context_usage_ratio: row.get(16)?,
                })
            })
            .map_err(|e| format!("映射 Qoder 事件失败: {e}"))?;

        let mut out = Vec::new();
        for r in rows.flatten() {
            out.push(r);
        }
        Ok(out)
    }

    fn load_session_file_sizes(&self, conn: &Connection) -> HashMap<String, u64> {
        let mut sizes: HashMap<String, u64> = HashMap::new();
        if let Ok(mut stmt) =
            conn.prepare("SELECT session_id, SUM(file_size) FROM qoder_scanned_files GROUP BY session_id")
        {
            if let Ok(rows) = stmt.query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?.max(0) as u64))
            }) {
                for (sid, sz) in rows.flatten() {
                    sizes.insert(sid, sz);
                }
            }
        }
        sizes
    }

    /// 获取 Qoder 总览看板数据
    pub fn get_overview(
        &self,
        data_dir: &Path,
        start_date: Option<&str>,
        end_date: Option<&str>,
        granularity: &str,
        pricing: &[ModelPricing],
        aliases: &[QoderModelAlias],
    ) -> Result<QoderOverviewResponse, String> {
        let dir_detected = data_dir.is_dir();
        let conn = self.open_cache_db()?;
        let events = self.load_events_in_range(&conn, start_date, end_date)?;

        let mut totals = UsageMetrics::default();
        let mut real_tokens = 0_u64;
        let mut estimated_tokens = 0_u64;
        let mut has_estimated = false;
        let mut total_credits = 0.0_f64;
        let mut token_reported_calls = 0_u64;
        let mut any_priced = false;
        let mut root_sessions: HashSet<String> = HashSet::new();
        let mut sub_sessions: HashSet<String> = HashSet::new();
        let mut active_days_set: HashSet<String> = HashSet::new();
        let mut trend_map: BTreeMap<String, UsageMetrics> = BTreeMap::new();

        struct AggBucket {
            display: String,
            plan_mode: String,
            metrics: UsageMetrics,
            sessions: HashSet<String>,
            credits: f64,
            real_tokens: u64,
            estimated_tokens: u64,
            has_estimated: bool,
            has_token_usage: bool,
            priced: bool,
        }

        let mut proj_acc: HashMap<String, AggBucket> = HashMap::new();
        let mut model_acc: HashMap<String, AggBucket> = HashMap::new();

        for ev in &events {
            let (resolved_display, resolved_mode) =
                resolve_qoder_model_identity(&ev.model_raw, aliases);
            let (cost, matched) = estimate_qoder_cost(
                &ev.model_raw,
                ev.input_tokens,
                ev.cache_read_tokens,
                ev.output_tokens,
                pricing,
            );
            let priced_ev = matched && ev.has_token_usage && !ev.is_estimated;
            let eff_cost = if priced_ev { cost } else { 0.0 };
            if priced_ev {
                any_priced = true;
            }
            if ev.has_token_usage && !ev.is_estimated {
                token_reported_calls += 1;
                real_tokens = real_tokens.saturating_add(ev.total_tokens);
            } else {
                has_estimated = true;
                estimated_tokens = estimated_tokens.saturating_add(ev.total_tokens);
            }
            total_credits += ev.credits;

            totals.add_event(
                ev.input_tokens,
                ev.cache_read_tokens,
                ev.output_tokens,
                eff_cost,
                0,
            );
            root_sessions.insert(ev.parent_session_id.clone());
            if ev.is_subagent {
                sub_sessions.insert(ev.session_id.clone());
            }

            active_days_set.insert(ev.local_date.clone());
            let bucket_key = match granularity {
                "hour" => self.format_local_hour_key(ev.timestamp_ms),
                "month" => ev
                    .local_date
                    .get(0..7)
                    .unwrap_or(&ev.local_date)
                    .to_string(),
                "week" => crate::service::iso_week_bucket(&ev.local_date),
                _ => ev.local_date.clone(),
            };
            trend_map
                .entry(bucket_key)
                .or_default()
                .add_event(
                    ev.input_tokens,
                    ev.cache_read_tokens,
                    ev.output_tokens,
                    eff_cost,
                    0,
                );

            let p = proj_acc
                .entry(ev.project_path.clone())
                .or_insert_with(|| AggBucket {
                    display: extract_project_short_name(&ev.project_path),
                    plan_mode: String::new(),
                    metrics: UsageMetrics::default(),
                    sessions: HashSet::new(),
                    credits: 0.0,
                    real_tokens: 0,
                    estimated_tokens: 0,
                    has_estimated: false,
                    has_token_usage: false,
                    priced: false,
                });
            p.metrics.add_event(
                ev.input_tokens,
                ev.cache_read_tokens,
                ev.output_tokens,
                eff_cost,
                0,
            );
            p.sessions.insert(ev.parent_session_id.clone());
            p.credits += ev.credits;
            if ev.has_token_usage && !ev.is_estimated {
                p.real_tokens = p.real_tokens.saturating_add(ev.total_tokens);
                p.has_token_usage = true;
            } else {
                p.estimated_tokens = p.estimated_tokens.saturating_add(ev.total_tokens);
                p.has_estimated = true;
            }
            p.priced |= priced_ev;

            let m = model_acc
                .entry(ev.model_raw.clone())
                .or_insert_with(|| AggBucket {
                    display: resolved_display.clone(),
                    plan_mode: resolved_mode.clone(),
                    metrics: UsageMetrics::default(),
                    sessions: HashSet::new(),
                    credits: 0.0,
                    real_tokens: 0,
                    estimated_tokens: 0,
                    has_estimated: false,
                    has_token_usage: false,
                    priced: false,
                });
            m.metrics.add_event(
                ev.input_tokens,
                ev.cache_read_tokens,
                ev.output_tokens,
                eff_cost,
                0,
            );
            m.sessions.insert(ev.parent_session_id.clone());
            m.credits += ev.credits;
            if ev.has_token_usage && !ev.is_estimated {
                m.real_tokens = m.real_tokens.saturating_add(ev.total_tokens);
                m.has_token_usage = true;
            } else {
                m.estimated_tokens = m.estimated_tokens.saturating_add(ev.total_tokens);
                m.has_estimated = true;
            }
            m.priced |= priced_ev;
        }

        totals.finalize();
        let grand_tokens = totals.total_tokens.max(1) as f64;
        let grand_calls = totals.calls.max(1) as f64;

        let raw_buckets: BTreeMap<String, TrendPoint> = trend_map
            .into_iter()
            .map(|(bucket, mut m)| {
                m.finalize();
                (
                    bucket.clone(),
                    TrendPoint {
                        bucket,
                        calls: m.calls,
                        input_tokens: m.input_tokens,
                        cache_read_tokens: m.cache_read_tokens,
                        output_tokens: m.output_tokens,
                        total_tokens: m.total_tokens,
                        estimated_cost_usd: m.estimated_cost_usd,
                    },
                )
            })
            .collect();
        let daily_series = crate::service::finalize_trend_buckets(
            raw_buckets,
            granularity,
            crate::service::single_day_range(start_date, end_date),
        );

        let sort_items = |a: &QoderBreakdownItem, b: &QoderBreakdownItem| {
            b.metrics
                .total_tokens
                .cmp(&a.metrics.total_tokens)
                .then_with(|| b.metrics.calls.cmp(&a.metrics.calls))
        };

        let mut top_projects: Vec<QoderBreakdownItem> = proj_acc
            .into_iter()
            .map(|(path, mut acc)| {
                acc.metrics.finalize();
                let share = acc.metrics.total_tokens as f64 / grand_tokens;
                let call_share = acc.metrics.calls as f64 / grand_calls;
                QoderBreakdownItem {
                    label: acc.display,
                    subtitle: path.clone(),
                    key: path,
                    plan_mode: acc.plan_mode,
                    sessions: acc.sessions.len() as u64,
                    metrics: acc.metrics,
                    share_ratio: share,
                    call_share_ratio: call_share,
                    credits: acc.credits,
                    real_tokens: acc.real_tokens,
                    estimated_tokens: acc.estimated_tokens,
                    has_estimated: acc.has_estimated,
                    has_token_usage: acc.has_token_usage,
                    pricing_matched: acc.priced,
                }
            })
            .collect();
        top_projects.sort_by(sort_items);
        top_projects.truncate(8);

        let mut top_models: Vec<QoderBreakdownItem> = model_acc
            .into_iter()
            .map(|(raw, mut acc)| {
                acc.metrics.finalize();
                let share = acc.metrics.total_tokens as f64 / grand_tokens;
                let call_share = acc.metrics.calls as f64 / grand_calls;
                QoderBreakdownItem {
                    key: raw.clone(),
                    label: acc.display,
                    subtitle: raw,
                    plan_mode: acc.plan_mode,
                    sessions: acc.sessions.len() as u64,
                    metrics: acc.metrics,
                    share_ratio: share,
                    call_share_ratio: call_share,
                    credits: acc.credits,
                    real_tokens: acc.real_tokens,
                    estimated_tokens: acc.estimated_tokens,
                    has_estimated: acc.has_estimated,
                    has_token_usage: acc.has_token_usage,
                    pricing_matched: acc.priced,
                }
            })
            .collect();
        top_models.sort_by(sort_items);
        top_models.truncate(8);

        Ok(QoderOverviewResponse {
            dir_detected,
            totals,
            real_tokens,
            estimated_tokens,
            has_estimated,
            total_credits,
            token_reported_calls,
            total_sessions: root_sessions.len() as u64,
            subagent_sessions: sub_sessions.len() as u64,
            active_days: active_days_set.len() as u64,
            pricing_matched: any_priced,
            daily_series,
            top_projects,
            top_models,
        })
    }

    /// 获取 Qoder 按项目与按模型完整分布
    pub fn get_breakdown(
        &self,
        data_dir: &Path,
        start_date: Option<&str>,
        end_date: Option<&str>,
        pricing: &[ModelPricing],
        aliases: &[QoderModelAlias],
    ) -> Result<QoderBreakdownResponse, String> {
        let dir_detected = data_dir.is_dir();
        let conn = self.open_cache_db()?;
        let events = self.load_events_in_range(&conn, start_date, end_date)?;

        struct AggBucket {
            display: String,
            plan_mode: String,
            metrics: UsageMetrics,
            sessions: HashSet<String>,
            credits: f64,
            real_tokens: u64,
            estimated_tokens: u64,
            has_estimated: bool,
            has_token_usage: bool,
            priced: bool,
        }

        let mut totals = UsageMetrics::default();
        let mut real_tokens = 0_u64;
        let mut estimated_tokens = 0_u64;
        let mut has_estimated = false;
        let mut total_credits = 0.0_f64;
        let mut proj_acc: HashMap<String, AggBucket> = HashMap::new();
        let mut model_acc: HashMap<String, AggBucket> = HashMap::new();

        for ev in &events {
            let (resolved_display, resolved_mode) =
                resolve_qoder_model_identity(&ev.model_raw, aliases);
            let (cost, matched) = estimate_qoder_cost(
                &ev.model_raw,
                ev.input_tokens,
                ev.cache_read_tokens,
                ev.output_tokens,
                pricing,
            );
            let priced_ev = matched && ev.has_token_usage && !ev.is_estimated;
            let eff_cost = if priced_ev { cost } else { 0.0 };
            total_credits += ev.credits;
            if ev.has_token_usage && !ev.is_estimated {
                real_tokens = real_tokens.saturating_add(ev.total_tokens);
            } else {
                estimated_tokens = estimated_tokens.saturating_add(ev.total_tokens);
                has_estimated = true;
            }
            totals.add_event(
                ev.input_tokens,
                ev.cache_read_tokens,
                ev.output_tokens,
                eff_cost,
                0,
            );

            let p = proj_acc
                .entry(ev.project_path.clone())
                .or_insert_with(|| AggBucket {
                    display: extract_project_short_name(&ev.project_path),
                    plan_mode: String::new(),
                    metrics: UsageMetrics::default(),
                    sessions: HashSet::new(),
                    credits: 0.0,
                    real_tokens: 0,
                    estimated_tokens: 0,
                    has_estimated: false,
                    has_token_usage: false,
                    priced: false,
                });
            p.metrics.add_event(
                ev.input_tokens,
                ev.cache_read_tokens,
                ev.output_tokens,
                eff_cost,
                0,
            );
            p.sessions.insert(ev.parent_session_id.clone());
            p.credits += ev.credits;
            if ev.has_token_usage && !ev.is_estimated {
                p.real_tokens = p.real_tokens.saturating_add(ev.total_tokens);
                p.has_token_usage = true;
            } else {
                p.estimated_tokens = p.estimated_tokens.saturating_add(ev.total_tokens);
                p.has_estimated = true;
            }
            p.priced |= priced_ev;

            let m = model_acc
                .entry(ev.model_raw.clone())
                .or_insert_with(|| AggBucket {
                    display: resolved_display.clone(),
                    plan_mode: resolved_mode.clone(),
                    metrics: UsageMetrics::default(),
                    sessions: HashSet::new(),
                    credits: 0.0,
                    real_tokens: 0,
                    estimated_tokens: 0,
                    has_estimated: false,
                    has_token_usage: false,
                    priced: false,
                });
            m.metrics.add_event(
                ev.input_tokens,
                ev.cache_read_tokens,
                ev.output_tokens,
                eff_cost,
                0,
            );
            m.sessions.insert(ev.parent_session_id.clone());
            m.credits += ev.credits;
            if ev.has_token_usage && !ev.is_estimated {
                m.real_tokens = m.real_tokens.saturating_add(ev.total_tokens);
                m.has_token_usage = true;
            } else {
                m.estimated_tokens = m.estimated_tokens.saturating_add(ev.total_tokens);
                m.has_estimated = true;
            }
            m.priced |= priced_ev;
        }

        totals.finalize();
        let grand_tokens = totals.total_tokens.max(1) as f64;
        let grand_calls = totals.calls.max(1) as f64;

        let sort_items = |a: &QoderBreakdownItem, b: &QoderBreakdownItem| {
            b.metrics
                .total_tokens
                .cmp(&a.metrics.total_tokens)
                .then_with(|| b.metrics.calls.cmp(&a.metrics.calls))
        };

        let mut projects: Vec<QoderBreakdownItem> = proj_acc
            .into_iter()
            .map(|(path, mut acc)| {
                acc.metrics.finalize();
                let share = acc.metrics.total_tokens as f64 / grand_tokens;
                let call_share = acc.metrics.calls as f64 / grand_calls;
                QoderBreakdownItem {
                    label: acc.display,
                    subtitle: path.clone(),
                    key: path,
                    plan_mode: acc.plan_mode,
                    sessions: acc.sessions.len() as u64,
                    metrics: acc.metrics,
                    share_ratio: share,
                    call_share_ratio: call_share,
                    credits: acc.credits,
                    real_tokens: acc.real_tokens,
                    estimated_tokens: acc.estimated_tokens,
                    has_estimated: acc.has_estimated,
                    has_token_usage: acc.has_token_usage,
                    pricing_matched: acc.priced,
                }
            })
            .collect();
        projects.sort_by(sort_items);

        let mut models: Vec<QoderBreakdownItem> = model_acc
            .into_iter()
            .map(|(raw, mut acc)| {
                acc.metrics.finalize();
                let share = acc.metrics.total_tokens as f64 / grand_tokens;
                let call_share = acc.metrics.calls as f64 / grand_calls;
                QoderBreakdownItem {
                    key: raw.clone(),
                    label: acc.display,
                    subtitle: raw,
                    plan_mode: acc.plan_mode,
                    sessions: acc.sessions.len() as u64,
                    metrics: acc.metrics,
                    share_ratio: share,
                    call_share_ratio: call_share,
                    credits: acc.credits,
                    real_tokens: acc.real_tokens,
                    estimated_tokens: acc.estimated_tokens,
                    has_estimated: acc.has_estimated,
                    has_token_usage: acc.has_token_usage,
                    pricing_matched: acc.priced,
                }
            })
            .collect();
        models.sort_by(sort_items);

        Ok(QoderBreakdownResponse {
            dir_detected,
            totals,
            real_tokens,
            estimated_tokens,
            has_estimated,
            total_credits,
            projects,
            models,
        })
    }

    /// 获取 Qoder 会话明细列表（按主会话聚合，挂载 subagents 子智能体汇总，零对话文本）
    pub fn get_sessions(
        &self,
        data_dir: &Path,
        start_date: Option<&str>,
        end_date: Option<&str>,
        query: &QoderSessionQuery,
        pricing: &[ModelPricing],
        aliases: &[QoderModelAlias],
    ) -> Result<QoderSessionsResponse, String> {
        let dir_detected = data_dir.is_dir();
        let conn = self.open_cache_db()?;
        let events = self.load_events_in_range(&conn, start_date, end_date)?;
        let file_sizes = self.load_session_file_sizes(&conn);

        struct RootAcc {
            project_path: String,
            started_at_ms: i64,
            last_activity_ms: i64,
            last_local_date: String,
            metrics: UsageMetrics,
            credits: f64,
            has_token_usage: bool,
            has_estimated: bool,
            pricing_matched: bool,
            model_weight: HashMap<String, (u64, u64, String)>,
            subagents: HashMap<String, SubAcc>,
        }
        struct SubAcc {
            started_at_ms: i64,
            last_activity_ms: i64,
            metrics: UsageMetrics,
            credits: f64,
            has_token_usage: bool,
            has_estimated: bool,
            pricing_matched: bool,
            model_weight: HashMap<String, (u64, u64, String)>,
        }

        let mut roots: HashMap<String, RootAcc> = HashMap::new();
        let mut all_projects: HashSet<String> = HashSet::new();
        let mut all_models: HashSet<String> = HashSet::new();

        for ev in &events {
            let (resolved_display, resolved_mode) =
                resolve_qoder_model_identity(&ev.model_raw, aliases);
            let (cost, matched) = estimate_qoder_cost(
                &ev.model_raw,
                ev.input_tokens,
                ev.cache_read_tokens,
                ev.output_tokens,
                pricing,
            );
            let priced_ev = matched && ev.has_token_usage && !ev.is_estimated;
            let eff_cost = if priced_ev { cost } else { 0.0 };
            all_projects.insert(ev.project_path.clone());
            all_models.insert(resolved_display.clone());

            let root = roots
                .entry(ev.parent_session_id.clone())
                .or_insert_with(|| RootAcc {
                    project_path: ev.project_path.clone(),
                    started_at_ms: ev.timestamp_ms,
                    last_activity_ms: ev.timestamp_ms,
                    last_local_date: ev.local_date.clone(),
                    metrics: UsageMetrics::default(),
                    credits: 0.0,
                    has_token_usage: false,
                    has_estimated: false,
                    pricing_matched: false,
                    model_weight: HashMap::new(),
                    subagents: HashMap::new(),
                });

            if ev.timestamp_ms < root.started_at_ms {
                root.started_at_ms = ev.timestamp_ms;
            }
            if ev.timestamp_ms >= root.last_activity_ms {
                root.last_activity_ms = ev.timestamp_ms;
                root.last_local_date = ev.local_date.clone();
            }
            root.metrics.add_event(
                ev.input_tokens,
                ev.cache_read_tokens,
                ev.output_tokens,
                eff_cost,
                0,
            );
            root.credits += ev.credits;
            root.has_token_usage |= ev.has_token_usage && !ev.is_estimated;
            root.has_estimated |= ev.is_estimated;
            root.pricing_matched |= priced_ev;
            let mw = root
                .model_weight
                .entry(resolved_display.clone())
                .or_insert_with(|| (0, 0, resolved_mode.clone()));
            mw.0 += ev.total_tokens;
            mw.1 += 1;

            if ev.is_subagent {
                let sub = root
                    .subagents
                    .entry(ev.session_id.clone())
                    .or_insert_with(|| SubAcc {
                        started_at_ms: ev.timestamp_ms,
                        last_activity_ms: ev.timestamp_ms,
                        metrics: UsageMetrics::default(),
                        credits: 0.0,
                        has_token_usage: false,
                        has_estimated: false,
                        pricing_matched: false,
                        model_weight: HashMap::new(),
                    });
                if ev.timestamp_ms < sub.started_at_ms {
                    sub.started_at_ms = ev.timestamp_ms;
                }
                if ev.timestamp_ms > sub.last_activity_ms {
                    sub.last_activity_ms = ev.timestamp_ms;
                }
                sub.metrics.add_event(
                    ev.input_tokens,
                    ev.cache_read_tokens,
                    ev.output_tokens,
                    eff_cost,
                    0,
                );
                sub.credits += ev.credits;
                sub.has_token_usage |= ev.has_token_usage && !ev.is_estimated;
                sub.has_estimated |= ev.is_estimated;
                sub.pricing_matched |= priced_ev;
                let smw = sub
                    .model_weight
                    .entry(resolved_display.clone())
                    .or_insert_with(|| (0, 0, resolved_mode.clone()));
                smw.0 += ev.total_tokens;
                smw.1 += 1;
            }
        }

        let mut rows: Vec<QoderSessionRow> = roots
            .into_iter()
            .map(|(sid, mut acc)| {
                acc.metrics.finalize();
                let mut model_pairs: Vec<(String, (u64, u64, String))> =
                    acc.model_weight.into_iter().collect();
                model_pairs.sort_by(|a, b| (b.1 .0, b.1 .1).cmp(&(a.1 .0, a.1 .1)));
                let (primary_model, plan_mode) = model_pairs
                    .first()
                    .map(|(m, (_, _, mode))| (m.clone(), mode.clone()))
                    .unwrap_or_else(|| (UNKNOWN_MODEL_LABEL.to_string(), "official".to_string()));
                let models: Vec<String> = model_pairs.into_iter().map(|(m, _)| m).collect();

                let mut total_size = file_sizes.get(&sid).copied().unwrap_or(0);
                let mut subagents: Vec<QoderSubagentSummary> = acc
                    .subagents
                    .into_iter()
                    .map(|(sub_id, mut s_acc)| {
                        s_acc.metrics.finalize();
                        let sub_sz = file_sizes.get(&sub_id).copied().unwrap_or(0);
                        total_size = total_size.saturating_add(sub_sz);
                        let (sub_primary, sub_mode) = s_acc
                            .model_weight
                            .into_iter()
                            .max_by_key(|(_, w)| (w.0, w.1))
                            .map(|(m, (_, _, mode))| (m, mode))
                            .unwrap_or_else(|| {
                                (UNKNOWN_MODEL_LABEL.to_string(), "official".to_string())
                            });
                        QoderSubagentSummary {
                            short_id: short_id(&sub_id),
                            session_id: sub_id,
                            primary_model: sub_primary,
                            plan_mode: sub_mode,
                            log_size_bytes: sub_sz,
                            started_at_ms: s_acc.started_at_ms,
                            last_activity_ms: s_acc.last_activity_ms,
                            metrics: s_acc.metrics,
                            credits: s_acc.credits,
                            has_token_usage: s_acc.has_token_usage,
                            has_estimated: s_acc.has_estimated,
                            pricing_matched: s_acc.pricing_matched,
                        }
                    })
                    .collect();
                subagents.sort_by(|a, b| b.last_activity_ms.cmp(&a.last_activity_ms));

                QoderSessionRow {
                    short_id: short_id(&sid),
                    session_id: sid,
                    local_date: acc.last_local_date,
                    project_name: extract_project_short_name(&acc.project_path),
                    project_path: acc.project_path,
                    primary_model,
                    plan_mode,
                    models,
                    started_at_ms: acc.started_at_ms,
                    last_activity_ms: acc.last_activity_ms,
                    log_size_bytes: total_size,
                    metrics: acc.metrics,
                    credits: acc.credits,
                    has_token_usage: acc.has_token_usage,
                    has_estimated: acc.has_estimated,
                    pricing_matched: acc.pricing_matched,
                    subagent_count: subagents.len() as u64,
                    subagents,
                }
            })
            .collect();

        if let Some(proj_filter) = query.project.as_deref().filter(|s| !s.trim().is_empty()) {
            rows.retain(|r| r.project_path == proj_filter || r.project_name == proj_filter);
        }
        if let Some(model_filter) = query.model.as_deref().filter(|s| !s.trim().is_empty()) {
            rows.retain(|r| r.models.iter().any(|m| m == model_filter));
        }

        rows.sort_by(|a, b| b.last_activity_ms.cmp(&a.last_activity_ms));

        let total = rows.len() as u64;
        let page = query.page.unwrap_or(1).max(1);
        let page_size = query.page_size.unwrap_or(30).clamp(1, 200);
        let start_idx = ((page - 1) * page_size) as usize;
        let items = if start_idx >= rows.len() {
            Vec::new()
        } else {
            rows.into_iter()
                .skip(start_idx)
                .take(page_size as usize)
                .collect()
        };

        let mut available_projects: Vec<String> = all_projects.into_iter().collect();
        available_projects.sort();
        let mut available_models: Vec<String> = all_models.into_iter().collect();
        available_models.sort();

        Ok(QoderSessionsResponse {
            dir_detected,
            total,
            page,
            page_size,
            items,
            available_projects,
            available_models,
        })
    }

    /// 获取单个 Qoder 会话（含子智能体）的逐次调用时间线（零对话文本）
    pub fn get_session_detail(
        &self,
        session_id: &str,
        pricing: &[ModelPricing],
        aliases: &[QoderModelAlias],
    ) -> Result<QoderSessionDetailResponse, String> {
        let conn = self.open_cache_db()?;
        let mut stmt = conn
            .prepare(
                "SELECT event_key, session_id, parent_session_id, is_subagent, project_path,
                        model_raw, timestamp_ms, local_date,
                        input_tokens, cache_read_tokens, cache_creation_tokens,
                        output_tokens, total_tokens, credits, has_token_usage, is_estimated, context_usage_ratio
                 FROM qoder_usage_events
                 WHERE parent_session_id = ?1 OR session_id = ?1
                 ORDER BY timestamp_ms ASC",
            )
            .map_err(|e| format!("查询 Qoder 会话详情失败: {e}"))?;

        let rows: Vec<RawEventRow> = stmt
            .query_map(params![session_id], |row| {
                Ok(RawEventRow {
                    event_key: row.get(0)?,
                    session_id: row.get(1)?,
                    parent_session_id: row.get(2)?,
                    is_subagent: row.get::<_, i64>(3)? != 0,
                    project_path: row.get(4)?,
                    model_raw: row.get(5)?,
                    timestamp_ms: row.get(6)?,
                    local_date: row.get(7)?,
                    input_tokens: row.get::<_, i64>(8)?.max(0) as u64,
                    cache_read_tokens: row.get::<_, i64>(9)?.max(0) as u64,
                    cache_creation_tokens: row.get::<_, i64>(10)?.max(0) as u64,
                    output_tokens: row.get::<_, i64>(11)?.max(0) as u64,
                    total_tokens: row.get::<_, i64>(12)?.max(0) as u64,
                    credits: row.get::<_, f64>(13).unwrap_or(0.0).max(0.0),
                    has_token_usage: row.get::<_, i64>(14).unwrap_or(0) != 0,
                    is_estimated: row.get::<_, i64>(15).unwrap_or(0) != 0,
                    context_usage_ratio: row.get(16)?,
                })
            })
            .map_err(|e| format!("映射 Qoder 会话详情失败: {e}"))?
            .flatten()
            .collect();

        if rows.is_empty() {
            return Err(format!("未找到 Qoder 会话记录: {session_id}"));
        }

        let file_size: i64 = conn
            .query_row(
                "SELECT COALESCE(SUM(file_size), 0) FROM qoder_scanned_files
                 WHERE parent_session_id = ?1 OR session_id = ?1",
                params![session_id],
                |row| row.get(0),
            )
            .unwrap_or(0);

        let mut metrics = UsageMetrics::default();
        let mut total_credits = 0.0_f64;
        let mut any_token = false;
        let mut any_estimated = false;
        let mut any_priced = false;
        let mut model_weight: HashMap<String, (u64, u64, String)> = HashMap::new();
        let mut events = Vec::with_capacity(rows.len());

        let project_path = rows[0].project_path.clone();
        let started_at_ms = rows.first().map(|r| r.timestamp_ms).unwrap_or(0);
        let last_activity_ms = rows.last().map(|r| r.timestamp_ms).unwrap_or(0);

        for ev in rows {
            let (resolved_display, resolved_mode) =
                resolve_qoder_model_identity(&ev.model_raw, aliases);
            let (cost, matched) = estimate_qoder_cost(
                &ev.model_raw,
                ev.input_tokens,
                ev.cache_read_tokens,
                ev.output_tokens,
                pricing,
            );
            let priced_ev = matched && ev.has_token_usage && !ev.is_estimated;
            let eff_cost = if priced_ev { cost } else { 0.0 };
            any_priced |= priced_ev;
            any_token |= ev.has_token_usage && !ev.is_estimated;
            any_estimated |= ev.is_estimated;
            total_credits += ev.credits;
            metrics.add_event(
                ev.input_tokens,
                ev.cache_read_tokens,
                ev.output_tokens,
                eff_cost,
                0,
            );
            let mw = model_weight
                .entry(resolved_display.clone())
                .or_insert_with(|| (0, 0, resolved_mode.clone()));
            mw.0 += ev.total_tokens;
            mw.1 += 1;

            events.push(QoderSessionCallEvent {
                event_key: ev.event_key,
                timestamp_ms: ev.timestamp_ms,
                is_subagent: ev.is_subagent,
                subagent_short_id: if ev.is_subagent {
                    Some(short_id(&ev.session_id))
                } else {
                    None
                },
                model_display: resolved_display,
                plan_mode: resolved_mode,
                input_tokens: ev.input_tokens,
                cache_read_tokens: ev.cache_read_tokens,
                cache_creation_tokens: ev.cache_creation_tokens,
                output_tokens: ev.output_tokens,
                total_tokens: ev.total_tokens,
                credits: ev.credits,
                has_token_usage: ev.has_token_usage && !ev.is_estimated,
                is_estimated: ev.is_estimated,
                context_usage_ratio: ev.context_usage_ratio,
                estimated_cost_usd: eff_cost,
                pricing_matched: priced_ev,
            });
        }
        metrics.finalize();
        let (primary_model, plan_mode) = model_weight
            .into_iter()
            .max_by_key(|(_, w)| (w.0, w.1))
            .map(|(m, (_, _, mode))| (m, mode))
            .unwrap_or_else(|| (UNKNOWN_MODEL_LABEL.to_string(), "official".to_string()));

        Ok(QoderSessionDetailResponse {
            short_id: short_id(session_id),
            session_id: session_id.to_string(),
            project_name: extract_project_short_name(&project_path),
            project_path,
            primary_model,
            plan_mode,
            started_at_ms,
            last_activity_ms,
            log_size_bytes: file_size.max(0) as u64,
            metrics,
            credits: total_credits,
            has_token_usage: any_token,
            has_estimated: any_estimated,
            pricing_matched: any_priced,
            events,
        })
    }

    /// 导出 Qoder 用量报告（支持 json / csv，严格零对话文本）
    pub fn export_report(
        &self,
        data_dir: &Path,
        start_date: Option<&str>,
        end_date: Option<&str>,
        format: &str,
        output_path: &Path,
        pricing: &[ModelPricing],
        aliases: &[QoderModelAlias],
    ) -> Result<usize, String> {
        let overview = self.get_overview(data_dir, start_date, end_date, "day", pricing, aliases)?;
        let breakdown = self.get_breakdown(data_dir, start_date, end_date, pricing, aliases)?;
        let sessions = self.get_sessions(
            data_dir,
            start_date,
            end_date,
            &QoderSessionQuery {
                page: Some(1),
                page_size: Some(200),
                ..Default::default()
            },
            pricing,
            aliases,
        )?;

        if let Some(parent) = output_path.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("创建导出目录失败: {e}"))?;
        }

        match format.to_lowercase().as_str() {
            "json" => {
                let payload = json!({
                    "agent": "qoder",
                    "exportedAt": Utc::now().to_rfc3339(),
                    "range": { "startDate": start_date, "endDate": end_date },
                    "overview": overview,
                    "projects": breakdown.projects,
                    "models": breakdown.models,
                    "sessions": sessions.items,
                });
                let content = serde_json::to_string_pretty(&payload)
                    .map_err(|e| format!("序列化 Qoder JSON 报告失败: {e}"))?;
                fs::write(output_path, &content)
                    .map_err(|e| format!("写入 Qoder JSON 报告失败: {e}"))?;
                Ok(sessions.items.len())
            }
            "csv" => {
                let mut csv = String::from("\u{FEFF}");
                csv.push_str("日期,会话短ID,项目名称,项目路径,主模型,调用次数,新增输入,缓存读取,输出,总Token,缓存命中率,估算费用USD,子智能体数\n");
                for row in &sessions.items {
                    let cost_str = if row.pricing_matched {
                        format!("{:.4}", row.metrics.estimated_cost_usd)
                    } else {
                        String::new()
                    };
                    csv.push_str(&format!(
                        "{},{},{},{},{},{},{},{},{},{},{:.4},{},{}\n",
                        csv_escape(&row.local_date),
                        csv_escape(&row.short_id),
                        csv_escape(&row.project_name),
                        csv_escape(&row.project_path),
                        csv_escape(&row.primary_model),
                        row.metrics.calls,
                        row.metrics.input_tokens,
                        row.metrics.cache_read_tokens,
                        row.metrics.output_tokens,
                        row.metrics.total_tokens,
                        row.metrics.cache_hit_rate,
                        cost_str,
                        row.subagent_count,
                    ));
                }
                fs::write(output_path, &csv)
                    .map_err(|e| format!("写入 Qoder CSV 报告失败: {e}"))?;
                Ok(sessions.items.len())
            }
            other => Err(format!("不支持的导出格式: {other}")),
        }
    }
}

fn csv_escape(input: &str) -> String {
    if input.contains([',', '"', '\n', '\r']) {
        format!("\"{}\"", input.replace('"', "\"\""))
    } else {
        input.to_string()
    }
}
