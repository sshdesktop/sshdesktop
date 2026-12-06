pub fn validate_ssh_target(host: &str, port: u16, username: &str) -> Result<(), String> {
    let raw_host = host;
    let raw_username = username;
    let host = host.trim();
    let username = username.trim();
    if host.is_empty() || username.is_empty()
        || host != raw_host || username != raw_username
        || host.len() > 253
        || !host.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b'_' | b':' | b'[' | b']'))
    {
        return Err("Invalid SSH hostname or IP address.".into());
    }
    let ip_candidate = host.strip_prefix('[').and_then(|v| v.strip_suffix(']')).unwrap_or(host);
    if ip_candidate.parse::<std::net::IpAddr>().is_err() {
        let labels: Vec<&str> = host.split('.').collect();
        if labels.iter().any(|label| label.is_empty() || label.len() > 63
            || label.starts_with('-') || label.ends_with('-')
            || !label.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_'))
        {
            return Err("Invalid SSH hostname.".into());
        }
    }
    if username.is_empty() || username.len() > 128
        || !username.as_bytes()[0].is_ascii_alphanumeric()
        || !username.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'.' | b'-'))
    {
        return Err("Invalid SSH username.".into());
    }
    if port == 0 {
        return Err("SSH port must be between 1 and 65535.".into());
    }
    Ok(())
}

pub fn parse_and_validate_proxy_jump(proxy_jump: &str) -> Result<(String, u16, Option<String>), String> {
    let trimmed = proxy_jump.trim();
    if trimmed.is_empty() {
        return Err("ProxyJump cannot be empty if specified.".into());
    }
    if trimmed.len() > 300
        || trimmed.chars().any(|c| c.is_control() || c.is_whitespace() || matches!(c, ';' | '&' | '|' | '`' | '$' | '>' | '<' | '"' | '\''))
    {
        return Err("ProxyJump contains invalid control or shell metacharacters.".into());
    }

    let (username_opt, rest) = if let Some((u, r)) = trimmed.split_once('@') {
        if u.is_empty() || u.len() > 128
            || !u.as_bytes()[0].is_ascii_alphanumeric()
            || !u.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'.' | b'-'))
        {
            return Err("Invalid ProxyJump username.".into());
        }
        (Some(u.to_string()), r)
    } else {
        (None, trimmed)
    };

    let (host, port) = if rest.starts_with('[') {
        if let Some(closing) = rest.find(']') {
            let ip_candidate = &rest[1..closing];
            let after_bracket = &rest[closing + 1..];
            let p = if after_bracket.is_empty() {
                22
            } else if let Some(p_str) = after_bracket.strip_prefix(':') {
                p_str.parse::<u16>().map_err(|_| "Invalid ProxyJump port number.".to_string())?
            } else {
                return Err("Invalid ProxyJump IPv6 host specification.".into());
            };
            (ip_candidate.to_string(), p)
        } else {
            return Err("Unclosed bracket in ProxyJump IPv6 address.".into());
        }
    } else if let Some((h, p_str)) = rest.rsplit_once(':') {
        if let Ok(p) = p_str.parse::<u16>() {
            if p == 0 {
                return Err("ProxyJump port must be between 1 and 65535.".into());
            }
            (h.to_string(), p)
        } else {
            (rest.to_string(), 22)
        }
    } else {
        (rest.to_string(), 22)
    };

    let host_user = username_opt.as_deref().unwrap_or("root");
    validate_ssh_target(&host, port, host_user)
        .map_err(|e| format!("Invalid ProxyJump target ({}): {}", host, e))?;

    Ok((host, port, username_opt))
}

use serde::{Deserialize, Serialize};
use uuid::Uuid;
use crate::AppState;

fn default_ssh_port() -> u16 {
    22
}

fn default_ssh_username() -> String {
    "root".to_string()
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ConnectionConfig {
    #[serde(default)]
    pub id: Option<String>,
    #[serde(default)]
    pub name: String,
    pub host: String,
    #[serde(default = "default_ssh_port")]
    pub port: u16,
    #[serde(default = "default_ssh_username")]
    pub username: String,
    #[serde(default)]
    pub password: Option<String>,
    #[serde(default, alias = "privateKeyPath")]
    pub private_key_path: Option<String>,
    #[serde(default)]
    pub passphrase: Option<String>,
    #[serde(default, alias = "authMethod")]
    pub auth_method: Option<String>,
    #[serde(default)]
    pub color: Option<String>,
    #[serde(default)]
    pub group: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default, alias = "keepaliveIntervalSec")]
    pub keepalive_interval_sec: Option<u32>,
    #[serde(default, alias = "proxyJump")]
    pub proxy_jump: Option<String>,
    #[serde(default, alias = "tcpOnly")]
    pub tcp_only: Option<bool>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ConnectionInfo {
    pub id: String,
    pub name: String,
    pub host: String,
    pub port: u16,
    pub username: String,
    pub connected: bool,
    pub connected_at: i64,
}

#[derive(Clone)]
pub struct SshConnection {
    pub id: String,
    pub config: ConnectionConfig,
    pub connected: bool,
    pub connected_at: i64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct UserPrivilegeInfo {
    pub username: String,
    pub uid: u32,
    pub gid: u32,
    pub home_dir: String,
    pub is_root: bool,
    pub has_sudo: bool,
    pub sudo_type: String, // "root" | "passwordless" | "password" | "none"
    pub sudo_verified: Option<bool>,
    pub groups: Vec<String>,
}

lazy_static::lazy_static! {
    static ref USER_PRIVILEGE_CACHE: parking_lot::Mutex<std::collections::HashMap<String, UserPrivilegeInfo>> = parking_lot::Mutex::new(std::collections::HashMap::new());
}

pub fn get_cached_user_privilege(conn_id: &str) -> Option<UserPrivilegeInfo> {
    let map = USER_PRIVILEGE_CACHE.lock();
    map.get(conn_id).cloned()
}

pub fn get_cached_user_privilege_for_user(conn_id: &str, expected_user: &str) -> Option<UserPrivilegeInfo> {
    let map = USER_PRIVILEGE_CACHE.lock();
    if let Some(cached) = map.get(conn_id) {
        if cached.username == expected_user {
            return Some(cached.clone());
        }
    }
    None
}

pub fn set_cached_user_privilege(conn_id: &str, info: UserPrivilegeInfo) {
    let mut map = USER_PRIVILEGE_CACHE.lock();
    map.insert(conn_id.to_string(), info.clone());
    if conn_id == "default" {
        map.insert("default".to_string(), info);
    }
}

pub fn invalidate_user_privilege_cache(conn_id: &str) {
    let mut map = USER_PRIVILEGE_CACHE.lock();
    map.remove(conn_id);
    map.remove("default");
}

/// A short-lived password file for PuTTY command-line tools. The password is
/// never placed in process arguments; the file is owner-only on Unix and lives
/// in the current user's protected temporary directory on Windows.
pub struct SshPasswordFile {
    path: std::path::PathBuf,
}

impl SshPasswordFile {
    pub fn path(&self) -> &std::path::Path {
        &self.path
    }
}

impl Drop for SshPasswordFile {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.path);
    }
}

