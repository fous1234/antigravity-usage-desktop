pub mod budget_export;
pub mod models;
pub mod qoder_service;
pub mod service;
pub mod settings;
pub mod watcher;

use crate::budget_export::{
    build_tray_tooltip_now, check_and_record_budget_alerts, evaluate_budget_now,
    export_report_to_path,
};
use crate::models::{
    AppSettings, BillingSummaryResponse, BudgetStatusResponse, ExportResult, ModelUsage,
    OverviewResponse, ProjectDetailResponse, ProjectUsage, QoderBreakdownResponse,
    QoderOverviewResponse, QoderSessionDetailResponse, QoderSessionQuery, QoderSessionsResponse,
    QoderSyncSummary, QuotaSummaryResponse, SessionDetailResponse, SessionRow, SettingsResponse,
    SyncSummary,
};
use crate::qoder_service::QoderService;
use crate::service::{validate_session_log_path, UsageService};
use crate::settings::{
    build_settings_response, default_model_pricing, load_settings, resolve_effective_data_dir,
    resolve_effective_qoder_data_dir, save_settings as persist_settings,
};
use crate::watcher::{is_qoder_relevant_path, DebouncedWatcher};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, RunEvent, State, WebviewWindowBuilder};
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_notification::NotificationExt;

/// 防抖延迟（合并模型流式写入期间的高频文件事件）
const WATCH_DEBOUNCE_MS: u64 = 1500;
/// 开机自启静默启动标识参数
const AUTOSTART_ARG: &str = "--autostart";

/// 应用全局共享状态
pub struct AppState {
    pub app_data_dir: PathBuf,
    pub service: UsageService,
    pub qoder_service: QoderService,
    pub settings: Mutex<AppSettings>,
    pub watcher: Mutex<Option<DebouncedWatcher>>,
    pub qoder_watcher: Mutex<Option<DebouncedWatcher>>,
    pub sync_lock: Mutex<()>,
    pub qoder_sync_lock: Mutex<()>,
    pub is_quitting: AtomicBool,
}

/// 显示并聚焦主窗口；若窗口已因关闭到托盘而销毁，则按配置即时重建
fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        return;
    }
    let Some(win_cfg) = app.config().app.windows.first() else {
        return;
    };
    if let Ok(window) = WebviewWindowBuilder::from_config(app, win_cfg).and_then(|b| b.build()) {
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// 刷新系统托盘悬浮今日摘要文案
fn refresh_tray_tooltip(app: &AppHandle) {
    let state = app.state::<AppState>();
    let cfg = match state.settings.lock() {
        Ok(g) => g.clone(),
        Err(_) => return,
    };
    let tooltip = build_tray_tooltip_now(&state.service, &cfg);
    if let Some(tray) = app.tray_by_id("main-tray") {
        let _ = tray.set_tooltip(Some(&tooltip));
    }
}

/// 将开机自启配置同步到操作系统启动项
#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn sync_autostart_state(app: &AppHandle, enabled: bool) {
    let autolaunch = app.autolaunch();
    let current = autolaunch.is_enabled().unwrap_or(false);
    if enabled && !current {
        let _ = autolaunch.enable();
    } else if !enabled && current {
        let _ = autolaunch.disable();
    }
}

#[cfg(any(target_os = "android", target_os = "ios"))]
fn sync_autostart_state(_app: &AppHandle, _enabled: bool) {}

/// 同步完成后检查预算上限并按周期去重发送系统桌面通知
fn maybe_notify_budget(app: &AppHandle) {
    let state = app.state::<AppState>();
    let cfg = match state.settings.lock() {
        Ok(g) => g.clone(),
        Err(_) => return,
    };
    if !cfg.budget.enable_system_notification {
        return;
    }
    let Ok(status) = evaluate_budget_now(&state.service, &cfg) else {
        return;
    };
    let alerts = check_and_record_budget_alerts(&state.app_data_dir, &status, &cfg.language);
    for alert in alerts {
        let _ = app
            .notification()
            .builder()
            .title(&alert.title)
            .body(&alert.body)
            .show();
    }
}

