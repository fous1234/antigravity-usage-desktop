use antigravity_usage_desktop_lib::models::{ModelPricing, QoderSessionQuery};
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
        .get_overview(&qoder_dir, None, None, &pricing)
        .unwrap();
    assert!(overview.dir_detected);
    assert_eq!(overview.totals.calls, 3);
    assert_eq!(overview.totals.input_tokens, 7000);
    assert_eq!(overview.totals.cache_read_tokens, 10000);
    assert_eq!(overview.totals.output_tokens, 1000);
    assert_eq!(overview.totals.total_tokens, 18000);
    assert_eq!(overview.total_sessions, 1);
    assert_eq!(overview.subagent_sessions, 1);
    assert!(overview.pricing_matched);

    // 模型名清洗与单价命中检查
    assert_eq!(
        clean_qoder_model_display("qoder-custom-52f866ea-2982-42a5-8864-4ab6f628bd2b/gpt-6.1-sol"),
        "gpt-6.1-sol (自定义)"
    );
    let breakdown = qoder
        .get_breakdown(&qoder_dir, None, None, &pricing)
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
        )
        .unwrap();
    assert_eq!(sessions.total, 1);
    assert_eq!(sessions.items[0].subagent_count, 1);
    assert_eq!(sessions.items[0].short_id, "sess-111");

    let detail = qoder
        .get_session_detail("sess-11112222-3333", &pricing)
        .unwrap();
    assert_eq!(detail.events.len(), 3);
    assert_eq!(detail.events.iter().filter(|e| e.is_subagent).count(), 1);

    // 导出报告并验证严格零对话正文泄露
    let json_out = tmp.path().join("qoder-report.json");
    let csv_out = tmp.path().join("qoder-report.csv");
    qoder
        .export_report(&qoder_dir, None, None, "json", &json_out, &pricing)
        .unwrap();
    qoder
        .export_report(&qoder_dir, None, None, "csv", &csv_out, &pricing)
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

    let overview = qoder.get_overview(&missing_dir, None, None, &[]).unwrap();
    assert!(!overview.dir_detected);
    assert_eq!(overview.totals.total_tokens, 0);
}