pub fn create_password_file(password: &str) -> Result<SshPasswordFile, String> {
    if password.len() > 16 * 1024 || password.bytes().any(|byte| matches!(byte, 0 | 10 | 13)) {
        return Err("SSH password is too large or contains unsupported control characters.".into());
    }
    let path = std::env::temp_dir().join(format!("sshdesktop-pw-{}.tmp", Uuid::new_v4()));
    #[cfg(unix)]
    let mut file = {
        use std::os::unix::fs::OpenOptionsExt;
        std::fs::OpenOptions::new().write(true).create_new(true).mode(0o600)
            .open(&path).map_err(|e| format!("Could not create protected SSH password file: {}", e))?
    };
    #[cfg(not(unix))]
    let mut file = std::fs::OpenOptions::new().write(true).create_new(true)
        .open(&path).map_err(|e| format!("Could not create protected SSH password file: {}", e))?;
    #[cfg(windows)]
    if let Err(error) = secure_private_key_permissions(&path) {
        drop(file);
        let _ = std::fs::remove_file(&path);
        return Err(format!("Could not secure SSH password file permissions: {}", error));
    }
    use std::io::Write;
    if let Err(error) = writeln!(file, "{}", password).and_then(|_| file.sync_all()) {
        // Windows does not allow removing an open file. Close the handle before
        // cleanup so a failed credential write cannot leave a plaintext secret.
        drop(file);
        let _ = std::fs::remove_file(&path);
        return Err(format!("Could not write protected SSH password file: {}", error));
    }
    Ok(SshPasswordFile { path })
}

pub fn get_plink_path() -> &'static str {
    if std::path::Path::new(r"C:\Program Files\PuTTY\plink.exe").exists() {
        r"C:\Program Files\PuTTY\plink.exe"
    } else if std::path::Path::new(r"C:\Program Files (x86)\PuTTY\plink.exe").exists() {
        r"C:\Program Files (x86)\PuTTY\plink.exe"
    } else {
        "plink"
    }
}

pub fn cleanup_putty_host_key(host: &str, port: &str) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let keys = [
            format!("ssh-ed25519@{}:{}", port, host),
            format!("ssh-rsa@{}:{}", port, host),
            format!("ecdsa-sha2-nistp256@{}:{}", port, host),
            format!("rsa2@{}:{}", port, host),
        ];
        for k in &keys {
            let _ = std::process::Command::new("reg")
                .args(["delete", r"HKCU\Software\SimonTatham\PuTTY\SshHostKeys", "/v", k, "/f"])
                .creation_flags(0x08000000)
                .output();
        }
    }
}


pub fn is_ppk_key(path_or_content: &str) -> bool {
    let trimmed = path_or_content.trim();
    if trimmed.to_lowercase().ends_with(".ppk") {
        return true;
    }
    if trimmed.contains("PuTTY-User-Key-File") {
        return true;
    }
    if let Ok(metadata) = std::fs::metadata(trimmed) {
        if metadata.is_file() && metadata.len() <= 1024 * 1024 {
            if let Ok(content) = std::fs::read_to_string(trimmed) {
                if content.contains("PuTTY-User-Key-File") {
                    return true;
                }
            }
        }
    }
    false
}

#[cfg(windows)]
pub fn secure_windows_private_key(path: &std::path::Path) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    let username = std::env::var("USERNAME")
        .map_err(|_| "Could not determine the current Windows account; refusing to use an unsecured private key.".to_string())?;
    if username.trim().is_empty() {
        return Err("The current Windows account name is empty; refusing to use an unsecured private key.".into());
    }
    let path_str = path.to_string_lossy();
    // Strip pre-existing inherited and explicit ACEs before applying owner-only DACL
    let reset = std::process::Command::new("icacls.exe")
        .arg(&*path_str)
        .arg("/reset")
        .creation_flags(0x08000000)
        .output()
        .map_err(|e| format!("Failed to reset inherited private-key ACLs: {}", e))?;
    if !reset.status.success() {
        return Err(format!("Could not reset existing private-key ACLs: {}", String::from_utf8_lossy(&reset.stderr).trim()));
    }

    let output = std::process::Command::new("icacls.exe")
        .arg(&*path_str)
        .arg("/inheritance:r")
        .arg("/grant:r")
        .arg(format!("{}:(F)", username))
        .arg("/remove:g")
        .arg("Users")
        .arg("/remove:g")
        .arg("Authenticated Users")
        .creation_flags(0x08000000) // CREATE_NO_WINDOW
        .output()
        .map_err(|e| format!("Failed to invoke icacls: {}", e))?;
    if !output.status.success() {
        let err_msg = String::from_utf8_lossy(&output.stderr);
        return Err(format!("icacls failed: {}", err_msg.trim()));
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn secure_windows_private_key(_path: &std::path::Path) -> Result<(), String> {
    Ok(())
}

pub fn secure_private_key_permissions(path: &std::path::Path) -> Result<(), String> {
    let metadata = std::fs::symlink_metadata(path)
        .map_err(|e| format!("Could not inspect private key path: {}", e))?;
    if metadata.file_type().is_symlink() || !metadata.is_file() {
        return Err("Refusing to use a private key path that is not a regular non-symlink file.".into());
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600))
            .map_err(|e| format!("Failed to secure private key permissions (0600): {}", e))?;
    }
    #[cfg(windows)]
    {
        secure_windows_private_key(path)?;
    }
    Ok(())
}