/// 执行一次带并发保护的增量扫描并向前端推送同步完成事件
fn run_sync_and_emit(app: &AppHandle, force_rebuild: bool) -> Result<SyncSummary, String> {
    let state = app.state::<AppState>();
    let _sync_guard = state
        .sync_lock
        .lock()
        .map_err(|_| "获取同步锁失败".to_string())?;
    let data_dir = {
        let cfg = state
            .settings
            .lock()
            .map_err(|_| "读取设置锁失败".to_string())?;
        resolve_effective_data_dir(&cfg)
    };
    let summary = state.service.sync(&data_dir, force_rebuild)?;
    let _ = app.emit("usage-synced", &summary);
    drop(_sync_guard);
    refresh_tray_tooltip(app);
    maybe_notify_budget(app);
    Ok(summary)
}

/// 执行一次带并发保护的 Qoder 增量扫描并向前端推送同步完成事件
fn run_qoder_sync_and_emit(app: &AppHandle, force_rebuild: bool) -> Result<QoderSyncSummary, String> {
    let state = app.state::<AppState>();
    let _sync_guard = state
        .qoder_sync_lock
        .lock()
        .map_err(|_| "获取 Qoder 同步锁失败".to_string())?;
    let (enabled, data_dir) = {
        let cfg = state
            .settings
            .lock()
            .map_err(|_| "读取设置锁失败".to_string())?;
        (cfg.qoder_enabled, resolve_effective_qoder_data_dir(&cfg))
    };
    if !enabled {
        return Ok(QoderSyncSummary {
            dir_detected: data_dir.is_dir(),
            total_files: 0,
            parsed_files: 0,
            skipped_files: 0,
            removed_files: 0,
            skipped_bad_lines: 0,
            total_events: 0,
            elapsed_ms: 0,
            data_dir: data_dir.to_string_lossy().to_string(),
        });
    }
    let summary = state.qoder_service.sync_qoder_dir(&data_dir, force_rebuild)?;
    let _ = app.emit("qoder-usage-synced", &summary);
    Ok(summary)
}

/// 根据当前设置启动、重启或停止 Qoder 后台文件实时监听器
fn reload_qoder_watcher(app: &AppHandle) {
    let state = app.state::<AppState>();
    let (enabled, data_dir) = {
        let Ok(cfg) = state.settings.lock() else {
            return;
        };
        (
            cfg.auto_watch_enabled && cfg.qoder_enabled,
            resolve_effective_qoder_data_dir(&cfg),
        )
    };

    if let Ok(mut guard) = state.qoder_watcher.lock() {
        *guard = None;
    }

    if !enabled || !data_dir.is_dir() {
        return;
    }

    let app_handle = app.clone();
    if let Ok(new_watcher) = DebouncedWatcher::start_with_filter(
        data_dir,
        Duration::from_millis(WATCH_DEBOUNCE_MS),
        is_qoder_relevant_path,
        move || {
            let _ = run_qoder_sync_and_emit(&app_handle, false);
        },
    ) {
        if let Ok(mut guard) = state.qoder_watcher.lock() {
            *guard = Some(new_watcher);
        }
    }
}

/// 根据当前设置启动、重启或停止后台文件实时监听器
fn reload_watcher(app: &AppHandle) {
    let state = app.state::<AppState>();
    let (enabled, data_dir) = {
        let Ok(cfg) = state.settings.lock() else {
            return;
        };
        (cfg.auto_watch_enabled, resolve_effective_data_dir(&cfg))
    };

    // 先停止旧监听器
    if let Ok(mut guard) = state.watcher.lock() {
        *guard = None;
    }

    if !enabled || !data_dir.exists() {
        return;
    }

    let app_handle = app.clone();
    match DebouncedWatcher::start(data_dir, Duration::from_millis(WATCH_DEBOUNCE_MS), move || {
        let _ = run_sync_and_emit(&app_handle, false);
    }) {
        Ok(new_watcher) => {
            if let Ok(mut guard) = state.watcher.lock() {
                *guard = Some(new_watcher);
            }
        }
        Err(_) => {
            // 目录暂不可监听时静默降级，用户仍可手动刷新
        }
    }
}

