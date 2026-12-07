async fn terminate_existing_terminal(state: &AppState, terminal_id: &str) {
    let previous = { state.terminals.lock().remove(terminal_id) };
    if let Some(previous) = previous {
        if let Some(pid) = previous.child_pid {
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                let _ = std::process::Command::new("taskkill")
                    .args(["/F", "/T", "/PID", &pid.to_string()])
                    .creation_flags(0x08000000)
                    .output();
            }
            #[cfg(unix)]
            {
                let _ = tokio::process::Command::new("kill")
                    .arg("-TERM")
                    .arg(pid.to_string())
                    .output()
                    .await;
            }
        }
    }
}

use std::sync::Arc;
use serde::{Deserialize, Serialize};
use tauri::Emitter;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::sync::mpsc::{channel, Sender};
use crate::AppState;

#[derive(Clone)]
pub enum TerminalAction {
    Data(Vec<u8>),
    Resize { rows: u16, cols: u16 },
    Close,
}

#[derive(Clone)]
pub struct TerminalSession {
    pub id: String,
    pub conn_id: String,
    pub rows: u16,
    pub cols: u16,
    pub created_at: i64,
    pub tx: Option<Sender<Vec<u8>>>,
    pub action_tx: Option<tokio::sync::mpsc::Sender<TerminalAction>>,
    pub child_pid: Option<u32>,
    pub password_file: Option<Arc<crate::ssh::connection::SshPasswordFile>>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct TerminalOutput {
    pub terminal_id: String,
    pub data: Vec<u8>,
    pub text: Option<String>,
}

#[tauri::command]
pub async fn terminal_create(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    conn_id: String,
    rows: u16,
    cols: u16,
    terminal_id: Option<String>,
) -> Result<String, String> {
    let term_id = terminal_id.unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
    if term_id.is_empty() || term_id.len() > 128
        || !term_id.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
    {
        return Err("Invalid terminal ID.".into());
    }
    if rows == 0 || cols == 0 || rows > 500 || cols > 1000 {
        return Err("Terminal dimensions must be between 1x1 and 500x1000.".into());
    }

    // Find connection config before replacing any existing terminal (RAM, disk auto-restore, or fallback)
    let conn = match crate::ssh::connection::resolve_connection(&state, &conn_id) {
        Some(c) => c,
        None => return Err(format!("Connection {} not found", conn_id)),
    };

    let host = conn.config.host.clone();
    let port = conn.config.port.to_string();
    let user = conn.config.username.clone();
    let password = conn.config.password.clone();
    let private_key = conn.config.private_key_path.clone();

    // Check for plink.exe (PuTTY CLI)
    let plink_path = if std::path::Path::new(r"C:\Program Files\PuTTY\plink.exe").exists() {
        r"C:\Program Files\PuTTY\plink.exe"
    } else {
        "plink"
    };

    let is_key_auth = match conn.config.auth_method.as_deref() {
        Some("password") => false,
        Some("key") => true,
        _ => private_key.is_some() || password.is_none(),
    };
    let selected_key_path = if is_key_auth { private_key.as_deref() } else { None };
    if conn.config.auth_method.as_deref() == Some("key")
        && selected_key_path.map(|key| key.trim().is_empty()).unwrap_or(true)
    {
        return Err("Key authentication was selected, but no private key was provided.".into());
    }
    let is_ppk = selected_key_path.map(crate::ssh::connection::is_ppk_key).unwrap_or(false);

    // Only resolve the identity selected by the configured auth method.
    let resolved_key_path = if let Some(key) = selected_key_path {
        crate::ssh::connection::ensure_key_file(&conn_id, key)
    } else {
        None
    };
    if selected_key_path.is_some() && resolved_key_path.is_none() {
        return Err("The selected SSH identity could not be found.".into());
    }

    // ── 0. Fast TCP Connectivity Probe (3.5s timeout) ─────────────────────────
    // Avoid misleading "Connected" messages when port 22 is unreachable or offline
    let target_port = conn.config.port;
    let banner_init = format!("\x1b[1;36m[SSH Desktop Terminal]\x1b[0m Connecting to \x1b[1m{}@{}:{}\x1b[0m...\r\n", user, host, port);
    let _ = app.emit("terminal-output", TerminalOutput {
        terminal_id: term_id.clone(),
        data: banner_init.as_bytes().to_vec(),
        text: Some(banner_init),
    });

    match tokio::time::timeout(
        std::time::Duration::from_millis(3500),
        tokio::net::TcpStream::connect((host.as_str(), target_port)),
    ).await {
        Ok(Ok(_sock)) => {
            log::info!("SSH Desktop: TCP connect succeeded to {}:{}", host, target_port);
        }
        Ok(Err(e)) => {
            let diag = format!(
                "\r\n\x1b[1;31m[Network Error]\x1b[0m Failed to reach \x1b[1m{} on port {}\x1b[0m: {}\r\n\r\n\
                 \x1b[1;33mCommon reasons for AWS EC2 ({}) connection failures:\x1b[0m\r\n\
                 \x1b[36m1. AWS Security Group:\x1b[0m In AWS EC2 console -> Security Groups -> Inbound Rules:\r\n\
                    Add rule for \x1b[32mSSH (TCP Port {})\x1b[0m restricting source to \x1b[32myour current public IP (/32)\x1b[0m or VPN CIDR (avoid 0.0.0.0/0).\r\n\
                 \x1b[36m2. Instance State:\x1b[0m Check AWS Console - is the EC2 instance in 'Running' state?\r\n\
                 \x1b[36m3. Public IP Changed:\x1b[0m If the instance was stopped and restarted, AWS assigns a new Public IP.\r\n\
                    Update the IP in SSH Desktop (Edit Server Details).\r\n\r\n\
                 \x1b[90m[Process exited]\x1b[0m\r\n",
                host, port, e, host, target_port
            );
            let _ = app.emit("terminal-output", TerminalOutput {
                terminal_id: term_id.clone(),
                data: diag.as_bytes().to_vec(),
                text: Some(diag),
            });
            return Err(format!("SSH terminal could not connect to {}:{}: {}", host, port, e));
        }
        Err(_) => {
            let diag = format!(
                "\r\n\x1b[1;31m[Connection Timed Out]\x1b[0m Server \x1b[1m{}:{}\x1b[0m did not respond within 3.5s.\r\n\r\n\
                 \x1b[1;33mCommon reasons for AWS EC2 ({}) connection timeout:\x1b[0m\r\n\
                 \x1b[36m1. AWS Security Group:\x1b[0m In AWS EC2 console -> Security Groups -> Inbound Rules:\r\n\
                    Add rule for \x1b[32mSSH (TCP Port {})\x1b[0m restricting source to \x1b[32myour current public IP (/32)\x1b[0m or VPN CIDR (avoid 0.0.0.0/0).\r\n\
                 \x1b[36m2. Instance State:\x1b[0m Check AWS Console - is the EC2 instance in 'Running' state?\r\n\
                 \x1b[36m3. Public IP Changed:\x1b[0m If the instance was stopped and restarted, AWS assigns a new Public IP.\r\n\
                    Update the IP in SSH Desktop (Edit Server Details).\r\n\r\n\
                 \x1b[90m[Process timed out]\x1b[0m\r\n",
                host, port, host, target_port
            );
            let _ = app.emit("terminal-output", TerminalOutput {
                terminal_id: term_id.clone(),
                data: diag.as_bytes().to_vec(),
                text: Some(diag),
            });
            return Err(format!("SSH terminal connection to {}:{} timed out after 3.5 seconds.", host, port));
        }
    }

    // ── 1. Fast Path: Native In-Memory SSH Transport PTY (russh) ────────────
    // Checks for existing active session or creates a new high-performance russh session.
    // Native SSH channel request_pty + request_shell bypasses all Windows ConPTY limitations,
    // host key prompt blocks, and external plink/ssh process spawns.
    if !is_ppk {
        let handle_opt = {
            let sessions = state.sessions.lock().await;
            sessions.get(&conn_id).cloned().or_else(|| {
                if conn_id == "default" {
                    sessions.get("default").cloned()
                } else {
                    None
                }
            })
        };

        let handle = match handle_opt {
            Some(h) => Some(h),
            None => {
                // Serialize terminal-triggered handshakes with explicit connect and
                // disconnect operations. A separate terminal-only lock allowed a
                // late PTY handshake to overwrite or resurrect an SSH transport.
                let lock_id = conn.id.clone();
                let conn_lock = {
                    let mut locks = state.connection_locks.lock();
                    locks.retain(|_, weak_lock| weak_lock.strong_count() > 0);
                    match locks.get(&lock_id).and_then(std::sync::Weak::upgrade) {
                        Some(existing) => existing,
                        None => {
                            let created = std::sync::Arc::new(tokio::sync::Mutex::new(()));
                            locks.insert(lock_id.clone(), std::sync::Arc::downgrade(&created));
                            created
                        }
                    }
                };
                let _lock = conn_lock.lock_owned().await;

                // Re-check after acquiring the shared lifecycle lock.
                let recheck = {
                    let sessions = state.sessions.lock().await;
                    sessions.get(&conn_id).cloned().or_else(|| {
                        if conn_id == "default" {
                            sessions.get("default").cloned()
                        } else {
                            None
                        }
                    })
                };

                if let Some(h) = recheck {
                    Some(h)
                } else {
                    let key_str = resolved_key_path.as_deref().or(selected_key_path);
                    match crate::ssh::session::connect_session_full(
                        &host,
                        conn.config.port,
                        &user,
                        if is_key_auth { None } else { password.as_deref() },
                        if is_key_auth { key_str } else { None },
                        conn.config.passphrase.as_deref(),
                        conn.config.auth_method.as_deref() != Some("password"),
                        conn.config.keepalive_interval_sec,
                        conn.config.proxy_jump.as_deref(),
                    ).await {
                        Ok(new_handle) => {
                            let arc_h = std::sync::Arc::new(new_handle);
                            let mut sessions = state.sessions.lock().await;
                            if sessions.contains_key(&conn_id) {
                                drop(sessions);
                                let _ = tokio::time::timeout(
                                    std::time::Duration::from_millis(800),
                                    arc_h.disconnect(
                                        russh::Disconnect::ByApplication,
                                        "Superseded terminal SSH handshake",
                                        "en",
                                    ),
                                ).await;
                                None
                            } else {
                                sessions.insert(conn_id.clone(), arc_h.clone());
                                sessions.entry("default".to_string()).or_insert_with(|| arc_h.clone());
                                Some(arc_h)
                            }
                        }
                        Err(e) => {
                            log::warn!("SSH Desktop: russh on-demand connect failed for {}: {}", host, e);
                            None
                        }
                    }
                }
            }
        };

        if let Some(h) = handle {
            match crate::ssh::session::open_pty_channel(&h, "xterm-256color", cols as u32, rows as u32).await {
                Ok(mut channel) => {
                    log::info!("SSH Desktop: Native russh interactive PTY shell opened for {}@{}:{}", user, host, port);
                    let (action_tx, mut action_rx) = tokio::sync::mpsc::channel::<TerminalAction>(64);

                    let app_out = app.clone();
                    let term_id_out = term_id.clone();
                    tokio::spawn(async move {
                        loop {
                            tokio::select! {
                                action = action_rx.recv() => {
                                    match action {
                                        Some(TerminalAction::Data(data)) => {
                                            if channel.data(&data[..]).await.is_err() {
                                                break;
                                            }
                                        }
                                        Some(TerminalAction::Resize { rows, cols }) => {
                                            let _ = channel.window_change(cols as u32, rows as u32, 0, 0).await;
                                        }
                                        Some(TerminalAction::Close) | None => {
                                            // Closing/removing the terminal drops its sender.
                                            // Treat that as a close signal even if the bounded
                                            // queue was full when terminal_close tried to enqueue.
                                            let _ = tokio::time::timeout(
                                                std::time::Duration::from_millis(800),
                                                channel.eof(),
                                            ).await;
                                            break;
                                        }
                                    }
                                }
                                msg_opt = channel.wait() => {
                                    match msg_opt {
                                        Some(russh::ChannelMsg::Data { ref data }) => {
                                            let _ = app_out.emit("terminal-output", TerminalOutput {
                                                terminal_id: term_id_out.clone(),
                                                data: data.to_vec(),
                                                text: None,
                                            });
                                        }
                                        Some(russh::ChannelMsg::ExtendedData { ref data, .. }) => {
                                            let _ = app_out.emit("terminal-output", TerminalOutput {
                                                terminal_id: term_id_out.clone(),
                                                data: data.to_vec(),
                                                text: None,
                                            });
                                        }
                                        Some(russh::ChannelMsg::Eof) | Some(russh::ChannelMsg::Close) | None => {
                                            break;
                                        }
                                        _ => {}
                                    }
                                }
                            }
                        }
                        let exit_msg = "\r\n\x1b[33m[Session disconnected]\x1b[0m\r\n";
                        let _ = app_out.emit("terminal-output", TerminalOutput {
                            terminal_id: term_id_out,
                            data: exit_msg.as_bytes().to_vec(),
                            text: Some(exit_msg.to_string()),
                        });
                    });

                    let session = TerminalSession {
                        id: term_id.clone(),
                        conn_id: conn_id.clone(),
                        rows,
                        cols,
                        created_at: chrono::Utc::now().timestamp(),
                        tx: None,
                        action_tx: Some(action_tx),
                        child_pid: None,
                        password_file: None,
                    };
                    terminate_existing_terminal(&state, &term_id).await;
                    state.terminals.lock().insert(term_id.clone(), session);
                    return Ok(term_id);
                }
                Err(e) => {
                    log::warn!("SSH Desktop: Native russh PTY request failed for {}: {}, falling back...", host, e);
                }
            }
        }
    }

    // ── 2. Fallback Path: CLI PTY process (plink or openssh) ────────────────
    if !is_key_auth && password.as_deref().map(|p| p.is_empty()).unwrap_or(true) {
        return Err("Password authentication was selected, but no SSH password is configured.".into());
    }
    let password_file = if !is_key_auth {
        match password.as_deref().filter(|p| !p.is_empty()) {
            Some(pwd) => Some(Arc::new(crate::ssh::connection::create_password_file(pwd)?)),
            None => None,
        }
    } else {
        None
    };

    let mut cmd = if is_key_auth {
        if is_ppk {
            let mut c = tokio::process::Command::new(plink_path);
            c.arg("-ssh")
                .arg("-t")
                .arg("-P").arg(&port)
                .arg("-l").arg(&user);
            crate::ssh::connection::apply_plink_trusted_hostkeys(&mut c, &host, conn.config.port);
            if let Some(ref k) = resolved_key_path {
                c.arg("-i").arg(k);
            }
            c.arg(&host);
            c
        } else {
            let mut c = tokio::process::Command::new("ssh");
            crate::ssh::connection::apply_isolated_ssh_config(&mut c, conn.config.proxy_jump.as_deref());
            c.arg("-tt")
                .arg("-p").arg(&port)
                .arg("-o").arg("StrictHostKeyChecking=yes")
                .arg("-o").arg("IdentitiesOnly=yes")
                .arg("-o").arg("ConnectTimeout=10")
                .arg("-o").arg(format!("ServerAliveInterval={}", conn.config.keepalive_interval_sec.unwrap_or(15)))
                .arg("-o").arg("ServerAliveCountMax=3");
            if let Some(ref pj) = conn.config.proxy_jump {
                c.arg("-J").arg(pj);
            }
            if let Some(ref k) = resolved_key_path {
                c.arg("-i").arg(k);
            }
            c.arg(format!("{}@{}", user, host));
            c
        }
    } else if password.as_ref().map(|s| !s.is_empty()).unwrap_or(false) {
        let mut c = tokio::process::Command::new(plink_path);
        c.arg("-ssh")
            .arg("-t") // Force pseudo-terminal
            .arg("-P").arg(&port)
            .arg("-l").arg(&user);
        crate::ssh::connection::apply_plink_trusted_hostkeys(&mut c, &host, conn.config.port);
        c.arg("-pwfile").arg(password_file.as_ref().ok_or_else(|| "Password file unavailable".to_string())?.path())
            .arg(&host);
        c
    } else {
        let mut c = tokio::process::Command::new("ssh");
        crate::ssh::connection::apply_isolated_ssh_config(&mut c, conn.config.proxy_jump.as_deref());
        c.arg("-tt")
            .arg("-p").arg(&port)
            .arg("-o").arg("StrictHostKeyChecking=yes")
            .arg("-o").arg("ConnectTimeout=10");
        c.arg(format!("{}@{}", user, host));
        c
    };

    #[cfg(windows)]
    cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW

    cmd.env("TERM", "xterm-256color")
        .env("COLORTERM", "truecolor")
        .env("CLICOLOR", "1")
        .env("CLICOLOR_FORCE", "1");

    cmd.stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());