pub fn write_secure_private_key(path: &std::path::Path, data: &[u8]) -> Result<(), String> {
    if data.is_empty() || data.len() > 16 * 1024 * 1024 {
        return Err("Private-key data must be between 1 byte and 16 MiB.".into());
    }
    #[cfg(unix)]
    {
        use std::io::Write;
        use std::os::unix::fs::OpenOptionsExt;
        let parent = path.parent().ok_or_else(|| "Private key path has no parent directory.".to_string())?;
        let temp = parent.join(format!(".sshdesktop-key-{}.tmp", Uuid::new_v4().simple()));
        let result = (|| -> Result<(), String> {
            let mut file = std::fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .mode(0o600)
                .open(&temp)
                .map_err(|e| format!("Failed to create protected temporary private key: {}", e))?;
            file.write_all(data).map_err(|e| format!("Failed to write private key data: {}", e))?;
            file.sync_all().map_err(|e| format!("Failed to flush private key data: {}", e))?;
            std::fs::rename(&temp, path)
                .map_err(|e| format!("Failed to atomically replace private key: {}", e))?;
            Ok(())
        })();
        if result.is_err() {
            let _ = std::fs::remove_file(&temp);
        }
        result
    }
    #[cfg(windows)]
    {
        use std::io::Write;
        use std::os::windows::ffi::OsStrExt;
        let parent = path.parent().ok_or_else(|| "Private key path has no parent directory.".to_string())?;
        let temp = parent.join(format!(".sshdesktop-key-{}.tmp", Uuid::new_v4().simple()));
        let result = (|| -> Result<(), String> {
            let mut file = std::fs::OpenOptions::new().write(true).create_new(true).open(&temp)
                .map_err(|e| format!("Failed to create temporary private key: {}", e))?;
            secure_private_key_permissions(&temp)?;
            file.write_all(data).map_err(|e| format!("Failed to write private key: {}", e))?;
            file.sync_all().map_err(|e| format!("Failed to flush private key: {}", e))?;
            #[link(name = "Kernel32")]
            extern "system" {
                fn MoveFileExW(existing_name: *const u16, new_name: *const u16, flags: u32) -> i32;
            }
            const MOVEFILE_REPLACE_EXISTING: u32 = 0x1;
            const MOVEFILE_WRITE_THROUGH: u32 = 0x8;
            let source: Vec<u16> = temp.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
            let destination: Vec<u16> = path.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
            let replaced = unsafe {
                MoveFileExW(source.as_ptr(), destination.as_ptr(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)
            };
            if replaced == 0 {
                return Err(format!("Failed to atomically replace private key: {}", std::io::Error::last_os_error()));
            }
            Ok(())
        })();
        if result.is_err() {
            let _ = std::fs::remove_file(&temp);
        }
        result
    }
    #[cfg(not(any(unix, windows)))]
    {
        std::fs::write(path, data).map_err(|e| format!("Failed to write private key: {}", e))?;
        Ok(())
    }
}

/// Isolate explicit OpenSSH CLI connections from user ~/.ssh/config syntax issues
/// when ProxyJump is not used, preventing malformed unrelated entries from failing connects.
pub fn apply_isolated_ssh_config(cmd: &mut tokio::process::Command, proxy_jump: Option<&str>) {
    if proxy_jump.map(|v| v.trim().is_empty()).unwrap_or(true) {
        cmd.arg("-F").arg(if cfg!(windows) { "NUL" } else { "/dev/null" });
    }
}

/// Forward explicit trusted host key fingerprints from ~/.ssh/known_hosts to PuTTY/Plink
/// via `-hostkey` so `-batch` mode works after OpenSSH/russh already trusted the server.
pub fn apply_plink_trusted_hostkeys(cmd: &mut tokio::process::Command, host: &str, port: u16) {
    for fp in crate::ssh::known_hosts::get_trusted_hostkey_fingerprints(host, port) {
        cmd.arg("-hostkey").arg(fp);
    }
}

pub fn resolve_key_path(key_input: &str) -> Option<String> {
    let trimmed = key_input.trim();
    if trimmed.is_empty() {
        return None;
    }

    // Expand OpenSSH-style home-relative identity paths before filesystem
    // validation so CLI backends and native russh resolve the same key.
    let expanded = if trimmed == "~" {
        directories::BaseDirs::new()?.home_dir().to_string_lossy().to_string()
    } else if trimmed.starts_with("~/") || trimmed.starts_with("~\\") {
        let base_dirs = directories::BaseDirs::new()?;
        base_dirs.home_dir().join(&trimmed[2..]).to_string_lossy().to_string()
    } else {
        trimmed.to_string()
    };
    let trimmed = expanded.as_str();
    let path = std::path::Path::new(trimmed);
    if let Ok(metadata) = std::fs::symlink_metadata(path) {
        if metadata.file_type().is_symlink() || !metadata.is_file() || metadata.len() > 16 * 1024 * 1024 {
            log::error!("SSH Desktop: Refusing invalid, symlinked, or oversized private key: {}", path.display());
            return None;
        }
        if secure_private_key_permissions(path).is_err() {
            log::error!("SSH Desktop: Refusing to use private key because permissions could not be secured: {}", path.display());
            return None;
        }
        return Some(trimmed.to_string());
    }

    // Check if path references legacy ~/.clouddesk or ~/.sshdesktop
    let migrated = trimmed.replace(".clouddesk", ".sshdesktop");
    let p_migrated = std::path::Path::new(&migrated);
    if let Ok(metadata) = std::fs::symlink_metadata(p_migrated) {
        if metadata.file_type().is_symlink() || !metadata.is_file() || metadata.len() > 16 * 1024 * 1024 {
            log::error!("SSH Desktop: Refusing invalid, symlinked, or oversized migrated private key: {}", p_migrated.display());
            return None;
        }
        if secure_private_key_permissions(p_migrated).is_err() {
            log::error!("SSH Desktop: Refusing to use migrated private key because permissions could not be secured: {}", p_migrated.display());
            return None;
        }
        return Some(migrated);
    }

    None
}

pub fn ensure_key_file(conn_id: &str, key_input: &str) -> Option<String> {
    let trimmed = key_input.trim();
    if trimmed.is_empty() {
        return None;
    }

    // 1. If it's already an existing file on disk, return its path
    let p = std::path::Path::new(trimmed);
    if let Ok(metadata) = std::fs::symlink_metadata(p) {
        if metadata.file_type().is_symlink() || !metadata.is_file() || metadata.len() > 16 * 1024 * 1024 {
            log::error!("SSH Desktop: Refusing invalid, symlinked, or oversized private key: {}", p.display());
            return None;
        }
        if secure_private_key_permissions(p).is_err() {
            log::error!("SSH Desktop: Refusing to use private key because permissions could not be secured: {}", p.display());
            return None;
        }
        return Some(trimmed.to_string());
    }

    // 2. If it is raw key content (PEM or PPK)
    if trimmed.len() > 1024 * 1024 {
        log::error!("SSH Desktop: Refusing oversized inline private-key material.");
        return None;
    }
    if trimmed.contains("PRIVATE KEY") || trimmed.contains("PuTTY-User-Key-File") || trimmed.lines().count() > 1 {
        if let Some(base) = directories::BaseDirs::new() {
            let keys_dir = base.home_dir().join(".sshdesktop").join("keys");
            if std::fs::create_dir_all(&keys_dir).is_err() {
                return None;
            }

            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                if std::fs::set_permissions(&keys_dir, std::fs::Permissions::from_mode(0o700)).is_err() {
                    return None;
                }
            }

            let is_ppk = is_ppk_key(trimmed);
            let ext = if is_ppk { "ppk" } else { "pem" };
            let safe_id = conn_id.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').collect::<String>();
            if safe_id.is_empty() {
                log::error!("SSH Desktop: Refusing to persist private key without a valid connection ID.");
                return None;
            }
            let target_file = keys_dir.join(format!("{}.{}", safe_id, ext));

            if write_secure_private_key(&target_file, trimmed.as_bytes()).is_ok() {
                return target_file.to_str().map(|s| s.to_string());
            }
        }
    }

    None
}

