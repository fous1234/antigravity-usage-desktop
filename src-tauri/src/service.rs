use crate::models::{
    BillingPeriodRow, BillingSummaryResponse, CurrentQuotaWindow, DailyQuotaRow, ModelPricing,
    ModelUsage, OverviewResponse, ProjectDetailResponse, ProjectUsage, QuotaCalibrationSuggestion,
    QuotaSettings, QuotaSummaryResponse, QuotaWindowItem, SessionChildRow, SessionDetailResponse,
    SessionQuotaSlice, SessionQuotaUsage, SessionRow, SessionTurnDetail, SyncSummary,
    TodayQuotaStatus, TrendPoint, UsageMetrics, WeeklyQuotaStatus,
};
use crate::settings::estimate_cost_usd;
use chrono::{DateTime, Datelike, FixedOffset, Local, NaiveDate, TimeZone, Utc};
use rusqlite::{params, Connection, OpenFlags};
use serde_json::Value;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs::{self, File};
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::time::{Instant, UNIX_EPOCH};
use url::Url;

const UNASSIGNED_PROJECT_NAME: &str = "未归类工作区";
/// 单个活动触发式额度窗口时长（5 小时，单位毫秒）
const WINDOW_5H_MS: i64 = 5 * 60 * 60 * 1000;

/// 核心数据同步与查询服务（也是最高层集成测试接缝）
pub struct UsageService {
    cache_db_path: PathBuf,
    /// 可选固定时区偏移（生产环境为 None，自动使用操作系统本地时区；测试时可注入固定时区）
    tz_offset_secs: Option<i32>,
}

/// 从 `conversation_summaries.db` 读取的原始会话元数据
#[derive(Debug, Clone)]
struct RawSessionMeta {
    conversation_id: String,
    title: String,
    preview: String,
    workspace_uris: String,
    parent_conversation_id: String,
    nesting_depth: i64,
    agent_name: String,
    last_modified_ms: i64,
    is_side_question: bool,
}

/// 从 `transcript.jsonl` 解析出的单条模型响应记录
struct ParsedEvent {
    seq: i64,
    created_at_ms: i64,
    local_date: String,
    local_month: String,
    model: String,
    input_tokens: u64,
    cache_read_tokens: u64,
    output_tokens: u64,
    tool_calls_count: u64,
    status: String,
}

impl UsageService {
    pub fn new(cache_db_path: PathBuf) -> Self {
        Self {
            cache_db_path,
            tz_offset_secs: None,
        }
    }

    /// 供测试或指定时区场景使用的构造方法
    pub fn with_timezone_offset(cache_db_path: PathBuf, offset_secs: i32) -> Self {
        Self {
            cache_db_path,
            tz_offset_secs: Some(offset_secs),
        }
    }

    /// 打开并初始化应用自有 SQLite 缓存库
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