    log::info!("SSH Desktop: Spawning interactive terminal PTY for {}@{}:{}", user, host, port);

    // If terminal setup fails or its owning task is cancelled, do not leave
    // an orphaned SSH child process running in the background.
    cmd.kill_on_drop(true);
    let mut child = cmd.spawn().map_err(|e| format!("Failed to spawn SSH process: {}", e))?;
    let child_pid = child.id();

    let mut stdin = child.stdin.take().ok_or("Failed to open child stdin")?;
    let mut stdout = child.stdout.take().ok_or("Failed to open child stdout")?;
    let mut stderr = child.stderr.take().ok_or("Failed to open child stderr")?;

    // Keep ownership of the process handle until exit so the OS child is
    // always waited/reaped instead of becoming a zombie/orphaned process.
    tokio::spawn(async move {
        if let Err(error) = child.wait().await {
            log::warn!("SSH Desktop: Failed waiting for SSH terminal process: {}", error);
        }
    });

    let (tx, mut rx) = channel::<Vec<u8>>(64);

    // Stdin Pump
    tokio::spawn(async move {
        while let Some(data) = rx.recv().await {
            if stdin.write_all(&data).await.is_err() {
                break;
            }
            let _ = stdin.flush().await;
        }
    });

    // Stdout Pump
    let app_out = app.clone();
    let term_id_out = term_id.clone();
    tokio::spawn(async move {
        let mut buf = [0u8; 4096];
        loop {
            match stdout.read(&mut buf).await {
                Ok(0) => break, // EOF
                Ok(n) => {
                    let _ = app_out.emit("terminal-output", TerminalOutput {
                        terminal_id: term_id_out.clone(),
                        data: buf[..n].to_vec(),
                        text: None,
                    });
                }
                Err(_) => break,
            }
        }
        let exit_msg = "\r\n\x1b[33m[Session disconnected]\x1b[0m\r\n";
        let _ = app_out.emit("terminal-output", TerminalOutput {
            terminal_id: term_id_out,
            data: exit_msg.as_bytes().to_vec(),
            text: Some(exit_msg.to_string()),
        });
    });