#[tauri::command]
pub async fn ssh_connect(state: tauri::State<'_, AppState>, mut config: ConnectionConfig) -> Result<String, String> {
    validate_ssh_target(&config.host, config.port, &config.username)?;

    if let Some(provided_id) = config.id.as_deref() {
        if provided_id.is_empty()
            || provided_id.len() > 128
            || provided_id == "default"
            || !provided_id.bytes().all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
        {
            return Err("Invalid SSH connection ID.".into());
        }
    }
    let id = config.id.clone().unwrap_or_else(|| Uuid::new_v4().to_string());
    config.id = Some(id.clone());

    // Serialize connection attempts for this ID. Weak entries are pruned on
    // each acquisition so completed IDs do not accumulate in AppState.
    let connection_lock = {
        let mut locks = state.connection_locks.lock();
        locks.retain(|_, weak_lock| weak_lock.strong_count() > 0);
        match locks.get(&id).and_then(std::sync::Weak::upgrade) {
            Some(existing) => existing,
            None => {
                let created = std::sync::Arc::new(tokio::sync::Mutex::new(()));
                locks.insert(id.clone(), std::sync::Arc::downgrade(&created));
                created
            }
        }
    };
    let _connection_guard = connection_lock.lock_owned().await;

    invalidate_user_privilege_cache(&id);
    log::info!("SSH Desktop: Establishing SSH connection [{}] for {} ({}:{})", id, config.name, config.host, config.port);

    // Ensure the key file is available on disk for CLI utilities (scp, ssh, plink)
    if let Some(raw_key) = &config.private_key_path {
        if let Some(key_path) = ensure_key_file(&id, raw_key) {
            config.private_key_path = Some(key_path);
        }
    }

    let host = &config.host;
    let port = config.port.to_string();
    let user = &config.username;
    let mut verified = false;
    let mut last_error = String::new();

    let is_key_auth = match config.auth_method.as_deref() {
        Some("password") => false,
        Some("key") => true,
        _ => config.private_key_path.is_some() || config.password.is_none(),
    };
    let selected_key_path = if is_key_auth { config.private_key_path.as_deref() } else { None };
    if config.auth_method.as_deref() == Some("key")
        && selected_key_path.map(|path| path.trim().is_empty()).unwrap_or(true)
    {
        return Err("Key authentication was selected, but no private key was provided.".into());
    }
    if let Some(key_path) = selected_key_path {
        if resolve_key_path(key_path).is_none() {
            return Err(format!("Selected SSH identity '{}' could not be found.", key_path));
        }
    }
    let is_ppk = selected_key_path.map(is_ppk_key).unwrap_or(false);

    if let Some(ref pj) = config.proxy_jump {
        parse_and_validate_proxy_jump(pj)?;
    }

    // Keep the new transport private until authentication and connection metadata
    // are committed. This prevents a failed reconnect from replacing a live session.
    let mut native_handle = None;

    // 0. Primary Fast Path: Try establishing persistent in-memory SSH transport
    if !is_ppk {
        match crate::ssh::session::connect_session_full(
            host,
            config.port,
            user,
            if is_key_auth { None } else { config.password.as_deref() },
            selected_key_path,
            config.passphrase.as_deref(),
            config.auth_method.as_deref() != Some("password"),
            config.keepalive_interval_sec,
            config.proxy_jump.as_deref(),
        ).await {
            Ok(handle) => {
                verified = true;
                native_handle = Some(std::sync::Arc::new(handle));
                log::info!("SSH Desktop: Native persistent SSH session established for {}", host);
            }
            Err(e) => {
                if let Some((diag_status, diag_msg)) = crate::ssh::session::get_last_host_key_diagnostic(host, config.port) {
                    if diag_status == "changed" {
                        let alert = format!(
                            "SECURITY ALERT: Remote host identification for {}:{} has changed! Verification rejected to prevent MITM attacks: {}",
                            host, config.port, diag_msg
                        );
                        log::error!("{}", alert);
                        return Err(alert);
                    }
                    if diag_status == "revoked" {
                        let alert = format!(
                            "SECURITY ALERT: Remote host key for {}:{} is marked REVOKED in known_hosts! Connection aborted.",
                            host, config.port
                        );
                        log::error!("{}", alert);
                        return Err(alert);
                    }
                    last_error = format!("Host key verification failed: {}", diag_msg);
                } else {
                    last_error = format!("{}", e);
                }
            }
        }
    }

    // 1. If Key authentication is requested (PPK or PEM)
    if !verified && is_key_auth {
        if is_ppk {
            if let Some(key_path) = &config.private_key_path {
                let plink_bin = get_plink_path();
                let mut cmd = tokio::process::Command::new(plink_bin);
    cmd.kill_on_drop(true);
                #[cfg(windows)]
                cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW

                cmd.arg("-batch").arg("-ssh")
                    .arg("-P")
                    .arg(&port)
                    .arg("-l")
                    .arg(user)
                    .arg("-i")
                    .arg(key_path);
                apply_plink_trusted_hostkeys(&mut cmd, host, config.port);
                cmd.arg(host)
                    .arg("echo sshdesktop-connected")
                    .stdout(std::process::Stdio::piped())
                    .stderr(std::process::Stdio::piped());

                match cmd.spawn() {
                    Ok(child) => {
                        match tokio::time::timeout(std::time::Duration::from_secs(12), child.wait_with_output()).await {
                            Ok(Ok(out)) => {
                                let stdout = String::from_utf8_lossy(&out.stdout).to_string();
                                let stderr = String::from_utf8_lossy(&out.stderr).to_string();
                                if out.status.success() || stdout.contains("sshdesktop-connected") || stdout.contains("clouddesk-connected") {
                                    verified = true;
                                    log::info!("SSH Desktop: Plink connection test with PuTTY PPK successful for {}", host);
                                } else {
                                    let err_raw = if !stderr.is_empty() { stderr } else { stdout };
                                    last_error = err_raw
                                        .lines()
                                        .filter(|l| !l.contains("Store key in cache") && !l.contains("The server's") && !l.contains("fingerprint"))
                                        .collect::<Vec<_>>()
                                        .join(" ")
                                        .trim()
                                        .to_string();
                                    if last_error.is_empty() {
                                        last_error = "PuTTY PPK authentication failed (access denied)".to_string();
                                    }
                                    log::warn!("SSH Desktop: Plink PPK test failed for {}: {}", host, last_error);
                                }
                            }
                            Ok(Err(e)) => {
                                last_error = format!("Plink PPK error: {}", e);
                            }
                            Err(_) => {
                                last_error = format!("Connection timed out connecting to {}:{} with PuTTY PPK key", host, port);
                            }
                        }
                    }
                    Err(e) => {
                        last_error = format!("Could not launch plink for PPK key auth: {}", e);
                    }
                }
            }
        } else {
            // OpenSSH auth (for PEM keys)
            let mut ssh_test = tokio::process::Command::new("ssh");
    ssh_test.kill_on_drop(true);
            #[cfg(windows)]
            ssh_test.creation_flags(0x08000000); // CREATE_NO_WINDOW
            apply_isolated_ssh_config(&mut ssh_test, config.proxy_jump.as_deref());

            ssh_test
                .arg("-p")
                .arg(&port)
                .arg("-o")
                .arg("StrictHostKeyChecking=yes")
                .arg("-o")
                .arg("BatchMode=yes")
                .arg("-o")
                .arg("IdentitiesOnly=yes")
                .arg("-o")
                .arg("ConnectTimeout=6")
                .arg("-o")
                .arg(format!("ServerAliveInterval={}", config.keepalive_interval_sec.unwrap_or(15)))
                .arg("-o")
                .arg("ServerAliveCountMax=3");

            if let Some(ref pj) = config.proxy_jump {
                ssh_test.arg("-J").arg(pj);
            }

            if let Some(key) = &config.private_key_path {
                if let Some(resolved_key) = resolve_key_path(key) {
                    ssh_test.arg("-i").arg(resolved_key);
                }
            }

            ssh_test.arg(format!("{}@{}", user, host)).arg("echo sshdesktop-connected");

            match tokio::time::timeout(std::time::Duration::from_secs(8), ssh_test.output()).await {
                Ok(Ok(out)) => {
                    let stdout = String::from_utf8_lossy(&out.stdout).to_string();
                    let stderr = String::from_utf8_lossy(&out.stderr).to_string();
                    if out.status.success() || stdout.contains("sshdesktop-connected") || stdout.contains("clouddesk-connected") {
                        verified = true;
                        log::info!("SSH Desktop: OpenSSH connection test successful for {}", host);
                    } else {
                        last_error = if !stderr.is_empty() {
                            stderr.trim().to_string()
                        } else {
                            "OpenSSH authentication failed (Permission denied)".to_string()
                        };
                    }
                }
                Ok(Err(e)) => {
                    last_error = format!("OpenSSH execution error: {}", e);
                }
                Err(_) => {
                    last_error = format!("Connection timed out after 8s connecting to {}:{}", host, port);
                }
            }
        }
    }

    // 2. Password auth via plink (only if not key auth)
    if !verified && !is_key_auth {
        if let Some(pwd) = &config.password {
            if !pwd.is_empty() {
                let password_file = create_password_file(pwd)?;
                let plink_bin = get_plink_path();
                let mut cmd = tokio::process::Command::new(plink_bin);
    cmd.kill_on_drop(true);
                #[cfg(windows)]
                cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW

                cmd.arg("-batch")
                    .arg("-ssh")
                    .arg("-P")
                    .arg(&port)
                    .arg("-l")
                    .arg(user);
                apply_plink_trusted_hostkeys(&mut cmd, host, config.port);
                cmd.arg("-pwfile")
                    .arg(password_file.path())
                    .arg(host)
                    .arg("echo sshdesktop-connected")
                    .stdout(std::process::Stdio::piped())
                    .stderr(std::process::Stdio::piped());

                match cmd.spawn() {
                    Ok(child) => {
                        match tokio::time::timeout(std::time::Duration::from_secs(10), child.wait_with_output()).await {
                            Ok(Ok(out)) => {
                                let stdout = String::from_utf8_lossy(&out.stdout).to_string();
                                let stderr = String::from_utf8_lossy(&out.stderr).to_string();
                                if out.status.success() || stdout.contains("sshdesktop-connected") || stdout.contains("clouddesk-connected") {
                                    verified = true;
                                    log::info!("SSH Desktop: Plink connection test successful for {}", host);
                                } else {
                                    let err_raw = if !stderr.is_empty() { stderr } else { stdout };
                                    last_error = err_raw
                                    .lines()
                                    .filter(|l| !l.contains("Store key in cache") && !l.contains("The server's") && !l.contains("fingerprint"))
                                    .collect::<Vec<_>>()
                                    .join(" ")
                                    .trim()
                                    .to_string();
                                    if last_error.is_empty() {
                                        last_error = "SSH Authentication failed (access denied or wrong password)".to_string();
                                    }
                                    log::warn!("SSH Desktop: Plink test failed for {}: {}", host, last_error);
                                }
                            }
                            Ok(Err(e)) => {
                                last_error = format!("Plink execution error: {}", e);
                            }
                            Err(_) => {
                                last_error = format!("Connection timed out after 10s connecting to {}:{}", host, port);
                            }
                        }
                    }
                    Err(e) => {
                        last_error = format!("Could not launch plink: {}", e);
                    }
                }
            }
        }
    }

    if !verified {
        let clean_error = if last_error.is_empty() {
            format!("Failed to connect to {}:{}. Please check host IP, port, and credentials.", host, port)
        } else {
            last_error
        };
        log::error!("SSH Desktop: Connection failed for {}: {}", host, clean_error);
        return Err(clean_error);
    }

    // Replace any previous transport only after the new connection is verified.
    // Also clear a stale native transport when the new connection used an external
    // SSH client (OpenSSH/Plink), which does not create a persistent in-memory handle.
    let previous_handle = {
        let mut sessions = state.sessions.lock().await;
        let previous = sessions.remove(&id);
        if let Some(old) = previous.as_ref() {
            if sessions.get("default")
                .map(|default_handle| std::sync::Arc::ptr_eq(default_handle, old))
                .unwrap_or(false)
            {
                sessions.remove("default");
            }
        }
        if let Some(new_handle) = native_handle {
            sessions.insert(id.clone(), new_handle.clone());
            sessions.insert("default".to_string(), new_handle);
        }
        previous
    };

    if let Some(old_handle) = previous_handle {
        let _ = tokio::time::timeout(
            std::time::Duration::from_millis(800),
            old_handle.disconnect(
                russh::Disconnect::ByApplication,
                "SSH connection replaced",
                "en",
            ),
        ).await;
    }

    let conn = SshConnection {
        id: id.clone(),
        config: config.clone(),
        connected: true,
        connected_at: chrono::Utc::now().timestamp(),
    };

    {
        let mut map = state.connections.lock();
        map.insert(id.clone(), conn.clone());
        map.insert("default".to_string(), conn);
    }

    // Automatically persist to disk so all apps and future restarts can self-heal
    let saved = crate::store::connections::SavedConnection {
        id: id.clone(),
        created_at: chrono::Utc::now().timestamp(),
        last_connected_at: Some(chrono::Utc::now().timestamp()),
        notes: None,
        name: config.name.clone(),
        host: config.host.clone(),
        port: config.port,
        username: config.username.clone(),
        password: config.password.clone(),
        private_key_path: config.private_key_path.clone(),
        auth_method: config.auth_method.clone(),
        color: config.color.clone(),
        group: config.group.clone(),
        tags: config.tags.clone(),
        keepalive_interval_sec: config.keepalive_interval_sec,
        proxy_jump: config.proxy_jump.clone(),
    };
    let _ = crate::store::connections::save_or_update_connection_on_disk(saved);

    log::info!("SSH Desktop: SSH Session established with ID: {} (verified: true)", id);
    Ok(id)
}