            CREATE TABLE IF NOT EXISTS scanned_files (
                conversation_id TEXT PRIMARY KEY,
                file_size INTEGER NOT NULL,
                mtime_secs INTEGER NOT NULL,
                scanned_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS usage_events (
                conversation_id TEXT NOT NULL,
                seq INTEGER NOT NULL,
                created_at_ms INTEGER NOT NULL,
                local_date TEXT NOT NULL,
                local_month TEXT NOT NULL,
                model TEXT NOT NULL,
                input_tokens INTEGER NOT NULL,
                cache_read_tokens INTEGER NOT NULL,
                output_tokens INTEGER NOT NULL,
                tool_calls_count INTEGER NOT NULL,
                status TEXT NOT NULL,
                PRIMARY KEY (conversation_id, seq)
            );

            CREATE INDEX IF NOT EXISTS idx_usage_events_date ON usage_events(local_date);
            CREATE INDEX IF NOT EXISTS idx_usage_events_created_at ON usage_events(created_at_ms);
            CREATE INDEX IF NOT EXISTS idx_usage_events_model ON usage_events(model);
            CREATE INDEX IF NOT EXISTS idx_usage_events_conv ON usage_events(conversation_id);

            CREATE TABLE IF NOT EXISTS session_meta (
                conversation_id TEXT PRIMARY KEY,
                root_conversation_id TEXT NOT NULL,
                parent_conversation_id TEXT NOT NULL,
                title TEXT NOT NULL,
                project_path TEXT NOT NULL,
                project_name TEXT NOT NULL,
                agent_name TEXT NOT NULL,
                nesting_depth INTEGER NOT NULL,
                is_side_question INTEGER NOT NULL,
                last_modified_ms INTEGER NOT NULL
            );
            ",
        )
        .map_err(|e| format!("初始化缓存表结构失败: {e}"))?;
        Ok(conn)
    }

    /// 将 UTC 时间戳按本机时区（或测试指定时区）格式化为 (local_date, local_month)
    fn to_local_date_month(&self, dt_utc: DateTime<Utc>) -> (String, String) {
        if let Some(offset_secs) = self.tz_offset_secs {
            let offset = FixedOffset::east_opt(offset_secs)
                .unwrap_or_else(|| FixedOffset::east_opt(0).unwrap());
            let local_dt = offset.from_utc_datetime(&dt_utc.naive_utc());
            (
                local_dt.format("%Y-%m-%d").to_string(),
                local_dt.format("%Y-%m").to_string(),
            )
        } else {
            let local_dt = dt_utc.with_timezone(&Local);
            (
                local_dt.format("%Y-%m-%d").to_string(),
                local_dt.format("%Y-%m").to_string(),
            )
        }
    }

    /// 将毫秒时间戳转换为本地时区（或测试注入时区）的 NaiveDate
    fn to_local_date(&self, ms: i64) -> Option<NaiveDate> {
        let dt_utc = DateTime::from_timestamp_millis(ms)?;
        if let Some(offset_secs) = self.tz_offset_secs {
            let offset = FixedOffset::east_opt(offset_secs)
                .unwrap_or_else(|| FixedOffset::east_opt(0).unwrap());
            Some(offset.from_utc_datetime(&dt_utc.naive_utc()).date_naive())
        } else {
            Some(dt_utc.with_timezone(&Local).date_naive())
        }
    }

    /// 将毫秒时间戳格式化为本地可读时间字符串
    fn format_local_datetime(&self, ms: i64) -> String {
        let Some(dt_utc) = DateTime::from_timestamp_millis(ms) else {
            return String::new();
        };
        if let Some(offset_secs) = self.tz_offset_secs {
            let offset = FixedOffset::east_opt(offset_secs)
                .unwrap_or_else(|| FixedOffset::east_opt(0).unwrap());
            offset
                .from_utc_datetime(&dt_utc.naive_utc())
                .format("%Y-%m-%d %H:%M")
                .to_string()
        } else {
            dt_utc
                .with_timezone(&Local)
                .format("%Y-%m-%d %H:%M")
                .to_string()
        }
    }

    /// 将毫秒时间戳格式化为本地小时排序键（YYYY-MM-DD HH:00）
    fn format_local_hour_key(&self, ms: i64) -> String {
        let Some(dt_utc) = DateTime::from_timestamp_millis(ms) else {
            return "1970-01-01 00:00".to_string();
        };
        if let Some(offset_secs) = self.tz_offset_secs {
            let offset = FixedOffset::east_opt(offset_secs)
                .unwrap_or_else(|| FixedOffset::east_opt(0).unwrap());
            offset
                .from_utc_datetime(&dt_utc.naive_utc())
                .format("%Y-%m-%d %H:00")
                .to_string()
        } else {
            dt_utc
                .with_timezone(&Local)
                .format("%Y-%m-%d %H:00")
                .to_string()
        }
    }

    /// 扫描本地 Antigravity 目录并增量同步到缓存库
    pub fn sync(&self, data_dir: &Path, force_rebuild: bool) -> Result<SyncSummary, String> {
        let started = Instant::now();
        let mut conn = self.open_cache_db()?;

        if force_rebuild {
            conn.execute_batch(
                "DELETE FROM scanned_files; DELETE FROM usage_events; DELETE FROM session_meta;",
            )
            .map_err(|e| format!("清空缓存失败: {e}"))?;
        }

        // 读取已有文件扫描记录
        let mut existing_files: HashMap<String, (u64, i64)> = HashMap::new();
        {
            let mut stmt = conn
                .prepare("SELECT conversation_id, file_size, mtime_secs FROM scanned_files")
                .map_err(|e| format!("读取已扫描索引失败: {e}"))?;
            let rows = stmt
                .query_map([], |r| {
                    Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)? as u64, r.get::<_, i64>(2)?))
                })
                .map_err(|e| format!("遍历已扫描索引失败: {e}"))?;
            for row in rows.flatten() {
                existing_files.insert(row.0, (row.1, row.2));
            }
        }

        // 发现磁盘上所有 brain/<conversation_id>/.system_generated/logs/transcript.jsonl
        let brain_dir = data_dir.join("brain");
        let mut disk_files: Vec<(String, PathBuf, u64, i64)> = Vec::new();
        let mut disk_ids: HashSet<String> = HashSet::new();

        if brain_dir.is_dir() {
            if let Ok(entries) = fs::read_dir(&brain_dir) {
                for entry in entries.flatten() {
                    let path = entry.path();
                    if !path.is_dir() {
                        continue;
                    }
                    let Some(conv_id) = entry.file_name().to_str().map(|s| s.to_string()) else {
                        continue;
                    };
                    let transcript_path = path
                        .join(".system_generated")
                        .join("logs")
                        .join("transcript.jsonl");
                    if let Ok(meta) = fs::metadata(&transcript_path) {
                        if meta.is_file() {
                            let file_size = meta.len();
                            let mtime_secs = meta
                                .modified()
                                .ok()
                                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                                .map(|d| d.as_secs() as i64)
                                .unwrap_or(0);
                            disk_ids.insert(conv_id.clone());
                            disk_files.push((conv_id, transcript_path, file_size, mtime_secs));
                        }
                    }
                }
            }
        }

        let mut parsed_files = 0usize;
        let mut skipped_files = 0usize;
        let mut skipped_bad_lines = 0usize;

        let now_secs = Utc::now().timestamp();
        let tx = conn
            .transaction()
            .map_err(|e| format!("开启缓存写入事务失败: {e}"))?;

        // 清理已从磁盘删除的会话缓存
        let mut removed_files = 0usize;
        for old_id in existing_files.keys() {
            if !disk_ids.contains(old_id) {
                let _ = tx.execute(
                    "DELETE FROM usage_events WHERE conversation_id = ?1",
                    params![old_id],
                );
                let _ = tx.execute(
                    "DELETE FROM scanned_files WHERE conversation_id = ?1",
                    params![old_id],
                );
                removed_files += 1;
            }
        }

        // 增量解析新增或变更的 transcript.jsonl
        {
            let mut del_events = tx
                .prepare("DELETE FROM usage_events WHERE conversation_id = ?1")
                .map_err(|e| format!("准备删除旧事件语句失败: {e}"))?;
            let mut ins_event = tx
                .prepare(
                    "INSERT INTO usage_events (
                        conversation_id, seq, created_at_ms, local_date, local_month,
                        model, input_tokens, cache_read_tokens, output_tokens,
                        tool_calls_count, status
                    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
                )
                .map_err(|e| format!("准备写入事件语句失败: {e}"))?;
            let mut upsert_file = tx
                .prepare(
                    "INSERT INTO scanned_files (conversation_id, file_size, mtime_secs, scanned_at)
                     VALUES (?1, ?2, ?3, ?4)
                     ON CONFLICT(conversation_id) DO UPDATE SET
                        file_size = excluded.file_size,
                        mtime_secs = excluded.mtime_secs,
                        scanned_at = excluded.scanned_at",
                )
                .map_err(|e| format!("准备更新文件索引语句失败: {e}"))?;

            for (conv_id, file_path, file_size, mtime_secs) in &disk_files {
                if !force_rebuild {
                    if let Some(&(old_size, old_mtime)) = existing_files.get(conv_id) {
                        if old_size == *file_size && old_mtime == *mtime_secs {
                            skipped_files += 1;
                            continue;
                        }
                    }
                }

                let (events, bad_lines) = self.parse_transcript_file(file_path);
                skipped_bad_lines += bad_lines;

                let _ = del_events.execute(params![conv_id]);
                for ev in events {
                    let _ = ins_event.execute(params![
                        conv_id,
                        ev.seq,
                        ev.created_at_ms,
                        ev.local_date,
                        ev.local_month,
                        ev.model,
                        ev.input_tokens as i64,
                        ev.cache_read_tokens as i64,
                        ev.output_tokens as i64,
                        ev.tool_calls_count as i64,
                        ev.status,
                    ]);
                }
                let _ = upsert_file.execute(params![conv_id, *file_size as i64, mtime_secs, now_secs]);
                parsed_files += 1;
            }
        }

        // 只读刷新会话元数据（从 conversation_summaries.db）
        let (metadata_available, meta_rows) = load_antigravity_metadata(data_dir);
        if metadata_available {
            let _ = tx.execute("DELETE FROM session_meta", []);
            let mut ins_meta = tx
                .prepare(
                    "INSERT OR REPLACE INTO session_meta (
                        conversation_id, root_conversation_id, parent_conversation_id,
                        title, project_path, project_name, agent_name,
                        nesting_depth, is_side_question, last_modified_ms
                    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                )
                .map_err(|e| format!("准备写入元数据语句失败: {e}"))?;

            for row in meta_rows {
                let _ = ins_meta.execute(params![
                    row.0, row.1, row.2, row.3, row.4, row.5, row.6, row.7, row.8, row.9
                ]);
            }
        }

        tx.commit().map_err(|e| format!("提交缓存事务失败: {e}"))?;

        Ok(SyncSummary {
            total_files: disk_files.len(),
            parsed_files,
            skipped_files,
            removed_files,
            skipped_bad_lines,
            metadata_available,
            elapsed_ms: started.elapsed().as_millis() as u64,
            data_dir: data_dir.to_string_lossy().to_string(),
        })
    }

    /// 流式解析单个 transcript.jsonl，跳过坏行与非 PLANNER_RESPONSE 记录
    fn parse_transcript_file(&self, path: &Path) -> (Vec<ParsedEvent>, usize) {
        let Ok(file) = File::open(path) else {
            return (Vec::new(), 0);
        };
        let reader = BufReader::new(file);
        let mut events = Vec::new();
        let mut bad_lines = 0usize;

        for (idx, line_res) in reader.lines().enumerate() {
            let Ok(line) = line_res else {
                bad_lines += 1;
                continue;
            };
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            let Ok(val) = serde_json::from_str::<Value>(trimmed) else {
                bad_lines += 1;
                continue;
            };
            if val.get("type").and_then(|v| v.as_str()) != Some("PLANNER_RESPONSE") {
                continue;
            }

            let input_tokens = val.get("input_tokens").and_then(|v| v.as_u64());
            let output_tokens = val.get("output_tokens").and_then(|v| v.as_u64());
            let cache_read_tokens = val
                .get("cache_read_tokens")
                .and_then(|v| v.as_u64())
                .unwrap_or(0);

            // 若 input_tokens 与 output_tokens 均缺失，视为无效用量行跳过
            let (Some(input_tokens), Some(output_tokens)) = (input_tokens, output_tokens) else {
                bad_lines += 1;
                continue;
            };

            let Some(created_raw) = val.get("created_at").and_then(|v| v.as_str()) else {
                bad_lines += 1;
                continue;
            };
            let Ok(dt_fixed) = DateTime::parse_from_rfc3339(created_raw) else {
                bad_lines += 1;
                continue;
            };
            let dt_utc = dt_fixed.with_timezone(&Utc);
            let (local_date, local_month) = self.to_local_date_month(dt_utc);

            let model = val
                .get("model")
                .and_then(|v| v.as_str())
                .unwrap_or("unknown")
                .to_string();
            let status = val
                .get("status")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let tool_calls_count = val
                .get("tool_calls")
                .and_then(|v| v.as_array())
                .map(|a| a.len() as u64)
                .unwrap_or(0);

            events.push(ParsedEvent {
                seq: idx as i64,
                created_at_ms: dt_utc.timestamp_millis(),
                local_date,
                local_month,
                model,
                input_tokens,
                cache_read_tokens,
                output_tokens,
                tool_calls_count,
                status,
            });
        }

        (events, bad_lines)
    }

    /// 查询总览看板指标与趋势序列
    pub fn get_overview(
        &self,
        start_date: Option<&str>,
        end_date: Option<&str>,
        granularity: &str,
        pricing: &[ModelPricing],
    ) -> Result<OverviewResponse, String> {
        let conn = self.open_cache_db()?;
        let mut stmt = conn
            .prepare(
                "SELECT e.conversation_id, COALESCE(m.root_conversation_id, e.conversation_id),
                        e.local_date, e.local_month, e.model,
                        e.input_tokens, e.cache_read_tokens, e.output_tokens, e.tool_calls_count,
                        e.created_at_ms
                 FROM usage_events e
                 LEFT JOIN session_meta m ON e.conversation_id = m.conversation_id
                 WHERE (?1 IS NULL OR e.local_date >= ?1)
                   AND (?2 IS NULL OR e.local_date <= ?2)",
            )
            .map_err(|e| format!("查询总览数据失败: {e}"))?;

        let rows = stmt
            .query_map(params![start_date, end_date], |r| {
                Ok((
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, i64>(5)? as u64,
                    r.get::<_, i64>(6)? as u64,
                    r.get::<_, i64>(7)? as u64,
                    r.get::<_, i64>(8)? as u64,
                    r.get::<_, i64>(9)?,
                ))
            })
            .map_err(|e| format!("读取总览结果失败: {e}"))?;

        let mut summary = UsageMetrics::default();
        let mut root_sessions: HashSet<String> = HashSet::new();
        let mut active_days: HashSet<String> = HashSet::new();
        let mut buckets: BTreeMap<String, TrendPoint> = BTreeMap::new();

        for row in rows.flatten() {
            let (root_id, local_date, local_month, model, inp, cache, out, tools, created_at_ms) =
                row;
            let (cost, _) = estimate_cost_usd(&model, inp, cache, out, pricing);

            summary.calls += 1;
            summary.input_tokens += inp;
            summary.cache_read_tokens += cache;
            summary.output_tokens += out;
            summary.estimated_cost_usd += cost;
            summary.tool_calls += tools;

            root_sessions.insert(root_id);
            active_days.insert(local_date.clone());

            let bucket_key = match granularity {
                "hour" => self.format_local_hour_key(created_at_ms),
                "month" => local_month,
                "week" => iso_week_bucket(&local_date),
                _ => local_date,
            };

            let entry = buckets.entry(bucket_key.clone()).or_insert_with(|| TrendPoint {
                bucket: bucket_key,
                input_tokens: 0,
                cache_read_tokens: 0,
                output_tokens: 0,
                total_tokens: 0,
                calls: 0,
                estimated_cost_usd: 0.0,
            });
            entry.calls += 1;
            entry.input_tokens += inp;
            entry.cache_read_tokens += cache;
            entry.output_tokens += out;
            entry.total_tokens += inp + cache + out;
            entry.estimated_cost_usd += cost;
        }

        summary.finalize();
        let trend = finalize_trend_buckets(
            buckets,
            granularity,
            single_day_range(start_date, end_date),
        );

        Ok(OverviewResponse {
            summary,
            session_count: root_sessions.len() as u64,
            active_days: active_days.len() as u64,
            trend,
        })
    }

    /// 按日或按月聚合独立账单明细（含周期均值、峰值标记与相邻周期环比变化率）
    pub fn get_billing_breakdown(
        &self,
        start_date: Option<&str>,
        end_date: Option<&str>,
        period: &str,
        pricing: &[ModelPricing],
    ) -> Result<BillingSummaryResponse, String> {
        self.get_billing_breakdown_with_quota(
            start_date,
            end_date,
            period,
            &QuotaSettings::default(),
            pricing,
        )
    }

    /// 独立账单明细（带 5h / 自然周参考额度占比）
    pub fn get_billing_breakdown_with_quota(
        &self,
        start_date: Option<&str>,
        end_date: Option<&str>,
        period: &str,
        quota: &QuotaSettings,
        pricing: &[ModelPricing],
    ) -> Result<BillingSummaryResponse, String> {
        let normalized_period = if period == "month" { "month" } else { "day" };
        let conn = self.open_cache_db()?;
        let (quota_metric, effective_5h_limit, effective_weekly_limit) =
            self.resolve_effective_quota_limits(&conn, quota, pricing)?;
        let mut stmt = conn
            .prepare(
                "SELECT COALESCE(m.root_conversation_id, e.conversation_id),
                        e.local_date, e.local_month, e.model,
                        e.input_tokens, e.cache_read_tokens, e.output_tokens, e.tool_calls_count
                 FROM usage_events e
                 LEFT JOIN session_meta m ON e.conversation_id = m.conversation_id
                 WHERE (?1 IS NULL OR e.local_date >= ?1)
                   AND (?2 IS NULL OR e.local_date <= ?2)",
            )
            .map_err(|e| format!("查询账单明细失败: {e}"))?;

        let rows = stmt
            .query_map(params![start_date, end_date], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, i64>(4)? as u64,
                    r.get::<_, i64>(5)? as u64,
                    r.get::<_, i64>(6)? as u64,
                    r.get::<_, i64>(7)? as u64,
                ))
            })
            .map_err(|e| format!("读取账单结果失败: {e}"))?;

        let mut summary = UsageMetrics::default();
        let mut buckets: BTreeMap<String, (HashSet<String>, UsageMetrics)> = BTreeMap::new();

        for row in rows.flatten() {
            let (root_id, local_date, local_month, model, inp, cache, out, tools) = row;
            let (cost, _) = estimate_cost_usd(&model, inp, cache, out, pricing);

            summary.calls += 1;
            summary.input_tokens += inp;
            summary.cache_read_tokens += cache;
            summary.output_tokens += out;
            summary.estimated_cost_usd += cost;
            summary.tool_calls += tools;

            let bucket_key = if normalized_period == "month" {
                local_month
            } else {
                local_date
            };
            let entry = buckets
                .entry(bucket_key)
                .or_insert_with(|| (HashSet::new(), UsageMetrics::default()));
            entry.0.insert(root_id);
            entry.1.calls += 1;
            entry.1.input_tokens += inp;
            entry.1.cache_read_tokens += cache;
            entry.1.output_tokens += out;
            entry.1.estimated_cost_usd += cost;
            entry.1.tool_calls += tools;
        }

        summary.finalize();

        let mut ascending: Vec<BillingPeriodRow> = Vec::with_capacity(buckets.len());
        let mut prev_tokens: Option<u64> = None;
        let mut prev_cost: Option<f64> = None;
        let mut peak_idx: Option<usize> = None;
        let mut peak_tokens: u64 = 0;
        let mut peak_cost_usd: f64 = 0.0;

        for (bucket, (sessions, mut metrics)) in buckets {
            metrics.finalize();
            let token_delta_ratio = prev_tokens.and_then(|prev| {
                if prev > 0 {
                    Some((metrics.total_tokens as f64 - prev as f64) / prev as f64)
                } else {
                    None
                }
            });
            let cost_delta_ratio = prev_cost.and_then(|prev| {
                if prev > 0.0 {
                    Some((metrics.estimated_cost_usd - prev) / prev)
                } else {
                    None
                }
            });

            if peak_idx.is_none() || metrics.total_tokens >= peak_tokens {
                peak_idx = Some(ascending.len());
                peak_tokens = metrics.total_tokens;
                peak_cost_usd = metrics.estimated_cost_usd;
            }

            prev_tokens = Some(metrics.total_tokens);
            prev_cost = Some(metrics.estimated_cost_usd);

            let used_val = if quota_metric == "tokens" {
                metrics.total_tokens as f64
            } else {
                metrics.estimated_cost_usd
            };
            let five_hour_ratio = if effective_5h_limit > 0.0 {
                Some(used_val / effective_5h_limit)
            } else {
                None
            };
            let weekly_ratio = if effective_weekly_limit > 0.0 {
                Some(used_val / effective_weekly_limit)
            } else {
                None
            };

            ascending.push(BillingPeriodRow {
                bucket,
                session_count: sessions.len() as u64,
                metrics,
                token_delta_ratio,
                cost_delta_ratio,
                is_peak: false,
                five_hour_ratio,
                weekly_ratio,
            });
        }

        let peak_bucket = peak_idx.map(|idx| {
            ascending[idx].is_peak = true;
            ascending[idx].bucket.clone()
        });

        let active_periods = ascending.len() as u64;
        let avg_tokens_per_period = if active_periods > 0 {
            summary.total_tokens / active_periods
        } else {
            0
        };
        let avg_cost_per_period = if active_periods > 0 {
            summary.estimated_cost_usd / active_periods as f64
        } else {
            0.0
        };

        // 账单明细表默认按最新周期倒序展示
        ascending.reverse();

        Ok(BillingSummaryResponse {
            period: normalized_period.to_string(),
            summary,
            active_periods,
            avg_tokens_per_period,
            avg_cost_per_period,
            peak_bucket,
            peak_tokens,
            peak_cost_usd,
            rows: ascending,
        })
    }

    /// 按工作区/项目聚合统计
    pub fn get_project_breakdown(
        &self,
        start_date: Option<&str>,
        end_date: Option<&str>,
        pricing: &[ModelPricing],
    ) -> Result<Vec<ProjectUsage>, String> {
        let conn = self.open_cache_db()?;
        let mut stmt = conn
            .prepare(
                "SELECT COALESCE(m.root_conversation_id, e.conversation_id),
                        COALESCE(NULLIF(m.project_path, ''), ''),
                        COALESCE(NULLIF(m.project_name, ''), ?3),
                        e.model, e.input_tokens, e.cache_read_tokens, e.output_tokens, e.tool_calls_count
                 FROM usage_events e
                 LEFT JOIN session_meta m ON e.conversation_id = m.conversation_id
                 WHERE (?1 IS NULL OR e.local_date >= ?1)
                   AND (?2 IS NULL OR e.local_date <= ?2)",
            )
            .map_err(|e| format!("查询项目维度数据失败: {e}"))?;

        let rows = stmt
            .query_map(params![start_date, end_date, UNASSIGNED_PROJECT_NAME], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, i64>(4)? as u64,
                    r.get::<_, i64>(5)? as u64,
                    r.get::<_, i64>(6)? as u64,
                    r.get::<_, i64>(7)? as u64,
                ))
            })
            .map_err(|e| format!("读取项目结果失败: {e}"))?;

        let mut map: HashMap<(String, String), (HashSet<String>, UsageMetrics)> = HashMap::new();
        for row in rows.flatten() {
            let (root_id, proj_path, proj_name, model, inp, cache, out, tools) = row;
            let (cost, _) = estimate_cost_usd(&model, inp, cache, out, pricing);
            let entry = map
                .entry((proj_path, proj_name))
                .or_insert_with(|| (HashSet::new(), UsageMetrics::default()));
            entry.0.insert(root_id);
            entry.1.calls += 1;
            entry.1.input_tokens += inp;
            entry.1.cache_read_tokens += cache;
            entry.1.output_tokens += out;
            entry.1.estimated_cost_usd += cost;
            entry.1.tool_calls += tools;
        }

        let mut list: Vec<ProjectUsage> = map
            .into_iter()
            .map(|((project_path, project_name), (sessions, mut metrics))| {
                metrics.finalize();
                ProjectUsage {
                    project_name,
                    project_path,
                    session_count: sessions.len() as u64,
                    metrics,
                }
            })
            .collect();
        list.sort_by(|a, b| b.metrics.total_tokens.cmp(&a.metrics.total_tokens));
        Ok(list)
    }

    /// 解析当前生效的 5h 与自然周参考上限（手动配置优先；未配置时自动取历史峰值）
    fn resolve_effective_quota_limits(
        &self,
        conn: &Connection,
        quota: &QuotaSettings,
        pricing: &[ModelPricing],
    ) -> Result<(&'static str, f64, f64), String> {
        let metric = if quota.metric == "tokens" {
            "tokens"
        } else {
            "cost"
        };
        let manual_5h = if quota.window_5h_limit.is_finite() && quota.window_5h_limit > 0.0 {
            quota.window_5h_limit
        } else {
            0.0
        };
        let manual_weekly = if quota.weekly_limit.is_finite() && quota.weekly_limit > 0.0 {
            quota.weekly_limit
        } else {
            0.0
        };
        if manual_5h > 0.0 && manual_weekly > 0.0 {
            return Ok((metric, manual_5h, manual_weekly));
        }

        let mut stmt = conn
            .prepare(
                "SELECT created_at_ms, local_date, model,
                        input_tokens, cache_read_tokens, output_tokens
                 FROM usage_events
                 WHERE created_at_ms > 0
                 ORDER BY created_at_ms ASC",
            )
            .map_err(|e| format!("查询自动额度基准失败: {e}"))?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, i64>(3)? as u64,
                    r.get::<_, i64>(4)? as u64,
                    r.get::<_, i64>(5)? as u64,
                ))
            })
            .map_err(|e| format!("读取自动额度基准失败: {e}"))?;

        let mut cur_end_ms: i64 = 0;
        let mut cur_val: f64 = 0.0;
        let mut peak_5h: f64 = 0.0;
        let mut weekly_vals: HashMap<String, f64> = HashMap::new();

        for row in rows.flatten() {
            let (ts_ms, local_date, model, inp, cache, out) = row;
            let total_tokens = inp + cache + out;
            let val = if metric == "tokens" {
                total_tokens as f64
            } else {
                estimate_cost_usd(&model, inp, cache, out, pricing).0
            };

            if cur_end_ms == 0 || ts_ms >= cur_end_ms {
                if cur_val > peak_5h {
                    peak_5h = cur_val;
                }
                cur_end_ms = ts_ms + WINDOW_5H_MS;
                cur_val = val;
            } else {
                cur_val += val;
            }

            if let Ok(d) = NaiveDate::parse_from_str(&local_date, "%Y-%m-%d") {
                let iso = d.iso_week();
                let wk_key = format!("{}-W{:02}", iso.year(), iso.week());
                *weekly_vals.entry(wk_key).or_insert(0.0) += val;
            }
        }
        if cur_val > peak_5h {
            peak_5h = cur_val;
        }
        let peak_weekly = weekly_vals
            .into_values()
            .fold(0.0_f64, |acc, v| if v > acc { v } else { acc });

        let eff_5h = if manual_5h > 0.0 { manual_5h } else { peak_5h };
        let eff_weekly = if manual_weekly > 0.0 {
            manual_weekly
        } else {
            peak_weekly
        };
        Ok((metric, eff_5h, eff_weekly))
    }

    /// 查询 5 小时窗口与自然周参考额度汇总（使用当前本机时间戳）
    pub fn get_quota_summary(
        &self,
        start_date: Option<&str>,
        end_date: Option<&str>,
        quota: &QuotaSettings,
        pricing: &[ModelPricing],
    ) -> Result<QuotaSummaryResponse, String> {
        self.get_quota_summary_at(
            start_date,
            end_date,
            quota,
            pricing,
            Utc::now().timestamp_millis(),
        )
    }

    /// 基于指定参考时间戳聚合 5 小时活动触发式窗口与自然周参考额度（最高层确定性测试接缝）
    pub fn get_quota_summary_at(
        &self,
        start_date: Option<&str>,
        end_date: Option<&str>,
        quota: &QuotaSettings,
        pricing: &[ModelPricing],
        now_ms: i64,
    ) -> Result<QuotaSummaryResponse, String> {
        let conn = self.open_cache_db()?;
        let metric = if quota.metric == "tokens" {
            "tokens"
        } else {
            "cost"
        };
        let window_5h_limit = if quota.window_5h_limit.is_finite() && quota.window_5h_limit > 0.0 {
            quota.window_5h_limit
        } else {
            0.0
        };
        let weekly_limit = if quota.weekly_limit.is_finite() && quota.weekly_limit > 0.0 {
            quota.weekly_limit
        } else {
            0.0
        };
        let window_5h_configured = window_5h_limit > 0.0;
        let weekly_configured = weekly_limit > 0.0;

        let pick_value = |tokens: u64, cost: f64| -> f64 {
            if metric == "tokens" {
                tokens as f64
            } else {
                cost
            }
        };
        let calc_ratio = |used: f64, limit: f64| -> Option<f64> {
            if limit > 0.0 {
                Some(used / limit)
            } else {
                None
            }
        };

        let today_naive = self
            .to_local_date(now_ms)
            .unwrap_or_else(|| Local::now().date_naive());
        let today_str = today_naive.format("%Y-%m-%d").to_string();
        let week_monday = today_naive
            - chrono::Duration::days(today_naive.weekday().num_days_from_monday() as i64);
        let week_sunday = week_monday + chrono::Duration::days(6);
        let current_week_key = format!(
            "{}-W{:02}",
            today_naive.iso_week().year(),
            today_naive.iso_week().week()
        );

        let mut stmt = conn
            .prepare(
                "SELECT created_at_ms, local_date, model,
                        input_tokens, cache_read_tokens, output_tokens
                 FROM usage_events
                 WHERE created_at_ms > 0
                 ORDER BY created_at_ms ASC",
            )
            .map_err(|e| format!("查询额度事件失败: {e}"))?;

        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, i64>(3)? as u64,
                    r.get::<_, i64>(4)? as u64,
                    r.get::<_, i64>(5)? as u64,
                ))
            })
            .map_err(|e| format!("读取额度事件失败: {e}"))?;

        struct WindowAcc {
            start_ms: i64,
            end_ms: i64,
            calls: u64,
            total_tokens: u64,
            estimated_cost_usd: f64,
            touched_dates: HashSet<String>,
            matches_filter: bool,
        }

        #[derive(Default)]
        struct DayAcc {
            calls: u64,
            total_tokens: u64,
            estimated_cost_usd: f64,
            window_count: u64,
        }

        #[derive(Default)]
        struct WeekAcc {
            calls: u64,
            total_tokens: u64,
            estimated_cost_usd: f64,
        }

        let mut windows: Vec<WindowAcc> = Vec::new();
        let mut daily_map: BTreeMap<String, DayAcc> = BTreeMap::new();
        let mut weekly_map: BTreeMap<String, WeekAcc> = BTreeMap::new();

        for row in rows.flatten() {
            let (ts_ms, local_date, model, inp, cache, out) = row;
            let total_tokens = inp + cache + out;
            let (cost, _) = estimate_cost_usd(&model, inp, cache, out, pricing);

            let in_filter = start_date.map_or(true, |s| local_date.as_str() >= s)
                && end_date.map_or(true, |e| local_date.as_str() <= e);

            // 1. 活动触发式 5 小时窗口切分
            let need_new_window = match windows.last() {
                None => true,
                Some(last) => ts_ms >= last.end_ms,
            };
            if need_new_window {
                windows.push(WindowAcc {
                    start_ms: ts_ms,
                    end_ms: ts_ms + WINDOW_5H_MS,
                    calls: 0,
                    total_tokens: 0,
                    estimated_cost_usd: 0.0,
                    touched_dates: HashSet::new(),
                    matches_filter: false,
                });
            }
            if let Some(cur) = windows.last_mut() {
                cur.calls += 1;
                cur.total_tokens += total_tokens;
                cur.estimated_cost_usd += cost;
                cur.touched_dates.insert(local_date.clone());
                if in_filter {
                    cur.matches_filter = true;
                }
            }

            // 2. 按事件实际发生自然日聚合（保证跨午夜拆分与当日总用量严格对齐）
            let day_acc = daily_map.entry(local_date.clone()).or_default();
            day_acc.calls += 1;
            day_acc.total_tokens += total_tokens;
            day_acc.estimated_cost_usd += cost;

            // 3. 按本机时区自然周聚合
            if let Ok(d) = NaiveDate::parse_from_str(&local_date, "%Y-%m-%d") {
                let iso = d.iso_week();
                let wk_key = format!("{}-W{:02}", iso.year(), iso.week());
                let wk_acc = weekly_map.entry(wk_key).or_default();
                wk_acc.calls += 1;
                wk_acc.total_tokens += total_tokens;
                wk_acc.estimated_cost_usd += cost;
            }
        }

        // 回填每个自然日涉及的 5 小时窗口数，并提取历史单次 5 小时峰值
        let mut peak_w5h_cost = 0.0_f64;
        let mut peak_w5h_tokens = 0_u64;
        let mut peak_w5h_cost_range: Option<String> = None;
        let mut peak_w5h_tokens_range: Option<String> = None;

        for w in &windows {
            for d in &w.touched_dates {
                if let Some(day_acc) = daily_map.get_mut(d) {
                    day_acc.window_count += 1;
                }
            }
            let range_label = format!(
                "{} ~ {}",
                self.format_local_datetime(w.start_ms),
                self.format_local_datetime(w.end_ms)
            );
            if w.estimated_cost_usd > peak_w5h_cost {
                peak_w5h_cost = w.estimated_cost_usd;
                peak_w5h_cost_range = Some(range_label.clone());
            }
            if w.total_tokens > peak_w5h_tokens {
                peak_w5h_tokens = w.total_tokens;
                peak_w5h_tokens_range = Some(range_label);
            }
        }

        // 提取历史最高自然周峰值
        let mut peak_wk_cost = 0.0_f64;
        let mut peak_wk_tokens = 0_u64;
        let mut peak_wk_cost_key: Option<String> = None;
        let mut peak_wk_tokens_key: Option<String> = None;
        for (wk_key, wk) in &weekly_map {
            if wk.estimated_cost_usd > peak_wk_cost {
                peak_wk_cost = wk.estimated_cost_usd;
                peak_wk_cost_key = Some(wk_key.clone());
            }
            if wk.total_tokens > peak_wk_tokens {
                peak_wk_tokens = wk.total_tokens;
                peak_wk_tokens_key = Some(wk_key.clone());
            }
        }

        // 解析生效参考上限（手动配置优先；未配置时自动取历史单次 5h 峰值与历史最高自然周）
        let auto_w5h_limit = if metric == "tokens" {
            peak_w5h_tokens as f64
        } else {
            peak_w5h_cost
        };
        let auto_weekly_limit = if metric == "tokens" {
            peak_wk_tokens as f64
        } else {
            peak_wk_cost
        };
        let effective_window_5h_limit = if window_5h_configured {
            window_5h_limit
        } else {
            auto_w5h_limit
        };
        let effective_weekly_limit = if weekly_configured {
            weekly_limit
        } else {
            auto_weekly_limit
        };
        let window_5h_is_auto = !window_5h_configured && effective_window_5h_limit > 0.0;
        let weekly_is_auto = !weekly_configured && effective_weekly_limit > 0.0;

        // 当前活跃 5 小时窗口状态
        let current_window = match windows.last() {
            Some(last) if now_ms < last.end_ms && now_ms >= last.start_ms => {
                let used_val = pick_value(last.total_tokens, last.estimated_cost_usd);
                let remaining_secs = ((last.end_ms - now_ms) / 1000).max(0) as u64;
                CurrentQuotaWindow {
                    active: true,
                    start_at: Some(self.format_local_datetime(last.start_ms)),
                    end_at: Some(self.format_local_datetime(last.end_ms)),
                    remaining_seconds: remaining_secs,
                    calls: last.calls,
                    total_tokens: last.total_tokens,
                    estimated_cost_usd: last.estimated_cost_usd,
                    used_value: used_val,
                    ratio: calc_ratio(used_val, effective_window_5h_limit),
                }
            }
            _ => CurrentQuotaWindow {
                active: false,
                start_at: None,
                end_at: None,
                remaining_seconds: 0,
                calls: 0,
                total_tokens: 0,
                estimated_cost_usd: 0.0,
                used_value: 0.0,
                ratio: calc_ratio(0.0, effective_window_5h_limit),
            },
        };

        // 今日累计 5 小时参考额度
        let today = if let Some(d) = daily_map.get(&today_str) {
            let used_val = pick_value(d.total_tokens, d.estimated_cost_usd);
            TodayQuotaStatus {
                date: today_str.clone(),
                window_count: d.window_count,
                calls: d.calls,
                total_tokens: d.total_tokens,
                estimated_cost_usd: d.estimated_cost_usd,
                used_value: used_val,
                ratio: calc_ratio(used_val, effective_window_5h_limit),
            }
        } else {
            TodayQuotaStatus {
                date: today_str.clone(),
                window_count: 0,
                calls: 0,
                total_tokens: 0,
                estimated_cost_usd: 0.0,
                used_value: 0.0,
                ratio: calc_ratio(0.0, effective_window_5h_limit),
            }
        };

        // 当前自然周参考额度
        let current_week = if let Some(wk) = weekly_map.get(&current_week_key) {
            let used_val = pick_value(wk.total_tokens, wk.estimated_cost_usd);
            WeeklyQuotaStatus {
                week_key: current_week_key.clone(),
                start_date: week_monday.format("%Y-%m-%d").to_string(),
                end_date: week_sunday.format("%Y-%m-%d").to_string(),
                calls: wk.calls,
                total_tokens: wk.total_tokens,
                estimated_cost_usd: wk.estimated_cost_usd,
                used_value: used_val,
                ratio: calc_ratio(used_val, effective_weekly_limit),
            }
        } else {
            WeeklyQuotaStatus {
                week_key: current_week_key.clone(),
                start_date: week_monday.format("%Y-%m-%d").to_string(),
                end_date: week_sunday.format("%Y-%m-%d").to_string(),
                calls: 0,
                total_tokens: 0,
                estimated_cost_usd: 0.0,
                used_value: 0.0,
                ratio: calc_ratio(0.0, effective_weekly_limit),
            }
        };

        // 所选日期区间内按日倒序列表
        let mut daily_quota: Vec<DailyQuotaRow> = daily_map
            .into_iter()
            .filter(|(date, _)| {
                start_date.map_or(true, |s| date.as_str() >= s)
                    && end_date.map_or(true, |e| date.as_str() <= e)
            })
            .map(|(date, acc)| {
                let used_val = pick_value(acc.total_tokens, acc.estimated_cost_usd);
                DailyQuotaRow {
                    date,
                    window_count: acc.window_count,
                    calls: acc.calls,
                    total_tokens: acc.total_tokens,
                    estimated_cost_usd: acc.estimated_cost_usd,
                    used_value: used_val,
                    ratio: calc_ratio(used_val, effective_window_5h_limit),
                }
            })
            .collect();
        daily_quota.reverse();

        // 所选日期区间内按时间倒序的 5 小时窗口明细
        let recent_windows: Vec<QuotaWindowItem> = windows
            .into_iter()
            .filter(|w| w.matches_filter)
            .rev()
            .map(|w| {
                let used_val = pick_value(w.total_tokens, w.estimated_cost_usd);
                let is_active = now_ms < w.end_ms && now_ms >= w.start_ms;
                QuotaWindowItem {
                    start_at: self.format_local_datetime(w.start_ms),
                    end_at: self.format_local_datetime(w.end_ms),
                    start_ms: w.start_ms,
                    end_ms: w.end_ms,
                    is_active,
                    calls: w.calls,
                    total_tokens: w.total_tokens,
                    estimated_cost_usd: w.estimated_cost_usd,
                    used_value: used_val,
                    ratio: calc_ratio(used_val, effective_window_5h_limit),
                }
            })
            .collect();

        let calibration = QuotaCalibrationSuggestion {
            peak_window_5h_cost_usd: peak_w5h_cost,
            peak_window_5h_tokens: peak_w5h_tokens,
            peak_window_5h_range: if metric == "tokens" {
                peak_w5h_tokens_range
            } else {
                peak_w5h_cost_range
            },
            peak_weekly_cost_usd: peak_wk_cost,
            peak_weekly_tokens: peak_wk_tokens,
            peak_week_key: if metric == "tokens" {
                peak_wk_tokens_key
            } else {
                peak_wk_cost_key
            },
        };

        Ok(QuotaSummaryResponse {
            metric: metric.to_string(),
            window_5h_limit,
            weekly_limit,
            window_5h_configured,
            weekly_configured,
            effective_window_5h_limit,
            effective_weekly_limit,
            window_5h_is_auto,
            weekly_is_auto,
            current_window,
            today,
            current_week,
            calibration,
            daily_quota,
            recent_windows,
        })
    }

    /// 按模型聚合统计
    pub fn get_model_breakdown(
        &self,
        start_date: Option<&str>,
        end_date: Option<&str>,
        pricing: &[ModelPricing],
    ) -> Result<Vec<ModelUsage>, String> {
        let conn = self.open_cache_db()?;
        let mut stmt = conn
            .prepare(
                "SELECT model, COUNT(*), SUM(input_tokens), SUM(cache_read_tokens),
                        SUM(output_tokens), SUM(tool_calls_count)
                 FROM usage_events
                 WHERE (?1 IS NULL OR local_date >= ?1)
                   AND (?2 IS NULL OR local_date <= ?2)
                 GROUP BY model",
            )
            .map_err(|e| format!("查询模型维度数据失败: {e}"))?;

        let rows = stmt
            .query_map(params![start_date, end_date], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, i64>(1)? as u64,
                    r.get::<_, i64>(2)? as u64,
                    r.get::<_, i64>(3)? as u64,
                    r.get::<_, i64>(4)? as u64,
                    r.get::<_, i64>(5)? as u64,
                ))
            })
            .map_err(|e| format!("读取模型结果失败: {e}"))?;

        let mut list = Vec::new();
        for row in rows.flatten() {
            let (model, calls, inp, cache, out, tools) = row;
            let (cost, matched) = estimate_cost_usd(&model, inp, cache, out, pricing);
            let mut metrics = UsageMetrics {
                calls,
                input_tokens: inp,
                cache_read_tokens: cache,
                output_tokens: out,
                estimated_cost_usd: cost,
                tool_calls: tools,
                ..Default::default()
            };
            metrics.finalize();
            list.push(ModelUsage {
                model,
                metrics,
                pricing_matched: matched,
            });
        }
        list.sort_by(|a, b| b.metrics.total_tokens.cmp(&a.metrics.total_tokens));
        Ok(list)
    }

    /// 查询按根主会话折叠的会话明细（内嵌可展开的子智能体与侧边追问列表）
    pub fn get_sessions(
        &self,
        start_date: Option<&str>,
        end_date: Option<&str>,
        search: Option<&str>,
        sort_by: &str,
        pricing: &[ModelPricing],
    ) -> Result<Vec<SessionRow>, String> {
        self.get_sessions_with_quota(
            start_date,
            end_date,
            search,
            sort_by,
            &QuotaSettings::default(),
            pricing,
        )
    }

    /// 查询按根主会话折叠的会话明细（附带 5h/周参考额度切片与日志文件大小）
    pub fn get_sessions_with_quota(
        &self,
        start_date: Option<&str>,
        end_date: Option<&str>,
        search: Option<&str>,
        sort_by: &str,
        quota: &QuotaSettings,
        pricing: &[ModelPricing],
    ) -> Result<Vec<SessionRow>, String> {
        let conn = self.open_cache_db()?;

        // 先加载元数据映射以便补齐根主会话标题与工作区
        let mut meta_map: HashMap<String, (String, String, String, String, String, i64, bool)> =
            HashMap::new();
        {
            let mut mstmt = conn
                .prepare(
                    "SELECT conversation_id, root_conversation_id, title, project_path,
                            project_name, agent_name, nesting_depth, is_side_question
                     FROM session_meta",
                )
                .map_err(|e| format!("读取会话元数据缓存失败: {e}"))?;
            let mrows = mstmt
                .query_map([], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        (
                            r.get::<_, String>(1)?,
                            r.get::<_, String>(2)?,
                            r.get::<_, String>(3)?,
                            r.get::<_, String>(4)?,
                            r.get::<_, String>(5)?,
                            r.get::<_, i64>(6)?,
                            r.get::<_, i64>(7)? != 0,
                        ),
                    ))
                })
                .map_err(|e| format!("遍历会话元数据缓存失败: {e}"))?;
            for row in mrows.flatten() {
                meta_map.insert(row.0, row.1);
            }
        }

        // 加载日志文件字节数映射（用于展示单会话日志大小）
        let mut file_size_map: HashMap<String, u64> = HashMap::new();
        {
            let mut fstmt = conn
                .prepare("SELECT conversation_id, file_size FROM scanned_files")
                .map_err(|e| format!("读取日志文件大小缓存失败: {e}"))?;
            let frows = fstmt
                .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)? as u64)))
                .map_err(|e| format!("遍历日志文件大小缓存失败: {e}"))?;
            for row in frows.flatten() {
                file_size_map.insert(row.0, row.1);
            }
        }

        // 计算全局 5h / 自然周窗口轨迹并映射至各根会话在查询区间内的额度切片
        let (quota_metric, effective_5h_limit, effective_weekly_limit) =
            self.resolve_effective_quota_limits(&conn, quota, pricing)?;
        let mut session_quota_map: HashMap<String, SessionQuotaUsage> = HashMap::new();
        if effective_5h_limit > 0.0 || effective_weekly_limit > 0.0 {
            let mut qstmt = conn
                .prepare(
                    "SELECT conversation_id, created_at_ms, local_date, model,
                            input_tokens, cache_read_tokens, output_tokens
                     FROM usage_events
                     WHERE created_at_ms > 0
                     ORDER BY created_at_ms ASC",
                )
                .map_err(|e| format!("查询会话额度轨迹失败: {e}"))?;
            let qrows = qstmt
                .query_map([], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, i64>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, String>(3)?,
                        r.get::<_, i64>(4)? as u64,
                        r.get::<_, i64>(5)? as u64,
                        r.get::<_, i64>(6)? as u64,
                    ))
                })
                .map_err(|e| format!("读取会话额度轨迹失败: {e}"))?;

            // (root_id, window_start_ms) -> (window_end_ms, session_used_in_window, window_end_used)
            let mut root_5h_slices: HashMap<String, BTreeMap<i64, (i64, f64, f64)>> =
                HashMap::new();
            // (root_id, week_key) -> (week_start_str, week_end_str, session_used_in_week, week_end_used)
            let mut root_wk_slices: HashMap<String, BTreeMap<String, (String, String, f64, f64)>> =
                HashMap::new();

            let mut cur_w5h_start: i64 = 0;
            let mut cur_w5h_end: i64 = 0;
            let mut cur_w5h_total: f64 = 0.0;
            let mut week_totals: HashMap<String, f64> = HashMap::new();

            for row in qrows.flatten() {
                let (conv_id, ts_ms, local_date, model, inp, cache, out) = row;
                let total_tokens = inp + cache + out;
                let val = if quota_metric == "tokens" {
                    total_tokens as f64
                } else {
                    estimate_cost_usd(&model, inp, cache, out, pricing).0
                };

                if cur_w5h_end == 0 || ts_ms >= cur_w5h_end {
                    cur_w5h_start = ts_ms;
                    cur_w5h_end = ts_ms + WINDOW_5H_MS;
                    cur_w5h_total = val;
                } else {
                    cur_w5h_total += val;
                }

                let wk_info = NaiveDate::parse_from_str(&local_date, "%Y-%m-%d")
                    .ok()
                    .map(|d| {
                        let iso = d.iso_week();
                        let wk_key = format!("{}-W{:02}", iso.year(), iso.week());
                        let monday =
                            d - chrono::Duration::days(d.weekday().num_days_from_monday() as i64);
                        let sunday = monday + chrono::Duration::days(6);
                        let wk_total = week_totals.entry(wk_key.clone()).or_insert(0.0);
                        *wk_total += val;
                        (
                            wk_key,
                            monday.format("%Y-%m-%d").to_string(),
                            sunday.format("%Y-%m-%d").to_string(),
                            *wk_total,
                        )
                    });

                let in_filter = start_date.map_or(true, |s| local_date.as_str() >= s)
                    && end_date.map_or(true, |e| local_date.as_str() <= e);
                if !in_filter {
                    continue;
                }

                let root_id = meta_map
                    .get(&conv_id)
                    .map(|m| m.0.clone())
                    .filter(|r| !r.is_empty())
                    .unwrap_or(conv_id);

                if effective_5h_limit > 0.0 {
                    let entry = root_5h_slices
                        .entry(root_id.clone())
                        .or_default()
                        .entry(cur_w5h_start)
                        .or_insert((cur_w5h_end, 0.0, 0.0));
                    entry.1 += val;
                    entry.2 = cur_w5h_total;
                }

                if effective_weekly_limit > 0.0 {
                    if let Some((wk_key, wk_start, wk_end, wk_total)) = wk_info {
                        let entry = root_wk_slices
                            .entry(root_id)
                            .or_default()
                            .entry(wk_key)
                            .or_insert((wk_start, wk_end, 0.0, 0.0));
                        entry.2 += val;
                        entry.3 = wk_total;
                    }
                }
            }

            let mut all_roots: HashSet<String> = HashSet::new();
            all_roots.extend(root_5h_slices.keys().cloned());
            all_roots.extend(root_wk_slices.keys().cloned());

            for root_id in all_roots {
                let five_hour = root_5h_slices
                    .remove(&root_id)
                    .unwrap_or_default()
                    .into_iter()
                    .map(|(w_start, (w_end, used_val, w_end_used))| {
                        let delta_ratio = used_val / effective_5h_limit;
                        let end_used_ratio = w_end_used / effective_5h_limit;
                        SessionQuotaSlice {
                            window_start_at: self.format_local_datetime(w_start),
                            window_end_at: self.format_local_datetime(w_end),
                            used_value: used_val,
                            delta_ratio,
                            window_end_used_ratio: end_used_ratio,
                            remaining_ratio: (1.0 - end_used_ratio).clamp(0.0, 1.0),
                        }
                    })
                    .collect();

                let weekly = root_wk_slices
                    .remove(&root_id)
                    .unwrap_or_default()
                    .into_iter()
                    .map(|(_wk_key, (wk_start, wk_end, used_val, wk_end_used))| {
                        let delta_ratio = used_val / effective_weekly_limit;
                        let end_used_ratio = wk_end_used / effective_weekly_limit;
                        SessionQuotaSlice {
                            window_start_at: wk_start,
                            window_end_at: wk_end,
                            used_value: used_val,
                            delta_ratio,
                            window_end_used_ratio: end_used_ratio,
                            remaining_ratio: (1.0 - end_used_ratio).clamp(0.0, 1.0),
                        }
                    })
                    .collect();

                session_quota_map.insert(root_id, SessionQuotaUsage { five_hour, weekly });
            }
        }

        // 查询时间范围内所有用量事件
        let mut stmt = conn
            .prepare(
                "SELECT conversation_id, created_at_ms, model,
                        input_tokens, cache_read_tokens, output_tokens, tool_calls_count
                 FROM usage_events
                 WHERE (?1 IS NULL OR local_date >= ?1)
                   AND (?2 IS NULL OR local_date <= ?2)",
            )
            .map_err(|e| format!("查询会话事件失败: {e}"))?;

        let rows = stmt
            .query_map(params![start_date, end_date], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, i64>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, i64>(3)? as u64,
                    r.get::<_, i64>(4)? as u64,
                    r.get::<_, i64>(5)? as u64,
                    r.get::<_, i64>(6)? as u64,
                ))
            })
            .map_err(|e| format!("读取会话事件失败: {e}"))?;

        // 先按单 conversation_id 汇总
        struct ConvAgg {
            metrics: UsageMetrics,
            models: HashSet<String>,
            max_ts: i64,
        }
        let mut per_conv: HashMap<String, ConvAgg> = HashMap::new();
        for row in rows.flatten() {
            let (conv_id, ts, model, inp, cache, out, tools) = row;
            let (cost, _) = estimate_cost_usd(&model, inp, cache, out, pricing);
            let agg = per_conv.entry(conv_id).or_insert_with(|| ConvAgg {
                metrics: UsageMetrics::default(),
                models: HashSet::new(),
                max_ts: 0,
            });
            agg.metrics.calls += 1;
            agg.metrics.input_tokens += inp;
            agg.metrics.cache_read_tokens += cache;
            agg.metrics.output_tokens += out;
            agg.metrics.estimated_cost_usd += cost;
            agg.metrics.tool_calls += tools;
            agg.models.insert(model);
            if ts > agg.max_ts {
                agg.max_ts = ts;
            }
        }

        // 归并到根主会话 root_id
        struct RootBucket {
            own_metrics: UsageMetrics,
            total_metrics: UsageMetrics,
            models: HashSet<String>,
            max_ts: i64,
            log_size_bytes: u64,
            children: Vec<SessionChildRow>,
            subagent_count: usize,
            side_question_count: usize,
        }
        let mut roots: HashMap<String, RootBucket> = HashMap::new();

        for (conv_id, mut agg) in per_conv {
            agg.metrics.finalize();
            let meta = meta_map.get(&conv_id);
            let root_id = meta
                .map(|m| m.0.clone())
                .filter(|r| !r.is_empty())
                .unwrap_or_else(|| conv_id.clone());

            let bucket = roots.entry(root_id.clone()).or_insert_with(|| RootBucket {
                own_metrics: UsageMetrics::default(),
                total_metrics: UsageMetrics::default(),
                models: HashSet::new(),
                max_ts: 0,
                log_size_bytes: 0,
                children: Vec::new(),
                subagent_count: 0,
                side_question_count: 0,
            });

            add_metrics(&mut bucket.total_metrics, &agg.metrics);
            bucket.models.extend(agg.models.iter().cloned());
            bucket.log_size_bytes += file_size_map.get(&conv_id).copied().unwrap_or(0);
            if agg.max_ts > bucket.max_ts {
                bucket.max_ts = agg.max_ts;
            }

            if conv_id == root_id {
                add_metrics(&mut bucket.own_metrics, &agg.metrics);
            } else {
                let is_side = meta.map(|m| m.6).unwrap_or(false);
                let depth = meta.map(|m| m.5).unwrap_or(1);
                let agent_name = meta
                    .map(|m| m.4.clone())
                    .filter(|s| !s.is_empty())
                    .unwrap_or_else(|| {
                        if is_side {
                            "侧边追问".to_string()
                        } else {
                            "子智能体".to_string()
                        }
                    });
                if is_side {
                    bucket.side_question_count += 1;
                } else {
                    bucket.subagent_count += 1;
                }
                let mut child_models: Vec<String> = agg.models.into_iter().collect();
                child_models.sort();
                bucket.children.push(SessionChildRow {
                    conversation_id: conv_id,
                    agent_name,
                    is_side_question: is_side,
                    nesting_depth: depth,
                    models: child_models,
                    last_active_at: self.format_local_datetime(agg.max_ts),
                    metrics: agg.metrics,
                });
            }
        }

        let search_kw = search
            .map(|s| s.trim().to_lowercase())
            .filter(|s| !s.is_empty());

        let mut result: Vec<(i64, SessionRow)> = Vec::new();
        for (root_id, mut bucket) in roots {
            bucket.total_metrics.finalize();
            bucket.own_metrics.finalize();
            bucket
                .children
                .sort_by(|a, b| b.metrics.total_tokens.cmp(&a.metrics.total_tokens));

            let root_meta = meta_map.get(&root_id);
            let title = root_meta
                .map(|m| m.1.clone())
                .filter(|t| !t.is_empty())
                .unwrap_or_else(|| root_id.clone());
            let project_path = root_meta.map(|m| m.2.clone()).unwrap_or_default();
            let project_name = root_meta
                .map(|m| m.3.clone())
                .filter(|n| !n.is_empty())
                .unwrap_or_else(|| UNASSIGNED_PROJECT_NAME.to_string());

            let mut models: Vec<String> = bucket.models.into_iter().collect();
            models.sort();

            if let Some(kw) = &search_kw {
                let hit = title.to_lowercase().contains(kw)
                    || project_name.to_lowercase().contains(kw)
                    || project_path.to_lowercase().contains(kw)
                    || root_id.to_lowercase().contains(kw)
                    || models.iter().any(|m| m.to_lowercase().contains(kw));
                if !hit {
                    continue;
                }
            }

            let local_date = self
                .to_local_date(bucket.max_ts)
                .map(|d| d.format("%Y-%m-%d").to_string())
                .unwrap_or_default();
            let quota_usage = session_quota_map.remove(&root_id);

            result.push((
                bucket.max_ts,
                SessionRow {
                    conversation_id: root_id,
                    title,
                    project_name,
                    project_path,
                    models,
                    last_active_at: self.format_local_datetime(bucket.max_ts),
                    local_date,
                    log_size_bytes: bucket.log_size_bytes,
                    subagent_count: bucket.subagent_count,
                    side_question_count: bucket.side_question_count,
                    total_metrics: bucket.total_metrics,
                    own_metrics: bucket.own_metrics,
                    children: bucket.children,
                    quota_usage,
                },
            ));
        }

        match sort_by {
            "tokens" => result.sort_by(|a, b| {
                b.1.total_metrics
                    .total_tokens
                    .cmp(&a.1.total_metrics.total_tokens)
            }),
            _ => result.sort_by(|a, b| b.0.cmp(&a.0)),
        }

        Ok(result.into_iter().map(|(_, row)| row).collect())
    }

    /// 项目下钻详情：查询指定项目的独立 KPI、按粒度切分的趋势序列以及关联会话树
    pub fn get_project_detail(
        &self,
        project_path: &str,
        start_date: Option<&str>,
        end_date: Option<&str>,
        granularity: &str,
        pricing: &[ModelPricing],
    ) -> Result<ProjectDetailResponse, String> {
        let conn = self.open_cache_db()?;

        // 找出归属目标项目的根会话与事件
        let mut resolved_project_name = if project_path.is_empty() {
            UNASSIGNED_PROJECT_NAME.to_string()
        } else {
            Path::new(project_path)
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or(project_path)
                .to_string()
        };

        let mut meta_stmt = conn
            .prepare(
                "SELECT conversation_id, root_conversation_id, project_path, project_name
                 FROM session_meta",
            )
            .map_err(|e| format!("查询会话元数据失败: {e}"))?;
        let mut all_meta: HashMap<String, (String, String, String)> = HashMap::new();
        let meta_iter = meta_stmt
            .query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                ))
            })
            .map_err(|e| format!("遍历会话元数据失败: {e}"))?;
        for r in meta_iter.flatten() {
            all_meta.insert(r.0, (r.1, r.2, r.3));
        }

        // 先筛选所有在时间范围内有事件的记录
        let mut conditions = Vec::new();
        let mut bind_values: Vec<String> = Vec::new();
        if let Some(s) = start_date.map(str::trim).filter(|s| !s.is_empty()) {
            conditions.push(format!("local_date >= ?{}", bind_values.len() + 1));
            bind_values.push(s.to_string());
        }
        if let Some(e) = end_date.map(str::trim).filter(|s| !s.is_empty()) {
            conditions.push(format!("local_date <= ?{}", bind_values.len() + 1));
            bind_values.push(e.to_string());
        }
        let where_sql = if conditions.is_empty() {
            String::new()
        } else {
            format!("WHERE {}", conditions.join(" AND "))
        };
        let sql = format!(
            "SELECT conversation_id, local_date, local_month, model,
                    input_tokens, cache_read_tokens, output_tokens, tool_calls_count,
                    created_at_ms
             FROM usage_events
             {where_sql}"
        );
        let mut stmt = conn
            .prepare(&sql)
            .map_err(|e| format!("查询项目趋势事件失败: {e}"))?;
        let mut rows = stmt
            .query(rusqlite::params_from_iter(bind_values.iter()))
            .map_err(|e| format!("执行项目趋势查询失败: {e}"))?;

        let mut summary = UsageMetrics::default();
        let mut root_sessions: HashSet<String> = HashSet::new();
        let mut active_days: HashSet<String> = HashSet::new();
        let mut trend_map: BTreeMap<String, TrendPoint> = BTreeMap::new();

        while let Some(row) = rows
            .next()
            .map_err(|e| format!("读取项目事件行失败: {e}"))?
        {
            let conv_id: String = row.get(0).unwrap_or_default();
            let root_id = all_meta
                .get(&conv_id)
                .map(|m| m.0.clone())
                .filter(|r| !r.is_empty())
                .unwrap_or_else(|| conv_id.clone());
            let root_proj_path = all_meta
                .get(&root_id)
                .map(|m| m.1.as_str())
                .unwrap_or("");
            if root_proj_path != project_path {
                continue;
            }
            if let Some(m) = all_meta.get(&root_id) {
                if !m.2.is_empty() {
                    resolved_project_name = m.2.clone();
                }
            }
            root_sessions.insert(root_id);

            let local_date: String = row.get(1).unwrap_or_default();
            let local_month: String = row.get(2).unwrap_or_default();
            let model: String = row.get(3).unwrap_or_default();
            let input_tokens = row.get::<_, i64>(4).unwrap_or(0).max(0) as u64;
            let cache_read_tokens = row.get::<_, i64>(5).unwrap_or(0).max(0) as u64;
            let output_tokens = row.get::<_, i64>(6).unwrap_or(0).max(0) as u64;
            let tool_calls = row.get::<_, i64>(7).unwrap_or(0).max(0) as u64;
            let created_at_ms = row.get::<_, i64>(8).unwrap_or(0);

            let (cost, _) =
                estimate_cost_usd(&model, input_tokens, cache_read_tokens, output_tokens, pricing);

            summary.calls += 1;
            summary.input_tokens += input_tokens;
            summary.cache_read_tokens += cache_read_tokens;
            summary.output_tokens += output_tokens;
            summary.tool_calls += tool_calls;
            summary.estimated_cost_usd += cost;
            active_days.insert(local_date.clone());

            let bucket = match granularity {
                "hour" => self.format_local_hour_key(created_at_ms),
                "month" => local_month,
                "week" => iso_week_bucket(&local_date),
                _ => local_date,
            };
            let entry = trend_map.entry(bucket.clone()).or_insert(TrendPoint {
                bucket,
                input_tokens: 0,
                cache_read_tokens: 0,
                output_tokens: 0,
                total_tokens: 0,
                calls: 0,
                estimated_cost_usd: 0.0,
            });
            entry.input_tokens += input_tokens;
            entry.cache_read_tokens += cache_read_tokens;
            entry.output_tokens += output_tokens;
            entry.total_tokens += input_tokens + cache_read_tokens + output_tokens;
            entry.calls += 1;
            entry.estimated_cost_usd += cost;
        }

        summary.finalize();

        // 复用 get_sessions 并按目标项目路径精确过滤
        let all_sessions = self.get_sessions(start_date, end_date, None, "time", pricing)?;
        let sessions: Vec<SessionRow> = all_sessions
            .into_iter()
            .filter(|s| s.project_path == project_path)
            .collect();

        let trend = finalize_trend_buckets(
            trend_map,
            granularity,
            single_day_range(start_date, end_date),
        );

        Ok(ProjectDetailResponse {
            project_name: resolved_project_name,
            project_path: project_path.to_string(),
            summary,
            session_count: root_sessions.len(),
            active_days: active_days.len(),
            trend,
            sessions,
        })
    }

    /// 会话详情抽屉：返回逐轮调用时间线与按需提取的工具名称（严格不读取任何对话正文）
    pub fn get_session_detail(
        &self,
        data_dir: &Path,
        conversation_id: &str,
        start_date: Option<&str>,
        end_date: Option<&str>,
        pricing: &[ModelPricing],
    ) -> Result<SessionDetailResponse, String> {
        let conn = self.open_cache_db()?;

        // 读取会话基础元数据
        let (title, project_path, project_name, agent_name, is_side_question) = conn
            .query_row(
                "SELECT title, project_path, project_name, agent_name, is_side_question
                 FROM session_meta
                 WHERE conversation_id = ?1",
                params![conversation_id],
                |row| {
                    Ok((
                        row.get::<_, String>(0).unwrap_or_default(),
                        row.get::<_, String>(1).unwrap_or_default(),
                        row.get::<_, String>(2).unwrap_or_default(),
                        row.get::<_, String>(3).unwrap_or_default(),
                        row.get::<_, i64>(4).unwrap_or(0) != 0,
                    ))
                },
            )
            .unwrap_or_else(|_| {
                (
                    conversation_id.to_string(),
                    String::new(),
                    UNASSIGNED_PROJECT_NAME.to_string(),
                    String::new(),
                    false,
                )
            });

        // 校验并定位对应的本地 transcript.jsonl（仅用于按需提取工具名与定位文件）
        let (log_path_buf, log_exists) = match validate_session_log_path(data_dir, conversation_id) {
            Ok(p) => (p, true),
            Err(_) => {
                let fallback = data_dir
                    .join("brain")
                    .join(conversation_id)
                    .join(".system_generated")
                    .join("logs")
                    .join("transcript.jsonl");
                (fallback, false)
            }
        };

        let tool_names_by_seq = if log_exists {
            extract_turn_tool_names_from_transcript(&log_path_buf)
        } else {
            HashMap::new()
        };

        // 按 seq 升序查询本地 SQLite 逐轮指标
        let mut conditions = vec!["conversation_id = ?1".to_string()];
        let mut bind_values: Vec<String> = vec![conversation_id.to_string()];
        if let Some(s) = start_date.map(str::trim).filter(|s| !s.is_empty()) {
            conditions.push(format!("local_date >= ?{}", bind_values.len() + 1));
            bind_values.push(s.to_string());
        }
        if let Some(e) = end_date.map(str::trim).filter(|s| !s.is_empty()) {
            conditions.push(format!("local_date <= ?{}", bind_values.len() + 1));
            bind_values.push(e.to_string());
        }
        let sql = format!(
            "SELECT seq, created_at_ms, model, input_tokens, cache_read_tokens,
                    output_tokens, tool_calls_count, status
             FROM usage_events
             WHERE {}
             ORDER BY seq ASC",
            conditions.join(" AND ")
        );

        let mut stmt = conn
            .prepare(&sql)
            .map_err(|e| format!("查询会话逐轮明细失败: {e}"))?;
        let mut rows = stmt
            .query(rusqlite::params_from_iter(bind_values.iter()))
            .map_err(|e| format!("执行会话逐轮查询失败: {e}"))?;

        let mut summary = UsageMetrics::default();
        let mut turns = Vec::new();

        while let Some(row) = rows
            .next()
            .map_err(|e| format!("读取会话轮次行失败: {e}"))?
        {
            let seq = row.get::<_, i64>(0).unwrap_or(0);
            let created_at_ms = row.get::<_, i64>(1).unwrap_or(0);
            let model: String = row.get(2).unwrap_or_else(|_| "unknown".to_string());
            let input_tokens = row.get::<_, i64>(3).unwrap_or(0).max(0) as u64;
            let cache_read_tokens = row.get::<_, i64>(4).unwrap_or(0).max(0) as u64;
            let output_tokens = row.get::<_, i64>(5).unwrap_or(0).max(0) as u64;
            let tool_calls_count = row.get::<_, i64>(6).unwrap_or(0).max(0) as u64;
            let status: String = row.get(7).unwrap_or_default();

            let total_tokens = input_tokens + cache_read_tokens + output_tokens;
            let (cost, _) =
                estimate_cost_usd(&model, input_tokens, cache_read_tokens, output_tokens, pricing);

            summary.calls += 1;
            summary.input_tokens += input_tokens;
            summary.cache_read_tokens += cache_read_tokens;
            summary.output_tokens += output_tokens;
            summary.tool_calls += tool_calls_count;
            summary.estimated_cost_usd += cost;

            turns.push(SessionTurnDetail {
                seq,
                created_at: self.format_local_datetime(created_at_ms),
                model,
                input_tokens,
                cache_read_tokens,
                output_tokens,
                total_tokens,
                estimated_cost_usd: cost,
                tool_calls_count,
                tool_names: tool_names_by_seq.get(&seq).cloned().unwrap_or_default(),
                status,
            });
        }

        summary.finalize();

        Ok(SessionDetailResponse {
            conversation_id: conversation_id.to_string(),
            title: if title.is_empty() {
                conversation_id.to_string()
            } else {
                title
            },
            project_name: if project_name.is_empty() {
                UNASSIGNED_PROJECT_NAME.to_string()
            } else {
                project_name
            },
            project_path,
            agent_name,
            is_side_question,
            log_path: log_path_buf.to_string_lossy().to_string(),
            log_exists,
            summary,
            turns,
        })
    }
}

