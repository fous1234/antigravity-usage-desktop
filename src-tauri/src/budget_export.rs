use crate::models::{
    AppSettings, BudgetPeriodStatus, BudgetStatusResponse, ExportResult, ModelPricing,
};
use crate::service::UsageService;
use chrono::{Datelike, Local, NaiveDate};
use std::collections::BTreeSet;
use std::fs;
use std::path::Path;

/// 触发系统桌面通知的预警事件
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BudgetAlertEvent {
    pub period: String,
    pub level: String,
    pub title: String,
    pub body: String,
}

fn evaluate_single_period(
    metric: &str,
    limit: f64,
    used_tokens: u64,
    used_cost: f64,
    period_key: String,
) -> BudgetPeriodStatus {
    let enabled = matches!(metric, "tokens" | "cost") && limit > 0.0;
    if !enabled {
        return BudgetPeriodStatus {
            enabled: false,
            metric: "none".to_string(),
            limit: 0.0,
            used: 0.0,
            ratio: 0.0,
            level: "normal".to_string(),
            period_key,
        };
    }

    let used = if metric == "cost" {
        used_cost
    } else {
        used_tokens as f64
    };
    let ratio = if limit > 0.0 { used / limit } else { 0.0 };
    let level = if ratio >= 1.0 {
        "exceeded"
    } else if ratio >= 0.8 {
        "warning"
    } else {
        "normal"
    };

    BudgetPeriodStatus {
        enabled: true,
        metric: metric.to_string(),
        limit,
        used,
        ratio,
        level: level.to_string(),
        period_key,
    }
}

/// 基于指定日期评估当日与当月的预算消耗状态
pub fn evaluate_budget_on_date(
    service: &UsageService,
    settings: &AppSettings,
    today: NaiveDate,
) -> Result<BudgetStatusResponse, String> {
    let today_str = today.format("%Y-%m-%d").to_string();
    let month_start = NaiveDate::from_ymd_opt(today.year(), today.month(), 1)
        .unwrap_or(today)
        .format("%Y-%m-%d")
        .to_string();
    let month_key = today.format("%Y-%m").to_string();

    let daily_overview =
        service.get_overview(Some(&today_str), Some(&today_str), "day", &settings.model_pricing)?;
    let monthly_overview = service.get_overview(
        Some(&month_start),
        Some(&today_str),
        "day",
        &settings.model_pricing,
    )?;

    let daily = evaluate_single_period(
        &settings.budget.daily_metric,
        settings.budget.daily_limit,
        daily_overview.summary.total_tokens,
        daily_overview.summary.estimated_cost_usd,
        today_str,
    );
    let monthly = evaluate_single_period(
        &settings.budget.monthly_metric,
        settings.budget.monthly_limit,
        monthly_overview.summary.total_tokens,
        monthly_overview.summary.estimated_cost_usd,
        month_key,
    );

    Ok(BudgetStatusResponse { daily, monthly })
}

/// 基于本机当前本地日期评估日/月预算状态
pub fn evaluate_budget_now(
    service: &UsageService,
    settings: &AppSettings,
) -> Result<BudgetStatusResponse, String> {
    let today = Local::now().date_naive();
    evaluate_budget_on_date(service, settings, today)
}

fn format_metric_value(metric: &str, value: f64) -> String {
    if metric == "cost" {
        format!("${value:.2}")
    } else if value >= 1_000_000.0 {
        format!("{:.2}M Tokens", value / 1_000_000.0)
    } else {
        format!("{} Tokens", value.round() as u64)
    }
}