impl From<crate::store::connections::SavedConnection> for ConnectionConfig {
    fn from(s: crate::store::connections::SavedConnection) -> Self {
        ConnectionConfig {
            id: Some(s.id),
            name: s.name,
            host: s.host,
            port: s.port,
            username: s.username,
            password: s.password,
            private_key_path: s.private_key_path,
            passphrase: None,
            auth_method: s.auth_method,
            color: s.color,
            group: s.group,
            tags: s.tags,
            keepalive_interval_sec: s.keepalive_interval_sec,
            proxy_jump: s.proxy_jump,
            tcp_only: None,
        }
    }
}

/// Helper: resolve a connection by ID.
/// Searches in-memory connections, auto-restores from disk if needed,
/// or falls back to the default or first available active server.
pub fn resolve_connection(state: &AppState, conn_id: &str) -> Option<SshConnection> {
    // Reject invalid saved/imported SSH targets before any remote operation.
    // 1. In-memory check
    {
        let lock = state.connections.lock();
        if let Some(c) = lock.get(conn_id).cloned() {
            if validate_ssh_target(&c.config.host, c.config.port, &c.config.username).is_err() {
                return None;
            }
            return Some(c);
        }
        if conn_id.is_empty() {
            if let Some(c) = lock.get("default").cloned() {
                if validate_ssh_target(&c.config.host, c.config.port, &c.config.username).is_err() {
                    return None;
                }
                return Some(c);
            }
        }
    }

    // 2. Try disk persistence auto-restore
    if let Some(saved) = crate::store::connections::get_saved_connection_by_id(conn_id) {
        let restored = SshConnection {
            id: saved.id.clone(),
            config: saved.into(),
            // Restoring saved configuration is not proof of a live SSH transport.
            connected: false,
            connected_at: 0,
        };
        if validate_ssh_target(&restored.config.host, restored.config.port, &restored.config.username).is_err() {
            return None;
        }
        let mut lock = state.connections.lock();
        let was_empty = lock.is_empty();
        lock.insert(restored.id.clone(), restored.clone());
        if conn_id == "default" || (was_empty && lock.get("default").is_none()) {
            lock.insert("default".to_string(), restored.clone());
        }
        log::info!("SSH Desktop: Auto-restored SSH connection '{}' from disk storage into memory", conn_id);
        return Some(restored);
    }

    // 3. Fallback ONLY if conn_id is explicitly "default" or empty
    if conn_id == "default" {
        let lock = state.connections.lock();
        lock.get("default").cloned()
    } else {
        None
    }
}

#[tauri::command]
pub async fn ssh_disconnect(state: tauri::State<'_, AppState>, conn_id: String) -> Result<(), String> {
    // Resolve the default alias to its owning connection ID so disconnect and
    // reconnect for that server share the same per-ID lock.
    let target_id = if conn_id == "default" {
        state.connections.lock()
            .get("default")
            .map(|connection| connection.id.clone())
            .unwrap_or_else(|| "default".to_string())
    } else {
        conn_id.clone()
    };

    let connection_lock = {
        let mut locks = state.connection_locks.lock();
        locks.retain(|_, weak_lock| weak_lock.strong_count() > 0);
        match locks.get(&target_id).and_then(std::sync::Weak::upgrade) {
            Some(existing) => existing,
            None => {
                let created = std::sync::Arc::new(tokio::sync::Mutex::new(()));
                locks.insert(target_id.clone(), std::sync::Arc::downgrade(&created));
                created
            }
        }
    };
    let _connection_guard = connection_lock.lock_owned().await;

    let handle_to_disconnect = {
        let mut sessions = state.sessions.lock().await;
        let removed = if conn_id == "default" {
            sessions.get("default").cloned()
        } else {
            sessions.remove(&target_id)
        };

        if let Some(ref handle) = removed {
            // Remove every alias to this exact transport, including the default
            // alias, without affecting a different server's active session.
            sessions.retain(|_, candidate| !std::sync::Arc::ptr_eq(candidate, handle));
        } else if conn_id == "default" {
            sessions.remove("default");
        }
        removed
    };

    if let Some(handle) = handle_to_disconnect {
        let _ = tokio::time::timeout(
            std::time::Duration::from_millis(800),
            handle.disconnect(russh::Disconnect::ByApplication, "User Disconnect", "en"),
        ).await;
    }

    {
        let mut map = state.connections.lock();
        map.remove(&target_id);
        if map.get("default").map(|connection| connection.id == target_id).unwrap_or(false)
            || conn_id == "default"
        {
            map.remove("default");
        }
    }
    {
        let mut priv_map = USER_PRIVILEGE_CACHE.lock();
        priv_map.remove(&target_id);
        priv_map.remove("default");
    }
    let _ = crate::ssh::tunnel::ssh_stop_socks5(target_id.clone()).await;
    log::info!("SSH Desktop: SSH Session disconnected for ID: {}", target_id);
    Ok(())
}

