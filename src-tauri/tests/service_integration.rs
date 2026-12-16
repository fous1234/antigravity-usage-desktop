use antigravity_usage_desktop_lib::models::ModelPricing;
use antigravity_usage_desktop_lib::service::UsageService;
use antigravity_usage_desktop_lib::settings::default_model_pricing;
use rusqlite::Connection;
use std::fs;
use std::path::Path;
use tempfile::tempdir;

/// 在模拟 Antigravity 目录中写入指定会话的 transcript.jsonl
fn write_transcript(data_dir: &Path, conv_id: &str, lines: &[&str]) {
    let log_dir = data_dir
        .join("brain")
        .join(conv_id)
        .join(".system_generated")
        .join("logs");
    fs::create_dir_all(&log_dir).unwrap();
    fs::write(log_dir.join("transcript.jsonl"), lines.join("\n")).unwrap();
}

/// 构造模拟 WAL 模式的 conversation_summaries.db
fn create_mock_metadata_db(data_dir: &Path) {
    let db_path = data_dir.join("conversation_summaries.db");
    let conn = Connection::open(&db_path).unwrap();
    conn.execute_batch(
        "
        PRAGMA journal_mode = WAL;
        CREATE TABLE conversation_summaries (
            conversation_id TEXT PRIMARY KEY,
            title TEXT,
            preview TEXT,
            workspace_uris TEXT,
            parent_conversation_id TEXT,
            nesting_depth INTEGER,
            agent_name TEXT,
            last_modified_time TEXT
        );
        CREATE TABLE conversation_parents (
            conversation_id TEXT PRIMARY KEY,
            parent_id TEXT NOT NULL
        ) WITHOUT ROWID;

        -- 主会话 1：有标题与工作区
        INSERT INTO conversation_summaries VALUES (
            'root-1', '重构登录模块', '请帮我重构', '[\"file:///d%3A/develop/program/demo-app\"]',
            '', 0, '', '2026-12-12 20:00:00+00:00'
        );
        -- 子智能体 1：归属 root-1
        INSERT INTO conversation_summaries VALUES (
            'sub-1', '', '', '[\"file:///d%3A/develop/program/demo-app\"]',
            'root-1', 1, 'Codebase Researcher', '2026-12-12 20:01:00+00:00'
        );
        -- 二级嵌套子智能体：归属 sub-1 -> 最终折叠到 root-1
        INSERT INTO conversation_summaries VALUES (
            'sub-2', '', '', '',
            'sub-1', 2, 'Deep Scanner', '2026-12-12 20:02:00+00:00'
        );
        -- 主会话 2：title 为空，应回退 preview
        INSERT INTO conversation_summaries VALUES (
            'root-2', '', '这是用来兜底的预览标题内容', '[\"file:///d%3A/develop/program/other-proj\"]',
            '', 0, '', '2026-12-13 05:00:00+00:00'
        );
        -- 侧边追问：仅在 conversation_parents 中，指向 root-1
        INSERT INTO conversation_parents VALUES ('side-1', 'root-1');
        ",
    )
    .unwrap();
}

#[test]
fn parses_aggregates_folds_children_and_splits_local_timezone() {
    let temp = tempdir().unwrap();
    let data_dir = temp.path().join("antigravity");
    let cache_db = temp.path().join("cache").join("usage_cache.db");
    fs::create_dir_all(&data_dir).unwrap();
    create_mock_metadata_db(&data_dir);

    // 2026-12-12T19:30:00Z 在 UTC+8 下应归入 2026-12-13
    write_transcript(
        &data_dir,
        "root-1",
        &[
            r#"{"type":"USER_INPUT","created_at":"2026-12-12T19:29:00Z","content":"hi"}"#,
            r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-12T19:30:00Z","model":"gemini-4-neon-medium","input_tokens":1000,"cache_read_tokens":3000,"output_tokens":500,"tool_calls":[{"name":"read_file"}]}"#,
            // 坏 JSON 行与缺字段行，应跳过且不阻断
            r#"{broken json"#,
            r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-12T19:31:00Z","model":"gemini-4-neon-medium"}"#,
        ],
    );
    // sub-1 与 sub-2（UTC 2026-12-12T10:00:00Z 在 UTC+8 仍为 2026-12-12）
    write_transcript(
        &data_dir,
        "sub-1",
        &[
            r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-12T10:00:00Z","model":"gemini-4-hydrogen-medium","input_tokens":400,"cache_read_tokens":600,"output_tokens":200}"#,
        ],
    );
    write_transcript(
        &data_dir,
        "sub-2",
        &[
            r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-12T10:05:00Z","model":"gemini-4-hydrogen-medium","input_tokens":100,"cache_read_tokens":0,"output_tokens":50}"#,
        ],
    );
    // 侧边追问 side-1（继承 root-1 的项目与归属）
    write_transcript(
        &data_dir,
        "side-1",
        &[
            r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-12T19:40:00Z","model":"gemini-4-neon-medium","input_tokens":200,"cache_read_tokens":800,"output_tokens":100}"#,
        ],
    );
    // root-2（标题为空，应回退 preview）
    write_transcript(
        &data_dir,
        "root-2",
        &[
            r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-13T05:00:00Z","model":"gemini-4-neon-medium","input_tokens":500,"cache_read_tokens":500,"output_tokens":250}"#,
        ],
    );

    // 固定注入 UTC+8（+28800 秒）
    let service = UsageService::with_timezone_offset(cache_db, 8 * 3600);
    let pricing = default_model_pricing();
    let sync = service.sync(&data_dir, false).unwrap();

    assert_eq!(sync.total_files, 5);
    assert_eq!(sync.parsed_files, 5);
    assert_eq!(sync.skipped_bad_lines, 2);
    assert!(sync.metadata_available);

    // 验证总览指标与公式：
    // input = 1000+400+100+200+500 = 2200
    // cache = 3000+600+0+800+500 = 4900
    // total_input = 7100, output = 500+200+50+100+250 = 1100, total = 8200
    let overview = service.get_overview(None, None, "day", &pricing).unwrap();
    assert_eq!(overview.summary.calls, 5);
    assert_eq!(overview.summary.input_tokens, 2200);
    assert_eq!(overview.summary.cache_read_tokens, 4900);
    assert_eq!(overview.summary.total_input_tokens, 7100);
    assert_eq!(overview.summary.output_tokens, 1100);
    assert_eq!(overview.summary.total_tokens, 8200);
    assert_eq!(overview.summary.tool_calls, 1);
    assert!((overview.summary.cache_hit_rate - (4900.0 / 7100.0)).abs() < 1e-6);
    // 5 个会话目录折叠为 2 个根主会话
    assert_eq!(overview.session_count, 2);
    // 本地时区 UTC+8 下切分为 2026-12-12 与 2026-12-13 两天
    assert_eq!(overview.active_days, 2);
    assert_eq!(overview.trend.len(), 2);
    assert_eq!(overview.trend[0].bucket, "2026-12-12");
    assert_eq!(overview.trend[0].total_tokens, 1350); // sub-1(1200) + sub-2(150)
    assert_eq!(overview.trend[1].bucket, "2026-12-13");
    assert_eq!(overview.trend[1].total_tokens, 6850); // root-1(4500) + side-1(1100) + root-2(1250)

    // 验证项目维度聚合（sub-2 与 side-1 均正确继承 demo-app）
    let projects = service.get_project_breakdown(None, None, &pricing).unwrap();
    assert_eq!(projects.len(), 2);
    assert_eq!(projects[0].project_name, "demo-app");
    assert_eq!(projects[0].session_count, 1);
    assert_eq!(projects[0].metrics.total_tokens, 6950);
    assert_eq!(projects[1].project_name, "other-proj");
    assert_eq!(projects[1].metrics.total_tokens, 1250);

    // 验证会话折叠与子智能体展开
    let sessions = service
        .get_sessions(None, None, None, "tokens", &pricing)
        .unwrap();
    assert_eq!(sessions.len(), 2);
    assert_eq!(sessions[0].conversation_id, "root-1");
    assert_eq!(sessions[0].title, "重构登录模块");
    assert_eq!(sessions[0].subagent_count, 2);
    assert_eq!(sessions[0].side_question_count, 1);
    assert_eq!(sessions[0].children.len(), 3);
    assert_eq!(sessions[0].own_metrics.total_tokens, 4500);
    assert_eq!(sessions[0].total_metrics.total_tokens, 6950);

    // 验证 title 为空时回退 preview
    assert_eq!(sessions[1].conversation_id, "root-2");
    assert_eq!(sessions[1].title, "这是用来兜底的预览标题内容");
}