/// 检查预算状态并按“周期 + 级别”去重记录，仅返回本次新触发的预警通知
pub fn check_and_record_budget_alerts(
    app_data_dir: &Path,
    status: &BudgetStatusResponse,
    lang: &str,
) -> Vec<BudgetAlertEvent> {
    let state_path = app_data_dir.join("budget_notified.json");
    let mut recorded: BTreeSet<String> = fs::read_to_string(&state_path)
        .ok()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default();

    let is_en = lang.starts_with("en");
    let mut alerts = Vec::new();
    let mut dirty = false;

    for (period_id, item) in [("daily", &status.daily), ("monthly", &status.monthly)] {
        if !item.enabled || item.level == "normal" {
            continue;
        }
        let dedup_key = format!("{}:{}:{}", period_id, item.period_key, item.level);
        if recorded.contains(&dedup_key) {
            continue;
        }
        recorded.insert(dedup_key);
        dirty = true;

        let pct = (item.ratio * 100.0).round() as u64;
        let used_str = format_metric_value(&item.metric, item.used);
        let limit_str = format_metric_value(&item.metric, item.limit);

        let (title, body) = if is_en {
            let p_label = if period_id == "daily" { "Daily" } else { "Monthly" };
            let title = if item.level == "exceeded" {
                format!("{p_label} Usage Budget Exceeded ({pct}%)")
            } else {
                format!("{p_label} Usage Budget Warning ({pct}%)")
            };
            let body = format!(
                "{p_label} usage ({}) reached {used_str} / {limit_str}.",
                item.period_key
            );
            (title, body)
        } else {
            let p_label = if period_id == "daily" { "每日" } else { "每月" };
            let title = if item.level == "exceeded" {
                format!("{p_label}用量已超出预算上限（{pct}%）")
            } else {
                format!("{p_label}用量接近预算上限（{pct}%）")
            };
            let body = format!(
                "{p_label}（{}）当前已用 {used_str}，预算上限 {limit_str}。",
                item.period_key
            );
            (title, body)
        };

        alerts.push(BudgetAlertEvent {
            period: period_id.to_string(),
            level: item.level.clone(),
            title,
            body,
        });
    }

    if dirty {
        // 仅保留最近 64 条去重键，避免状态文件无限增长
        while recorded.len() > 64 {
            if let Some(first) = recorded.iter().next().cloned() {
                recorded.remove(&first);
            } else {
                break;
            }
        }
        let _ = fs::create_dir_all(app_data_dir);
        if let Ok(json) = serde_json::to_string_pretty(&recorded) {
            let _ = fs::write(&state_path, json);
        }
    }

    alerts
}

/// RFC 4180 CSV 字段转义
fn escape_csv_field(field: &str) -> String {
    if field.contains(',') || field.contains('"') || field.contains('\n') || field.contains('\r') {
        format!("\"{}\"", field.replace('"', "\"\""))
    } else {
        field.to_string()
    }
}

fn push_csv_row(out: &mut String, cols: &[String]) {
    for (idx, col) in cols.iter().enumerate() {
        if idx > 0 {
            out.push(',');
        }
        out.push_str(&escape_csv_field(col));
    }
    out.push_str("\r\n");
}