/// 按当前语言构建系统托盘右键菜单
fn build_tray_menu<R: tauri::Runtime, M: Manager<R>>(
    manager: &M,
    lang: &str,
) -> tauri::Result<Menu<R>> {
    let is_en = lang.starts_with("en");
    let show_text = if is_en { "Open Window" } else { "打开主界面" };
    let refresh_text = if is_en { "Refresh Now" } else { "立即刷新" };
    let quit_text = if is_en { "Quit" } else { "退出应用" };

    let show_item = MenuItem::with_id(manager, "show", show_text, true, None::<&str>)?;
    let refresh_item = MenuItem::with_id(manager, "refresh", refresh_text, true, None::<&str>)?;
    let quit_item = MenuItem::with_id(manager, "quit", quit_text, true, None::<&str>)?;
    Menu::with_items(manager, &[&show_item, &refresh_item, &quit_item])
}

/// 初始化系统托盘图标与右键菜单
fn setup_tray(app: &tauri::App, lang: &str) -> tauri::Result<()> {
    let menu = build_tray_menu(app, lang)?;

    let mut builder = TrayIconBuilder::with_id("main-tray")
        .menu(&menu)
        .tooltip("Antigravity Usage Desktop")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_main_window(app),
            "refresh" => {
                let handle = app.clone();
                std::thread::spawn(move || {
                    let _ = run_sync_and_emit(&handle, false);
                });
            }
            "quit" => {
                let state = app.state::<AppState>();
                state.is_quitting.store(true, Ordering::SeqCst);
                if let Ok(mut guard) = state.watcher.lock() {
                    *guard = None;
                }
                if let Ok(mut guard) = state.qoder_watcher.lock() {
                    *guard = None;
                }
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    builder.build(app)?;
    Ok(())
}

#[tauri::command]
fn scan_and_sync(
    app: AppHandle,
    state: State<AppState>,
    force_rebuild: Option<bool>,
) -> Result<SyncSummary, String> {
    let _sync_guard = state
        .sync_lock
        .lock()
        .map_err(|_| "获取同步锁失败".to_string())?;
    let data_dir = {
        let cfg = state
            .settings
            .lock()
            .map_err(|_| "读取设置锁失败".to_string())?;
        resolve_effective_data_dir(&cfg)
    };
    let summary = state
        .service
        .sync(&data_dir, force_rebuild.unwrap_or(false))?;
    let _ = app.emit("usage-synced", &summary);
    drop(_sync_guard);
    refresh_tray_tooltip(&app);
    maybe_notify_budget(&app);
    Ok(summary)
}

#[tauri::command]
fn get_budget_status(state: State<AppState>) -> Result<BudgetStatusResponse, String> {
    let cfg = state
        .settings
        .lock()
        .map_err(|_| "读取设置锁失败".to_string())?
        .clone();
    evaluate_budget_now(&state.service, &cfg)
}

#[tauri::command]
fn export_report(
    state: State<AppState>,
    start_date: Option<String>,
    end_date: Option<String>,
    format: String,
    output_path: String,
    lang: Option<String>,
) -> Result<ExportResult, String> {
    let pricing = {
        let cfg = state
            .settings
            .lock()
            .map_err(|_| "读取设置锁失败".to_string())?;
        cfg.model_pricing.clone()
    };
    export_report_to_path(
        &state.service,
        &pricing,
        start_date.as_deref(),
        end_date.as_deref(),
        &format,
        PathBuf::from(output_path).as_path(),
        lang.as_deref().unwrap_or("zh-CN"),
    )
}

#[tauri::command]
fn get_overview(
    state: State<AppState>,
    start_date: Option<String>,
    end_date: Option<String>,
    granularity: Option<String>,
) -> Result<OverviewResponse, String> {
    let pricing = {
        let cfg = state
            .settings
            .lock()
            .map_err(|_| "读取设置锁失败".to_string())?;
        cfg.model_pricing.clone()
    };
    state.service.get_overview(
        start_date.as_deref(),
        end_date.as_deref(),
        granularity.as_deref().unwrap_or("day"),
        &pricing,
    )
}

#[tauri::command]
fn get_billing_breakdown(
    state: State<AppState>,
    start_date: Option<String>,
    end_date: Option<String>,
    period: Option<String>,
) -> Result<BillingSummaryResponse, String> {
    let (quota, pricing) = {
        let cfg = state
            .settings
            .lock()
            .map_err(|_| "读取设置锁失败".to_string())?;
        (cfg.quota.clone(), cfg.model_pricing.clone())
    };
    state.service.get_billing_breakdown_with_quota(
        start_date.as_deref(),
        end_date.as_deref(),
        period.as_deref().unwrap_or("day"),
        &quota,
        &pricing,
    )
}

#[tauri::command]
fn get_quota_summary(
    state: State<AppState>,
    start_date: Option<String>,
    end_date: Option<String>,
) -> Result<QuotaSummaryResponse, String> {
    let (quota, pricing) = {
        let cfg = state
            .settings
            .lock()
            .map_err(|_| "读取设置锁失败".to_string())?;
        (cfg.quota.clone(), cfg.model_pricing.clone())
    };
    state.service.get_quota_summary(
        start_date.as_deref(),
        end_date.as_deref(),
        &quota,
        &pricing,
    )
}

#[tauri::command]
fn get_project_breakdown(
    state: State<AppState>,
    start_date: Option<String>,
    end_date: Option<String>,
) -> Result<Vec<ProjectUsage>, String> {
    let pricing = {
        let cfg = state
            .settings
            .lock()
            .map_err(|_| "读取设置锁失败".to_string())?;
        cfg.model_pricing.clone()
    };
    state
        .service
        .get_project_breakdown(start_date.as_deref(), end_date.as_deref(), &pricing)
}

#[tauri::command]
fn get_model_breakdown(
    state: State<AppState>,
    start_date: Option<String>,
    end_date: Option<String>,
) -> Result<Vec<ModelUsage>, String> {
    let pricing = {
        let cfg = state
            .settings
            .lock()
            .map_err(|_| "读取设置锁失败".to_string())?;
        cfg.model_pricing.clone()
    };
    state
        .service
        .get_model_breakdown(start_date.as_deref(), end_date.as_deref(), &pricing)
}

#[tauri::command]
fn get_sessions(
    state: State<AppState>,
    start_date: Option<String>,
    end_date: Option<String>,
    search: Option<String>,
    sort_by: Option<String>,
) -> Result<Vec<SessionRow>, String> {
    let (quota, pricing) = {
        let cfg = state
            .settings
            .lock()
            .map_err(|_| "读取设置锁失败".to_string())?;
        (cfg.quota.clone(), cfg.model_pricing.clone())
    };
    state.service.get_sessions_with_quota(
        start_date.as_deref(),
        end_date.as_deref(),
        search.as_deref(),
        sort_by.as_deref().unwrap_or("time"),
        &quota,
        &pricing,
    )
}

#[tauri::command]
fn get_project_detail(
    state: State<AppState>,
    project_path: String,
    start_date: Option<String>,
    end_date: Option<String>,
    granularity: Option<String>,
) -> Result<ProjectDetailResponse, String> {
    let pricing = {
        let cfg = state
            .settings
            .lock()
            .map_err(|_| "读取设置锁失败".to_string())?;
        cfg.model_pricing.clone()
    };
    state.service.get_project_detail(
        &project_path,
        start_date.as_deref(),
        end_date.as_deref(),
        granularity.as_deref().unwrap_or("day"),
        &pricing,
    )
}

#[tauri::command]
fn get_session_detail(
    state: State<AppState>,
    conversation_id: String,
    start_date: Option<String>,
    end_date: Option<String>,
) -> Result<SessionDetailResponse, String> {
    let (data_dir, pricing) = {
        let cfg = state
            .settings
            .lock()
            .map_err(|_| "读取设置锁失败".to_string())?;
        (resolve_effective_data_dir(&cfg), cfg.model_pricing.clone())
    };
    state.service.get_session_detail(
        &data_dir,
        &conversation_id,
        start_date.as_deref(),
        end_date.as_deref(),
        &pricing,
    )
}

#[tauri::command]
fn reveal_session_log(state: State<AppState>, conversation_id: String) -> Result<(), String> {
    let data_dir = {
        let cfg = state
            .settings
            .lock()
            .map_err(|_| "读取设置锁失败".to_string())?;
        resolve_effective_data_dir(&cfg)
    };
    let safe_path = validate_session_log_path(&data_dir, &conversation_id)?;

    #[cfg(target_os = "windows")]
    {
        // Windows 下 canonicalize 返回 \\?\ 前缀，explorer /select 需要去掉该前缀
        let raw = safe_path.to_string_lossy();
        let display_path = raw.strip_prefix(r"\\?\").unwrap_or(&raw);
        std::process::Command::new("explorer")
            .arg(format!("/select,{display_path}"))
            .spawn()
            .map_err(|e| format!("打开资源管理器失败: {e}"))?;
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg("-R")
            .arg(&safe_path)
            .spawn()
            .map_err(|e| format!("打开 Finder 失败: {e}"))?;
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let parent = safe_path.parent().unwrap_or(&safe_path);
        std::process::Command::new("xdg-open")
            .arg(parent)
            .spawn()
            .map_err(|e| format!("打开文件管理器失败: {e}"))?;
    }

    Ok(())
}

#[tauri::command]
fn get_settings(state: State<AppState>) -> Result<SettingsResponse, String> {
    let cfg = state
        .settings
        .lock()
        .map_err(|_| "读取设置锁失败".to_string())?
        .clone();
    Ok(build_settings_response(cfg))
}

#[tauri::command]
fn save_settings(
    app: AppHandle,
    state: State<AppState>,
    mut new_settings: AppSettings,
) -> Result<SettingsResponse, String> {
    if new_settings.model_pricing.is_empty() {
        new_settings.model_pricing = default_model_pricing();
    }
    persist_settings(&state.app_data_dir, &new_settings)?;
    let (watcher_needs_reload, qoder_watcher_needs_reload, lang_changed, autostart_changed) = {
        let mut guard = state
            .settings
            .lock()
            .map_err(|_| "更新设置锁失败".to_string())?;
        let watcher_changed = guard.custom_data_dir != new_settings.custom_data_dir
            || guard.auto_watch_enabled != new_settings.auto_watch_enabled;
        let qoder_watcher_changed = guard.qoder_data_dir != new_settings.qoder_data_dir
            || guard.qoder_enabled != new_settings.qoder_enabled
            || guard.auto_watch_enabled != new_settings.auto_watch_enabled;
        let lang_changed = guard.language != new_settings.language;
        let autostart_changed = guard.launch_at_login != new_settings.launch_at_login;
        *guard = new_settings.clone();
        (
            watcher_changed,
            qoder_watcher_changed,
            lang_changed,
            autostart_changed,
        )
    };
    if watcher_needs_reload {
        reload_watcher(&app);
    }
    if qoder_watcher_needs_reload {
        reload_qoder_watcher(&app);
    }
    if autostart_changed {
        sync_autostart_state(&app, new_settings.launch_at_login);
    }
    if lang_changed {
        if let Some(tray) = app.tray_by_id("main-tray") {
            if let Ok(menu) = build_tray_menu(&app, &new_settings.language) {
                let _ = tray.set_menu(Some(menu));
            }
        }
    }
    refresh_tray_tooltip(&app);
    Ok(build_settings_response(new_settings))
}

#[tauri::command]
fn reset_default_pricing() -> Vec<crate::models::ModelPricing> {
    default_model_pricing()
}

// ============================================================
// Qoder 独立 Tauri Commands
// ============================================================

#[tauri::command]
fn refresh_qoder_usage(
    app: AppHandle,
    force_rebuild: Option<bool>,
) -> Result<QoderSyncSummary, String> {
    run_qoder_sync_and_emit(&app, force_rebuild.unwrap_or(false))
}

#[tauri::command]
fn get_qoder_overview(
    state: State<AppState>,
    start_date: Option<String>,
    end_date: Option<String>,
    granularity: Option<String>,
) -> Result<QoderOverviewResponse, String> {
    let (data_dir, pricing, aliases) = {
        let cfg = state
            .settings
            .lock()
            .map_err(|_| "读取设置锁失败".to_string())?;
        (
            resolve_effective_qoder_data_dir(&cfg),
            cfg.model_pricing.clone(),
            cfg.qoder_model_aliases.clone(),
        )
    };
    state.qoder_service.get_overview(
        &data_dir,
        start_date.as_deref(),
        end_date.as_deref(),
        granularity.as_deref().unwrap_or("day"),
        &pricing,
        &aliases,
    )
}

#[tauri::command]
fn get_qoder_breakdown(
    state: State<AppState>,
    start_date: Option<String>,
    end_date: Option<String>,
) -> Result<QoderBreakdownResponse, String> {
    let (data_dir, pricing, aliases) = {
        let cfg = state
            .settings
            .lock()
            .map_err(|_| "读取设置锁失败".to_string())?;
        (
            resolve_effective_qoder_data_dir(&cfg),
            cfg.model_pricing.clone(),
            cfg.qoder_model_aliases.clone(),
        )
    };
    state.qoder_service.get_breakdown(
        &data_dir,
        start_date.as_deref(),
        end_date.as_deref(),
        &pricing,
        &aliases,
    )
}

#[tauri::command]
fn get_qoder_sessions(
    state: State<AppState>,
    start_date: Option<String>,
    end_date: Option<String>,
    query: Option<QoderSessionQuery>,
) -> Result<QoderSessionsResponse, String> {
    let (data_dir, pricing, aliases) = {
        let cfg = state
            .settings
            .lock()
            .map_err(|_| "读取设置锁失败".to_string())?;
        (
            resolve_effective_qoder_data_dir(&cfg),
            cfg.model_pricing.clone(),
            cfg.qoder_model_aliases.clone(),
        )
    };
    let q = query.unwrap_or_default();
    state.qoder_service.get_sessions(
        &data_dir,
        start_date.as_deref(),
        end_date.as_deref(),
        &q,
        &pricing,
        &aliases,
    )
}

#[tauri::command]
fn get_qoder_session_detail(
    state: State<AppState>,
    session_id: String,
) -> Result<QoderSessionDetailResponse, String> {
    let (pricing, aliases) = {
        let cfg = state
            .settings
            .lock()
            .map_err(|_| "读取设置锁失败".to_string())?;
        (cfg.model_pricing.clone(), cfg.qoder_model_aliases.clone())
    };
    state
        .qoder_service
        .get_session_detail(&session_id, &pricing, &aliases)
}

#[tauri::command]
fn export_qoder_report(
    state: State<AppState>,
    start_date: Option<String>,
    end_date: Option<String>,
    format: String,
    output_path: String,
) -> Result<ExportResult, String> {
    let (data_dir, pricing, aliases) = {
        let cfg = state
            .settings
            .lock()
            .map_err(|_| "读取设置锁失败".to_string())?;
        (
            resolve_effective_qoder_data_dir(&cfg),
            cfg.model_pricing.clone(),
            cfg.qoder_model_aliases.clone(),
        )
    };
    let path = PathBuf::from(output_path.trim());
    let rows = state.qoder_service.export_report(
        &data_dir,
        start_date.as_deref(),
        end_date.as_deref(),
        &format,
        &path,
        &pricing,
        &aliases,
    )?;
    Ok(ExportResult {
        path: path.to_string_lossy().to_string(),
        format,
        rows,
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        builder = builder
            .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
                show_main_window(app);
            }))
            .plugin(tauri_plugin_autostart::init(
                MacosLauncher::LaunchAgent,
                Some(vec![AUTOSTART_ARG]),
            ))
            .plugin(tauri_plugin_updater::Builder::new().build())
            .plugin(tauri_plugin_process::init());
    }

    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| PathBuf::from("."));
            let cache_db_path = app_data_dir.join("usage_cache.db");
            let initial_settings = load_settings(&app_data_dir);
            let initial_lang = initial_settings.language.clone();
            let launch_at_login = initial_settings.launch_at_login;
            let start_minimized = initial_settings.start_minimized;

            app.manage(AppState {
                app_data_dir,
                service: UsageService::new(cache_db_path.clone()),
                qoder_service: QoderService::new(cache_db_path),
                settings: Mutex::new(initial_settings),
                watcher: Mutex::new(None),
                qoder_watcher: Mutex::new(None),
                sync_lock: Mutex::new(()),
                qoder_sync_lock: Mutex::new(()),
                is_quitting: AtomicBool::new(false),
            });

            setup_tray(app, &initial_lang)?;
            sync_autostart_state(app.handle(), launch_at_login);
            refresh_tray_tooltip(app.handle());
            reload_watcher(app.handle());
            reload_qoder_watcher(app.handle());

            // 开机自启且开启静默最小化时，直接跳过创建 WebView2 窗口，仅以纯 Rust 常驻托盘
            let launched_by_autostart = std::env::args().any(|arg| arg == AUTOSTART_ARG);
            if !(launched_by_autostart && start_minimized) {
                show_main_window(app.handle());
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            scan_and_sync,
            get_overview,
            get_billing_breakdown,
            get_quota_summary,
            get_project_breakdown,
            get_project_detail,
            get_model_breakdown,
            get_sessions,
            get_session_detail,
            reveal_session_log,
            get_settings,
            save_settings,
            reset_default_pricing,
            get_budget_status,
            export_report,
            refresh_qoder_usage,
            get_qoder_overview,
            get_qoder_breakdown,
            get_qoder_sessions,
            get_qoder_session_detail,
            export_qoder_report,
        ])
        .build(tauri::generate_context!())
        .expect("初始化 Antigravity Usage Desktop 失败")
        .run(|app_handle, event| {
            if let RunEvent::ExitRequested { api, .. } = event {
                let state = app_handle.state::<AppState>();
                let keep_in_tray = !state.is_quitting.load(Ordering::Relaxed)
                    && state
                        .settings
                        .lock()
                        .map(|s| s.close_to_tray)
                        .unwrap_or(true);
                if keep_in_tray {
                    // 主窗口关闭后彻底销毁以释放 WebView2 内存，仅保持 Rust 后端常驻托盘
                    api.prevent_exit();
                } else {
                    if let Ok(mut guard) = state.watcher.lock() {
                        *guard = None;
                    }
                    if let Ok(mut guard) = state.qoder_watcher.lock() {
                        *guard = None;
                    }
                }
            }
        });
}