/// 严格校验会话原始日志路径：防止路径穿越，确保目标严格位于 `<data_dir>/brain/<id>/.../transcript.jsonl`
pub fn validate_session_log_path(data_dir: &Path, conversation_id: &str) -> Result<PathBuf, String> {
    let trimmed = conversation_id.trim();
    if trimmed.is_empty()
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains("..")
        || trimmed == "."
    {
        return Err("非法的会话 ID，拒绝访问路径".to_string());
    }

    let brain_root = data_dir.join("brain");
    let canonical_brain = fs::canonicalize(&brain_root)
        .map_err(|_| "Antigravity brain 目录不存在或无法访问".to_string())?;
    let candidate = brain_root
        .join(trimmed)
        .join(".system_generated")
        .join("logs")
        .join("transcript.jsonl");

    let canonical_file =
        fs::canonicalize(&candidate).map_err(|_| "原始 transcript.jsonl 文件不存在".to_string())?;

    if !canonical_file.starts_with(&canonical_brain) {
        return Err("路径越界校验失败，已拒绝访问".to_string());
    }
    if canonical_file.file_name().and_then(|n| n.to_str()) != Some("transcript.jsonl") {
        return Err("目标文件名非 transcript.jsonl，已拒绝访问".to_string());
    }
    if !canonical_file.is_file() {
        return Err("目标不是有效文件".to_string());
    }
    Ok(canonical_file)
}