#[test]
fn incremental_sync_skips_unchanged_updates_appended_and_cleans_removed() {
    let temp = tempdir().unwrap();
    let data_dir = temp.path().join("antigravity");
    let cache_db = temp.path().join("cache").join("usage_cache.db");
    fs::create_dir_all(&data_dir).unwrap();

    write_transcript(
        &data_dir,
        "conv-a",
        &[
            r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-13T01:00:00Z","model":"gemini-4-neon-medium","input_tokens":100,"cache_read_tokens":0,"output_tokens":50}"#,
        ],
    );
    write_transcript(
        &data_dir,
        "conv-b",
        &[
            r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-13T02:00:00Z","model":"gemini-4-neon-medium","input_tokens":200,"cache_read_tokens":0,"output_tokens":100}"#,
        ],
    );

    let service = UsageService::with_timezone_offset(cache_db, 8 * 3600);
    let pricing = default_model_pricing();

    // 首次全量
    let s1 = service.sync(&data_dir, false).unwrap();
    assert_eq!(s1.parsed_files, 2);
    assert_eq!(s1.skipped_files, 0);
    assert!(!s1.metadata_available); // 无 DB 时应平滑降级

    // 二次无改动：应全部跳过
    let s2 = service.sync(&data_dir, false).unwrap();
    assert_eq!(s2.parsed_files, 0);
    assert_eq!(s2.skipped_files, 2);

    // 给 conv-a 追加一轮，并删除 conv-b
    write_transcript(
        &data_dir,
        "conv-a",
        &[
            r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-13T01:00:00Z","model":"gemini-4-neon-medium","input_tokens":100,"cache_read_tokens":0,"output_tokens":50}"#,
            r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-13T03:00:00Z","model":"gemini-4-neon-medium","input_tokens":300,"cache_read_tokens":100,"output_tokens":50}"#,
        ],
    );
    fs::remove_dir_all(data_dir.join("brain").join("conv-b")).unwrap();

    let s3 = service.sync(&data_dir, false).unwrap();
    assert_eq!(s3.parsed_files, 1);
    assert_eq!(s3.removed_files, 1);

    // 验证不重复累加且已清理 conv-b
    let overview = service.get_overview(None, None, "day", &pricing).unwrap();
    assert_eq!(overview.summary.calls, 2);
    assert_eq!(overview.summary.total_tokens, 600);

    // 验证自定义单价覆盖生效
    let custom_pricing = vec![ModelPricing {
        model_pattern: "gemini-4-neon".to_string(),
        input_per_million: 10.0,
        cache_read_per_million: 2.0,
        output_per_million: 20.0,
    }];
    let models = service
        .get_model_breakdown(None, None, &custom_pricing)
        .unwrap();
    assert_eq!(models.len(), 1);
    assert!(models[0].pricing_matched);
    // 400*10/1e6 + 100*2/1e6 + 100*20/1e6 = 0.004 + 0.0002 + 0.002 = 0.0062
    assert!((models[0].metrics.estimated_cost_usd - 0.0062).abs() < 1e-9);
}

