use antigravity_usage_desktop_lib::models::{ModelPricing, QoderModelAlias, QoderSessionQuery};
use antigravity_usage_desktop_lib::qoder_service::{
    clean_qoder_model_display, QoderService,
};
use antigravity_usage_desktop_lib::service::UsageService;
use std::fs;
use std::path::Path;
use tempfile::TempDir;

fn write_text(path: &Path, content: &str) {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).unwrap();
    }
    fs::write(path, content).unwrap();
}

#[test]
fn qoder_incremental_sync_metrics_privacy_and_isolation() {
    let tmp = TempDir::new().unwrap();
    let cache_db = tmp.path().join("usage_cache.db");
    let qoder_dir = tmp.path().join("qoder_projects");
    let ag_dir = tmp.path().join("ag_empty");
    fs::create_dir_all(&ag_dir).unwrap();

    // 1. 构造含敏感对话正文、自定义模型前缀、重复 request_id、损坏行与 subagents 的测试数据
    let secret_body = "TOP_SECRET_USER_PROMPT_NEVER_STORE_OR_EXPORT";
    let main_jsonl = qoder_dir
        .join("D--work-demo")
        .join("sess-11112222-3333.jsonl");
    let main_lines = format!(
        concat!(
            "{{\"type\":\"user\",\"cwd\":\"D:\\\\work\\\\demo\",\"lastPrompt\":\"{secret}\",\"message\":{{\"content\":\"{secret}\"}}}}\n",
            "NOT_VALID_JSON_LINE\n",
            "{{\"type\":\"assistant\",\"timestamp\":\"2026-12-09T02:00:00.000Z\",\"message\":{{\"id\":\"m1\",\"model\":\"qoder-custom-52f866ea-2982-42a5-8864-4ab6f628bd2b/gpt-6.1-sol\",\"content\":\"{secret}\",\"usage\":{{\"input_tokens\":10000,\"cache_read_input_tokens\":6000,\"cache_creation_input_tokens\":0,\"output_tokens\":500,\"request_id\":\"req-1\",\"context_usage_ratio\":0.01}}}}}}\n",
            "{{\"type\":\"assistant\",\"timestamp\":\"2026-12-09T02:00:01.000Z\",\"message\":{{\"id\":\"m1\",\"model\":\"qoder-custom-52f866ea-2982-42a5-8864-4ab6f628bd2b/gpt-6.1-sol\",\"usage\":{{\"input_tokens\":10000,\"cache_read_input_tokens\":6000,\"output_tokens\":500,\"request_id\":\"req-1\"}}}}}}\n",
            "{{\"type\":\"assistant\",\"timestamp\":\"2026-12-09T03:00:00.000Z\",\"message\":{{\"id\":\"m2\",\"model\":\"auto\",\"usage\":{{\"input_tokens\":2000,\"cache_read_input_tokens\":0,\"output_tokens\":200,\"request_id\":\"req-2\"}}}}}}\n"
        ),
        secret = secret_body
    );
    write_text(&main_jsonl, &main_lines);

    let sub_jsonl = qoder_dir
        .join("D--work-demo")
        .join("sess-11112222-3333")
        .join("subagents")
        .join("sub-aaaa9999.jsonl");
    let sub_lines = concat!(
        "{\"type\":\"assistant\",\"cwd\":\"D:\\\\work\\\\demo\",\"timestamp\":\"2026-12-09T02:30:00.000Z\",\"message\":{\"id\":\"m3\",\"model\":\"dfmodel\",\"usage\":{\"input_tokens\":5000,\"cache_read_input_tokens\":4000,\"output_tokens\":300,\"request_id\":\"req-sub-1\",\"context_usage_ratio\":0.005}}}\n"
    );
    write_text(&sub_jsonl, sub_lines);

    // 先初始化 Antigravity 服务，验证共用同一 SQLite 文件互不干扰
    let ag_service = UsageService::with_timezone_offset(cache_db.clone(), 8 * 3600);
    let ag_sync = ag_service.sync(&ag_dir, false).unwrap();
    assert_eq!(ag_sync.total_files, 0);

    let qoder = QoderService::with_timezone_offset(cache_db.clone(), 8 * 3600);

    // 首次同步：解析 2 个文件，捕获 1 条损坏行，写入 3 条去重事件
    let s1 = qoder.sync_qoder_dir(&qoder_dir, false).unwrap();
    assert!(s1.dir_detected);
    assert_eq!(s1.total_files, 2);
    assert_eq!(s1.parsed_files, 2);
    assert_eq!(s1.skipped_files, 0);
    assert_eq!(s1.skipped_bad_lines, 1);
    assert_eq!(s1.total_events, 3);

    // 二次同步幂等：全部跳过
    let s2 = qoder.sync_qoder_dir(&qoder_dir, false).unwrap();
    assert_eq!(s2.parsed_files, 0);
    assert_eq!(s2.skipped_files, 2);
    assert_eq!(s2.total_events, 3);

    // 单价表仅配置 gpt-6.1（不配置 auto / dfmodel）
    let pricing = vec![ModelPricing {
        model_pattern: "gpt-6.1".to_string(),
        input_per_million: 2.0,
        cache_read_per_million: 0.5,
        output_per_million: 10.0,
    }];

    // 总览口径校验：
    // fresh_input = (10000-6000) + 2000 + (5000-4000) = 7000
    // cache_read  = 6000 + 0 + 4000 = 10000
    // output      = 500 + 200 + 300 = 1000
    // total       = 10500 + 2200 + 5300 = 18000
    let overview = qoder
        .get_overview(&qoder_dir, None, None, "day", &pricing, &[])
        .unwrap();
    assert!(overview.dir_detected);
    assert_eq!(overview.totals.calls, 3);
    assert_eq!(overview.totals.input_tokens, 7000);
    assert_eq!(overview.totals.cache_read_tokens, 10000);
    assert_eq!(overview.totals.output_tokens, 1000);
    assert_eq!(overview.totals.total_tokens, 18000);
    assert_eq!(overview.real_tokens, 18000);
    assert_eq!(overview.estimated_tokens, 0);
    assert!(!overview.has_estimated);
    assert_eq!(overview.total_sessions, 1);
    assert_eq!(overview.subagent_sessions, 1);
    assert!(overview.pricing_matched);

    // 模型名清洗与单价命中检查
    assert_eq!(
        clean_qoder_model_display("qoder-custom-52f866ea-2982-42a5-8864-4ab6f628bd2b/gpt-6.1-sol"),
        "gpt-6.1-sol (自定义)"
    );
    let breakdown = qoder
        .get_breakdown(&qoder_dir, None, None, &pricing, &[])
        .unwrap();
    assert_eq!(breakdown.projects.len(), 1);
    assert_eq!(breakdown.projects[0].label, "demo");
    assert_eq!(breakdown.models.len(), 3);
    let custom_model = breakdown
        .models
        .iter()
        .find(|m| m.label == "gpt-6.1-sol (自定义)")
        .unwrap();
    assert!(custom_model.pricing_matched);
    assert_eq!(custom_model.plan_mode, "custom");
    let auto_model = breakdown.models.iter().find(|m| m.label == "auto").unwrap();
    assert!(!auto_model.pricing_matched);

    // 会话列表与详情校验（主会话聚合 subagents）
    let sessions = qoder
        .get_sessions(
            &qoder_dir,
            None,
            None,
            &QoderSessionQuery::default(),
            &pricing,
            &[],
        )
        .unwrap();
    assert_eq!(sessions.total, 1);
    assert_eq!(sessions.items[0].subagent_count, 1);
    assert_eq!(sessions.items[0].short_id, "sess-111");

    let detail = qoder
        .get_session_detail("sess-11112222-3333", &pricing, &[])
        .unwrap();
    assert_eq!(detail.events.len(), 3);
    assert_eq!(detail.events.iter().filter(|e| e.is_subagent).count(), 1);

    // 导出报告并验证严格零对话正文泄露
    let json_out = tmp.path().join("qoder-report.json");
    let csv_out = tmp.path().join("qoder-report.csv");
    qoder
        .export_report(&qoder_dir, None, None, "json", &json_out, &pricing, &[])
        .unwrap();
    qoder
        .export_report(&qoder_dir, None, None, "csv", &csv_out, &pricing, &[])
        .unwrap();
    let json_text = fs::read_to_string(&json_out).unwrap();
    let csv_text = fs::read_to_string(&csv_out).unwrap();
    assert!(!json_text.contains(secret_body));
    assert!(!csv_text.contains(secret_body));

    // Antigravity 表仍然 0 污染
    let ag_overview = ag_service.get_overview(None, None, "day", &pricing).unwrap();
    assert_eq!(ag_overview.summary.total_tokens, 0);
}

