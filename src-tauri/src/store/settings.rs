fn write_settings_file(path: &std::path::Path, content: &str) -> Result<(), String> {
    let parent = path.parent().ok_or_else(|| "Settings path has no parent directory.".to_string())?;
    fs::create_dir_all(parent).map_err(|e| format!("Failed to create settings directory: {}", e))?;

    #[cfg(unix)]
    {
        use std::io::Write;
        use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
        let temp = parent.join(format!(".settings-{}.tmp", uuid::Uuid::new_v4().simple()));
        let result = (|| -> Result<(), String> {
            let mut file = fs::OpenOptions::new()
                .write(true).create_new(true).mode(0o600).open(&temp)
                .map_err(|e| format!("Failed to create temporary settings file: {}", e))?;
            file.write_all(content.as_bytes()).map_err(|e| format!("Failed to write settings: {}", e))?;
            file.sync_all().map_err(|e| format!("Failed to flush settings: {}", e))?;
            fs::rename(&temp, path).map_err(|e| format!("Failed to replace settings file: {}", e))?;
            fs::set_permissions(path, fs::Permissions::from_mode(0o600))
                .map_err(|e| format!("Failed to secure settings file: {}", e))?;
            Ok(())
        })();
        if result.is_err() {
            let _ = fs::remove_file(&temp);
        }
        result
    }

    #[cfg(not(unix))]
    {
        fs::write(path, content).map_err(|e| format!("Failed to write settings: {}", e))
    }
}

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use crate::AppState;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct AppSettings {
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default = "default_accent")]
    pub accent_color: String,
    #[serde(default = "default_font_size")]
    pub terminal_font_size: u32,
    #[serde(default = "default_color_scheme")]
    pub terminal_color_scheme: String,
    #[serde(default = "default_font_size")]
    pub editor_font_size: u32,
    #[serde(default = "default_dock_position")]
    pub dock_position: String,
    #[serde(default)]
    pub auto_hide_dock: bool,
    #[serde(default)]
    pub desktop_icon_size: Option<String>,
    #[serde(default)]
    pub auto_full_screen: Option<bool>,
    #[serde(default = "default_polling")]
    pub polling_interval_ms: u64,
    #[serde(default = "default_true")]
    pub show_hidden_files: bool,
    #[serde(default)]
    pub wallpaper: Option<String>,
    #[serde(default)]
    pub custom_wallpaper_url: Option<String>,
    #[serde(default)]
    pub icon_positions: Option<serde_json::Value>,
    #[serde(default)]
    pub sticky_notes: Option<String>,
    #[serde(default)]
    pub favorites: Option<Vec<String>>,
    #[serde(default = "default_pinned_apps")]
    pub pinned_apps: Option<Vec<String>>,
}

fn default_theme() -> String { "dark".into() }
fn default_accent() -> String { "#89B4FA".into() }
fn default_font_size() -> u32 { 14 }
fn default_color_scheme() -> String { "catppuccin-mocha".into() }
fn default_dock_position() -> String { "bottom".into() }
fn default_polling() -> u64 { 2000 }
fn default_true() -> bool { true }
fn default_pinned_apps() -> Option<Vec<String>> {
    Some(vec![
        "terminal".into(),
        "files".into(),
        "editor".into(),
        "monitor".into(),
        "docker".into(),
        "database".into(),
        "ssh".into(),
    ])
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            theme: default_theme(),
            accent_color: default_accent(),
            terminal_font_size: default_font_size(),
            terminal_color_scheme: default_color_scheme(),
            editor_font_size: default_font_size(),
            dock_position: default_dock_position(),
            auto_hide_dock: false,
            desktop_icon_size: Some("medium".into()),
            auto_full_screen: Some(false),
            polling_interval_ms: default_polling(),
            show_hidden_files: true,
            wallpaper: Some("sonoma".into()),
            custom_wallpaper_url: None,
            icon_positions: None,
            sticky_notes: None,
            favorites: Some(vec!["/".into(), "/home".into(), "/etc".into(), "/var/log".into(), "/tmp".into()]),
            pinned_apps: default_pinned_apps(),
        }
    }
}