#[tauri::command]
pub async fn ssh_list_connections(state: tauri::State<'_, AppState>) -> Result<Vec<ConnectionInfo>, String> {
    let list: Vec<ConnectionInfo> = state
        .connections
        .lock()
        .iter()
        .filter(|(k, _)| *k != "default")
        .map(|(_, c)| ConnectionInfo {
            id: c.id.clone(),
            name: c.config.name.clone(),
            host: c.config.host.clone(),
            port: c.config.port,
            username: c.config.username.clone(),
            connected: c.connected,
            connected_at: c.connected_at,
        })
        .collect();
    Ok(list)
}

async fn probe_tcp_reachability(host: &str, port: u16) -> Result<bool, String> {
    let clean_host = host
        .trim()
        .strip_prefix('[')
        .and_then(|v| v.strip_suffix(']'))
        .unwrap_or_else(|| host.trim());

    let deadline = std::time::Duration::from_secs(4);
    let addrs = match tokio::time::timeout(deadline, tokio::net::lookup_host((clean_host, port))).await {
        Ok(Ok(resolved)) => resolved.collect::<Vec<_>>(),
        Ok(Err(e)) => {
            log::debug!("SSH Desktop: DNS lookup failed for {}:{}: {}", clean_host, port, e);
            return Ok(false);
        }
        Err(_) => {
            log::debug!("SSH Desktop: DNS lookup timed out for {}:{}", clean_host, port);
            return Ok(false);
        }
    };

    if addrs.is_empty() {
        return Ok(false);
    }

    // Race all resolved IPv4/IPv6 socket addresses concurrently so an unreachable
    // IPv6/secondary record cannot stall or fail a reachable IPv4 server.
    let mut set = tokio::task::JoinSet::new();
    for addr in addrs {
        set.spawn(async move { tokio::net::TcpStream::connect(addr).await });
    }

    let race_result = tokio::time::timeout(deadline, async {
        while let Some(res) = set.join_next().await {
            if let Ok(Ok(stream)) = res {
                drop(stream);
                return true;
            }
        }
        false
    })
    .await;

    set.abort_all();
    match race_result {
        Ok(ok) => Ok(ok),
        Err(_) => {
            log::debug!("SSH Desktop: TCP reachability probe timed out for {}:{}", clean_host, port);
            Ok(false)
        }
    }
}

#[tauri::command]
pub async fn ssh_test_connection(mut config: ConnectionConfig) -> Result<bool, String> {
    if config.port == 0 {
        config.port = 22;
    }
    if config.username.trim().is_empty() {
        config.username = "root".to_string();
    }
    validate_ssh_target(&config.host, config.port, &config.username)?;

    let has_proxy = config
        .proxy_jump
        .as_deref()
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false);
    let has_creds = config
        .password
        .as_deref()
        .map(|s| !s.is_empty())
        .unwrap_or(false)
        || config
            .private_key_path
            .as_deref()
            .map(|s| !s.trim().is_empty())
            .unwrap_or(false);

    // Pre-flight port reachability probes test TCP connectivity directly without
    // requiring SSH credentials (prevents active password/passphrase hosts from
    // showing Offline when probing port 22). For ProxyJump profiles in tcp_only
    // mode, verify TCP reachability of the bastion jump host.
    if config.tcp_only == Some(true) || (!has_creds && !has_proxy) {
        if has_proxy {
            let (jump_host, jump_port, _) =
                parse_and_validate_proxy_jump(config.proxy_jump.as_deref().unwrap_or_default())?;
            return probe_tcp_reachability(&jump_host, jump_port).await;
        }
        return probe_tcp_reachability(&config.host, config.port).await;
    }

    struct ProbeKeyGuard(Option<String>);
    impl Drop for ProbeKeyGuard {
        fn drop(&mut self) {
            if let Some(p) = &self.0 {
                let _ = std::fs::remove_file(p);
            }
        }
    }
    let mut _probe_key_guard = ProbeKeyGuard(None);
    if let Some(raw_key) = &config.private_key_path {
        if raw_key.contains("PRIVATE KEY") || raw_key.contains('\n') {
            if let Some(existing_path) = ensure_key_file(&format!("test-probe-{}", uuid::Uuid::new_v4().simple()), raw_key) {
                _probe_key_guard.0 = Some(existing_path.clone());
                config.private_key_path = Some(existing_path);
            }
        } else if let Some(existing_path) = ensure_key_file("test-probe", raw_key) {
            config.private_key_path = Some(existing_path);
        }
    }

    let is_key_auth = match config.auth_method.as_deref() {
        Some("password") => false,
        Some("key") => true,
        _ => config.private_key_path.is_some() || config.password.is_none(),
    };
    let selected_key_path = if is_key_auth { config.private_key_path.as_deref() } else { None };
    if config.auth_method.as_deref() == Some("key")
        && selected_key_path.map(|path| path.trim().is_empty()).unwrap_or(true)
    {
        return Err("Key authentication was selected, but no private key was provided.".into());
    }
    if let Some(key_path) = selected_key_path {
        if resolve_key_path(key_path).is_none() {
            return Ok(false);
        }
    }
    let is_ppk = selected_key_path.map(is_ppk_key).unwrap_or(false);

    // 1. In-memory persistent probe (for PEM keys / password)
    if !is_ppk {
        match crate::ssh::session::connect_session_full(
            &config.host,
            config.port,
            &config.username,
            if is_key_auth { None } else { config.password.as_deref() },
            selected_key_path,
            config.passphrase.as_deref(),
            config.auth_method.as_deref() != Some("password"),
            config.keepalive_interval_sec,
            config.proxy_jump.as_deref(),
        ).await {
            Ok(handle) => {
                // A connection test is a short-lived probe, not a persistent session.
                // Always close its authenticated transport before returning or falling
                // through to the external-client probe.
                let probe_succeeded = match crate::ssh::session::run_exec_channel(&handle, "echo sshdesktop-ok").await {
                    Ok((out, _err, code)) => {
                        code == 0 && (out.contains("sshdesktop-ok") || out.contains("clouddesk-ok"))
                    }
                    Err(_) => false,
                };
                let _ = tokio::time::timeout(
                    std::time::Duration::from_millis(800),
                    handle.disconnect(russh::Disconnect::ByApplication, "Connection test completed", "en"),
                ).await;
                if probe_succeeded {
                    return Ok(true);
                }
            }
            Err(e) => {
                if let Some((diag_status, diag_msg)) = crate::ssh::session::get_last_host_key_diagnostic(&config.host, config.port) {
                    if diag_status == "changed" || diag_status == "revoked" {
                        return Err(format!("SECURITY ALERT: Remote host identification for {}:{} is invalid: {}", config.host, config.port, diag_msg));
                    }
                }
                log::debug!("SSH Desktop: In-memory probe failed for {}: {}", config.host, e);
            }
        }
    }

    let host = &config.host;
    let port = config.port.to_string();
    let user = &config.username;

    // 2. PPK Key probe via Plink
    if is_ppk {
        if let Some(key_path) = &config.private_key_path {
            let plink_bin = get_plink_path();
            let mut cmd = tokio::process::Command::new(plink_bin);
    cmd.kill_on_drop(true);
            #[cfg(windows)]
            cmd.creation_flags(0x08000000);
            cmd.arg("-batch")
                .arg("-ssh")
                .arg("-P").arg(&port)
                .arg("-l").arg(user);
            apply_plink_trusted_hostkeys(&mut cmd, host, config.port);
            cmd.arg("-i").arg(key_path)
                .arg(host)
                .arg("echo sshdesktop-ok");
            if let Ok(Ok(res)) = tokio::time::timeout(std::time::Duration::from_secs(8), cmd.output()).await {
                if res.status.success() {
                    return Ok(true);
                }
            }
        }
    }

    // 3. Password probe via Plink
    if !is_key_auth {
        if let Some(pwd) = &config.password {
            if !pwd.is_empty() {
                let password_file = create_password_file(pwd)?;
                let plink_bin = get_plink_path();
                let mut cmd = tokio::process::Command::new(plink_bin);
                cmd.kill_on_drop(true);
                #[cfg(windows)]
                cmd.creation_flags(0x08000000);
                cmd.arg("-ssh")
                    .arg("-batch")
                    .arg("-P").arg(&port)
                    .arg("-l").arg(user);
                apply_plink_trusted_hostkeys(&mut cmd, host, config.port);
                cmd.arg("-pwfile").arg(password_file.path())
                    .arg(host)
                    .arg("echo sshdesktop-ok");
                if let Ok(Ok(res)) = tokio::time::timeout(std::time::Duration::from_secs(8), cmd.output()).await {
                    if res.status.success() {
                        return Ok(true);
                    }
                }
            }
        }
    }

    // 4. OpenSSH PEM probe
    if !is_ppk && is_key_auth {
        let mut cmd = tokio::process::Command::new("ssh");
    cmd.kill_on_drop(true);
        #[cfg(windows)]
        cmd.creation_flags(0x08000000);
        apply_isolated_ssh_config(&mut cmd, config.proxy_jump.as_deref());
        cmd.arg("-p").arg(&port)
            .arg("-o").arg("StrictHostKeyChecking=yes")
            .arg("-o").arg("BatchMode=yes")
            .arg("-o").arg("IdentitiesOnly=yes")
            .arg("-o").arg("ConnectTimeout=6");
        if let Some(k) = &config.private_key_path {
            if let Some(resolved_k) = resolve_key_path(k) {
                cmd.arg("-i").arg(resolved_k);
            }
        }
        cmd.arg(format!("{}@{}", user, host)).arg("echo sshdesktop-ok");
        if let Ok(Ok(res)) = tokio::time::timeout(std::time::Duration::from_secs(8), cmd.output()).await {
            if res.status.success() {
                return Ok(true);
            }
        }
    }

    Ok(false)
}

