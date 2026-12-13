pub mod models;
pub mod service;
pub mod settings;

use crate::models::{
    AppSettings, ModelUsage, OverviewResponse, ProjectUsage, SessionRow, SettingsResponse,
    SyncSummary,
};
use crate::service::UsageService;
use crate::settings::{
    build_settings_response, default_model_pricing, load_settings, resolve_effective_data_dir,
    save_settings as persist_settings,
};
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{Manager, State};

/// 应用全局共享状态
pub struct AppState {
    pub app_data_dir: PathBuf,
    pub service: UsageService,
    pub settings: Mutex<AppSettings>,
}

#[tauri::command]
fn scan_and_sync(state: State<AppState>, force_rebuild: Option<bool>) -> Result<SyncSummary, String> {
    let data_dir = {
        let cfg = state.settings.lock().map_err(|_| "读取设置锁失败".to_string())?;
        resolve_effective_data_dir(&cfg)
    };
    state
        .service
        .sync(&data_dir, force_rebuild.unwrap_or(false))
}

#[tauri::command]
fn get_overview(
    state: State<AppState>,
    start_date: Option<String>,
    end_date: Option<String>,
    granularity: Option<String>,
) -> Result<OverviewResponse, String> {
    let pricing = {
        let cfg = state.settings.lock().map_err(|_| "读取设置锁失败".to_string())?;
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
fn get_project_breakdown(
    state: State<AppState>,
    start_date: Option<String>,
    end_date: Option<String>,
) -> Result<Vec<ProjectUsage>, String> {
    let pricing = {
        let cfg = state.settings.lock().map_err(|_| "读取设置锁失败".to_string())?;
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
        let cfg = state.settings.lock().map_err(|_| "读取设置锁失败".to_string())?;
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
    let pricing = {
        let cfg = state.settings.lock().map_err(|_| "读取设置锁失败".to_string())?;
        cfg.model_pricing.clone()
    };
    state.service.get_sessions(
        start_date.as_deref(),
        end_date.as_deref(),
        search.as_deref(),
        sort_by.as_deref().unwrap_or("time"),
        &pricing,
    )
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
    state: State<AppState>,
    mut new_settings: AppSettings,
) -> Result<SettingsResponse, String> {
    if new_settings.model_pricing.is_empty() {
        new_settings.model_pricing = default_model_pricing();
    }
    persist_settings(&state.app_data_dir, &new_settings)?;
    {
        let mut guard = state.settings.lock().map_err(|_| "更新设置锁失败".to_string())?;
        *guard = new_settings.clone();
    }
    Ok(build_settings_response(new_settings))
}

#[tauri::command]
fn reset_default_pricing() -> Vec<crate::models::ModelPricing> {
    default_model_pricing()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| PathBuf::from("."));
            let cache_db_path = app_data_dir.join("usage_cache.db");
            let initial_settings = load_settings(&app_data_dir);

            app.manage(AppState {
                app_data_dir,
                service: UsageService::new(cache_db_path),
                settings: Mutex::new(initial_settings),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            scan_and_sync,
            get_overview,
            get_project_breakdown,
            get_model_breakdown,
            get_sessions,
            get_settings,
            save_settings,
            reset_default_pricing,
        ])
        .run(tauri::generate_context!())
        .expect("运行 Antigravity Usage Desktop 失败");
}