#[test]
fn qoder_missing_directory_degrades_gracefully() {
    let tmp = TempDir::new().unwrap();
    let cache_db = tmp.path().join("usage_cache.db");
    let missing_dir = tmp.path().join("does_not_exist");

    let qoder = QoderService::new(cache_db);
    let sync = qoder.sync_qoder_dir(&missing_dir, false).unwrap();
    assert!(!sync.dir_detected);
    assert_eq!(sync.total_files, 0);

    let overview = qoder
        .get_overview(&missing_dir, None, None, "day", &[], &[])
        .unwrap();
    assert!(!overview.dir_detected);
    assert_eq!(overview.totals.total_tokens, 0);
}

#[test]
fn qoder_all_three_model_types_credits_streaming_dedup_and_migration() {
    let tmp = TempDir::new().unwrap();
    let cache_db = tmp.path().join("usage_cache.db");
    let qoder_dir = tmp.path().join("qoder_projects");

    // 模拟 v0.7.0 旧表（不含 credits / has_token_usage 列），验证自动向后兼容迁移
    {
        let conn = rusqlite::Connection::open(&cache_db).unwrap();
        conn.execute_batch(
            "
            CREATE TABLE qoder_scanned_files (
                file_path TEXT PRIMARY KEY,
                session_id TEXT NOT NULL,
                parent_session_id TEXT NOT NULL,
                is_subagent INTEGER NOT NULL,
                project_path TEXT NOT NULL,
                file_size INTEGER NOT NULL,
                mtime_ms INTEGER NOT NULL,
                parsed_events INTEGER NOT NULL
            );
            CREATE TABLE qoder_usage_events (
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
                context_usage_ratio REAL
            );
            ",
        )
        .unwrap();
    }

    // 构造 3 类模型混合日志：
    // 1. 自定义模型（完整 Token）
    // 2. 官方 auto（Token=0，但有 credits=0.75）
    // 3. 官方 UUID 模型（无 usage，同一 chatcmpl-1 拆成 3 条流式分片 -> 必须合并为 1 次调用）
    // 4. <synthetic> 占位消息（必须忽略）
    let mix_jsonl = qoder_dir
        .join("D--work-mix")
        .join("sess-mix-0001.jsonl");
    let content = concat!(
        "{\"type\":\"runtime-config\",\"contextWindow\":200000}\n",
        "{\"type\":\"user\",\"cwd\":\"D:\\\\work\\\\mix\",\"message\":{\"content\":\"请帮我分析一下阿里云 TokenPlan 计划的上下文消耗\"}}\n",
        "{\"type\":\"assistant\",\"timestamp\":\"2026-11-13T02:00:00.000Z\",\"message\":{\"id\":\"m-custom\",\"model\":\"qoder-custom-52f866ea-2982-42a5-8864-4ab6f628bd2b/gpt-6.1-sol\",\"usage\":{\"input_tokens\":5000,\"cache_read_input_tokens\":3000,\"output_tokens\":200,\"request_id\":\"r-1\"}}}\n",
        "{\"type\":\"assistant\",\"timestamp\":\"2026-10-05T02:00:00.000Z\",\"message\":{\"id\":\"m-auto\",\"model\":\"auto\",\"content\":[{\"type\":\"text\",\"text\":\"这是官方路由模型的回复内容\"}],\"usage\":{\"input_tokens\":0,\"cache_read_input_tokens\":0,\"output_tokens\":0,\"credits\":0.75,\"request_id\":\"r-2\",\"context_usage_ratio\":0.05}}}\n",
        "{\"type\":\"assistant\",\"timestamp\":\"2026-12-09T02:00:00.000Z\",\"requestTokenAnchor\":{\"requestId\":\"r-uuid-1\"},\"message\":{\"id\":\"chatcmpl-1\",\"model\":\"95b367bc-8413-4f9e-890d-8f58da29117a\",\"content\":[{\"type\":\"thinking\",\"thinking\":\"思考步骤一\"}],\"stop_reason\":null}}\n",
        "{\"type\":\"assistant\",\"timestamp\":\"2026-12-09T02:00:01.000Z\",\"requestTokenAnchor\":{\"requestId\":\"r-uuid-1\"},\"message\":{\"id\":\"chatcmpl-1\",\"model\":\"95b367bc-8413-4f9e-890d-8f58da29117a\",\"content\":[{\"type\":\"text\",\"text\":\"这是最终输出的中文和 Rust 代码回答\"}],\"stop_reason\":null}}\n",
        "{\"type\":\"assistant\",\"timestamp\":\"2026-12-09T02:00:02.000Z\",\"requestTokenAnchor\":{\"requestId\":\"r-uuid-1\"},\"message\":{\"id\":\"chatcmpl-1\",\"model\":\"95b367bc-8413-4f9e-890d-8f58da29117a\",\"stop_reason\":\"tool_use\"}}\n",
        "{\"type\":\"assistant\",\"timestamp\":\"2026-12-09T02:00:03.000Z\",\"message\":{\"id\":\"m-syn\",\"model\":\"<synthetic>\"}}\n"
    );
    write_text(&mix_jsonl, content);

    let aliases = vec![QoderModelAlias {
        model_key: "95b367bc-8413-4f9e-890d-8f58da29117a".to_string(),
        display_name: "Qwen3-Coder".to_string(),
        plan_mode: "tokenplan".to_string(),
    }];

    let qoder = QoderService::with_timezone_offset(cache_db, 8 * 3600);
    let sync = qoder.sync_qoder_dir(&qoder_dir, false).unwrap();
    assert_eq!(sync.total_events, 3);

    let overview = qoder
        .get_overview(&qoder_dir, None, None, "day", &[], &aliases)
        .unwrap();
    assert_eq!(overview.totals.calls, 3);
    assert_eq!(overview.token_reported_calls, 1);
    assert_eq!(overview.real_tokens, 5200);
    assert!(overview.estimated_tokens > 10000);
    assert!(overview.has_estimated);
    assert_eq!(
        overview.totals.total_tokens,
        overview.real_tokens + overview.estimated_tokens
    );
    assert!((overview.total_credits - 0.75).abs() < 1e-6);
    assert_eq!(overview.active_days, 3);

    let breakdown = qoder
        .get_breakdown(&qoder_dir, None, None, &[], &aliases)
        .unwrap();
    assert_eq!(breakdown.models.len(), 3);
    let uuid_model = breakdown
        .models
        .iter()
        .find(|m| m.key == "95b367bc-8413-4f9e-890d-8f58da29117a")
        .unwrap();
    assert_eq!(uuid_model.label, "Qwen3-Coder");
    assert_eq!(uuid_model.plan_mode, "tokenplan");
    assert_eq!(uuid_model.metrics.calls, 1);
    assert!(uuid_model.has_estimated);
    assert!(uuid_model.estimated_tokens > 0);
    assert!(!uuid_model.pricing_matched);

    let auto_model = breakdown.models.iter().find(|m| m.key == "auto").unwrap();
    assert!((auto_model.credits - 0.75).abs() < 1e-6);
    assert!(auto_model.has_estimated);
    assert!(auto_model.metrics.input_tokens == 10000);

    // 验证 Qoder 多粒度切换（hour / week / month）以及单日 24 小时补零与活跃天数口径
    // 1. 多天按小时：仅返回 3 个活跃小时，且 active_days 仍为 3
    let multi_hour = qoder
        .get_overview(&qoder_dir, None, None, "hour", &[], &aliases)
        .unwrap();
    assert_eq!(multi_hour.active_days, 3);
    assert_eq!(multi_hour.daily_series.len(), 3);
    assert_eq!(
        multi_hour.daily_series.iter().map(|p| p.total_tokens).sum::<u64>(),
        overview.totals.total_tokens
    );

    // 2. 单日按小时：有数据时补齐 00:00..23:00 共 24 槽位，且 active_days 仍为 1
    let first_day = &overview.daily_series[0].bucket;
    let single_hour = qoder
        .get_overview(
            &qoder_dir,
            Some(first_day),
            Some(first_day),
            "hour",
            &[],
            &aliases,
        )
        .unwrap();
    assert_eq!(single_hour.active_days, 1);
    assert_eq!(single_hour.daily_series.len(), 24);
    assert_eq!(single_hour.daily_series[0].bucket, "00:00");
    assert_eq!(single_hour.daily_series[23].bucket, "23:00");

    // 3. 按周 / 按月粒度正常返回且总 Token 与按日一致
    let by_week = qoder
        .get_overview(&qoder_dir, None, None, "week", &[], &aliases)
        .unwrap();
    assert_eq!(by_week.active_days, 3);
    assert_eq!(
        by_week.daily_series.iter().map(|p| p.total_tokens).sum::<u64>(),
        overview.totals.total_tokens
    );
    let by_month = qoder
        .get_overview(&qoder_dir, None, None, "month", &[], &aliases)
        .unwrap();
    assert_eq!(by_month.active_days, 3);
    assert_eq!(
        by_month.daily_series.iter().map(|p| p.total_tokens).sum::<u64>(),
        overview.totals.total_tokens
    );
}