/// 按需只读解析单个 transcript.jsonl，仅提取每轮 PLANNER_RESPONSE 的工具名称列表（绝不读取任何对话正文）
fn extract_turn_tool_names_from_transcript(path: &Path) -> HashMap<i64, Vec<String>> {
    let mut map: HashMap<i64, Vec<String>> = HashMap::new();
    let Ok(file) = File::open(path) else {
        return map;
    };
    let reader = BufReader::new(file);

    for (idx, line_res) in reader.lines().enumerate() {
        let Ok(line) = line_res else {
            continue;
        };
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Ok(val) = serde_json::from_str::<Value>(trimmed) else {
            continue;
        };
        if val.get("type").and_then(|v| v.as_str()) != Some("PLANNER_RESPONSE") {
            continue;
        }
        let Some(arr) = val.get("tool_calls").and_then(|v| v.as_array()) else {
            continue;
        };
        let mut names = Vec::new();
        for item in arr {
            let name_opt = item
                .get("name")
                .and_then(|v| v.as_str())
                .or_else(|| {
                    item.get("function")
                        .and_then(|f| f.get("name"))
                        .and_then(|v| v.as_str())
                });
            if let Some(name) = name_opt {
                let clean = name.trim();
                if !clean.is_empty() {
                    names.push(clean.to_string());
                }
            }
        }
        if !names.is_empty() {
            map.insert(idx as i64, names);
        }
    }
    map
}