    // Stderr Pump
    let app_err = app.clone();
    let term_id_err = term_id.clone();
    tokio::spawn(async move {
        let mut buf = [0u8; 4096];
        loop {
            match stderr.read(&mut buf).await {
                Ok(0) => break,
                Ok(n) => {
                    let text = String::from_utf8_lossy(&buf[..n]).to_string();
                    let formatted = format!("\x1b[31m{}\x1b[0m", text.replace("\r\n", "\n").replace('\n', "\r\n"));
                    let _ = app_err.emit("terminal-output", TerminalOutput {
                        terminal_id: term_id_err.clone(),
                        data: formatted.as_bytes().to_vec(),
                        text: Some(formatted),
                    });
                }
                Err(_) => break,
            }
        }
    });

    let session = TerminalSession {
        id: term_id.clone(),
        conn_id: conn_id.clone(),
        rows,
        cols,
        created_at: chrono::Utc::now().timestamp(),
        tx: Some(tx),
        action_tx: None,
        child_pid,
        password_file,
    };

    terminate_existing_terminal(&state, &term_id).await;
    state.terminals.lock().insert(term_id.clone(), session);

    Ok(term_id)
}

#[tauri::command]
pub async fn terminal_write(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    terminal_id: String,
    data: Vec<u8>,
) -> Result<(), String> {
    if data.len() > 64 * 1024 {
        return Err("Terminal input chunk cannot exceed 64 KiB.".into());
    }
    let (action_tx_opt, tx_opt) = {
        let terms = state.terminals.lock();
        let s = terms.get(&terminal_id);
        (s.and_then(|s| s.action_tx.clone()), s.and_then(|s| s.tx.clone()))
    };

    if let Some(action_tx) = action_tx_opt {
        action_tx.try_send(TerminalAction::Data(data)).map_err(|e| format!("Failed to send data to terminal: {}", e))?;
        Ok(())
    } else if let Some(tx) = tx_opt {
        tx.try_send(data).map_err(|e| format!("Terminal input queue is full or closed: {}", e))?;
        Ok(())
    } else {
        Err(format!("Terminal session {} not found or closed", terminal_id))
    }
}