pub fn get_sshdesktop_dir() -> PathBuf {
    if let Some(base) = directories::BaseDirs::new() {
        let home_dot_dir = base.home_dir().join(".sshdesktop");
        let _ = fs::create_dir_all(&home_dot_dir);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&home_dot_dir, fs::Permissions::from_mode(0o700));
        }
        return home_dot_dir;
    }
    let local = PathBuf::from(".sshdesktop");
    let _ = fs::create_dir_all(&local);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&local, fs::Permissions::from_mode(0o700));
    }
    local
}

pub fn get_clouddesk_dir() -> PathBuf {
    get_sshdesktop_dir()
}

fn get_settings_path() -> PathBuf {
    let dir = get_sshdesktop_dir();
    dir.join("settings.json")
}

#[tauri::command]
pub async fn settings_get(_state: tauri::State<'_, AppState>) -> Result<AppSettings, String> {
    let path = get_settings_path();
    let dir = get_sshdesktop_dir();
    if let Ok(content) = fs::read_to_string(&path) {
        if let Ok(mut settings) = serde_json::from_str::<AppSettings>(&content) {
            if settings.pinned_apps.is_none() {
                let pinned_file = dir.join("pinned_apps.json");
                if let Ok(pinned_content) = fs::read_to_string(&pinned_file) {
                    if let Ok(apps) = serde_json::from_str::<Vec<String>>(&pinned_content) {
                        settings.pinned_apps = Some(apps);
                    }
                }
                if settings.pinned_apps.is_none() {
                    settings.pinned_apps = default_pinned_apps();
                }
            }
            return Ok(settings);
        }
    }
    // Fallback check legacy location (~/.clouddesk/settings.json or AppData)
    if let Some(base) = directories::BaseDirs::new() {
        let legacy_home = base.home_dir().join(".clouddesk").join("settings.json");
        if let Ok(content) = fs::read_to_string(&legacy_home) {
            if let Ok(settings) = serde_json::from_str::<AppSettings>(&content) {
                let _ = write_settings_file(&path, &content);
                return Ok(settings);
            }
        }
        let legacy = base.data_local_dir().join("clouddesk").join("settings.json");
        if let Ok(content) = fs::read_to_string(legacy) {
            if let Ok(settings) = serde_json::from_str::<AppSettings>(&content) {
                let _ = write_settings_file(&path, &content);
                return Ok(settings);
            }
        }
    }
    let default_settings = AppSettings::default();
    if let Ok(serialized) = serde_json::to_string_pretty(&default_settings) {
        let _ = write_settings_file(&path, &serialized);
        let pinned_path = dir.join("pinned_apps.json");
        if let Some(ref apps) = default_settings.pinned_apps {
            if let Ok(pinned_json) = serde_json::to_string_pretty(apps) {
                let _ = write_settings_file(&pinned_path, &pinned_json);
            }
        }
    }
    Ok(default_settings)
}

#[tauri::command]
pub async fn settings_save(_state: tauri::State<'_, AppState>, settings: AppSettings) -> Result<(), String> {
    let path = get_settings_path();
    let dir = get_sshdesktop_dir();
    let json = serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())?;
    if json.len() > 4 * 1024 * 1024 {
        return Err("Settings data exceeds the 4 MiB limit.".into());
    }
    write_settings_file(&path, &json)?;
    if let Some(ref apps) = settings.pinned_apps {
        let pinned_path = dir.join("pinned_apps.json");
        if let Ok(pinned_json) = serde_json::to_string_pretty(apps) {
            let _ = write_settings_file(&pinned_path, &pinned_json);
        }
    }
    Ok(())
}
