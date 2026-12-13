use crate::models::{
    ModelPricing, ModelUsage, OverviewResponse, ProjectUsage, SessionChildRow, SessionRow,
    SyncSummary, TrendPoint, UsageMetrics,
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
                        e.input_tokens, e.cache_read_tokens, e.output_tokens, e.tool_calls_count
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
                ))
            })
            .map_err(|e| format!("读取总览结果失败: {e}"))?;

        let mut summary = UsageMetrics::default();
        let mut root_sessions: HashSet<String> = HashSet::new();
        let mut active_days: HashSet<String> = HashSet::new();
        let mut buckets: BTreeMap<String, TrendPoint> = BTreeMap::new();

        for row in rows.flatten() {
            let (root_id, local_date, local_month, model, inp, cache, out, tools) = row;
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

        Ok(OverviewResponse {
            summary,
            session_count: root_sessions.len() as u64,
            active_days: active_days.len() as u64,
            trend: buckets.into_values().collect(),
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
                children: Vec::new(),
                subagent_count: 0,
                side_question_count: 0,
            });

            add_metrics(&mut bucket.total_metrics, &agg.metrics);
            bucket.models.extend(agg.models.iter().cloned());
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

            result.push((
                bucket.max_ts,
                SessionRow {
                    conversation_id: root_id,
                    title,
                    project_name,
                    project_path,
                    models,
                    last_active_at: self.format_local_datetime(bucket.max_ts),
                    subagent_count: bucket.subagent_count,
                    side_question_count: bucket.side_question_count,
                    total_metrics: bucket.total_metrics,
                    own_metrics: bucket.own_metrics,
                    children: bucket.children,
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
fn iso_week_bucket(date_str: &str) -> String {
    if let Ok(d) = NaiveDate::parse_from_str(date_str, "%Y-%m-%d") {
        let iso = d.iso_week();
        format!("{:04}-W{:02}", iso.year(), iso.week())
    } else {
        date_str.to_string()
    }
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