#[tauri::command]
pub async fn terminal_resize(
    state: tauri::State<'_, AppState>,
    terminal_id: String,
    rows: u16,
    cols: u16,
) -> Result<(), String> {
    if rows == 0 || cols == 0 || rows > 500 || cols > 1000 {
        return Err("Terminal dimensions must be between 1x1 and 500x1000.".into());
    }
    let mut terminals = state.terminals.lock();
    let term = terminals.get_mut(&terminal_id)
        .ok_or_else(|| format!("Terminal session '{}' not found.", terminal_id))?;
    // Optimization: Skip resize if dimensions have not changed
    if term.rows == rows && term.cols == cols {
        return Ok(());
    }
    let action_tx = term.action_tx.as_ref().ok_or_else(|| {
        "Terminal resize is unavailable for the external SSH process backend.".to_string()
    })?;
    action_tx.try_send(TerminalAction::Resize { rows, cols })
        .map_err(|e| format!("Terminal resize could not be queued: {}", e))?;
    // Update the stored dimensions only after the native PTY accepted the resize request.
    term.rows = rows;
    term.cols = cols;
    Ok(())
}

#[tauri::command]
pub async fn terminal_close(
    state: tauri::State<'_, AppState>,
    terminal_id: String,
) -> Result<(), String> {
    let session_opt = { state.terminals.lock().remove(&terminal_id) };
    if let Some(session) = session_opt {
        if let Some(ref action_tx) = session.action_tx {
            let _ = action_tx.try_send(TerminalAction::Close);
        }
        if let Some(pid) = session.child_pid {
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                let _ = std::process::Command::new("taskkill")
                    .args(["/F", "/T", "/PID", &pid.to_string()])
                    .creation_flags(0x08000000)
                    .output();
            }
            #[cfg(unix)]
            {
                let _ = tokio::process::Command::new("kill")
                    .arg("-TERM")
                    .arg(pid.to_string())
                    .output()
                    .await;
            }
        }
    }
    log::info!("SSH Desktop: Terminal PTY session closed: {}", terminal_id);
    Ok(())
}