#[tauri::command]
pub async fn ssh_get_user_privilege(
    state: tauri::State<'_, AppState>,
    conn_id: String,
) -> Result<UserPrivilegeInfo, String> {
    // 1. Resolve connection first
    let conn = match resolve_connection(&state, &conn_id) {
        Some(c) => c,
        None => return Err(format!("No active SSH connection found for '{}'.", conn_id)),
    };

    let configured_user = conn.config.username.clone();

    // 2. Check cache only for this specific conn_id AND matching configured username
    if let Some(cached) = get_cached_user_privilege_for_user(&conn_id, &configured_user) {
        return Ok(cached);
    }

    // 3. Fast identity probe via basic shell commands (runs as unprivileged user)
    // Output:
    // Line 1: UID
    // Line 2: GID
    // Line 3: Username
    // Line 4: Groups
    // Line 5: $HOME
    let probe_script = r#"id -u; id -g; id -un; id -Gn; echo "$HOME""#;
    let (stdout, _) = crate::ssh::exec::run_cmd(&state, &conn_id, probe_script).await;

    let lines: Vec<&str> = stdout.lines().map(|l| l.trim()).filter(|l| !l.is_empty()).collect();

    let uid = lines.first().and_then(|s| s.parse::<u32>().ok()).unwrap_or_else(|| {
        if configured_user == "root" { 0 } else { 1000 }
    });
    let gid = lines.get(1).and_then(|s| s.parse::<u32>().ok()).unwrap_or(uid);
    let username = lines.get(2).map(|s| s.to_string()).unwrap_or(configured_user.clone());
    let groups: Vec<String> = lines.get(3)
        .map(|s| s.split_whitespace().map(|g| g.to_string()).collect())
        .unwrap_or_default();
    let home_dir = lines.get(4).map(|s| s.to_string()).unwrap_or_else(|| {
        if uid == 0 || username == "root" { "/root".to_string() } else { format!("/home/{}", username) }
    });

    // 4. If root, return immediately
    if uid == 0 || username == "root" {
        let info = UserPrivilegeInfo {
            username,
            uid: 0,
            gid: 0,
            home_dir: if home_dir.is_empty() { "/root".into() } else { home_dir },
            is_root: true,
            has_sudo: true,
            sudo_type: "root".to_string(),
            sudo_verified: Some(true),
            groups,
        };
        set_cached_user_privilege(&conn_id, info.clone());
        return Ok(info);
    }

    // 5. Test passwordless sudo
    let (_sudo_n_out, sudo_n_code) = crate::ssh::exec::run_cmd(&state, &conn_id, "sudo -n true 2>&1").await;
    if sudo_n_code == 0 {
        let info = UserPrivilegeInfo {
            username,
            uid,
            gid,
            home_dir,
            is_root: false,
            has_sudo: true,
            sudo_type: "passwordless".to_string(),
            sudo_verified: Some(true),
            groups,
        };
        set_cached_user_privilege(&conn_id, info.clone());
        return Ok(info);
    }

    // 6. Test password sudo if session has password
    let mut has_sudo = false;
    let mut sudo_type = "none".to_string();
    let mut sudo_verified = false;
    let mut explicitly_not_in_sudoers = false;

    if let Some(pwd) = &conn.config.password {
        if !pwd.is_empty() {
            let escaped_pwd = pwd.replace('\'', r"'\''");
            let test_pwd_cmd = format!("printf '%s\\n' '{}' | sudo -S -k -p '' true 2>&1", escaped_pwd);
            let (pwd_out, pwd_code) = crate::ssh::exec::run_cmd(&state, &conn_id, &test_pwd_cmd).await;
            if pwd_code == 0 {
                has_sudo = true;
                sudo_type = "password".to_string();
                sudo_verified = true;
            } else {
                let low = pwd_out.to_lowercase();
                if low.contains("not in the sudoers file") || low.contains("is not allowed to execute") {
                    explicitly_not_in_sudoers = true;
                } else {
                    let test_pwd_cmd2 = "sudo -S -k -p '' true 2>&1";
                    let mut password_input = pwd.as_bytes().to_vec();
                    password_input.push(b'\n');
                    let (pwd_out2, pwd_code2) = crate::ssh::exec::run_cmd_with_stdin(
                        &state, &conn_id, test_pwd_cmd2, &password_input
                    ).await;
                    if pwd_code2 == 0 {
                        has_sudo = true;
                        sudo_type = "password".to_string();
                        sudo_verified = true;
                    } else {
                        let low2 = pwd_out2.to_lowercase();
                        if low2.contains("not in the sudoers file") || low2.contains("is not allowed to execute") {
                            explicitly_not_in_sudoers = true;
                        }
                    }
                }
            }
        }
    }

    // 7. If not verified via password test yet, check if user belongs to standard sudo/wheel/admin groups
    if !has_sudo && !explicitly_not_in_sudoers {
        let is_in_sudo_group = groups.iter().any(|g| {
            let lower = g.to_lowercase();
            lower == "sudo" || lower == "wheel" || lower == "admin" || lower == "adm" || lower == "staff" || lower == "root"
        });
        if is_in_sudo_group {
            has_sudo = true;
            sudo_type = "password".to_string();
        }
    }

    // 8. If still not verified, check sudo -l rules
    if !has_sudo && !explicitly_not_in_sudoers {
        let l_cmd = if let Some(pwd) = &conn.config.password {
            let escaped_pwd = pwd.replace('\'', r"'\''");
            format!("printf '%s\\n' '{}' | sudo -S -l 2>/dev/null", escaped_pwd)
        } else {
            "sudo -n -l 2>/dev/null".to_string()
        };
        let (l_out, _) = crate::ssh::exec::run_cmd(&state, &conn_id, &l_cmd).await;
        let l_lower = l_out.to_lowercase();
        if l_lower.contains("(all") || l_lower.contains("may run the following commands") || l_lower.contains("all =") || l_lower.contains("all=(all)") {
            has_sudo = true;
            sudo_type = "password".to_string();
        }
    }

    // 9. If still not verified and not explicitly denied in sudoers, probe if sudo binary exists
    if !has_sudo && !explicitly_not_in_sudoers {
        let (sudo_bin, sudo_code) = crate::ssh::exec::run_cmd(&state, &conn_id, "command -v sudo 2>/dev/null || which sudo 2>/dev/null").await;
        if sudo_code == 0 && !sudo_bin.trim().is_empty() {
            has_sudo = true;
            sudo_type = "password".to_string();
        }
    }

    let info = UserPrivilegeInfo {
        username,
        uid,
        gid,
        home_dir,
        is_root: false,
        has_sudo,
        sudo_type,
        sudo_verified: Some(sudo_verified),
        groups,
    };
    set_cached_user_privilege(&conn_id, info.clone());
    Ok(info)
}