#[test]
fn empty_workspace_uris_json_array_falls_back_to_unassigned_project() {
    let temp = tempdir().unwrap();
    let data_dir = temp.path().join("antigravity");
    let cache_db = temp.path().join("cache").join("usage_cache.db");
    fs::create_dir_all(&data_dir).unwrap();

    let conn = Connection::open(data_dir.join("conversation_summaries.db")).unwrap();
    conn.execute_batch(
        "
        PRAGMA journal_mode = WAL;
        CREATE TABLE conversation_summaries (
            conversation_id TEXT PRIMARY KEY,
            title TEXT,
            preview TEXT,
            workspace_uris TEXT,
            parent_conversation_id TEXT,
            nesting_depth INTEGER,
            agent_name TEXT,
            last_modified_time TEXT
        );
        INSERT INTO conversation_summaries VALUES (
            'empty-ws-conv', '空工作区会话', '', '[]', '', 0, '', '2026-12-13 01:00:00+00:00'
        );
        INSERT INTO conversation_summaries VALUES (
            'blank-item-ws-conv', '空元素工作区会话', '', '[\"   \"]', '', 0, '', '2026-12-13 01:05:00+00:00'
        );
        ",
    )
    .unwrap();

    write_transcript(
        &data_dir,
        "empty-ws-conv",
        &[r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-13T01:00:00Z","model":"gemini-4-neon-medium","input_tokens":100,"cache_read_tokens":0,"output_tokens":50}"#],
    );
    write_transcript(
        &data_dir,
        "blank-item-ws-conv",
        &[r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-13T01:05:00Z","model":"gemini-4-neon-medium","input_tokens":100,"cache_read_tokens":0,"output_tokens":50}"#],
    );

    let service = UsageService::with_timezone_offset(cache_db, 8 * 3600);
    let pricing = default_model_pricing();
    service.sync(&data_dir, false).unwrap();

    let projects = service.get_project_breakdown(None, None, &pricing).unwrap();
    assert_eq!(projects.len(), 1, "实际项目列表: {:?}", projects);
    assert_eq!(projects[0].project_name, "未归类工作区");
    assert_eq!(projects[0].project_path, "");

    let sessions = service
        .get_sessions(None, None, None, "time", &pricing)
        .unwrap();
    assert!(sessions.iter().all(|s| s.project_name == "未归类工作区" && s.project_path.is_empty()));
}

#[test]
fn settings_backward_compatibility_defaults() {
    let temp = tempdir().unwrap();
    // 模拟 v0.1.0 旧版 settings.json（缺少 closeToTray / autoWatchEnabled 字段）
    let legacy_json = r#"{
        "customDataDir": null,
        "theme": "dark",
        "showEstimatedCost": false,
        "modelPricing": []
    }"#;
    fs::write(temp.path().join("settings.json"), legacy_json).unwrap();

    let loaded = antigravity_usage_desktop_lib::settings::load_settings(temp.path());
    assert_eq!(loaded.theme, "dark");
    assert_eq!(loaded.language, "zh-CN", "旧配置升级后应默认简体中文");
    assert!(!loaded.show_estimated_cost);
    assert!(loaded.close_to_tray, "旧配置升级后应默认开启关闭到托盘");
    assert!(loaded.auto_watch_enabled, "旧配置升级后应默认开启后台监听");
    assert!(!loaded.model_pricing.is_empty(), "空单价表应自动补齐默认单价");
}

#[test]
fn debounced_watcher_coalesces_writes_and_syncs() {
    use antigravity_usage_desktop_lib::watcher::DebouncedWatcher;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;
    use std::time::Duration;

    let temp = tempdir().unwrap();
    let data_dir = temp.path().join("antigravity");
    let cache_db = temp.path().join("cache.db");
    fs::create_dir_all(data_dir.join("brain/conv-watch/.system_generated/logs")).unwrap();

    let service = Arc::new(UsageService::with_timezone_offset(cache_db, 8 * 3600));
    let trigger_count = Arc::new(AtomicUsize::new(0));

    let svc_cb = Arc::clone(&service);
    let dir_cb = data_dir.clone();
    let cnt_cb = Arc::clone(&trigger_count);

    let mut watcher = DebouncedWatcher::start(
        data_dir.clone(),
        Duration::from_millis(180),
        move || {
            svc_cb.sync(&dir_cb, false).unwrap();
            cnt_cb.fetch_add(1, Ordering::SeqCst);
        },
    )
    .unwrap();

    // 连续快速写入 3 次日志（间隔远小于 180ms 防抖窗口）
    let log_path = data_dir.join("brain/conv-watch/.system_generated/logs/transcript.jsonl");
    let line1 = r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-13T01:00:00Z","model":"gemini-4-neon-medium","input_tokens":100,"cache_read_tokens":50,"output_tokens":20}"#;
    let line2 = r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-13T01:01:00Z","model":"gemini-4-neon-medium","input_tokens":200,"cache_read_tokens":100,"output_tokens":30}"#;
    let line3 = r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-13T01:02:00Z","model":"gemini-4-neon-medium","input_tokens":300,"cache_read_tokens":150,"output_tokens":50}"#;

    fs::write(&log_path, format!("{line1}\n")).unwrap();
    std::thread::sleep(Duration::from_millis(30));
    fs::write(&log_path, format!("{line1}\n{line2}\n")).unwrap();
    std::thread::sleep(Duration::from_millis(30));
    fs::write(&log_path, format!("{line1}\n{line2}\n{line3}\n")).unwrap();

    // 等待防抖触发并完成同步（最多等待 2 秒）
    for _ in 0..40 {
        if trigger_count.load(Ordering::SeqCst) > 0 {
            break;
        }
        std::thread::sleep(Duration::from_millis(50));
    }

    // 再额外等待一小段时间确认未反复触发
    std::thread::sleep(Duration::from_millis(250));
    watcher.stop();

    let count = trigger_count.load(Ordering::SeqCst);
    assert!(count >= 1 && count <= 2, "防抖合并后触发次数应为 1~2，实际为 {count}");

    let pricing = default_model_pricing();
    let overview = service.get_overview(None, None, "day", &pricing).unwrap();
    assert_eq!(overview.summary.calls, 3);
    assert_eq!(overview.summary.input_tokens, 600);
    assert_eq!(overview.summary.cache_read_tokens, 300);
    assert_eq!(overview.summary.output_tokens, 100);
    assert_eq!(overview.summary.total_tokens, 1000);
}

#[test]
fn budget_evaluation_and_deduplicated_alerts() {
    use antigravity_usage_desktop_lib::budget_export::{
        check_and_record_budget_alerts, evaluate_budget_on_date,
    };
    use antigravity_usage_desktop_lib::models::{AppSettings, BudgetSettings};
    use chrono::NaiveDate;

    let temp = tempdir().unwrap();
    let data_dir = temp.path().join("antigravity");
    let cache_db = temp.path().join("cache.db");
    let app_data_dir = temp.path().join("app_data");

    // 2026-12-13 UTC+8 当天消耗 850 tokens；本月 2026-12-01 还有 300 tokens（本月合计 1150）
    write_transcript(
        &data_dir,
        "conv-budget-day",
        &[
            r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-13T02:00:00Z","model":"gemini-4-neon-medium","input_tokens":500,"cache_read_tokens":250,"output_tokens":100}"#,
            r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-01T02:00:00Z","model":"gemini-4-neon-medium","input_tokens":200,"cache_read_tokens":50,"output_tokens":50}"#,
        ],
    );

    let service = UsageService::with_timezone_offset(cache_db, 8 * 3600);
    service.sync(&data_dir, false).unwrap();

    let mut settings = AppSettings::default();
    settings.budget = BudgetSettings {
        daily_metric: "tokens".to_string(),
        daily_limit: 1000.0, // 850 / 1000 = 85% -> warning
        monthly_metric: "tokens".to_string(),
        monthly_limit: 1000.0, // 1150 / 1000 = 115% -> exceeded
        enable_system_notification: true,
    };

    let today = NaiveDate::from_ymd_opt(2026, 12, 13).unwrap();
    let status = evaluate_budget_on_date(&service, &settings, today).unwrap();
    assert_eq!(status.daily.level, "warning");
    assert_eq!(status.daily.used as u64, 850);
    assert_eq!(status.monthly.level, "exceeded");
    assert_eq!(status.monthly.used as u64, 1150);

    // 首次检查：日 warning + 月 exceeded 均触发
    let first_alerts = check_and_record_budget_alerts(&app_data_dir, &status, "zh-CN");
    assert_eq!(first_alerts.len(), 2);

    // 同一天再次检查：完全去重，不再重复推送
    let second_alerts = check_and_record_budget_alerts(&app_data_dir, &status, "zh-CN");
    assert!(second_alerts.is_empty(), "同周期同级别不应重复推送");

    // 降低日上限使当日升级为 exceeded：应仅补发日 exceeded 通知
    settings.budget.daily_limit = 800.0;
    let upgraded_status = evaluate_budget_on_date(&service, &settings, today).unwrap();
    assert_eq!(upgraded_status.daily.level, "exceeded");
    let third_alerts = check_and_record_budget_alerts(&app_data_dir, &upgraded_status, "zh-CN");
    assert_eq!(third_alerts.len(), 1);
    assert_eq!(third_alerts[0].period, "daily");
    assert_eq!(third_alerts[0].level, "exceeded");
}

#[test]
fn export_csv_with_bom_escaping_and_markdown_report() {
    use antigravity_usage_desktop_lib::budget_export::export_report_to_path;

    let temp = tempdir().unwrap();
    let data_dir = temp.path().join("antigravity");
    let cache_db = temp.path().join("cache.db");
    fs::create_dir_all(&data_dir).unwrap();

    // 构造含逗号和双引号的会话标题验证 RFC 4180 转义
    let conn = Connection::open(data_dir.join("conversation_summaries.db")).unwrap();
    conn.execute_batch(
        r#"
        PRAGMA journal_mode = WAL;
        CREATE TABLE conversation_summaries (
            conversation_id TEXT PRIMARY KEY,
            title TEXT,
            preview TEXT,
            workspace_uris TEXT,
            parent_conversation_id TEXT,
            nesting_depth INTEGER,
            agent_name TEXT,
            last_modified_time TEXT
        );
        INSERT INTO conversation_summaries VALUES (
            'conv-export-1', '修复 "CSV", 逗号转义', '', '["file:///D:/repo/demo-app"]', '', 0, '', '2026-12-13 02:00:00+00:00'
        );
        "#,
    )
    .unwrap();

    write_transcript(
        &data_dir,
        "conv-export-1",
        &[r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-13T02:00:00Z","model":"gemini-4-neon-medium","input_tokens":1000,"cache_read_tokens":4000,"output_tokens":500}"#],
    );

    let service = UsageService::with_timezone_offset(cache_db, 8 * 3600);
    let pricing = default_model_pricing();
    service.sync(&data_dir, false).unwrap();

    // 1. 导出会话明细 CSV（校验 UTF-8 BOM 与 RFC 4180 转义）
    let csv_path = temp.path().join("sessions.csv");
    let csv_res = export_report_to_path(
        &service,
        &pricing,
        None,
        None,
        "csv-sessions",
        &csv_path,
        "zh-CN",
    )
    .unwrap();
    assert_eq!(csv_res.rows, 1);
    let csv_raw = fs::read_to_string(&csv_path).unwrap();
    assert!(csv_raw.starts_with('\u{FEFF}'), "CSV 必须以 UTF-8 BOM 开头");
    assert!(
        csv_raw.contains("\"修复 \"\"CSV\"\", 逗号转义\""),
        "含逗号与双引号的标题应按 RFC 4180 正确转义，实际: {csv_raw}"
    );
    assert!(csv_raw.contains("demo-app"));
    assert!(csv_raw.contains("5500"));

    // 2. 导出 Markdown 完整报告（校验中英文输出结构）
    let md_path = temp.path().join("report.md");
    let md_res = export_report_to_path(
        &service,
        &pricing,
        Some("2026-12-01"),
        Some("2026-12-31"),
        "markdown",
        &md_path,
        "zh-CN",
    )
    .unwrap();
    assert_eq!(md_res.rows, 1);
    let md_raw = fs::read_to_string(&md_path).unwrap();
    assert!(md_raw.contains("# Antigravity 用量统计报告"));
    assert!(md_raw.contains("2026-12-01 ~ 2026-12-31"));
    assert!(md_raw.contains("| 总 Token | 5500 |"));
    assert!(md_raw.contains("demo-app"));
    assert!(md_raw.contains("gemini-4-neon-medium"));
}

#[test]
fn v03_settings_backward_compat_and_tray_tooltip_formatting() {
    use antigravity_usage_desktop_lib::budget_export::format_tray_tooltip;
    use antigravity_usage_desktop_lib::models::{AppSettings, BudgetPeriodStatus};

    // 模拟 v0.2.0 持久化设置（不含 launchAtLogin / startMinimized）
    let v02_json = r#"{
        "customDataDir": null,
        "theme": "dark",
        "language": "en-US",
        "showEstimatedCost": false,
        "closeToTray": true,
        "autoWatchEnabled": true,
        "modelPricing": []
    }"#;
    let parsed: AppSettings = serde_json::from_str(v02_json).unwrap();
    assert!(!parsed.launch_at_login, "旧版设置反序列化后开机自启应默认关闭");
    assert!(parsed.start_minimized, "旧版设置反序列化后自启静默最小化应默认开启");
    assert!(parsed.auto_check_updates, "旧版设置反序列化后启动自动检查更新应默认开启");

    // 托盘悬浮摘要：中文 + 显示费用 + 日预算正常进度
    let daily_warn = BudgetPeriodStatus {
        enabled: true,
        metric: "tokens".to_string(),
        limit: 2_000_000.0,
        used: 1_250_000.0,
        ratio: 0.625,
        level: "normal".to_string(),
        period_key: "2026-12-13".to_string(),
    };
    let zh_tip = format_tray_tooltip(1_250_000, 2.4, true, &daily_warn, "zh-CN");
    assert!(zh_tip.contains("今日: 1.25M Token"));
    assert!(zh_tip.contains("$2.40"));
    assert!(zh_tip.contains("日预算 63%"));

    // 托盘悬浮摘要：英文 + 隐藏费用 + 日预算超限
    let daily_exceeded = BudgetPeriodStatus {
        enabled: true,
        metric: "cost".to_string(),
        limit: 5.0,
        used: 6.0,
        ratio: 1.2,
        level: "exceeded".to_string(),
        period_key: "2026-12-13".to_string(),
    };
    let en_tip = format_tray_tooltip(520_000, 6.0, false, &daily_exceeded, "en-US");
    assert!(en_tip.contains("Today: 520.0K tokens"));
    assert!(!en_tip.contains("$6.00"), "隐藏费用时不应显示金额");
    assert!(en_tip.contains("Daily budget 120% Exceeded"));
}

#[test]
fn project_drilldown_session_turns_tool_names_privacy_and_path_guard() {
    use antigravity_usage_desktop_lib::service::validate_session_log_path;

    let temp = tempdir().unwrap();
    let data_dir = temp.path().join("antigravity");
    let cache_db = temp.path().join("cache.db");

    // 构造两个不同项目的会话，并在日志中埋入敏感 Prompt 正文与工具调用
    write_transcript(
        &data_dir,
        "conv-alpha",
        &[
            r#"{"type":"USER_MESSAGE","text":"SECRET_PROMPT_DO_NOT_LEAK_12345"}"#,
            r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-12T03:00:00Z","model":"gemini-4-neon-medium","input_tokens":400,"cache_read_tokens":200,"output_tokens":100,"status":"OK","text":"SECRET_ASSISTANT_REPLY_67890","tool_calls":[{"name":"read_file","arguments":{"path":"secret.env"}},{"function":{"name":"run_command"}}]}"#,
            r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-13T04:00:00Z","model":"gemini-4-neon-medium","input_tokens":300,"cache_read_tokens":100,"output_tokens":50,"status":"OK","tool_calls":[]}"#,
        ],
    );
    write_transcript(
        &data_dir,
        "conv-beta",
        &[
            r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-13T05:00:00Z","model":"gemini-4-hydrogen","input_tokens":500,"cache_read_tokens":0,"output_tokens":100,"status":"OK"}"#,
        ],
    );

    let meta_conn = Connection::open(data_dir.join("conversation_summaries.db")).unwrap();
    meta_conn
        .execute_batch(
            "
            PRAGMA journal_mode = WAL;
            CREATE TABLE conversation_summaries (
                conversation_id TEXT PRIMARY KEY,
                title TEXT,
                preview TEXT,
                workspace_uris TEXT,
                parent_conversation_id TEXT,
                nesting_depth INTEGER,
                agent_name TEXT,
                last_modified_time TEXT
            );
            INSERT INTO conversation_summaries VALUES (
                'conv-alpha', 'Alpha Task', '', '[\"file:///d:/work/project-alpha\"]',
                '', 0, '', '2026-12-13 04:00:00+00:00'
            );
            INSERT INTO conversation_summaries VALUES (
                'conv-beta', 'Beta Task', '', '[\"file:///d:/work/project-beta\"]',
                '', 0, '', '2026-12-13 05:00:00+00:00'
            );
            ",
        )
        .unwrap();
    drop(meta_conn);

    let service = UsageService::with_timezone_offset(cache_db, 8 * 3600);
    service.sync(&data_dir, false).unwrap();
    let pricing = default_model_pricing();

    // 1. 项目下钻：先通过项目汇总拿到实际规范化路径，再下钻并断言严格隔离 project-alpha
    let projects = service.get_project_breakdown(None, None, &pricing).unwrap();
    let alpha_proj = projects
        .iter()
        .find(|p| p.project_name == "project-alpha")
        .expect("应识别出 project-alpha");
    let alpha_detail = service
        .get_project_detail(&alpha_proj.project_path, None, None, "day", &pricing)
        .unwrap();
    assert_eq!(alpha_detail.project_name, "project-alpha");
    assert_eq!(alpha_detail.session_count, 1);
    assert_eq!(alpha_detail.active_days, 2);
    assert_eq!(alpha_detail.summary.total_tokens, 1150);
    assert_eq!(alpha_detail.trend.len(), 2);
    assert_eq!(alpha_detail.sessions.len(), 1);
    assert_eq!(alpha_detail.sessions[0].conversation_id, "conv-alpha");

    // 2. 会话详情：应返回逐轮时间线 + 精准工具名称，且绝不泄露任何敏感正文
    let sess_detail = service
        .get_session_detail(&data_dir, "conv-alpha", None, None, &pricing)
        .unwrap();
    assert!(sess_detail.log_exists);
    assert_eq!(sess_detail.turns.len(), 2);
    assert_eq!(
        sess_detail.turns[0].tool_names,
        vec!["read_file".to_string(), "run_command".to_string()]
    );
    assert!(sess_detail.turns[1].tool_names.is_empty());

    let serialized = serde_json::to_string(&sess_detail).unwrap();
    assert!(
        !serialized.contains("SECRET_PROMPT_DO_NOT_LEAK_12345"),
        "会话详情响应严禁泄露用户 Prompt 正文"
    );
    assert!(
        !serialized.contains("SECRET_ASSISTANT_REPLY_67890"),
        "会话详情响应严禁泄露模型回复正文"
    );
    assert!(
        !serialized.contains("secret.env"),
        "会话详情响应严禁泄露工具调用参数"
    );

    // 3. 删除原始 transcript.jsonl 后：仍能正常返回 SQLite 指标，log_exists=false 平滑降级
    let log_file = data_dir.join("brain/conv-alpha/.system_generated/logs/transcript.jsonl");
    fs::remove_file(&log_file).unwrap();
    let degraded = service
        .get_session_detail(&data_dir, "conv-alpha", None, None, &pricing)
        .unwrap();
    assert!(!degraded.log_exists);
    assert_eq!(degraded.turns.len(), 2);
    assert!(degraded.turns[0].tool_names.is_empty());

    // 4. 路径安全校验：拒绝路径穿越与非法会话 ID
    assert!(validate_session_log_path(&data_dir, "../etc/passwd").is_err());
    assert!(validate_session_log_path(&data_dir, "..\\secret").is_err());
    assert!(validate_session_log_path(&data_dir, "").is_err());
    assert!(validate_session_log_path(&data_dir, "conv-alpha").is_err()); // 已被删除
    assert!(validate_session_log_path(&data_dir, "conv-beta").is_ok());
}

#[test]
fn billing_breakdown_day_month_deltas_and_empty_range() {
    let temp = tempdir().unwrap();
    let data_dir = temp.path().join("antigravity");
    let cache_db = temp.path().join("cache.db");

    // 跨月与多日测试数据（UTC+8）：
    // 2026-11-30: 1000 tokens
    // 2026-12-01: 2000 tokens (+100% 环比)
    // 2026-12-02: 1500 tokens (-25% 环比)
    write_transcript(
        &data_dir,
        "conv-bill-1",
        &[
            r#"{"type":"PLANNER_RESPONSE","created_at":"2026-11-30T02:00:00Z","model":"gemini-4-neon-medium","input_tokens":500,"cache_read_tokens":300,"output_tokens":200}"#,
            r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-01T02:00:00Z","model":"gemini-4-neon-medium","input_tokens":1000,"cache_read_tokens":600,"output_tokens":400}"#,
        ],
    );
    write_transcript(
        &data_dir,
        "conv-bill-2",
        &[
            r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-02T03:00:00Z","model":"gemini-4-neon-medium","input_tokens":750,"cache_read_tokens":450,"output_tokens":300}"#,
        ],
    );

    let service = UsageService::with_timezone_offset(cache_db, 8 * 3600);
    service.sync(&data_dir, false).unwrap();
    let pricing = default_model_pricing();

    // 1. 按日账单汇总与总览一致，且倒序、峰值、环比准确
    let overview = service.get_overview(None, None, "day", &pricing).unwrap();
    let daily = service
        .get_billing_breakdown(None, None, "day", &pricing)
        .unwrap();
    assert_eq!(daily.period, "day");
    assert_eq!(daily.summary.total_tokens, overview.summary.total_tokens);
    assert_eq!(daily.active_periods, 3);
    assert_eq!(daily.avg_tokens_per_period, 1500);
    assert_eq!(daily.peak_bucket.as_deref(), Some("2026-12-01"));
    assert_eq!(daily.peak_tokens, 2000);
    assert_eq!(daily.rows.len(), 3);

    // 倒序：2026-12-02 -> 2026-12-01 -> 2026-11-30
    assert_eq!(daily.rows[0].bucket, "2026-12-02");
    assert!(!daily.rows[0].is_peak);
    assert!((daily.rows[0].token_delta_ratio.unwrap() - (-0.25)).abs() < 1e-6);

    assert_eq!(daily.rows[1].bucket, "2026-12-01");
    assert!(daily.rows[1].is_peak);
    assert!((daily.rows[1].token_delta_ratio.unwrap() - 1.0).abs() < 1e-6);

    assert_eq!(daily.rows[2].bucket, "2026-11-30");
    assert!(!daily.rows[2].is_peak);
    assert!(daily.rows[2].token_delta_ratio.is_none());

    // 2. 按月账单：2026-12 (3500) vs 2026-11 (1000) => +250%
    let monthly = service
        .get_billing_breakdown(None, None, "month", &pricing)
        .unwrap();
    assert_eq!(monthly.period, "month");
    assert_eq!(monthly.active_periods, 2);
    assert_eq!(monthly.peak_bucket.as_deref(), Some("2026-12"));
    assert_eq!(monthly.rows.len(), 2);
    assert_eq!(monthly.rows[0].bucket, "2026-12");
    assert_eq!(monthly.rows[0].metrics.total_tokens, 3500);
    assert!((monthly.rows[0].token_delta_ratio.unwrap() - 2.5).abs() < 1e-6);
    assert_eq!(monthly.rows[1].bucket, "2026-11");
    assert!(monthly.rows[1].token_delta_ratio.is_none());

    // 3. 自定义日期区间与空区间不除零
    let ranged = service
        .get_billing_breakdown(Some("2026-12-01"), Some("2026-12-01"), "day", &pricing)
        .unwrap();
    assert_eq!(ranged.rows.len(), 1);
    assert_eq!(ranged.rows[0].bucket, "2026-12-01");
    assert!(ranged.rows[0].is_peak);
    assert!(ranged.rows[0].token_delta_ratio.is_none());

    let empty = service
        .get_billing_breakdown(Some("2027-01-01"), Some("2027-01-31"), "day", &pricing)
        .unwrap();
    assert_eq!(empty.active_periods, 0);
    assert_eq!(empty.avg_tokens_per_period, 0);
    assert_eq!(empty.avg_cost_per_period, 0.0);
    assert!(empty.peak_bucket.is_none());
    assert!(empty.rows.is_empty());
}

#[test]
fn quota_5h_windows_daily_accumulation_midnight_split_and_calibration() {
    use antigravity_usage_desktop_lib::models::QuotaSettings;
    use chrono::DateTime;

    let temp = tempdir().unwrap();
    let data_dir = temp.path().join("antigravity");
    let cache_db = temp.path().join("cache.db");

    // 全部按 UTC+8 构造精确时间场景：
    // 1) 2026-12-07（周一）09:00 和 11:00：同一 5h 窗口（09:00 ~ 14:00），共 500,000 tokens
    // 2) 2026-12-07（周一）15:00：间隔已超 5h，开启第 2 个窗口（15:00 ~ 20:00），600,000 tokens
    //    => 当日两段分别消耗 50% 与 60%，当日累计严格为 110% (1.10)
    // 3) 2026-12-07（周一）23:30 + 2026-12-08（周二）01:00：跨午夜单窗口（23:30 ~ 次日 04:30）
    //    周一贡献 200,000 tokens，周二贡献 300,000 tokens（整窗共 500,000 tokens）
    write_transcript(
        &data_dir,
        "conv-quota-1",
        &[
            r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-07T01:00:00Z","model":"gemini-4-neon-medium","input_tokens":300000,"cache_read_tokens":0,"output_tokens":0}"#,
            r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-07T03:00:00Z","model":"gemini-4-neon-medium","input_tokens":200000,"cache_read_tokens":0,"output_tokens":0}"#,
            r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-07T07:00:00Z","model":"gemini-4-neon-medium","input_tokens":600000,"cache_read_tokens":0,"output_tokens":0}"#,
        ],
    );
    write_transcript(
        &data_dir,
        "conv-quota-2",
        &[
            r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-07T15:30:00Z","model":"gemini-4-neon-medium","input_tokens":200000,"cache_read_tokens":0,"output_tokens":0}"#,
            r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-07T17:00:00Z","model":"gemini-4-neon-medium","input_tokens":300000,"cache_read_tokens":0,"output_tokens":0}"#,
        ],
    );

    let service = UsageService::with_timezone_offset(cache_db, 8 * 3600);
    service.sync(&data_dir, false).unwrap();
    let pricing = default_model_pricing();

    // 场景 A：按 tokens 口径，单次 5h 基准 = 1,000,000 tokens，周基准 = 3,200,000 tokens
    // 注入参考时间：2026-12-08 02:30 (UTC+8 => 2026-12-07T18:30:00Z)，处于跨午夜活跃窗口内（剩余 2 小时 = 7200 秒）
    let active_now_ms = DateTime::parse_from_rfc3339("2026-12-07T18:30:00Z")
        .unwrap()
        .timestamp_millis();
    let quota_tokens = QuotaSettings {
        metric: "tokens".to_string(),
        window_5h_limit: 1_000_000.0,
        weekly_limit: 3_200_000.0,
    };

    let res = service
        .get_quota_summary_at(None, None, &quota_tokens, &pricing, active_now_ms)
        .unwrap();

    assert_eq!(res.metric, "tokens");
    assert!(res.window_5h_configured);
    assert!(res.weekly_configured);

    // 应切分为 3 个独立 5 小时窗口（倒序排列：跨午夜窗口 -> 下午窗口 -> 上午窗口）
    assert_eq!(res.recent_windows.len(), 3);
    assert!(res.recent_windows[0].is_active);
    assert_eq!(res.recent_windows[0].total_tokens, 500_000);
    assert!((res.recent_windows[0].ratio.unwrap() - 0.5).abs() < 1e-6);

    assert!(!res.recent_windows[1].is_active);
    assert_eq!(res.recent_windows[1].total_tokens, 600_000);
    assert!((res.recent_windows[1].ratio.unwrap() - 0.6).abs() < 1e-6);

    assert!(!res.recent_windows[2].is_active);
    assert_eq!(res.recent_windows[2].total_tokens, 500_000);
    assert!((res.recent_windows[2].ratio.unwrap() - 0.5).abs() < 1e-6);

    // 当前活跃窗口倒计时应为 7200 秒（02:30 到 04:30）
    assert!(res.current_window.active);
    assert_eq!(res.current_window.remaining_seconds, 7200);
    assert_eq!(res.current_window.total_tokens, 500_000);
    assert!((res.current_window.ratio.unwrap() - 0.5).abs() < 1e-6);

    // 跨午夜按日归属：
    // 2026-12-08（今日）仅计入 01:00 的 300,000 => 30%（涉及 1 个窗口）
    assert_eq!(res.today.date, "2026-12-08");
    assert_eq!(res.today.window_count, 1);
    assert_eq!(res.today.total_tokens, 300_000);
    assert!((res.today.ratio.unwrap() - 0.3).abs() < 1e-6);

    // 2026-12-07 计入 500k + 600k + 200k = 1,300,000 => 130%（单日累计超 100%，涉及 3 个窗口）
    let day_07 = res
        .daily_quota
        .iter()
        .find(|d| d.date == "2026-12-07")
        .expect("应包含 2026-12-07");
    assert_eq!(day_07.window_count, 3);
    assert_eq!(day_07.total_tokens, 1_300_000);
    assert!((day_07.ratio.unwrap() - 1.3).abs() < 1e-6);

    // 自然周（2026-12-07 ~ 2026-12-13）总计 1,600,000 / 3,200,000 => 50%
    assert_eq!(res.current_week.start_date, "2026-12-07");
    assert_eq!(res.current_week.end_date, "2026-12-13");
    assert_eq!(res.current_week.total_tokens, 1_600_000);
    assert!((res.current_week.ratio.unwrap() - 0.5).abs() < 1e-6);

    // 历史峰值校准建议：5h 最高为 600,000 tokens，自然周最高为 1,600,000 tokens
    assert_eq!(res.calibration.peak_window_5h_tokens, 600_000);
    assert_eq!(res.calibration.peak_weekly_tokens, 1_600_000);
    assert!(res.calibration.peak_window_5h_range.is_some());
    assert!(res.calibration.peak_week_key.is_some());

    // 场景 B：超时失活（05:00 已过 04:30）+ cost 口径切换（gemini-4-neon 输入单价 $1.25/M）
    let expired_now_ms = DateTime::parse_from_rfc3339("2026-12-07T21:00:00Z")
        .unwrap()
        .timestamp_millis();
    let quota_cost = QuotaSettings {
        metric: "cost".to_string(),
        window_5h_limit: 1.0, // $1.00
        weekly_limit: 4.0,    // $4.00
    };
    let res_cost = service
        .get_quota_summary_at(Some("2026-12-07"), Some("2026-12-07"), &quota_cost, &pricing, expired_now_ms)
        .unwrap();
    assert!(!res_cost.current_window.active);
    assert_eq!(res_cost.current_window.remaining_seconds, 0);
    assert_eq!(res_cost.current_window.used_value, 0.0);
    // 1.6M * $1.25/M = $2.00 => 周额度 $2.00 / $4.00 = 50%
    assert!((res_cost.current_week.estimated_cost_usd - 2.0).abs() < 1e-6);
    assert!((res_cost.current_week.ratio.unwrap() - 0.5).abs() < 1e-6);
    // 仅筛选 2026-12-07 时，daily_quota 仅返回 1 行
    assert_eq!(res_cost.daily_quota.len(), 1);
    assert_eq!(res_cost.daily_quota[0].date, "2026-12-07");

    // 场景 C：未手动配置基准（limit = 0）时自动采用历史峰值作为有效基准，开箱即有估算占比
    let unconfigured = service
        .get_quota_summary_at(None, None, &QuotaSettings::default(), &pricing, active_now_ms)
        .unwrap();
    assert!(!unconfigured.window_5h_configured);
    assert!(!unconfigured.weekly_configured);
    assert!(unconfigured.window_5h_is_auto);
    assert!(unconfigured.weekly_is_auto);
    // 默认 cost 口径：5h 最高窗 600k * $1.25/M = $0.75；周最高 1.6M * $1.25/M = $2.00
    assert!((unconfigured.effective_window_5h_limit - 0.75).abs() < 1e-6);
    assert!((unconfigured.effective_weekly_limit - 2.0).abs() < 1e-6);
    assert!((unconfigured.current_window.ratio.unwrap() - (0.625 / 0.75)).abs() < 1e-6);
    assert!((unconfigured.current_week.ratio.unwrap() - 1.0).abs() < 1e-6);
}

#[test]
fn billing_quota_ratios_and_session_cross_window_slices() {
    use antigravity_usage_desktop_lib::models::QuotaSettings;

    let temp = tempdir().unwrap();
    let data_dir = temp.path().join("antigravity");
    let cache_db = temp.path().join("cache.db");

    // 构造跨两个 5h 窗口的单条会话 conv-long：
    // 窗口 1（2026-12-07 09:00 ~ 14:00）：400,000 tokens
    // 窗口 2（2026-12-07 15:00 ~ 20:00）：600,000 tokens
    // 另加一条同日同窗口 2 的会话 conv-short（2026-12-07 16:00）：200,000 tokens
    write_transcript(
        &data_dir,
        "conv-long",
        &[
            r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-07T01:00:00Z","model":"gemini-4-neon-medium","input_tokens":400000,"cache_read_tokens":0,"output_tokens":0}"#,
            r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-07T07:00:00Z","model":"gemini-4-neon-medium","input_tokens":600000,"cache_read_tokens":0,"output_tokens":0}"#,
        ],
    );
    write_transcript(
        &data_dir,
        "conv-short",
        &[
            r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-07T08:00:00Z","model":"gemini-4-neon-medium","input_tokens":200000,"cache_read_tokens":0,"output_tokens":0}"#,
        ],
    );

    let service = UsageService::with_timezone_offset(cache_db, 8 * 3600);
    service.sync(&data_dir, false).unwrap();
    let pricing = default_model_pricing();
    let quota = QuotaSettings {
        metric: "tokens".to_string(),
        window_5h_limit: 1_000_000.0,
        weekly_limit: 2_000_000.0,
    };

    // 1. 按日/按月账单应返回准确的 five_hour_ratio 和 weekly_ratio
    // 当日总计 1,200,000 => 5h = 120% (1.2), 周 = 60% (0.6)
    let daily = service
        .get_billing_breakdown_with_quota(None, None, "day", &quota, &pricing)
        .unwrap();
    assert_eq!(daily.rows.len(), 1);
    assert!((daily.rows[0].five_hour_ratio.unwrap() - 1.2).abs() < 1e-6);
    assert!((daily.rows[0].weekly_ratio.unwrap() - 0.6).abs() < 1e-6);

    let monthly = service
        .get_billing_breakdown_with_quota(None, None, "month", &quota, &pricing)
        .unwrap();
    assert_eq!(monthly.rows.len(), 1);
    assert!((monthly.rows[0].five_hour_ratio.unwrap() - 1.2).abs() < 1e-6);
    assert!((monthly.rows[0].weekly_ratio.unwrap() - 0.6).abs() < 1e-6);

    // 2. 会话跨窗口切片、local_date 与 log_size_bytes
    let sessions = service
        .get_sessions_with_quota(None, None, None, "time", &quota, &pricing)
        .unwrap();
    assert_eq!(sessions.len(), 2);

    let long_sess = sessions
        .iter()
        .find(|s| s.conversation_id == "conv-long")
        .expect("应找到 conv-long");
    assert_eq!(long_sess.local_date, "2026-12-07");
    assert!(long_sess.log_size_bytes > 0);
    let q_long = long_sess.quota_usage.as_ref().expect("应含 quota_usage");
    assert_eq!(q_long.five_hour.len(), 2);
    // 窗口 1：用 40%，剩 60%
    assert!((q_long.five_hour[0].delta_ratio - 0.4).abs() < 1e-6);
    assert!((q_long.five_hour[0].remaining_ratio - 0.6).abs() < 1e-6);
    // 窗口 2：conv-long 在 15:00 触发，当时窗口累计 60%，剩 40%
    assert!((q_long.five_hour[1].delta_ratio - 0.6).abs() < 1e-6);
    assert!((q_long.five_hour[1].remaining_ratio - 0.4).abs() < 1e-6);
    // 周窗口：总计 1,000,000 / 2,000,000 = 50%
    assert_eq!(q_long.weekly.len(), 1);
    assert!((q_long.weekly[0].delta_ratio - 0.5).abs() < 1e-6);

    let short_sess = sessions
        .iter()
        .find(|s| s.conversation_id == "conv-short")
        .expect("应找到 conv-short");
    let q_short = short_sess.quota_usage.as_ref().expect("应含 quota_usage");
    assert_eq!(q_short.five_hour.len(), 1);
    // conv-short 在窗口 2 消耗 20%，结束后窗口累计 80%，剩余 20%
    assert!((q_short.five_hour[0].delta_ratio - 0.2).abs() < 1e-6);
    assert!((q_short.five_hour[0].remaining_ratio - 0.2).abs() < 1e-6);
}

#[test]
fn hourly_granularity_single_day_24h_padding_empty_day_and_multi_day_active_only() {
    let temp = tempdir().unwrap();
    let data_dir = temp.path().join("antigravity_hourly");
    fs::create_dir_all(&data_dir).unwrap();
    let cache_db = temp.path().join("hourly_cache.db");
    create_mock_metadata_db(&data_dir);

    // 固定使用 UTC+8 时区：
    // 2026-12-14T01:15:00Z -> 本地 2026-12-14 09:15 (09:00 桶)
    // 2026-12-14T01:45:00Z -> 本地 2026-12-14 09:45 (09:00 桶，与上一条合并)
    // 2026-12-14T06:20:00Z -> 本地 2026-12-14 14:20 (14:00 桶)
    // 2026-12-15T03:10:00Z -> 本地 2026-12-15 11:10 (次日 11:00 桶)
    write_transcript(
        &data_dir,
        "root-1",
        &[
            r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-14T01:15:00Z","model":"gemini-4-neon","input_tokens":1000,"cache_read_tokens":4000,"output_tokens":200}"#,
            r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-14T01:45:00Z","model":"gemini-4-neon","input_tokens":500,"cache_read_tokens":1000,"output_tokens":100}"#,
            r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-14T06:20:00Z","model":"gemini-4-neon","input_tokens":2000,"cache_read_tokens":3000,"output_tokens":300}"#,
        ],
    );
    write_transcript(
        &data_dir,
        "root-2",
        &[
            r#"{"type":"PLANNER_RESPONSE","created_at":"2026-12-15T03:10:00Z","model":"gemini-4-neon","input_tokens":800,"cache_read_tokens":1200,"output_tokens":150}"#,
        ],
    );

    let service = UsageService::with_timezone_offset(cache_db, 8 * 3600);
    service.sync(&data_dir, false).unwrap();
    let pricing = default_model_pricing();

    // 1. 单日按小时：补齐 00:00..23:00 共 24 个槽位，09:00 合并 2 次，14:00 有 1 次，其余为 0
    let single = service
        .get_overview(Some("2026-12-14"), Some("2026-12-14"), "hour", &pricing)
        .unwrap();
    assert_eq!(single.active_days, 1);
    assert_eq!(single.trend.len(), 24);
    assert_eq!(single.trend[0].bucket, "00:00");
    assert_eq!(single.trend[0].total_tokens, 0);
    assert_eq!(single.trend[9].bucket, "09:00");
    assert_eq!(single.trend[9].calls, 2);
    assert_eq!(single.trend[9].total_tokens, 6800);
    assert_eq!(single.trend[14].bucket, "14:00");
    assert_eq!(single.trend[14].calls, 1);
    assert_eq!(single.trend[14].total_tokens, 5300);
    assert_eq!(single.trend[23].bucket, "23:00");
    assert_eq!(single.trend[23].total_tokens, 0);

    // 2. 单日无调用记录：返回空列表以触发前端空态
    let empty_day = service
        .get_overview(Some("2026-12-16"), Some("2026-12-16"), "hour", &pricing)
        .unwrap();
    assert!(empty_day.trend.is_empty());

    // 3. 多天按小时：仅返回 3 个活跃小时，格式为 MM-DD HH:00，顺序严格递增且总和等于按日汇总
    let multi = service
        .get_overview(Some("2026-12-14"), Some("2026-12-15"), "hour", &pricing)
        .unwrap();
    assert_eq!(multi.active_days, 2);
    assert_eq!(multi.trend.len(), 3);
    assert_eq!(multi.trend[0].bucket, "12-14 09:00");
    assert_eq!(multi.trend[1].bucket, "12-14 14:00");
    assert_eq!(multi.trend[2].bucket, "12-15 11:00");
    assert_eq!(
        multi.trend.iter().map(|p| p.total_tokens).sum::<u64>(),
        multi.summary.total_tokens
    );

    // 4. 按项目下钻单日按小时同样补齐 24 小时
    let projects = service.get_project_breakdown(None, None, &pricing).unwrap();
    let demo_proj = projects
        .iter()
        .find(|p| p.project_name == "demo-app")
        .expect("demo-app project should exist");
    let proj_detail = service
        .get_project_detail(
            &demo_proj.project_path,
            Some("2026-12-14"),
            Some("2026-12-14"),
            "hour",
            &pricing,
        )
        .unwrap();
    assert_eq!(proj_detail.trend.len(), 24);
    assert_eq!(proj_detail.trend[9].bucket, "09:00");
    assert_eq!(proj_detail.trend[9].total_tokens, 6800);
}

#[test]
#[ignore = "仅用于本机真实 Antigravity 数据只读联调验收"]
fn real_local_antigravity_smoke_test() {
    let data_dir = antigravity_usage_desktop_lib::settings::default_antigravity_data_dir();
    let temp = tempdir().unwrap();
    let cache_db = temp.path().join("real_smoke_cache.db");
    let service = UsageService::new(cache_db);
    let pricing = default_model_pricing();

    let sync = service.sync(&data_dir, false).unwrap();
    let overview = service.get_overview(None, None, "day", &pricing).unwrap();
    let projects = service.get_project_breakdown(None, None, &pricing).unwrap();
    let models = service.get_model_breakdown(None, None, &pricing).unwrap();
    let sessions = service
        .get_sessions(None, None, None, "tokens", &pricing)
        .unwrap();

    println!(
        "REAL_SYNC: files={} parsed={} bad_lines={} meta={} elapsed={}ms",
        sync.total_files, sync.parsed_files, sync.skipped_bad_lines, sync.metadata_available, sync.elapsed_ms
    );
    println!(
        "REAL_OVERVIEW: calls={} sessions={} active_days={} total_tokens={} cache_hit={:.1}% est_usd={:.2}",
        overview.summary.calls,
        overview.session_count,
        overview.active_days,
        overview.summary.total_tokens,
        overview.summary.cache_hit_rate * 100.0,
        overview.summary.estimated_cost_usd
    );
    println!(
        "REAL_BREAKDOWN: projects={} models={} folded_root_sessions={}",
        projects.len(),
        models.len(),
        sessions.len()
    );
    assert!(sync.total_files > 0);
    assert!(sync.metadata_available);
    assert!(overview.summary.total_tokens > 0);
}