fn add_metrics(dst: &mut UsageMetrics, src: &UsageMetrics) {
    dst.calls += src.calls;
    dst.input_tokens += src.input_tokens;
    dst.cache_read_tokens += src.cache_read_tokens;
    dst.output_tokens += src.output_tokens;
    dst.estimated_cost_usd += src.estimated_cost_usd;
    dst.tool_calls += src.tool_calls;
}

/// 将 YYYY-MM-DD 归入 ISO 周桶（如 2026-W50）
pub(crate) fn iso_week_bucket(date_str: &str) -> String {
    if let Ok(d) = NaiveDate::parse_from_str(date_str, "%Y-%m-%d") {
        let iso = d.iso_week();
        format!("{:04}-W{:02}", iso.year(), iso.week())
    } else {
        date_str.to_string()
    }
}

/// 判断起止日期是否为同一单日，若是则返回该日 YYYY-MM-DD
pub(crate) fn single_day_range<'a>(
    start_date: Option<&'a str>,
    end_date: Option<&'a str>,
) -> Option<&'a str> {
    let s = start_date.map(str::trim).filter(|v| !v.is_empty())?;
    let e = end_date.map(str::trim).filter(|v| !v.is_empty())?;
    if s == e {
        Some(s)
    } else {
        None
    }
}