#[tauri::command]
pub async fn ssh_set_sudo_password(
    state: tauri::State<'_, AppState>,
    conn_id: String,
    password: String,
    remember: bool,
) -> Result<UserPrivilegeInfo, String> {
    if password.len() > 1024 || password.contains('\0') {
        return Err("Password is too large or contains invalid characters.".into());
    }

    let conn = match resolve_connection(&state, &conn_id) {
        Some(c) => c,
        None => return Err(format!("No active SSH connection for ID '{}'.", conn_id)),
    };

    let username = conn.config.username.clone();

    // Verify the password remotely via in-shell pipe to sudo -S -k true
    let escaped_pwd = password.replace('\'', r"'\''");
    let test_cmd = format!("printf '%s\\n' '{}' | sudo -S -k -p '' true 2>&1", escaped_pwd);
    let (test_out, test_code) = crate::ssh::exec::run_cmd(&state, &conn_id, &test_cmd).await;

    if test_code != 0 {
        let out_lower = test_out.to_lowercase();
        let err_msg = if out_lower.contains("incorrect password")
            || out_lower.contains("sorry, try again")
            || out_lower.contains("authentication failure")
        {
            format!("Authentication failed: Incorrect sudo password for user '{}'.", username)
        } else if out_lower.contains("not in the sudoers file") || out_lower.contains("is not allowed to execute") {
            format!("Permission denied: User '{}' is not in the sudoers file on this server.", username)
        } else {
            format!("Sudo authentication failed (code {}): {}", test_code, test_out.trim())
        };
        return Err(err_msg);
    }

    // Password verified! Update active in-memory connection
    {
        let mut map = state.connections.lock();
        if let Some(c) = map.get_mut(&conn_id) {
            c.config.password = Some(password.clone());
        }
        if conn_id != "default" {
            if let Some(c) = map.get_mut("default") {
                if c.id == conn_id {
                    c.config.password = Some(password.clone());
                }
            }
        }
    }

    // Update cached user privilege
    let home_dir = if username == "root" { "/root".to_string() } else { format!("/home/{}", username) };
    let mut priv_info = get_cached_user_privilege(&conn_id).unwrap_or_else(|| UserPrivilegeInfo {
        username: username.clone(),
        uid: if username == "root" { 0 } else { 1000 },
        gid: if username == "root" { 0 } else { 1000 },
        home_dir,
        is_root: username == "root",
        has_sudo: true,
        sudo_type: "password".to_string(),
        sudo_verified: Some(true),
        groups: vec![],
    });
    priv_info.has_sudo = true;
    priv_info.sudo_type = "password".to_string();
    priv_info.sudo_verified = Some(true);
    set_cached_user_privilege(&conn_id, priv_info.clone());

    // If remember is requested, persist securely to OS keyring and update stored profile
    if remember {
        let _ = crate::store::connections::store_connection_password(&conn_id, &password);
        if let Some(mut saved) = crate::store::connections::get_saved_connection_by_id(&conn_id) {
            saved.password = Some(password);
            let _ = crate::store::connections::save_or_update_connection_on_disk(saved);
        }
    }

    log::info!("SSH Desktop: Sudo password successfully authenticated and cached for user '{}'", username);
    Ok(priv_info)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn proxy_jump_validation_accepts_valid_targets() {
        let (host, port, user) = parse_and_validate_proxy_jump("bastion.corp.example.com").unwrap();
        assert_eq!(host, "bastion.corp.example.com");
        assert_eq!(port, 22);
        assert_eq!(user, None);

        let (host, port, user) = parse_and_validate_proxy_jump("ec2-user@bastion.corp.example.com:2222").unwrap();
        assert_eq!(host, "bastion.corp.example.com");
        assert_eq!(port, 2222);
        assert_eq!(user.as_deref(), Some("ec2-user"));

        let (host, port, user) = parse_and_validate_proxy_jump("jump@[2001:db8::1]:2200").unwrap();
        assert_eq!(host, "2001:db8::1");
        assert_eq!(port, 2200);
        assert_eq!(user.as_deref(), Some("jump"));
    }

    #[test]
    fn proxy_jump_validation_rejects_malicious_and_invalid_inputs() {
        assert!(parse_and_validate_proxy_jump("").is_err());
        assert!(parse_and_validate_proxy_jump("bastion.net; rm -rf /").is_err());
        assert!(parse_and_validate_proxy_jump("user$(whoami)@bastion").is_err());
        assert!(parse_and_validate_proxy_jump("bastion|reboot").is_err());
        assert!(parse_and_validate_proxy_jump("bastion:99999").is_err());
        assert!(parse_and_validate_proxy_jump("-badflag@bastion:22").is_err());
    }

    #[test]
    fn connection_config_deserializes_with_optional_enterprise_fields() {
        let json = r#"{"name":"prod","host":"10.0.0.1","port":22,"username":"ubuntu"}"#;
        let config: ConnectionConfig = serde_json::from_str(json).unwrap();
        assert_eq!(config.host, "10.0.0.1");
        assert_eq!(config.keepalive_interval_sec, None);
        assert_eq!(config.proxy_jump, None);

        let json_with_pj = r#"{"name":"prod","host":"10.0.0.1","port":22,"username":"ubuntu","keepalive_interval_sec":30,"proxy_jump":"bastion.corp.net:2222"}"#;
        let config_pj: ConnectionConfig = serde_json::from_str(json_with_pj).unwrap();
        assert_eq!(config_pj.keepalive_interval_sec, Some(30));
        assert_eq!(config_pj.proxy_jump.as_deref(), Some("bastion.corp.net:2222"));

        // Minimal port-22 probe payload without name/username/port must also deserialize cleanly
        let probe_json = r#"{"host":"127.0.0.1","tcpOnly":true}"#;
        let probe_cfg: ConnectionConfig = serde_json::from_str(probe_json).unwrap();
        assert_eq!(probe_cfg.host, "127.0.0.1");
        assert_eq!(probe_cfg.port, 22);
        assert_eq!(probe_cfg.username, "root");
        assert_eq!(probe_cfg.tcp_only, Some(true));

        // Exact dashboard handleProbeSingleHost payload (uses snake_case tcp_only without duplicate alias)
        let dashboard_probe_json = r#"{"id":"srv-1","name":"prod","host":"10.0.0.5","port":22,"username":"ubuntu","tags":[],"tcp_only":true}"#;
        let dashboard_cfg: ConnectionConfig = serde_json::from_str(dashboard_probe_json).unwrap();
        assert_eq!(dashboard_cfg.tcp_only, Some(true));
        assert_eq!(dashboard_cfg.host, "10.0.0.5");
    }

    #[tokio::test]
    async fn probe_tcp_reachability_detects_live_and_closed_listeners() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();

        let accept_task = tokio::spawn(async move {
            let _ = listener.accept().await;
        });

        let reachable = probe_tcp_reachability("127.0.0.1", port).await.unwrap();
        assert!(reachable, "Active listener must report reachable");

        let _ = accept_task.await;
        let closed = probe_tcp_reachability("127.0.0.1", port).await.unwrap();
        assert!(!closed, "Closed listener must report unreachable");
    }
}