/// 导出指定时间范围的统计报告（支持带 UTF-8 BOM 的 CSV 及结构化 Markdown）
pub fn export_report_to_path(
    service: &UsageService,
    pricing: &[ModelPricing],
    start_date: Option<&str>,
    end_date: Option<&str>,
    format: &str,
    output_path: &Path,
    lang: &str,
) -> Result<ExportResult, String> {
    let is_en = lang.starts_with("en");
    let (content, rows) = match format {
        "csv-sessions" => {
            let sessions = service.get_sessions(start_date, end_date, None, "time", pricing)?;
            let mut buf = String::from("\u{FEFF}");
            let header: Vec<String> = if is_en {
                vec![
                    "Conversation ID",
                    "Title",
                    "Project",
                    "Models",
                    "Last Active",
                    "Calls",
                    "Subagents",
                    "Side Questions",
                    "New Input Tokens",
                    "Cache Read Tokens",
                    "Total Input Tokens",
                    "Output Tokens",
                    "Total Tokens",
                    "Cache Hit Rate",
                    "Estimated Cost (USD)",
                ]
            } else {
                vec![
                    "会话 ID",
                    "会话标题",
                    "所属项目",
                    "使用模型",
                    "最近活跃时间",
                    "调用次数",
                    "子智能体数",
                    "侧边追问数",
                    "新增输入 Token",
                    "缓存读取 Token",
                    "总输入 Token",
                    "输出 Token",
                    "总 Token",
                    "缓存命中率",
                    "参考费用 (USD)",
                ]
            }
            .into_iter()
            .map(String::from)
            .collect();
            push_csv_row(&mut buf, &header);

            for s in &sessions {
                push_csv_row(
                    &mut buf,
                    &[
                        s.conversation_id.clone(),
                        s.title.clone(),
                        s.project_name.clone(),
                        s.models.join(" | "),
                        s.last_active_at.clone(),
                        s.total_metrics.calls.to_string(),
                        s.subagent_count.to_string(),
                        s.side_question_count.to_string(),
                        s.total_metrics.input_tokens.to_string(),
                        s.total_metrics.cache_read_tokens.to_string(),
                        s.total_metrics.total_input_tokens.to_string(),
                        s.total_metrics.output_tokens.to_string(),
                        s.total_metrics.total_tokens.to_string(),
                        format!("{:.1}%", s.total_metrics.cache_hit_rate * 100.0),
                        format!("{:.4}", s.total_metrics.estimated_cost_usd),
                    ],
                );
            }
            (buf, sessions.len())
        }
        "csv-projects" => {
            let projects = service.get_project_breakdown(start_date, end_date, pricing)?;
            let mut buf = String::from("\u{FEFF}");
            let header: Vec<String> = if is_en {
                vec![
                    "Project Name",
                    "Project Path",
                    "Sessions",
                    "Calls",
                    "New Input Tokens",
                    "Cache Read Tokens",
                    "Total Input Tokens",
                    "Output Tokens",
                    "Total Tokens",
                    "Cache Hit Rate",
                    "Estimated Cost (USD)",
                ]
            } else {
                vec![
                    "项目名称",
                    "工作区路径",
                    "会话数",
                    "调用次数",
                    "新增输入 Token",
                    "缓存读取 Token",
                    "总输入 Token",
                    "输出 Token",
                    "总 Token",
                    "缓存命中率",
                    "参考费用 (USD)",
                ]
            }
            .into_iter()
            .map(String::from)
            .collect();
            push_csv_row(&mut buf, &header);

            for p in &projects {
                push_csv_row(
                    &mut buf,
                    &[
                        p.project_name.clone(),
                        p.project_path.clone(),
                        p.session_count.to_string(),
                        p.metrics.calls.to_string(),
                        p.metrics.input_tokens.to_string(),
                        p.metrics.cache_read_tokens.to_string(),
                        p.metrics.total_input_tokens.to_string(),
                        p.metrics.output_tokens.to_string(),
                        p.metrics.total_tokens.to_string(),
                        format!("{:.1}%", p.metrics.cache_hit_rate * 100.0),
                        format!("{:.4}", p.metrics.estimated_cost_usd),
                    ],
                );
            }
            (buf, projects.len())
        }
        "csv-models" => {
            let models = service.get_model_breakdown(start_date, end_date, pricing)?;
            let mut buf = String::from("\u{FEFF}");
            let header: Vec<String> = if is_en {
                vec![
                    "Model",
                    "Calls",
                    "New Input Tokens",
                    "Cache Read Tokens",
                    "Total Input Tokens",
                    "Output Tokens",
                    "Total Tokens",
                    "Cache Hit Rate",
                    "Estimated Cost (USD)",
                    "Pricing Matched",
                ]
            } else {
                vec![
                    "模型标识",
                    "调用次数",
                    "新增输入 Token",
                    "缓存读取 Token",
                    "总输入 Token",
                    "输出 Token",
                    "总 Token",
                    "缓存命中率",
                    "参考费用 (USD)",
                    "单价已匹配",
                ]
            }
            .into_iter()
            .map(String::from)
            .collect();
            push_csv_row(&mut buf, &header);

            for m in &models {
                push_csv_row(
                    &mut buf,
                    &[
                        m.model.clone(),
                        m.metrics.calls.to_string(),
                        m.metrics.input_tokens.to_string(),
                        m.metrics.cache_read_tokens.to_string(),
                        m.metrics.total_input_tokens.to_string(),
                        m.metrics.output_tokens.to_string(),
                        m.metrics.total_tokens.to_string(),
                        format!("{:.1}%", m.metrics.cache_hit_rate * 100.0),
                        format!("{:.4}", m.metrics.estimated_cost_usd),
                        if m.pricing_matched { "yes" } else { "no" }.to_string(),
                    ],
                );
            }
            (buf, models.len())
        }
        "markdown" => {
            let overview = service.get_overview(start_date, end_date, "day", pricing)?;
            let projects = service.get_project_breakdown(start_date, end_date, pricing)?;
            let models = service.get_model_breakdown(start_date, end_date, pricing)?;
            let sessions = service.get_sessions(start_date, end_date, None, "tokens", pricing)?;

            let range_label = match (start_date, end_date) {
                (Some(s), Some(e)) => format!("{s} ~ {e}"),
                (Some(s), None) => format!("{s} ~"),
                (None, Some(e)) => format!("~ {e}"),
                (None, None) => {
                    if is_en {
                        "All Time".to_string()
                    } else {
                        "全部时间".to_string()
                    }
                }
            };
            let generated_at = Local::now().format("%Y-%m-%d %H:%M:%S").to_string();

            let mut md = String::new();
            if is_en {
                md.push_str("# Antigravity Usage Report\n\n");
                md.push_str(&format!("- **Period**: {range_label}\n"));
                md.push_str(&format!("- **Generated At**: {generated_at}\n\n"));
                md.push_str("## Overview\n\n");
                md.push_str("| Metric | Value |\n| --- | ---: |\n");
                md.push_str(&format!("| Total Tokens | {} |\n", overview.summary.total_tokens));
                md.push_str(&format!("| Total Input Tokens | {} |\n", overview.summary.total_input_tokens));
                md.push_str(&format!("| New Input Tokens | {} |\n", overview.summary.input_tokens));
                md.push_str(&format!("| Cache Read Tokens | {} |\n", overview.summary.cache_read_tokens));
                md.push_str(&format!("| Output Tokens | {} |\n", overview.summary.output_tokens));
                md.push_str(&format!("| Cache Hit Rate | {:.1}% |\n", overview.summary.cache_hit_rate * 100.0));
                md.push_str(&format!("| Total Calls | {} |\n", overview.summary.calls));
                md.push_str(&format!("| Root Sessions | {} |\n", overview.session_count));
                md.push_str(&format!("| Active Days | {} |\n", overview.active_days));
                md.push_str(&format!("| Estimated Cost (USD) | ${:.2} |\n\n", overview.summary.estimated_cost_usd));

                md.push_str("## Top Projects\n\n");
                md.push_str("| Project | Sessions | Calls | Total Tokens | Cache Hit | Est. USD |\n| --- | ---: | ---: | ---: | ---: | ---: |\n");
                for p in projects.iter().take(20) {
                    md.push_str(&format!(
                        "| {} | {} | {} | {} | {:.1}% | ${:.2} |\n",
                        p.project_name.replace('|', "\\|"),
                        p.session_count,
                        p.metrics.calls,
                        p.metrics.total_tokens,
                        p.metrics.cache_hit_rate * 100.0,
                        p.metrics.estimated_cost_usd
                    ));
                }

                md.push_str("\n## Models\n\n");
                md.push_str("| Model | Calls | Total Tokens | Cache Hit | Est. USD |\n| --- | ---: | ---: | ---: | ---: |\n");
                for m in &models {
                    md.push_str(&format!(
                        "| {} | {} | {} | {:.1}% | ${:.2} |\n",
                        m.model.replace('|', "\\|"),
                        m.metrics.calls,
                        m.metrics.total_tokens,
                        m.metrics.cache_hit_rate * 100.0,
                        m.metrics.estimated_cost_usd
                    ));
                }

                md.push_str("\n## Top Sessions\n\n");
                md.push_str("| Title | Project | Calls | Total Tokens | Cache Hit | Est. USD |\n| --- | --- | ---: | ---: | ---: | ---: |\n");
                for s in sessions.iter().take(20) {
                    md.push_str(&format!(
                        "| {} | {} | {} | {} | {:.1}% | ${:.2} |\n",
                        s.title.replace('|', "\\|").replace('\n', " "),
                        s.project_name.replace('|', "\\|"),
                        s.total_metrics.calls,
                        s.total_metrics.total_tokens,
                        s.total_metrics.cache_hit_rate * 100.0,
                        s.total_metrics.estimated_cost_usd
                    ));
                }
            } else {
                md.push_str("# Antigravity 用量统计报告\n\n");
                md.push_str(&format!("- **统计周期**：{range_label}\n"));
                md.push_str(&format!("- **生成时间**：{generated_at}\n\n"));
                md.push_str("## 总览指标\n\n");
                md.push_str("| 指标 | 数值 |\n| --- | ---: |\n");
                md.push_str(&format!("| 总 Token | {} |\n", overview.summary.total_tokens));
                md.push_str(&format!("| 总输入 Token | {} |\n", overview.summary.total_input_tokens));
                md.push_str(&format!("| 新增输入 Token | {} |\n", overview.summary.input_tokens));
                md.push_str(&format!("| 缓存读取 Token | {} |\n", overview.summary.cache_read_tokens));
                md.push_str(&format!("| 输出 Token | {} |\n", overview.summary.output_tokens));
                md.push_str(&format!("| 缓存命中率 | {:.1}% |\n", overview.summary.cache_hit_rate * 100.0));
                md.push_str(&format!("| 总调用次数 | {} |\n", overview.summary.calls));
                md.push_str(&format!("| 主会话数 | {} |\n", overview.session_count));
                md.push_str(&format!("| 活跃天数 | {} |\n", overview.active_days));
                md.push_str(&format!("| 参考估算费用 (USD) | ${:.2} |\n\n", overview.summary.estimated_cost_usd));

                md.push_str("## 按项目排行（Top 20）\n\n");
                md.push_str("| 项目 | 会话数 | 调用次数 | 总 Token | 缓存命中率 | 参考费用 |\n| --- | ---: | ---: | ---: | ---: | ---: |\n");
                for p in projects.iter().take(20) {
                    md.push_str(&format!(
                        "| {} | {} | {} | {} | {:.1}% | ${:.2} |\n",
                        p.project_name.replace('|', "\\|"),
                        p.session_count,
                        p.metrics.calls,
                        p.metrics.total_tokens,
                        p.metrics.cache_hit_rate * 100.0,
                        p.metrics.estimated_cost_usd
                    ));
                }

                md.push_str("\n## 按模型分布\n\n");
                md.push_str("| 模型 | 调用次数 | 总 Token | 缓存命中率 | 参考费用 |\n| --- | ---: | ---: | ---: | ---: |\n");
                for m in &models {
                    md.push_str(&format!(
                        "| {} | {} | {} | {:.1}% | ${:.2} |\n",
                        m.model.replace('|', "\\|"),
                        m.metrics.calls,
                        m.metrics.total_tokens,
                        m.metrics.cache_hit_rate * 100.0,
                        m.metrics.estimated_cost_usd
                    ));
                }

                md.push_str("\n## Top 20 高消耗会话\n\n");
                md.push_str("| 会话标题 | 所属项目 | 调用次数 | 总 Token | 缓存命中率 | 参考费用 |\n| --- | --- | ---: | ---: | ---: | ---: |\n");
                for s in sessions.iter().take(20) {
                    md.push_str(&format!(
                        "| {} | {} | {} | {} | {:.1}% | ${:.2} |\n",
                        s.title.replace('|', "\\|").replace('\n', " "),
                        s.project_name.replace('|', "\\|"),
                        s.total_metrics.calls,
                        s.total_metrics.total_tokens,
                        s.total_metrics.cache_hit_rate * 100.0,
                        s.total_metrics.estimated_cost_usd
                    ));
                }
            }

            (md, sessions.len())
        }
        other => return Err(format!("不支持的导出格式: {other}")),
    };

    if let Some(parent) = output_path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| format!("创建导出目录失败: {e}"))?;
        }
    }
    fs::write(output_path, content).map_err(|e| format!("写入导出文件失败: {e}"))?;

    Ok(ExportResult {
        path: output_path.to_string_lossy().to_string(),
        format: format.to_string(),
        rows,
    })
}