/// 统一整理趋势序列：
/// - 当 `granularity == "hour"` 且为单日范围且存在调用时，补齐 `00:00`–`23:00` 共 24 槽位并展示为 `HH:00`；
/// - 当 `granularity == "hour"` 且为多日范围时，仅保留活跃小时；若同属一年精简展示为 `MM-DD HH:00`，跨年保留完整年份。
pub(crate) fn finalize_trend_buckets(
    mut buckets: BTreeMap<String, TrendPoint>,
    granularity: &str,
    single_day: Option<&str>,
) -> Vec<TrendPoint> {
    if granularity != "hour" || buckets.is_empty() {
        return buckets.into_values().collect();
    }

    if let Some(day) = single_day {
        for h in 0..24 {
            let sort_key = format!("{day} {h:02}:00");
            buckets.entry(sort_key.clone()).or_insert_with(|| TrendPoint {
                bucket: sort_key,
                input_tokens: 0,
                cache_read_tokens: 0,
                output_tokens: 0,
                total_tokens: 0,
                calls: 0,
                estimated_cost_usd: 0.0,
            });
        }
        return buckets
            .into_values()
            .map(|mut pt| {
                if let Some(hhmm) = pt.bucket.split_once(' ').map(|(_, t)| t) {
                    pt.bucket = hhmm.to_string();
                }
                pt
            })
            .collect();
    }

    let years: HashSet<&str> = buckets
        .keys()
        .filter_map(|k| k.get(0..4))
        .collect();
    let multi_year = years.len() > 1;

    buckets
        .into_values()
        .map(|mut pt| {
            if !multi_year && pt.bucket.len() >= 16 {
                // "YYYY-MM-DD HH:00" -> "MM-DD HH:00"
                pt.bucket = pt.bucket[5..].to_string();
            }
            pt
        })
        .collect()
}

