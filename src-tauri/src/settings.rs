use crate::models::{AppSettings, ModelPricing, SettingsResponse};
use std::fs;
use std::path::{Path, PathBuf};

/// 获取跨平台默认 Google Antigravity 数据目录（~/.gemini/antigravity）
pub fn default_antigravity_data_dir() -> PathBuf {
    dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(".gemini")
        .join("antigravity")
}

/// 获取跨平台默认 Qoder 数据目录（~/.qoder/projects）
pub fn default_qoder_data_dir() -> PathBuf {
    dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(".qoder")
        .join("projects")
}

/// 内置静态模型单价表（USD / 百万 Token，仅作参考估算，用户可在设置页覆盖）
pub fn default_model_pricing() -> Vec<ModelPricing> {
    vec![
        ModelPricing {
            model_pattern: "gemini-4-neon".to_string(),
            input_per_million: 1.25,
            cache_read_per_million: 0.3125,
            output_per_million: 10.0,
        },
        ModelPricing {
            model_pattern: "gemini-4-hydrogen".to_string(),
            input_per_million: 0.30,
            cache_read_per_million: 0.075,
            output_per_million: 2.50,
        },
        ModelPricing {
            model_pattern: "gemini-2.5-pro".to_string(),
            input_per_million: 1.25,
            cache_read_per_million: 0.3125,
            output_per_million: 10.0,
        },
        ModelPricing {
            model_pattern: "gemini-2.5-flash".to_string(),
            input_per_million: 0.15,
            cache_read_per_million: 0.0375,
            output_per_million: 0.60,
        },
        ModelPricing {
            model_pattern: "claude-opus".to_string(),
            input_per_million: 15.0,
            cache_read_per_million: 1.50,
            output_per_million: 75.0,
        },
        ModelPricing {
            model_pattern: "claude-sonnet".to_string(),
            input_per_million: 3.0,
            cache_read_per_million: 0.30,
            output_per_million: 15.0,
        },
    ]
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            custom_data_dir: None,
            qoder_data_dir: None,
            qoder_enabled: true,
            qoder_model_aliases: Vec::new(),
            theme: "system".to_string(),
            language: "zh-CN".to_string(),
            show_estimated_cost: true,
            close_to_tray: true,
            auto_watch_enabled: true,
            launch_at_login: false,
            start_minimized: true,
            auto_check_updates: true,
            budget: crate::models::BudgetSettings::default(),
            quota: crate::models::QuotaSettings::default(),
            model_pricing: default_model_pricing(),
        }
    }
}

/// 计算单次或汇总调用的参考费用（按最长前缀匹配单价表）
pub fn estimate_cost_usd(
    model: &str,
    input_tokens: u64,
    cache_read_tokens: u64,
    output_tokens: u64,
    pricing_list: &[ModelPricing],
) -> (f64, bool) {
    let model_lower = model.to_lowercase();
    let matched = pricing_list
        .iter()
        .filter(|p| {
            let key = p.model_pattern.trim().to_lowercase();
            !key.is_empty() && (model_lower == key || model_lower.starts_with(&key) || model_lower.contains(&key))
        })
        .max_by_key(|p| p.model_pattern.trim().len());

    if let Some(p) = matched {
        let cost = (input_tokens as f64 / 1_000_000.0) * p.input_per_million
            + (cache_read_tokens as f64 / 1_000_000.0) * p.cache_read_per_million
            + (output_tokens as f64 / 1_000_000.0) * p.output_per_million;
        (cost, true)
    } else {
        (0.0, false)
    }
}

/// 从应用数据目录加载设置（不存在或损坏时回退默认设置）
pub fn load_settings(app_data_dir: &Path) -> AppSettings {
    let path = app_data_dir.join("settings.json");
    if let Ok(raw) = fs::read_to_string(&path) {
        if let Ok(mut parsed) = serde_json::from_str::<AppSettings>(&raw) {
            if parsed.model_pricing.is_empty() {
                parsed.model_pricing = default_model_pricing();
            }
            return parsed;
        }
    }
    AppSettings::default()
}

/// 将设置持久化到应用数据目录
pub fn save_settings(app_data_dir: &Path, settings: &AppSettings) -> Result<(), String> {
    fs::create_dir_all(app_data_dir).map_err(|e| format!("创建配置目录失败: {e}"))?;
    let path = app_data_dir.join("settings.json");
    let content =
        serde_json::to_string_pretty(settings).map_err(|e| format!("序列化设置失败: {e}"))?;
    fs::write(&path, content).map_err(|e| format!("写入设置文件失败: {e}"))
}

/// 解析当前实际生效的 Antigravity 数据目录
pub fn resolve_effective_data_dir(settings: &AppSettings) -> PathBuf {
    if let Some(custom) = &settings.custom_data_dir {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    default_antigravity_data_dir()
}

/// 解析当前实际生效的 Qoder 数据目录
pub fn resolve_effective_qoder_data_dir(settings: &AppSettings) -> PathBuf {
    if let Some(custom) = &settings.qoder_data_dir {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    default_qoder_data_dir()
}

/// 组装前端展示用的设置与路径状态响应
pub fn build_settings_response(settings: AppSettings) -> SettingsResponse {
    let default_dir = default_antigravity_data_dir();
    let effective_dir = resolve_effective_data_dir(&settings);
    let data_dir_valid = effective_dir.join("brain").is_dir();
    let has_metadata_db = effective_dir.join("conversation_summaries.db").is_file();

    let default_qoder_dir = default_qoder_data_dir();
    let effective_qoder_dir = resolve_effective_qoder_data_dir(&settings);
    let qoder_dir_valid = effective_qoder_dir.is_dir();

    SettingsResponse {
        settings,
        default_data_dir: default_dir.to_string_lossy().to_string(),
        effective_data_dir: effective_dir.to_string_lossy().to_string(),
        data_dir_valid,
        has_metadata_db,
        default_qoder_data_dir: default_qoder_dir.to_string_lossy().to_string(),
        effective_qoder_data_dir: effective_qoder_dir.to_string_lossy().to_string(),
        qoder_dir_valid,
    }
}