#[tauri::command]
pub async fn ssh_launch_putty(
    state: tauri::State<'_, AppState>,
    conn_id: String,
    remote_dir: Option<String>,
) -> Result<(), String> {
    let conn = match crate::ssh::connection::resolve_connection(&state, &conn_id) {
        Some(c) => c,
        None => return Err(format!("Connection {} not found", conn_id)),
    };

    let putty_path = if std::path::Path::new(r"C:\Program Files\PuTTY\putty.exe").exists() {
        r"C:\Program Files\PuTTY\putty.exe"
    } else {
        "putty"
    };

    let mut cmd = std::process::Command::new(putty_path);
    cmd.arg("-ssh")
        .arg("-P")
        .arg(conn.config.port.to_string())
        .arg("-l")
        .arg(&conn.config.username);

    // PuTTY is launched interactively: let it prompt for a password rather than
    // exposing credentials in its process arguments.
    // Respect the explicitly selected authentication method. A saved identity
    // must not silently override password authentication in the PuTTY launcher.
    let selected_key_path = match conn.config.auth_method.as_deref() {
        Some("password") => None,
        Some("key") => conn.config.private_key_path.as_deref(),
        _ => conn.config.private_key_path.as_deref(),
    };
    if conn.config.auth_method.as_deref() == Some("key")
        && selected_key_path.map(|key| key.trim().is_empty()).unwrap_or(true)
    {
        return Err("Key authentication was selected, but no private key was configured.".into());
    }
    if let Some(key) = selected_key_path {
        if !key.trim().is_empty() {
            let resolved_key = crate::ssh::connection::resolve_key_path(key)
                .ok_or_else(|| format!("Selected SSH identity '{}' could not be found.", key))?;
            cmd.arg("-i").arg(resolved_key);
        }
    }

    // If remote directory specified, create a short-lived startup script.
    // Keep it until PuTTY exits because PuTTY may read -m asynchronously.
    let mut startup_script: Option<std::path::PathBuf> = None;
    if let Some(ref dir) = remote_dir {
        if !dir.is_empty() && dir != "/" {
            let temp_dir = std::env::temp_dir();
            let script_file = temp_dir.join(format!("sshdesktop_dir_{}.sh", uuid::Uuid::new_v4()));
            let script_body = format!("cd '{}' 2>/dev/null || cd ~; exec $SHELL -l\n", dir.replace('\'', r"'\''"));
            if std::fs::write(&script_file, script_body).is_ok() {
                cmd.arg("-m").arg(&script_file);
                startup_script = Some(script_file);
            }
        }
    }

    cmd.arg(&conn.config.host);

    let mut child = match cmd.spawn() {
        Ok(child) => child,
        Err(error) => {
            if let Some(path) = startup_script.as_ref() {
                let _ = std::fs::remove_file(path);
            }
            return Err(format!("Failed to launch PuTTY: {}", error));
        }
    };

    if let Some(script_path) = startup_script {
        // Reap the child and remove the temporary command file after PuTTY exits.
        std::thread::spawn(move || {
            let _ = child.wait();
            let _ = std::fs::remove_file(script_path);
        });
    } else {
        // PuTTY continues independently; no child handle needs to be retained.
        drop(child);
    }
    Ok(())
}