/// 以无锁只读模式读取 Antigravity 原生 `conversation_summaries.db`
/// 返回 (是否成功读取, 规范化后的 session_meta 行列表)
fn load_antigravity_metadata(
    data_dir: &Path,
) -> (
    bool,
    Vec<(String, String, String, String, String, String, String, i64, i64, i64)>,
) {
    let db_path = data_dir.join("conversation_summaries.db");
    if !db_path.is_file() {
        return (false, Vec::new());
    }

    // 只读打开（兼容运行中 WAL 模式，绝不阻塞 Antigravity 主进程写入）
    let Ok(conn) = Connection::open_with_flags(&db_path, OpenFlags::SQLITE_OPEN_READ_ONLY) else {
        return (false, Vec::new());
    };
    let _ = conn.busy_timeout(std::time::Duration::from_millis(3000));

    let mut raw_map: HashMap<String, RawSessionMeta> = HashMap::new();

    // 动态探测 conversation_summaries 可用列，兼容上游后续版本列增减
    if let Ok(cols) = get_table_columns(&conn, "conversation_summaries") {
        if cols.contains("conversation_id") {
            let sel = |col: &str, default_sql: &str| -> String {
                if cols.contains(col) {
                    format!("COALESCE(CAST({col} AS TEXT), '')")
                } else {
                    default_sql.to_string()
                }
            };
            let sel_int = |col: &str| -> String {
                if cols.contains(col) {
                    format!("COALESCE({col}, 0)")
                } else {
                    "0".to_string()
                }
            };

            let sql = format!(
                "SELECT {}, {}, {}, {}, {}, {}, {}, {} FROM conversation_summaries",
                sel("conversation_id", "''"),
                sel("title", "''"),
                sel("preview", "''"),
                sel("workspace_uris", "''"),
                sel("parent_conversation_id", "''"),
                sel_int("nesting_depth"),
                sel("agent_name", "''"),
                sel("last_modified_time", "''"),
            );

            if let Ok(mut stmt) = conn.prepare(&sql) {
                if let Ok(rows) = stmt.query_map([], |r| {
                    Ok(RawSessionMeta {
                        conversation_id: r.get(0)?,
                        title: r.get(1)?,
                        preview: r.get(2)?,
                        workspace_uris: r.get(3)?,
                        parent_conversation_id: r.get(4)?,
                        nesting_depth: r.get(5)?,
                        agent_name: r.get(6)?,
                        last_modified_ms: parse_flexible_timestamp_ms(&r.get::<_, String>(7)?),
                        is_side_question: false,
                    })
                }) {
                    for row in rows.flatten() {
                        if !row.conversation_id.is_empty() {
                            raw_map.insert(row.conversation_id.clone(), row);
                        }
                    }
                }
            }
        }
    }

    // 补充读取 conversation_parents（侧边追问映射）
    if let Ok(cols) = get_table_columns(&conn, "conversation_parents") {
        if cols.contains("conversation_id") && cols.contains("parent_id") {
            if let Ok(mut stmt) =
                conn.prepare("SELECT conversation_id, parent_id FROM conversation_parents")
            {
                if let Ok(rows) = stmt.query_map([], |r| {
                    Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
                }) {
                    for (conv_id, parent_id) in rows.flatten() {
                        raw_map
                            .entry(conv_id.clone())
                            .or_insert_with(|| RawSessionMeta {
                                conversation_id: conv_id,
                                title: String::new(),
                                preview: String::new(),
                                workspace_uris: String::new(),
                                parent_conversation_id: parent_id,
                                nesting_depth: 1,
                                agent_name: "侧边追问".to_string(),
                                last_modified_ms: 0,
                                is_side_question: true,
                            });
                    }
                }
            }
        }
    }

    // 向上追溯每个会话的根主会话，并继承工作区
    let mut normalized = Vec::with_capacity(raw_map.len());
    for (conv_id, meta) in &raw_map {
        let root_id = resolve_root_id(conv_id, &raw_map);
        let root_meta = raw_map.get(&root_id).unwrap_or(meta);

        let (mut project_path, mut project_name) = parse_workspace_project(&meta.workspace_uris);
        if project_path.is_empty() && conv_id != &root_id {
            let inherited = parse_workspace_project(&root_meta.workspace_uris);
            project_path = inherited.0;
            project_name = inherited.1;
        }

        let title = if !meta.title.trim().is_empty() {
            meta.title.trim().to_string()
        } else if !meta.preview.trim().is_empty() {
            truncate_chars(meta.preview.trim(), 80)
        } else {
            conv_id.clone()
        };

        normalized.push((
            conv_id.clone(),
            root_id,
            meta.parent_conversation_id.clone(),
            title,
            project_path,
            project_name,
            meta.agent_name.clone(),
            meta.nesting_depth,
            if meta.is_side_question { 1 } else { 0 },
            meta.last_modified_ms,
        ));
    }

    (true, normalized)
}