/// 紧凑格式化 Token 数量（用于系统托盘悬浮摘要）
fn format_compact_tokens(tokens: u64) -> String {
    if tokens >= 1_000_000_000 {
        format!("{:.2}B", tokens as f64 / 1_000_000_000.0)
    } else if tokens >= 1_000_000 {
        format!("{:.2}M", tokens as f64 / 1_000_000.0)
    } else if tokens >= 1_000 {
        format!("{:.1}K", tokens as f64 / 1_000.0)
    } else {
        tokens.to_string()
    }
}

/// 组装系统托盘悬浮摘要文本（纯函数，支持中英文双语与预算进度显示）
pub fn format_tray_tooltip(
    today_tokens: u64,
    today_cost: f64,
    show_cost: bool,
    daily_budget: &BudgetPeriodStatus,
    lang: &str,
) -> String {
    let is_en = lang.starts_with("en");
    let tokens_text = format_compact_tokens(today_tokens);

    let mut summary = if is_en {
        format!("Today: {tokens_text} tokens")
    } else {
        format!("今日: {tokens_text} Token")
    };

    if show_cost {
        summary.push_str(&format!(" · ${:.2}", today_cost));
    }

    if daily_budget.enabled && daily_budget.limit > 0.0 {
        let pct = (daily_budget.ratio * 100.0).round() as i64;
        if is_en {
            if daily_budget.level == "exceeded" {
                summary.push_str(&format!(" (Daily budget {pct}% Exceeded)"));
            } else {
                summary.push_str(&format!(" (Daily budget {pct}%)"));
            }
        } else if daily_budget.level == "exceeded" {
            summary.push_str(&format!(" (日预算 {pct}% 超限)"));
        } else {
            summary.push_str(&format!(" (日预算 {pct}%)"));
        }
    }

    format!("Antigravity Usage Desktop\n{summary}")
}

/// 按当前本机日期构建系统托盘悬浮摘要（查询失败时降级返回应用名）
pub fn build_tray_tooltip_now(service: &UsageService, settings: &AppSettings) -> String {
    let today = Local::now().date_naive();
    let today_str = today.format("%Y-%m-%d").to_string();
    let Ok(overview) =
        service.get_overview(Some(&today_str), Some(&today_str), "day", &settings.model_pricing)
    else {
        return "Antigravity Usage Desktop".to_string();
    };
    let daily_budget = evaluate_single_period(
        &settings.budget.daily_metric,
        settings.budget.daily_limit,
        overview.summary.total_tokens,
        overview.summary.estimated_cost_usd,
        today_str,
    );
    format_tray_tooltip(
        overview.summary.total_tokens,
        overview.summary.estimated_cost_usd,
        settings.show_estimated_cost,
        &daily_budget,
        &settings.language,
    )
}