fn get_table_columns(conn: &Connection, table: &str) -> Result<HashSet<String>, rusqlite::Error> {
    let mut stmt = conn.prepare(&format!("PRAGMA table_info({table})"))?;
    let rows = stmt.query_map([], |r| r.get::<_, String>(1))?;
    let mut cols = HashSet::new();
    for c in rows.flatten() {
        cols.insert(c);
    }
    Ok(cols)
}

/// 防止环路引用，最多向上追溯 16 层找到根主会话 ID
fn resolve_root_id(start_id: &str, map: &HashMap<String, RawSessionMeta>) -> String {
    let mut current = start_id.to_string();
    let mut visited = HashSet::new();
    for _ in 0..16 {
        if !visited.insert(current.clone()) {
            break;
        }
        let Some(meta) = map.get(&current) else {
            break;
        };
        let parent = meta.parent_conversation_id.trim();
        if parent.is_empty() || parent == current {
            break;
        }
        current = parent.to_string();
    }
    current
}

/// 解析 `workspace_uris` JSON 数组，提取可读本地路径与项目简称
fn parse_workspace_project(raw_json: &str) -> (String, String) {
    let trimmed = raw_json.trim();
    if trimmed.is_empty() {
        return (String::new(), UNASSIGNED_PROJECT_NAME.to_string());
    }
    let first_uri = match serde_json::from_str::<Vec<String>>(trimmed) {
        Ok(list) => match list.into_iter().find(|s| !s.trim().is_empty()) {
            Some(uri) => uri,
            None => return (String::new(), UNASSIGNED_PROJECT_NAME.to_string()),
        },
        Err(_) => trimmed.to_string(),
    };

    let clean_path = if first_uri.starts_with("file://") {
        Url::parse(&first_uri)
            .ok()
            .and_then(|u| u.to_file_path().ok())
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or(first_uri)
    } else {
        first_uri
    };

    let normalized_path = clean_path.trim().trim_end_matches(['/', '\\']).to_string();
    if normalized_path.is_empty() {
        return (String::new(), UNASSIGNED_PROJECT_NAME.to_string());
    }

    let project_name = Path::new(&normalized_path)
        .file_name()
        .and_then(|n| n.to_str())
        .map(|s| s.to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| normalized_path.clone());

    (normalized_path, project_name)
}

fn parse_flexible_timestamp_ms(raw: &str) -> i64 {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return 0;
    }
    if let Ok(dt) = DateTime::parse_from_rfc3339(trimmed) {
        return dt.timestamp_millis();
    }
    // 兼容 SQLite 中常见的 "2026-11-22 07:01:35.6221481+00:00" 格式（空格替代 T）
    let replaced = trimmed.replacen(' ', "T", 1);
    if let Ok(dt) = DateTime::parse_from_rfc3339(&replaced) {
        return dt.timestamp_millis();
    }
    0
}

fn truncate_chars(s: &str, max_chars: usize) -> String {
    let first_line = s.lines().next().unwrap_or(s).trim();
    let count = first_line.chars().count();
    if count <= max_chars {
        first_line.to_string()
    } else {
        let mut out: String = first_line.chars().take(max_chars).collect();
        out.push_str("...");
        out
    }
}
