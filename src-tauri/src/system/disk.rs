fn shell_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', "'\\''"))
}

fn valid_device_path(value: &str) -> bool {
    if value != value.trim() {
        return false;
    }
    let value = value.trim();
    let v = if let Some(path) = value.strip_prefix("/dev/") {
        path
    } else if value.starts_with('/') {
        // Never accept arbitrary absolute paths such as /etc/passwd as block devices.
        return false;
    } else {
        value
    };
    !v.is_empty() && v.len() <= 128
        && v.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.' | '/'))
        && !v.split('/').any(|part| part.is_empty() || part == "." || part == "..")
}

fn valid_absolute_path(value: &str) -> bool {
    value.starts_with('/') && value.len() <= 4096
        && !value.chars().any(|c| c.is_control())
}

fn fstab_escape(value: &str) -> String {
    value.replace('\\', "\\134")
        .replace(' ', "\\040")
        .replace('\t', "\\011")
        .replace('#', "\\043")
}

use serde::{Deserialize, Serialize};
use crate::AppState;
use super::monitor::DiskUsage;
use crate::ssh::exec::run_cmd;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct BlockDevice {
    pub name: String,
    pub kname: Option<String>,
    pub path: Option<String>,
    pub size: String,
    pub size_bytes: Option<u64>,
    pub type_name: String,
    pub fstype: Option<String>,
    pub label: Option<String>,
    pub uuid: Option<String>,
    pub mountpoint: Option<String>,
    pub model: Option<String>,
    pub ro: Option<bool>,
    pub pttype: Option<String>,      // "gpt", "dos" (MBR)
    pub parttype: Option<String>,    // Partition type GUID / code
    pub children: Option<Vec<BlockDevice>>,
    pub is_system: Option<bool>,     // True if /, /boot, /boot/efi
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct FstabEntry {
    pub spec: String,       // device, UUID=..., or LABEL=...
    pub file: String,       // mount point (e.g. /mnt/data)
    pub vfstype: String,    // ext4, xfs, etc.
    pub mntops: String,     // defaults,noatime
    pub freq: i32,          // dump freq
    pub passno: i32,        // fsck pass number
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct LargestDir {
    pub path: String,
    pub size: String,
    pub size_bytes: u64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SmartStatus {
    pub device: String,
    pub health: String,
    pub temperature_c: Option<u32>,
    pub power_on_hours: Option<u64>,
    pub raw_output: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SwapInfo {
    pub total_bytes: u64,
    pub used_bytes: u64,
    pub free_bytes: u64,
    pub total_formatted: String,
    pub used_formatted: String,
    pub free_formatted: String,
    pub active_file: Option<String>,
    pub is_enabled: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct TmpInfo {
    pub mount_point: String,
    pub filesystem: String,
    pub is_tmpfs: bool,
    pub total_bytes: u64,
    pub used_bytes: u64,
    pub avail_bytes: u64,
    pub size_formatted: String,
    pub used_formatted: String,
    pub avail_formatted: String,
    pub percent: f32,
}

/// Helper to execute privileged disk commands via SSH using unified sudo authentication & admin PATH
async fn run_sudo(state: &AppState, conn_id: &str, cmd: &str) -> (String, i32) {
    let full_cmd = format!("export PATH=\"/usr/sbin:/sbin:/usr/local/sbin:$PATH\"; {}", cmd);
    crate::ssh::exec::run_cmd_priv(state, conn_id, &full_cmd).await
}

fn ensure_parted_script() -> &'static str {
    r#"export PATH="/usr/sbin:/sbin:/usr/local/sbin:$PATH"
if ! command -v parted >/dev/null 2>&1 && ! command -v sfdisk >/dev/null 2>&1; then
    echo "Missing required partitioning dependency 'parted' (or 'sfdisk'). Install 'parted' explicitly via Package Manager before performing partition operations." >&2
    exit 127
fi
"#
}

fn format_bytes(bytes: u64) -> String {
    if bytes >= 1024 * 1024 * 1024 * 1024 {
        format!("{:.1} TB", bytes as f64 / (1024.0 * 1024.0 * 1024.0 * 1024.0))
    } else if bytes >= 1024 * 1024 * 1024 {
        format!("{:.1} GB", bytes as f64 / (1024.0 * 1024.0 * 1024.0))
    } else if bytes >= 1024 * 1024 {
        format!("{:.1} MB", bytes as f64 / (1024.0 * 1024.0))
    } else if bytes >= 1024 {
        format!("{:.1} KB", bytes as f64 / 1024.0)
    } else {
        format!("{} B", bytes)
    }
}

pub fn is_critical_system_mount(mountpoint: Option<&str>) -> bool {
    match mountpoint {
        Some(m) => {
            let trimmed = m.trim();
            matches!(
                trimmed,
                "/" | "/boot" | "/boot/efi" | "/etc" | "/usr" | "/var" | "/dev" | "/proc" | "/sys"
            )
        }
        None => false,
    }
}

fn parse_device_json(dev: &serde_json::Value) -> BlockDevice {
    let name = dev.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let kname = dev.get("kname").and_then(|v| v.as_str()).map(|s| s.to_string());
    let path = dev.get("path").and_then(|v| v.as_str()).map(|s| s.to_string())
        .or_else(|| if !name.is_empty() && !name.starts_with('/') { Some(format!("/dev/{}", name)) } else { None });

    let size_val = dev.get("size");
    let (size_str, size_bytes) = if let Some(bytes) = size_val.and_then(|v| v.as_u64()) {
        (format_bytes(bytes), Some(bytes))
    } else if let Some(s) = size_val.and_then(|v| v.as_str()) {
        (s.to_string(), None)
    } else {
        ("0B".to_string(), None)
    };

    let type_name = dev.get("type").and_then(|v| v.as_str()).unwrap_or("disk").to_string();
    let fstype = dev.get("fstype").and_then(|v| v.as_str()).map(|s| s.to_string());
    let label = dev.get("label").and_then(|v| v.as_str()).map(|s| s.to_string());
    let uuid = dev.get("uuid").and_then(|v| v.as_str()).map(|s| s.to_string());
    let mountpoint = dev.get("mountpoint").and_then(|v| v.as_str()).map(|s| s.to_string());
    let model = dev.get("model").and_then(|v| v.as_str()).map(|s| s.to_string());
    let ro = dev.get("ro").and_then(|v| v.as_bool());
    let pttype = dev.get("pttype").and_then(|v| v.as_str()).map(|s| s.to_string());
    let parttype = dev.get("parttype").and_then(|v| v.as_str()).map(|s| s.to_string());

    let mut is_system = is_critical_system_mount(mountpoint.as_deref());

    let children = dev.get("children").and_then(|c| c.as_array()).map(|arr| {
        arr.iter().map(|child_val| {
            let child = parse_device_json(child_val);
            if child.is_system == Some(true) {
                is_system = true;
            }
            child
        }).collect()
    });

    BlockDevice {
        name,
        kname,
        path,
        size: size_str,
        size_bytes,
        type_name,
        fstype,
        label,
        uuid,
        mountpoint,
        model,
        ro,
        pttype,
        parttype,
        children,
        is_system: Some(is_system),
    }
}

#[tauri::command]
pub async fn disk_list(state: tauri::State<'_, AppState>, conn_id: String) -> Result<Vec<BlockDevice>, String> {
    // Try lsblk with JSON and detailed partition attributes
    let (stdout, code) = run_cmd(&state, &conn_id, "lsblk -J -b -o NAME,KNAME,PATH,SIZE,TYPE,FSTYPE,LABEL,UUID,MOUNTPOINT,RO,MODEL,PTTYPE,PARTTYPE 2>/dev/null || lsblk -J -o NAME,SIZE,TYPE,FSTYPE,MOUNTPOINT,MODEL").await;

    if code == 0 && !stdout.trim().is_empty() {
        if let Ok(val) = serde_json::from_str::<serde_json::Value>(&stdout) {
            if let Some(blockdevices) = val.get("blockdevices").and_then(|b| b.as_array()) {
                let devices: Vec<BlockDevice> = blockdevices.iter().map(parse_device_json).collect();
                return Ok(devices);
            }
        }
    }

    // Fallback: plaintext lsblk parsing if json flag is not supported on older distributions
    let (plain, _) = run_cmd(&state, &conn_id, "lsblk -r -o NAME,SIZE,TYPE,FSTYPE,MOUNTPOINT 2>/dev/null").await;
    let mut devices = Vec::new();
    for line in plain.lines().skip(1) {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() >= 3 {
            let name = parts[0].to_string();
            let path = Some(format!("/dev/{}", name));
            let mountpoint = parts.get(4).map(|s| s.to_string());
            let is_system = is_critical_system_mount(mountpoint.as_deref());

            devices.push(BlockDevice {
                name,
                kname: None,
                path,
                size: parts[1].to_string(),
                size_bytes: None,
                type_name: parts[2].to_string(),
                fstype: parts.get(3).map(|s| s.to_string()),
                label: None,
                uuid: None,
                mountpoint,
                model: None,
                ro: None,
                pttype: None,
                parttype: None,
                children: None,
                is_system: Some(is_system),
            });
        }
    }

    Ok(devices)
}

#[tauri::command]
pub async fn disk_usage(state: tauri::State<'_, AppState>, conn_id: String) -> Result<Vec<DiskUsage>, String> {
    let (stdout, code) = run_cmd(&state, &conn_id, "df -B1 -P -x tmpfs -x devtmpfs -x squashfs").await;

    if code == 0 && !stdout.trim().is_empty() {
        let mut usages = Vec::new();
        for line in stdout.lines().skip(1) {
            let parts: Vec<&str> = line.split_whitespace().collect();
            if parts.len() >= 6 {
                let filesystem = parts[0].to_string();
                let total: u64 = parts[1].parse().unwrap_or(0);
                let used: u64 = parts[2].parse().unwrap_or(0);
                let available: u64 = parts[3].parse().unwrap_or(0);
                let percent: f32 = parts[4].trim_end_matches('%').parse().unwrap_or(0.0);
                let mount_point = parts[5].to_string();

                usages.push(DiskUsage {
                    filesystem,
                    mount_point,
                    total,
                    used,
                    available,
                    percent,
                });
            }
        }
        return Ok(usages);
    }

    Ok(vec![])
}

#[tauri::command]
pub async fn disk_smart(state: tauri::State<'_, AppState>, conn_id: String, device: String) -> Result<String, String> {
    if !valid_device_path(&device) {
        return Err("Invalid block device path.".into());
    }
    let dev_path = if device.starts_with("/dev/") { device.clone() } else { format!("/dev/{}", device) };
    let dev_arg = shell_quote(&dev_path);
    let cmd = format!("smartctl -H -A {} 2>/dev/null || smartctl -H {} 2>/dev/null || echo 'SMART information unavailable'", dev_arg, dev_arg);
    let (stdout, code) = run_sudo(&state, &conn_id, &cmd).await;
    if code == -1 {
        return Err("No active SSH connection.".into());
    }
    if code >= 8 {
        return Err(format!("SMART health query failed (exit code {}): {}", code, stdout.trim()));
    }
    Ok(stdout)
}

#[tauri::command]
pub async fn disk_largest_dirs(state: tauri::State<'_, AppState>, conn_id: String, path: String) -> Result<String, String> {
    if !valid_absolute_path(&path) { return Err("Directory path must be absolute and contain no control characters.".into()); }
    let cmd = format!("du -h -d 1 {} 2>/dev/null | sort -hr | head -n 10", shell_quote(&path));
    let (stdout, code) = run_cmd(&state, &conn_id, &cmd).await;
    if code != 0 {
        return Err(format!("Failed to inspect directory sizes: {}", stdout.trim()));
    }
    Ok(stdout)
}

// -------------------------------------------------------------
// Disk Mount, Remount & Unmount Operations
// -------------------------------------------------------------

#[tauri::command]
pub async fn disk_mount(
    state: tauri::State<'_, AppState>,
    conn_id: String,
    device: String,
    mount_point: String,
    fstype: Option<String>,
    options: Option<String>,
    persist_fstab: bool,
) -> Result<String, String> {
    let clean_mp = mount_point.trim();
    let clean_device = device.trim();
    if !valid_absolute_path(clean_mp) || !valid_device_path(clean_device) {
        return Err("Mount point must be an absolute path and device must be a valid /dev path or device identifier.".into());
    }
    if let Some(fs) = fstype.as_deref() {
        if !fs.is_empty() && fs != "auto" && !fs.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-')) {
            return Err("Invalid filesystem type.".into());
        }
    }
    if let Some(opt) = options.as_deref() {
        if opt.len() > 512 || !opt.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, ',' | '=' | '_' | '-' | '.')) {
            return Err("Invalid mount options.".into());
        }
    }

    let device_arg = shell_quote(clean_device);
    let mount_arg = shell_quote(clean_mp);
    let mut mount_cmd = format!("mkdir -p {} && mount", mount_arg);
    if let Some(ref fs) = fstype {
        if !fs.is_empty() && fs != "auto" {
            mount_cmd.push_str(&format!(" -t {}", fs));
        }
    }
    if let Some(ref opt) = options {
        if !opt.trim().is_empty() {
            mount_cmd.push_str(&format!(" -o {}", opt.trim()));
        }
    }
    mount_cmd.push_str(&format!(" {} {}", device_arg, mount_arg));

    if persist_fstab {
        let fs_val = fstype.as_deref().unwrap_or("auto");
        let opts_val = options.as_deref().unwrap_or("defaults");
        // fstab uses octal escapes for whitespace and special field characters.
        // Match the mount-point field exactly rather than substring-searching the file.
        let fstab_device_arg = shell_quote(&fstab_escape(clean_device));
        let fstab_mount_arg = shell_quote(&fstab_escape(clean_mp));
        mount_cmd.push_str(&format!(
            " && (awk -v target={mount_arg} '$2 == target {{ found=1 }} END {{ exit !found }}' /etc/fstab || printf '%s %s %s %s 0 2\\n' {device_arg} {mount_arg} {fs_arg} {opts_arg} >> /etc/fstab)",
            mount_arg = fstab_mount_arg,
            device_arg = fstab_device_arg,
            fs_arg = shell_quote(fs_val),
            opts_arg = shell_quote(opts_val)
        ));
    }

    let (stdout, code) = run_sudo(&state, &conn_id, &mount_cmd).await;
    if code != 0 {
        return Err(format!("Mount failed (exit code {}): {}", code, stdout.trim()));
    }

    Ok(format!("Successfully mounted '{}' to '{}'", device, clean_mp))
}

fn build_disk_unmount_script(
    clean_target: &str,
    force: bool,
    lazy: bool,
    remove_from_fstab: bool,
) -> String {
    let target_arg = shell_quote(clean_target);
    let mut umount_cmd = format!(
        r#"TARGET={target}
if [ -b "$TARGET" ]; then
    if [ "{force}" = "true" ] || [ "{lazy}" = "true" ]; then
        echo "Refusing force/lazy unmount by block-device path; use the exact mountpoint after verifying it is non-critical." >&2
        exit 41
    fi
    MOUNT=$(findmnt -rn -o TARGET -S "$TARGET" 2>/dev/null || true)
else
    MOUNT=$(findmnt -rn -o TARGET --target "$TARGET" 2>/dev/null || true)
fi
case "$MOUNT" in
    /|/boot|/boot/efi|/usr|/var|/etc|/dev|/proc|/sys)
        echo "Refusing to unmount critical system mountpoint $MOUNT" >&2
        exit 40
        ;;
esac
umount"#,
        target = target_arg,
        force = force,
        lazy = lazy
    );
    if force {
        umount_cmd.push_str(" -f");
    }
    if lazy {
        umount_cmd.push_str(" -l");
    }
    umount_cmd.push_str(&format!(" -- {}", target_arg));

    if remove_from_fstab {
        let fstab_target_arg = shell_quote(&fstab_escape(clean_target));
        umount_cmd.push_str(&format!(
            " && if [ -f /etc/fstab ]; then (tmp=$(mktemp /etc/fstab.XXXXXX) && trap 'rm -f \"$tmp\"' EXIT && TARGET_FSTAB={} awk '$1 != ENVIRON[\"TARGET_FSTAB\"] && $2 != ENVIRON[\"TARGET_FSTAB\"]' /etc/fstab > \"$tmp\" && chmod --reference=/etc/fstab \"$tmp\" && chown --reference=/etc/fstab \"$tmp\" && mv -f -- \"$tmp\" /etc/fstab); fi",
            fstab_target_arg
        ));
    }

    umount_cmd
}

#[tauri::command]
pub async fn disk_unmount(
    state: tauri::State<'_, AppState>,
    conn_id: String,
    target: String,
    force: bool,
    lazy: bool,
    remove_from_fstab: bool,
) -> Result<String, String> {
    let trimmed = target.trim();
    let clean_target = if !trimmed.is_empty() && trimmed.chars().all(|c| c == '/') {
        "/"
    } else {
        trimmed.trim_end_matches('/')
    };
    if !(valid_absolute_path(clean_target) || valid_device_path(clean_target)) {
        return Err("Unmount target must be an absolute path or valid device identifier.".into());
    }

    let umount_cmd = build_disk_unmount_script(clean_target, force, lazy, remove_from_fstab);

    let (stdout, code) = run_sudo(&state, &conn_id, &umount_cmd).await;
    if code != 0 {
        return Err(format!("Unmount failed (exit code {}): {}", code, stdout.trim()));
    }

    Ok(format!("Successfully unmounted '{}'", clean_target))
}

#[tauri::command]
pub async fn disk_remount(
    state: tauri::State<'_, AppState>,
    conn_id: String,
    mount_point: String,
    options: String,
) -> Result<String, String> {
    let clean_mp = mount_point.trim();
    let opts = options.trim();
    if !valid_absolute_path(clean_mp) {
        return Err("Mount point must be an absolute path.".into());
    }
    if opts.is_empty() || opts.len() > 512
        || !opts.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, ',' | '=' | '_' | '-' | '.'))
    {
        return Err("Invalid remount options.".into());
    }
    let cmd = format!("mount -o remount,{} {}", opts, shell_quote(clean_mp));
    let (stdout, code) = run_sudo(&state, &conn_id, &cmd).await;
    if code != 0 {
        return Err(format!("Remount failed (exit code {}): {}", code, stdout.trim()));
    }
    Ok(format!("Successfully remounted '{}' with options '{}'", clean_mp, opts))
}

#[tauri::command]
pub async fn disk_get_fstab(
    state: tauri::State<'_, AppState>,
    conn_id: String,
) -> Result<Vec<FstabEntry>, String> {
    let (stdout, code) = run_cmd(&state, &conn_id, "cat /etc/fstab 2>/dev/null").await;
    if code != 0 {
        return Err(format!("Failed to read /etc/fstab: {}", stdout.trim()));
    }
    let mut entries = Vec::new();

    for line in stdout.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let parts: Vec<&str> = trimmed.split_whitespace().collect();
        if parts.len() >= 4 {
            entries.push(FstabEntry {
                spec: parts[0].to_string(),
                file: parts[1].to_string(),
                vfstype: parts[2].to_string(),
                mntops: parts[3].to_string(),
                freq: parts.get(4).and_then(|s| s.parse().ok()).unwrap_or(0),
                passno: parts.get(5).and_then(|s| s.parse().ok()).unwrap_or(0),
            });
        }
    }

    Ok(entries)
}

// -------------------------------------------------------------
// Partition Table (GPT / MBR) Operations
// -------------------------------------------------------------

#[tauri::command]
pub async fn disk_create_label(
    state: tauri::State<'_, AppState>,
    conn_id: String,
    device: String,
    label_type: String, // "gpt" or "msdos"
) -> Result<String, String> {
    crate::store::audit::enforce_policy_permission("disk_create_label")?;
    let clean_dev = device.trim();
    let clean_lbl = label_type.trim().to_lowercase();
    if !valid_device_path(clean_dev) {
        return Err("Invalid block device path.".into());
    }
    if clean_lbl != "gpt" && clean_lbl != "msdos" {
        return Err("Partition table type must be 'gpt' or 'msdos' (MBR).".to_string());
    }

    let cmd = format!(
        r#"set -e
DEV={dev}
[ -b "$DEV" ] || {{ echo "Refusing to initialize a partition table: target is not a block device." >&2; exit 30; }}
command -v lsblk >/dev/null 2>&1 || {{ echo "lsblk is required for partition-table safety checks." >&2; exit 127; }}
command -v findmnt >/dev/null 2>&1 || {{ echo "findmnt is required for partition-table safety checks." >&2; exit 127; }}
command -v swapon >/dev/null 2>&1 || {{ echo "swapon is required for partition-table safety checks." >&2; exit 127; }}
DEV_REAL=$(readlink -f -- "$DEV") || exit 33
DEVICE_NODES=$(lsblk -nrpo NAME "$DEV_REAL") || {{ echo "Unable to enumerate target disk devices; refusing partition-table replacement." >&2; exit 34; }}
[ -n "$DEVICE_NODES" ] || {{ echo "No block-device tree returned; refusing partition-table replacement." >&2; exit 35; }}
SWAP_NODES=$(swapon --noheadings --raw --show=NAME 2>/dev/null) || {{ echo "Unable to inspect active swap devices; refusing partition-table replacement." >&2; exit 36; }}
for NODE in $DEVICE_NODES; do
    if findmnt -rn -S "$NODE" >/dev/null 2>&1; then
        echo "Refusing to replace partition table: $NODE is mounted." >&2
        exit 31
    fi
    for SWAP_NODE in $SWAP_NODES; do
        if [ "$(readlink -f -- "$SWAP_NODE" 2>/dev/null)" = "$(readlink -f -- "$NODE" 2>/dev/null)" ]; then
            echo "Refusing to replace partition table: $NODE is active swap." >&2
            exit 32
        fi
    done
done
{ensure_parted}
if command -v parted >/dev/null 2>&1; then
    parted -s "$DEV" mklabel {lbl}
elif command -v sfdisk >/dev/null 2>&1; then
    echo "label: {lbl}" | sfdisk "$DEV"
else
    echo "Error: Neither parted nor sfdisk command found." >&2
    exit 127
fi
partprobe "$DEV" 2>/dev/null || true
"#,
        ensure_parted = ensure_parted_script(),
        dev = shell_quote(clean_dev),
        lbl = clean_lbl
    );
    let (stdout, code) = run_sudo(&state, &conn_id, &cmd).await;
    if code != 0 {
        return Err(format!("Failed to initialize {} partition table on {}: {}", clean_lbl.to_uppercase(), clean_dev, stdout.trim()));
    }

    Ok(format!("Successfully created {} partition table on '{}'", clean_lbl.to_uppercase(), clean_dev))
}

// -------------------------------------------------------------
// Partition Add, Resize, Flag & Delete Operations
// -------------------------------------------------------------

#[tauri::command]
pub async fn disk_create_partition(
    state: tauri::State<'_, AppState>,
    conn_id: String,
    device: String,
    part_type: String, // "primary" | "logical"
    start: String,     // e.g. "1MiB", "0%", or custom
    end: String,       // e.g. "+5GiB", "10GiB", "100%", "5GB"
    fstype: Option<String>,
    label: Option<String>,
) -> Result<String, String> {
    crate::store::audit::enforce_policy_permission("disk_create_partition")?;
    let clean_dev = device.trim().to_string();
    let dev_path = if clean_dev.starts_with('/') { clean_dev } else { format!("/dev/{}", clean_dev) };
    let clean_type = if part_type.trim().is_empty() { "primary" } else { part_type.trim() };
    let clean_start = if start.trim().is_empty() { "1MiB" } else { start.trim() };
    let clean_end = if end.trim().is_empty() { "100%" } else { end.trim() };
    let fs_val = fstype.as_deref().unwrap_or("").trim().to_lowercase();
    let lbl_val = label.as_deref().unwrap_or("").trim();
    if !valid_device_path(&dev_path)
        || !matches!(clean_type, "primary" | "extended" | "logical")
        || clean_start.len() > 32 || clean_end.len() > 32
        || !clean_start.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '+' | '%'))
        || !clean_end.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '+' | '%'))
        || (!fs_val.is_empty() && !matches!(fs_val.as_str(), "ext2" | "ext3" | "ext4" | "xfs" | "btrfs" | "fat32" | "linux-swap"))
        || lbl_val.len() > 64 || !lbl_val.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, ' ' | '_' | '-' | '.'))
        || (!lbl_val.is_empty() && fs_val.is_empty())
    {
        return Err("Invalid device, partition type, boundary, filesystem, or label.".into());
    }

    let script = format!(
        r#"{ensure_parted}
set -e

DEV={dev}
PART_TYPE={ptype}
USER_START={start}
USER_END={end}
FS={fs}
LABEL={label}

if [ ! -b "$DEV" ]; then
    echo "Block device '$DEV' does not exist." >&2
    exit 1
fi

# Refuse to edit a disk while any descendant is mounted or active swap.
DEV_REAL=$(readlink -f -- "$DEV") || exit 2
command -v lsblk >/dev/null 2>&1 || {{ echo "lsblk is required for partition safety checks." >&2; exit 127; }}
command -v findmnt >/dev/null 2>&1 || {{ echo "findmnt is required for partition safety checks." >&2; exit 127; }}
command -v swapon >/dev/null 2>&1 || {{ echo "swapon is required for partition safety checks." >&2; exit 127; }}
DEVICE_NODES=$(lsblk -nrpo NAME "$DEV_REAL") || {{ echo "Unable to enumerate target disk devices; refusing partition creation." >&2; exit 36; }}
[ -n "$DEVICE_NODES" ] || {{ echo "No block-device tree returned; refusing partition creation." >&2; exit 37; }}
SWAP_NODES=$(swapon --noheadings --raw --show=NAME 2>/dev/null) || {{ echo "Unable to inspect active swap devices; refusing partition creation." >&2; exit 38; }}
for NODE in $DEVICE_NODES; do
    if findmnt -rn -S "$NODE" >/dev/null 2>&1; then
        echo "Refusing to create a partition: $NODE is mounted." >&2
        exit 34
    fi
    for SWAP_NODE in $SWAP_NODES; do
        if [ "$(readlink -f -- "$SWAP_NODE" 2>/dev/null)" = "$(readlink -f -- "$NODE" 2>/dev/null)" ]; then
            echo "Refusing to create a partition: $NODE is active swap." >&2
            exit 35
        fi
    done
done

# Partition-table initialization is intentionally a separate, explicit
# operation. Never silently create GPT here because that destroys existing
# partition metadata on an unrecognized or damaged disk.
PT_CHECK=$(parted -s "$DEV" print 2>&1 || true)
if echo "$PT_CHECK" | grep -qi "unrecognised disk label\\|unknown partition table"; then
    echo "No recognized partition table exists on $DEV. Initialize GPT/MBR explicitly before creating partitions." >&2
    exit 33
fi

# Detect partition table type
PT_TYPE=$(blkid -s PTTYPE -o value "$DEV" 2>/dev/null || parted -s -m "$DEV" print 2>/dev/null | grep "^$DEV:" | cut -d: -f6 || echo "gpt")
PT_TYPE=$(echo "$PT_TYPE" | tr '[:upper:]' '[:lower:]')
if [ -z "$PT_TYPE" ]; then
    PT_TYPE="gpt"
fi

# Find the highest ending boundary in MiB among existing partitions
LAST_END_MIB=$(parted -s -m "$DEV" unit MiB print 2>/dev/null | awk -F: '$1 ~ /^[0-9]+$/ {{ 
    val = $3; 
    gsub(/[^0-9.]/, "", val); 
    num = int(val); 
    if (num > max) max = num 
}} END {{ if (max > 0) print max; else print 1 }}')

if [ -z "$LAST_END_MIB" ] || [ "$LAST_END_MIB" -lt 1 ]; then
    LAST_END_MIB=1
fi

# Determine START
if [ "$USER_START" = "1MiB" ] || [ "$USER_START" = "0%" ] || [ -z "$USER_START" ]; then
    if [ "$LAST_END_MIB" -gt 1 ]; then
        START_MIB=$((LAST_END_MIB + 1))
        CALC_START="${{START_MIB}}MiB"
    else
        START_MIB=1
        CALC_START="1MiB"
    fi
else
    CALC_START="$USER_START"
    START_MIB=$(echo "$USER_START" | sed -E 's/[^0-9]//g')
    if [ -z "$START_MIB" ] || [ "$START_MIB" -lt 1 ]; then START_MIB=1; fi
fi

# Determine END
CLEAN_END="$USER_END"
if echo "$CLEAN_END" | grep -q '^+'; then
    NUM=$(echo "$CLEAN_END" | sed -E 's/^\+([0-9.]+).*/\1/')
    UNIT=$(echo "$CLEAN_END" | sed -E 's/^\+[0-9.]+//' | tr '[:lower:]' '[:upper:]')
    ADD_MIB=1024
    case "$UNIT" in
        T|TB|TIB) ADD_MIB=$(awk "BEGIN {{print int($NUM * 1048576)}}") ;;
        G|GB|GIB) ADD_MIB=$(awk "BEGIN {{print int($NUM * 1024)}}") ;;
        M|MB|MIB) ADD_MIB=$(awk "BEGIN {{print int($NUM)}}") ;;
        K|KB|KIB) ADD_MIB=$(awk "BEGIN {{print int($NUM / 1024)}}") ;;
        *)        ADD_MIB=$(awk "BEGIN {{print int($NUM * 1024)}}") ;;
    esac
    if [ -z "$ADD_MIB" ] || [ "$ADD_MIB" -le 0 ]; then ADD_MIB=1024; fi

    END_MIB=$((START_MIB + ADD_MIB))
    CALC_END="${{END_MIB}}MiB"
elif [ "$CLEAN_END" = "100%" ]; then
    CALC_END="100%"
else
    CALC_END="$CLEAN_END"
fi

BEFORE_PARTS=$(lsblk -ln -o PATH "$DEV" 2>/dev/null | grep -v "^$DEV$" | wc -l)

# Execute mkpart
FS_ARG=""
if [ -n "$FS" ] && [ "$FS" != "none" ]; then
    FS_ARG="$FS"
fi

if [ "$PT_TYPE" = "gpt" ]; then
    PART_NAME="$LABEL"
    if [ -z "$PART_NAME" ]; then PART_NAME="data"; fi
    if [ -n "$FS_ARG" ]; then
        parted -s -a optimal "$DEV" mkpart "$PART_NAME" "$FS_ARG" "$CALC_START" "$CALC_END"
    else
        parted -s -a optimal "$DEV" mkpart "$PART_NAME" "$CALC_START" "$CALC_END"
    fi
else
    MBR_TYPE="$PART_TYPE"
    if [ -z "$MBR_TYPE" ]; then MBR_TYPE="primary"; fi
    if [ -n "$FS_ARG" ]; then
        parted -s -a optimal "$DEV" mkpart "$MBR_TYPE" "$FS_ARG" "$CALC_START" "$CALC_END"
    else
        parted -s -a optimal "$DEV" mkpart "$MBR_TYPE" "$CALC_START" "$CALC_END"
    fi
fi

partprobe "$DEV" 2>/dev/null || true
udevadm settle 2>/dev/null || sleep 2

NEW_PART=$(lsblk -ln -o PATH "$DEV" 2>/dev/null | grep -v "^$DEV$" | tail -n 1)
AFTER_PARTS=$(lsblk -ln -o PATH "$DEV" 2>/dev/null | grep -v "^$DEV$" | wc -l)

if [ -z "$NEW_PART" ] || [ ! -b "$NEW_PART" ] || [ "$AFTER_PARTS" -le "$BEFORE_PARTS" ]; then
    echo "Partition creation failed: Block device was not created on $DEV ($CALC_START to $CALC_END)." >&2
    exit 1
fi

# Optional Filesystem Format
if [ -n "$FS" ] && [ "$FS" != "none" ]; then
    case "$FS" in
        ext4)  mkfs.ext4 -F "$NEW_PART" ;;
        ext3)  mkfs.ext3 -F "$NEW_PART" ;;
        ext2)  mkfs.ext2 -F "$NEW_PART" ;;
        xfs)   mkfs.xfs -f "$NEW_PART" ;;
        btrfs) mkfs.btrfs -f "$NEW_PART" ;;
        vfat|fat32) mkfs.vfat -F 32 "$NEW_PART" ;;
        ntfs)  mkfs.ntfs -f -q "$NEW_PART" ;;
        swap|linux-swap) mkswap -f "$NEW_PART" ;;
    esac
fi

# Optional filesystem label
if [ -n "$LABEL" ]; then
    case "$FS" in
        ext4|ext3|ext2) e2label "$NEW_PART" "$LABEL" ;;
        xfs)   xfs_admin -L "$LABEL" "$NEW_PART" ;;
        btrfs) btrfs filesystem label "$NEW_PART" "$LABEL" ;;
        vfat|fat32) fatlabel "$NEW_PART" "$LABEL" ;;
        ntfs)  ntfslabel "$NEW_PART" "$LABEL" ;;
    esac
fi

partprobe "$DEV" 2>/dev/null || true
echo "$NEW_PART"
"#,
        ensure_parted = ensure_parted_script(),
        dev = shell_quote(&dev_path),
        ptype = shell_quote(clean_type),
        start = shell_quote(clean_start),
        end = shell_quote(clean_end),
        fs = shell_quote(&fs_val),
        label = shell_quote(lbl_val),
    );

    let (stdout, code) = run_sudo(&state, &conn_id, &script).await;
    if code != 0 {
        return Err(format!("Partition creation failed (code {}): {}", code, stdout.trim()));
    }

    let created_part = stdout.lines().last().unwrap_or("").trim();
    let part_disp = if !created_part.is_empty() { created_part } else { &dev_path };
    Ok(format!("Successfully created partition '{}' ({})", part_disp, clean_end))
}

#[tauri::command]
pub async fn disk_delete_partition(
    state: tauri::State<'_, AppState>,
    conn_id: String,
    device: String,
    part_number: u32,
    part_device: Option<String>,
) -> Result<String, String> {
    crate::store::audit::enforce_policy_permission("disk_delete_partition")?;
    let clean_dev = device.trim().to_string();
    let dev_path = if clean_dev.starts_with('/') { clean_dev } else { format!("/dev/{}", clean_dev) };
    if !valid_device_path(&dev_path) || part_number == 0 {
        return Err("Invalid block device or partition number.".into());
    }
    let pdev = part_device.unwrap_or_else(|| {
        if dev_path.chars().last().map(|c| c.is_ascii_digit()).unwrap_or(false) {
            format!("{}p{}", dev_path, part_number)
        } else {
            format!("{}{}", dev_path, part_number)
        }
    });

    if !valid_device_path(&pdev) {
        return Err("Invalid partition device path.".into());
    }

    let rm_cmd = format!(
        r#"{ensure_parted}
set -e
DEV={dev}
NUM={num}
PDEV={pdev}

# Fail closed before destructive partition-table changes.
[ -b "$DEV" ] || {{ echo "Refusing partition deletion: target disk is not a block device." >&2; exit 20; }}
[ -b "$PDEV" ] || {{ echo "Refusing partition deletion: target partition is not a block device." >&2; exit 21; }}
DEV_REAL=$(readlink -f -- "$DEV") || exit 22
PDEV_REAL=$(readlink -f -- "$PDEV") || exit 23
command -v findmnt >/dev/null 2>&1 || {{ echo "findmnt is required for partition deletion safety checks." >&2; exit 127; }}
command -v swapon >/dev/null 2>&1 || {{ echo "swapon is required for partition deletion safety checks." >&2; exit 127; }}
DEVICE_NODES=$(lsblk -nrpo NAME "$DEV_REAL") || {{ echo "Unable to enumerate disk descendants; refusing partition deletion." >&2; exit 24; }}
ANCESTOR_NODES=$(lsblk -s -nrpo NAME "$DEV_REAL") || {{ echo "Unable to enumerate disk ancestors; refusing partition deletion." >&2; exit 25; }}
[ -n "$DEVICE_NODES" ] || {{ echo "No block-device tree returned; refusing partition deletion." >&2; exit 26; }}
SWAP_NODES=$(swapon --noheadings --raw --show=NAME 2>/dev/null) || {{ echo "Unable to inspect active swap devices; refusing partition deletion." >&2; exit 28; }}
PDEV_FOUND=0
for NODE in $DEVICE_NODES; do
    if [ "$(readlink -f -- "$NODE" 2>/dev/null)" = "$PDEV_REAL" ]; then
        PDEV_FOUND=1
        break
    fi
done
if [ "$PDEV_FOUND" -ne 1 ]; then
    echo "Refusing partition deletion: selected partition does not belong to the selected disk." >&2
    exit 27
fi
for NODE in $DEVICE_NODES $ANCESTOR_NODES; do
    if findmnt -rn -S "$NODE" >/dev/null 2>&1; then
        echo "Refusing partition deletion: $NODE is mounted. Unmount it explicitly first." >&2
        exit 26
    fi
    for SWAP_NODE in $SWAP_NODES; do
        if [ "$(readlink -f -- "$SWAP_NODE" 2>/dev/null)" = "$(readlink -f -- "$NODE" 2>/dev/null)" ]; then
            echo "Refusing partition deletion: $NODE is active swap. Disable it explicitly first." >&2
            exit 27
        fi
    done
done

if command -v parted >/dev/null 2>&1; then
    parted -s "$DEV" rm "$NUM"
elif command -v sfdisk >/dev/null 2>&1; then
    sfdisk --delete "$DEV" "$NUM"
else
    echo "Error: Neither parted nor sfdisk command found." >&2
    exit 127
fi

partprobe "$DEV" 2>/dev/null || true
udevadm settle 2>/dev/null || sleep 1
"#,
        ensure_parted = ensure_parted_script(),
        dev = shell_quote(&dev_path),
        num = part_number,
        pdev = shell_quote(&pdev)
    );

    let (stdout, code) = run_sudo(&state, &conn_id, &rm_cmd).await;
    if code != 0 {
        return Err(format!("Failed to delete partition {} on {}: {}", part_number, dev_path, stdout.trim()));
    }

    Ok(format!("Successfully deleted partition #{} on '{}'", part_number, dev_path))
}

#[tauri::command]
pub async fn disk_resize_partition(
    state: tauri::State<'_, AppState>,
    conn_id: String,
    device: String,
    part_number: u32,
    new_end: String,
    part_device: Option<String>,
    fstype: Option<String>,
) -> Result<String, String> {
    let clean_dev = device.trim().to_string();
    let dev_path = if clean_dev.starts_with('/') { clean_dev } else { format!("/dev/{}", clean_dev) };
    let clean_end = new_end.trim().to_string();
    if !valid_device_path(&dev_path) || part_number == 0 || clean_end.is_empty()
        || clean_end.len() > 32
        || !clean_end.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '+' | '%'))
    {
        return Err("Invalid device, partition number, or new boundary.".into());
    }
    let pdev = part_device.unwrap_or_else(|| {
        if dev_path.chars().last().map(|c| c.is_ascii_digit()).unwrap_or(false) {
            format!("{}p{}", dev_path, part_number)
        } else {
            format!("{}{}", dev_path, part_number)
        }
    });
    let fs = fstype.as_deref().unwrap_or("").to_lowercase();
    if !fs.is_empty() && !matches!(fs.as_str(), "ext2" | "ext3" | "ext4" | "xfs" | "btrfs") {
        return Err("Partition growth currently supports filesystem expansion for ext2/ext3/ext4, XFS, and Btrfs only.".into());
    }
    if !valid_device_path(&pdev) {
        return Err("Invalid partition device path.".into());
    }

    let resize_script = format!(
        r#"{ensure_parted}
set -e
DEV={dev}
NUM={num}
PDEV={pdev}
NEW_END={end}
FS={fs}

# Validate that the selected partition belongs to the selected disk.
[ -b "$DEV" ] || {{ echo "Refusing resize: selected disk is not a block device." >&2; exit 40; }}
[ -b "$PDEV" ] || {{ echo "Refusing resize: selected partition is not a block device." >&2; exit 41; }}
DEV_REAL=$(readlink -f -- "$DEV") || exit 42
PDEV_REAL=$(readlink -f -- "$PDEV") || exit 43
command -v swapon >/dev/null 2>&1 || {{ echo "swapon is required for partition resize safety checks." >&2; exit 127; }}
SWAP_NODES=$(swapon --noheadings --raw --show=NAME 2>/dev/null) || {{ echo "Unable to inspect active swap devices; refusing partition resize." >&2; exit 47; }}
for SWAP_NODE in $SWAP_NODES; do
    if [ "$(readlink -f -- "$SWAP_NODE" 2>/dev/null)" = "$PDEV_REAL" ]; then
        echo "Refusing resize: selected partition is active swap." >&2
        exit 48
    fi
done
DEVICE_NODES=$(lsblk -nrpo NAME "$DEV_REAL") || {{ echo "Unable to enumerate disk descendants; refusing partition resize." >&2; exit 44; }}
[ -n "$DEVICE_NODES" ] || {{ echo "No block-device tree returned; refusing partition resize." >&2; exit 45; }}
PDEV_FOUND=0
for NODE in $DEVICE_NODES; do
    if [ "$(readlink -f -- "$NODE" 2>/dev/null)" = "$PDEV_REAL" ]; then
        PDEV_FOUND=1
        break
    fi
done
if [ "$PDEV_FOUND" -ne 1 ]; then
    echo "Refusing resize: selected partition does not belong to selected disk." >&2
    exit 46
fi

# Find current partition end in MiB
CUR_END_MIB=$(parted -s -m "$DEV" unit MiB print 2>/dev/null | awk -F: -v p="$NUM" '$1 == p {{ 
    val = $3; 
    gsub(/[^0-9.]/, "", val); 
    print int(val) 
}}')
if [ -z "$CUR_END_MIB" ] || [ "$CUR_END_MIB" -le 0 ]; then
    echo "Refusing resize: could not determine the current partition boundary." >&2
    exit 50
fi

if echo "$NEW_END" | grep -q '^+'; then
    NUM_VAL=$(echo "$NEW_END" | sed -E 's/^\+([0-9.]+).*/\1/')
    UNIT_VAL=$(echo "$NEW_END" | sed -E 's/^\+[0-9.]+//' | tr '[:lower:]' '[:upper:]')
    case "$UNIT_VAL" in
        T|TB|TIB) ADD_MIB=$(awk "BEGIN {{print int($NUM_VAL * 1048576)}}") ;;
        G|GIB) ADD_MIB=$(awk "BEGIN {{print int($NUM_VAL * 1024)}}") ;;
        GB) ADD_MIB=$(awk "BEGIN {{print int($NUM_VAL * 1000000000 / 1048576)}}") ;;
        M|MIB) ADD_MIB=$(awk "BEGIN {{print int($NUM_VAL)}}") ;;
        MB) ADD_MIB=$(awk "BEGIN {{print int($NUM_VAL * 1000000 / 1048576)}}") ;;
        K|KIB) ADD_MIB=$(awk "BEGIN {{print int($NUM_VAL / 1024)}}") ;;
        KB) ADD_MIB=$(awk "BEGIN {{print int($NUM_VAL * 1000 / 1048576)}}") ;;
        *) echo "Unsupported relative resize unit." >&2; exit 45 ;;
    esac
    if [ -z "$ADD_MIB" ] || [ "$ADD_MIB" -le 0 ]; then
        echo "Refusing resize: requested growth must be greater than zero." >&2
        exit 46
    fi
    TARGET_END_MIB=$((CUR_END_MIB + ADD_MIB))
    TARGET_END="${{TARGET_END_MIB}}MiB"
elif [ "$NEW_END" = "100%" ]; then
    DISK_SIZE_MIB=$(parted -s -m "$DEV" unit MiB print 2>/dev/null | awk -F: 'NR == 2 {{ val=$2; gsub(/[^0-9.]/, "", val); print int(val) }}')
    if [ -z "$DISK_SIZE_MIB" ] || [ "$DISK_SIZE_MIB" -le "$CUR_END_MIB" ]; then
        echo "Refusing resize: no additional disk capacity is available." >&2
        exit 47
    fi
    TARGET_END_MIB="$DISK_SIZE_MIB"
    TARGET_END="100%"
else
    ABS_NUM=$(echo "$NEW_END" | sed -E 's/^([0-9.]+).*/\1/')
    ABS_UNIT=$(echo "$NEW_END" | sed -E 's/^[0-9.]+//' | tr '[:lower:]' '[:upper:]')
    case "$ABS_UNIT" in
        MIB) TARGET_END_MIB=$(awk "BEGIN {{print int($ABS_NUM)}}") ;;
        GIB) TARGET_END_MIB=$(awk "BEGIN {{print int($ABS_NUM * 1024)}}") ;;
        TIB) TARGET_END_MIB=$(awk "BEGIN {{print int($ABS_NUM * 1048576)}}") ;;
        MB) TARGET_END_MIB=$(awk "BEGIN {{print int($ABS_NUM * 1000000 / 1048576)}}") ;;
        GB) TARGET_END_MIB=$(awk "BEGIN {{print int($ABS_NUM * 1000000000 / 1048576)}}") ;;
        TB) TARGET_END_MIB=$(awk "BEGIN {{print int($ABS_NUM * 1000000000000 / 1048576)}}") ;;
        *) echo "Use an explicit MiB/GiB/TiB/MB/GB/TB boundary, +SIZE, or 100%." >&2; exit 48 ;;
    esac
    TARGET_END="$NEW_END"
fi

if [ -z "$TARGET_END_MIB" ] || [ "$TARGET_END_MIB" -le "$CUR_END_MIB" ]; then
    echo "Refusing to shrink or keep the same partition size. Only safe growth is supported." >&2
    exit 49
fi

# Resize partition table
parted -s "$DEV" resizepart "$NUM" "$TARGET_END"
partprobe "$DEV" 2>/dev/null || true
udevadm settle 2>/dev/null || sleep 1

# Filesystem expansion
case "$FS" in
    ext4|ext3|ext2)
        resize2fs "$PDEV"
        ;;
    xfs)
        MP=$(findmnt -n -o TARGET "$PDEV" 2>/dev/null || true)
        if [ -n "$MP" ]; then
            xfs_growfs "$MP"
        else
            TMP_MNT=$(mktemp -d /tmp/sshdesktop-xfs-resize.XXXXXX)
            trap 'umount "$TMP_MNT" >/dev/null 2>&1 || true; rmdir "$TMP_MNT" >/dev/null 2>&1 || true' EXIT
            mount "$PDEV" "$TMP_MNT"
            xfs_growfs "$TMP_MNT"
            umount "$TMP_MNT"
            rmdir "$TMP_MNT"
            trap - EXIT
        fi
        ;;
    btrfs)
        MP=$(findmnt -n -o TARGET "$PDEV" 2>/dev/null || true)
        if [ -n "$MP" ]; then
            btrfs filesystem resize max "$MP"
        else
            TMP_MNT=$(mktemp -d /tmp/sshdesktop-btrfs-resize.XXXXXX)
            trap 'umount "$TMP_MNT" >/dev/null 2>&1 || true; rmdir "$TMP_MNT" >/dev/null 2>&1 || true' EXIT
            mount "$PDEV" "$TMP_MNT"
            btrfs filesystem resize max "$TMP_MNT"
            umount "$TMP_MNT"
            rmdir "$TMP_MNT"
            trap - EXIT
        fi
        ;;
esac

partprobe "$DEV" 2>/dev/null || true
"#,
        ensure_parted = ensure_parted_script(),
        dev = shell_quote(&dev_path),
        num = part_number,
        end = shell_quote(&clean_end),
        pdev = shell_quote(&pdev),
        fs = shell_quote(&fs),
    );

    let (stdout, code) = run_sudo(&state, &conn_id, &resize_script).await;
    if code != 0 {
        return Err(format!("Failed to resize partition {} on {}: {}", part_number, dev_path, stdout.trim()));
    }

    Ok(format!("Successfully resized partition #{} on '{}' to {}", part_number, dev_path, clean_end))
}

#[tauri::command]
pub async fn disk_set_partition_flag(
    state: tauri::State<'_, AppState>,
    conn_id: String,
    device: String,
    part_number: u32,
    flag: String,
    state_on: bool,
) -> Result<String, String> {
    let clean_dev = device.trim().to_string();
    let dev_path = if clean_dev.starts_with('/') { clean_dev } else { format!("/dev/{}", clean_dev) };
    let allowed_flags = ["boot", "root", "swap", "hidden", "raid", "lvm", "lba", "legacy_boot", "msftres", "esp", "bios_grub", "irst", "chromeos_kernel", "bls_boot", "prep", "diag"];
    if !valid_device_path(&dev_path) || part_number == 0 || !allowed_flags.contains(&flag.trim()) {
        return Err("Invalid device, partition number, or partition flag.".into());
    }
    let state_str = if state_on { "on" } else { "off" };
    let cmd = format!(
        r#"{ensure_parted}
if command -v parted >/dev/null 2>&1; then
    parted -s {dev} set {num} {flag} {st}
else
    echo "Missing required partitioning dependency 'parted'. Install 'parted' explicitly via Package Manager first." >&2
    exit 127
fi
partprobe {dev} 2>/dev/null || true
"#,
        ensure_parted = ensure_parted_script(),
        dev = shell_quote(&dev_path),
        num = part_number,
        flag = flag.trim(),
        st = state_str
    );
    let (stdout, code) = run_sudo(&state, &conn_id, &cmd).await;
    if code != 0 {
        return Err(format!("Failed to set flag '{}' on partition {}: {}", flag, part_number, stdout.trim()));
    }
    Ok(format!("Successfully set flag '{}' {} on partition #{}", flag, state_str, part_number))
}

// -------------------------------------------------------------
// Filesystem Format, Label & Check/Repair Operations
// -------------------------------------------------------------

#[tauri::command]
pub async fn disk_format_filesystem(
    state: tauri::State<'_, AppState>,
    conn_id: String,
    device: String,
    fstype: String,
    label: Option<String>,
    quick: bool,
) -> Result<String, String> {
    crate::store::audit::enforce_policy_permission("disk_format_filesystem")?;
    let clean_dev = device.trim().to_string();
    let dev_path = if clean_dev.starts_with('/') { clean_dev } else { format!("/dev/{}", clean_dev) };
    let clean_fs = fstype.trim().to_lowercase();
    if !valid_device_path(&dev_path) || !matches!(clean_fs.as_str(), "ext4" | "ext3" | "xfs" | "btrfs" | "vfat" | "fat32" | "ntfs" | "swap") {
        return Err("Invalid device or unsupported filesystem type.".into());
    }
    let lbl = label.as_deref().unwrap_or("").trim();
    if lbl.len() > 64 || !lbl.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, ' ' | '_' | '-' | '.')) {
        return Err("Invalid filesystem label.".into());
    }
    let dev_arg = shell_quote(&dev_path);
    let label_arg = shell_quote(lbl);

    // Never format a device while it is mounted or active as swap, and protect critical system paths.
    let preflight = format!(
        r#"DEV={}
[ -b "$DEV" ] || {{ echo "Refusing to format: target is not a block device" >&2; exit 50; }}
command -v lsblk >/dev/null 2>&1 || {{ echo "lsblk is required for safe filesystem formatting" >&2; exit 127; }}
command -v findmnt >/dev/null 2>&1 || {{ echo "findmnt is required for safe filesystem formatting" >&2; exit 127; }}
command -v swapon >/dev/null 2>&1 || {{ echo "swapon is required for safe filesystem formatting" >&2; exit 127; }}
DEV_REAL=$(readlink -f -- "$DEV") || exit 53
DEVICE_NODES=$(lsblk -nrpo NAME "$DEV_REAL") || {{ echo "Unable to enumerate target device tree; refusing filesystem formatting." >&2; exit 54; }}
[ -n "$DEVICE_NODES" ] || {{ echo "No block-device tree returned; refusing filesystem formatting." >&2; exit 55; }}
SWAP_NODES=$(swapon --noheadings --raw --show=NAME 2>/dev/null) || {{ echo "Unable to inspect active swap devices; refusing filesystem formatting." >&2; exit 56; }}
for NODE in $DEVICE_NODES; do
    if findmnt -rn -S "$NODE" >/dev/null 2>&1; then
        echo "Refusing to format: $NODE is mounted. Unmount it explicitly first." >&2
        exit 51
    fi
    for SWAP_NODE in $SWAP_NODES; do
        if [ "$(readlink -f -- "$SWAP_NODE" 2>/dev/null)" = "$(readlink -f -- "$NODE" 2>/dev/null)" ]; then
            echo "Refusing to format: $NODE is active swap. Disable it explicitly first." >&2
            exit 52
        fi
    done
done
"#,
        dev_arg
    );
    let format_cmd = match clean_fs.as_str() {
        "ext4" => {
            if !lbl.is_empty() {
                format!("mkfs.ext4 -F -L {} {}", label_arg, dev_arg)
            } else {
                format!("mkfs.ext4 -F {}", dev_arg)
            }
        }
        "ext3" => {
            if !lbl.is_empty() {
                format!("mkfs.ext3 -F -L {} {}", label_arg, dev_arg)
            } else {
                format!("mkfs.ext3 -F {}", dev_arg)
            }
        }
        "xfs" => {
            if !lbl.is_empty() {
                format!("mkfs.xfs -f -L {} {}", label_arg, dev_arg)
            } else {
                format!("mkfs.xfs -f {}", dev_arg)
            }
        }
        "btrfs" => {
            if !lbl.is_empty() {
                format!("mkfs.btrfs -f -L {} {}", label_arg, dev_arg)
            } else {
                format!("mkfs.btrfs -f {}", dev_arg)
            }
        }
        "vfat" | "fat32" => {
            if !lbl.is_empty() {
                format!("mkfs.vfat -F 32 -n {} {}", label_arg, dev_arg)
            } else {
                format!("mkfs.vfat -F 32 {}", dev_arg)
            }
        }
        "ntfs" => {
            let q_flag = if quick { "-Q" } else { "-f" };
            if !lbl.is_empty() {
                format!("mkfs.ntfs {} -L {} {}", q_flag, label_arg, dev_arg)
            } else {
                format!("mkfs.ntfs {} {}", q_flag, dev_arg)
            }
        }
        "swap" => {
            if !lbl.is_empty() {
                format!("mkswap -L {} {}", label_arg, dev_arg)
            } else {
                format!("mkswap {}", dev_arg)
            }
        }
        other => return Err(format!("Unsupported filesystem type '{}'. Supported: ext4, ext3, xfs, btrfs, vfat, ntfs, swap", other)),
    };

    let full_cmd = format!("{}\n{} 2>&1", preflight, format_cmd);
    let (stdout, code) = run_sudo(&state, &conn_id, &full_cmd).await;
    if code != 0 {
        return Err(format!("Format to {} failed (exit code {}): {}", clean_fs, code, stdout.trim()));
    }

    Ok(format!("Successfully formatted '{}' as {}", dev_path, clean_fs.to_uppercase()))
}

#[tauri::command]
pub async fn disk_set_label(
    state: tauri::State<'_, AppState>,
    conn_id: String,
    device: String,
    fstype: String,
    label: String,
) -> Result<String, String> {
    let clean_dev = device.trim();
    let clean_fs = fstype.trim().to_lowercase();
    let clean_lbl = label.trim();
    if !valid_device_path(clean_dev) || clean_lbl.len() > 64
        || !clean_lbl.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, ' ' | '_' | '-' | '.'))
    {
        return Err("Invalid device path or filesystem label.".into());
    }
    let dev_arg = shell_quote(clean_dev);
    let label_arg = shell_quote(clean_lbl);

    let cmd = if matches!(clean_fs.as_str(), "ext2" | "ext3" | "ext4") {
        format!("e2label {} {}", dev_arg, label_arg)
    } else if clean_fs == "xfs" {
        format!("xfs_admin -L {} {}", label_arg, dev_arg)
    } else if clean_fs == "vfat" || clean_fs == "fat32" {
        format!("fatlabel {} {}", dev_arg, label_arg)
    } else if clean_fs == "btrfs" {
        format!("btrfs filesystem label {} {}", dev_arg, label_arg)
    } else if clean_fs == "ntfs" {
        format!("ntfslabel {} {}", dev_arg, label_arg)
    } else {
        return Err(format!("Setting label for '{}' filesystem is not supported.", clean_fs));
    };

    let (stdout, code) = run_sudo(&state, &conn_id, &cmd).await;
    if code != 0 {
        return Err(format!("Failed to set label: {}", stdout.trim()));
    }

    Ok(format!("Successfully updated label for '{}' to '{}'", clean_dev, clean_lbl))
}

#[tauri::command]
pub async fn disk_check_filesystem(
    state: tauri::State<'_, AppState>,
    conn_id: String,
    device: String,
    _fstype: Option<String>,
    repair: bool,
) -> Result<String, String> {
    let clean_dev = device.trim();
    if !valid_device_path(clean_dev) {
        return Err("Invalid block device path.".into());
    }
    let flag = if repair { "-y" } else { "-n" };
    let cmd = format!("fsck {} {} 2>&1", flag, shell_quote(clean_dev));
    let (stdout, code) = run_sudo(&state, &conn_id, &cmd).await;
    if code == -1 || code >= 4 {
        return Err(format!("Filesystem check failed (exit code {}): {}", code, stdout.trim()));
    }
    Ok(stdout)
}

// -------------------------------------------------------------
// Swap Space Management (Increase, Decrease, Enable, Disable)
// -------------------------------------------------------------

#[tauri::command]
pub async fn disk_get_swap_info(
    state: tauri::State<'_, AppState>,
    conn_id: String,
) -> Result<SwapInfo, String> {
    let script = r#"
        TOTAL_KB=$(grep -i '^SwapTotal:' /proc/meminfo 2>/dev/null | awk '{print $2}')
        FREE_KB=$(grep -i '^SwapFree:' /proc/meminfo 2>/dev/null | awk '{print $2}')
        if [ -z "$TOTAL_KB" ]; then TOTAL_KB=0; fi
        if [ -z "$FREE_KB" ]; then FREE_KB=0; fi
        USED_KB=$((TOTAL_KB - FREE_KB))
        
        TOTAL_B=$((TOTAL_KB * 1024))
        FREE_B=$((FREE_KB * 1024))
        USED_B=$((USED_KB * 1024))
        
        ACTIVE_FILE=$(swapon --show=NAME --noheadings 2>/dev/null | head -n 1 || true)
        if [ -z "$ACTIVE_FILE" ]; then
            ACTIVE_FILE=$(awk 'NR>1 {print $1}' /proc/swaps 2>/dev/null | head -n 1 || true)
        fi
        
        printf "%s|%s|%s|%s\n" "$TOTAL_B" "$USED_B" "$FREE_B" "$ACTIVE_FILE"
    "#;
    let (stdout, code) = run_sudo(&state, &conn_id, script).await;
    if code != 0 {
        return Err(format!("Failed to retrieve swap information: {}", stdout.trim()));
    }
    let parts: Vec<&str> = stdout.trim().split('|').collect();
    let total_bytes: u64 = parts.get(0).and_then(|s| s.parse().ok()).unwrap_or(0);
    let used_bytes: u64 = parts.get(1).and_then(|s| s.parse().ok()).unwrap_or(0);
    let free_bytes: u64 = parts.get(2).and_then(|s| s.parse().ok()).unwrap_or(0);
    let active_file = parts.get(3).filter(|s| !s.is_empty()).map(|s| s.to_string());

    Ok(SwapInfo {
        total_bytes,
        used_bytes,
        free_bytes,
        total_formatted: format_bytes(total_bytes),
        used_formatted: format_bytes(used_bytes),
        free_formatted: format_bytes(free_bytes),
        active_file,
        is_enabled: total_bytes > 0,
    })
}

#[tauri::command]
pub async fn disk_manage_swap(
    state: tauri::State<'_, AppState>,
    conn_id: String,
    action: String,          // "set_size", "enable", "disable"
    size_mb: Option<u64>,    // e.g. 2048, 4096, 8192, or 0 to remove
) -> Result<String, String> {
    let act = action.trim().to_lowercase();
    let target_mb = size_mb.unwrap_or(2048);
    if act == "set_size" && target_mb > 262144 {
        return Err("Swap size cannot exceed 262144 MB (256 GiB).".into());
    }

    let script = match act.as_str() {
        "disable" => r#"
            swapoff -a 2>/dev/null || true
            echo "Swap successfully disabled."
        "#.to_string(),
        "enable" => r#"
            if [ -f /swapfile ]; then
                swapon /swapfile 2>/dev/null || swapon -a
            else
                swapon -a
            fi
            echo "Swap successfully enabled."
        "#.to_string(),
        "set_size" => format!(r#"
set -e
TARGET_MB={target_mb}

# Turn off active swap
swapoff -a 2>/dev/null || true

if [ "$TARGET_MB" -eq 0 ]; then
    rm -f /swapfile
    sed -i '\|^/swapfile[[:space:]]|d' /etc/fstab 2>/dev/null || true
    echo "Swapfile successfully removed."
    exit 0
fi

# Allocate swapfile
if ! fallocate -l "${{TARGET_MB}}M" /swapfile 2>/dev/null; then
    dd if=/dev/zero of=/swapfile bs=1M count="$TARGET_MB" status=none
fi

chmod 600 /swapfile
mkswap /swapfile
swapon /swapfile

if ! grep -qs '/swapfile' /etc/fstab; then
    printf '\n/swapfile none swap sw 0 0\n' >> /etc/fstab
fi

echo "Successfully configured swap space to ${{TARGET_MB}} MB (/swapfile active)."
"#, target_mb = target_mb),
        _ => return Err(format!("Unknown swap action '{}'. Supported: 'set_size', 'enable', 'disable'", act)),
    };

    let (stdout, code) = run_sudo(&state, &conn_id, &script).await;
    if code != 0 {
        return Err(format!("Swap management failed: {}", stdout.trim()));
    }

    Ok(stdout.trim().to_string())
}

// -------------------------------------------------------------
// Tmp Space Management (Increase, Decrease, Remount & Persist)
// -------------------------------------------------------------

#[tauri::command]
pub async fn disk_get_tmp_info(
    state: tauri::State<'_, AppState>,
    conn_id: String,
) -> Result<TmpInfo, String> {
    let script = r#"
        MNT_LINE=$(findmnt -n -o TARGET,FSTYPE,SIZE,USED,AVAIL,USE% /tmp 2>/dev/null || true)
        DF_LINE=$(df -B1 -P /tmp 2>/dev/null | tail -n 1 || true)
        
        if [ -n "$DF_LINE" ]; then
            FS=$(echo "$DF_LINE" | awk '{print $1}')
            TOT=$(echo "$DF_LINE" | awk '{print $2}')
            USD=$(echo "$DF_LINE" | awk '{print $3}')
            AVL=$(echo "$DF_LINE" | awk '{print $4}')
            PCT=$(echo "$DF_LINE" | awk '{print $5}' | tr -d '%')
            
            IS_TMPFS="false"
            if echo "$MNT_LINE" | grep -qi "tmpfs" || [ "$FS" = "tmpfs" ]; then
                IS_TMPFS="true"
                FS="tmpfs"
            fi
            printf "%s|%s|%s|%s|%s|%s\n" "$FS" "$TOT" "$USD" "$AVL" "$PCT" "$IS_TMPFS"
        else
            echo "unknown|0|0|0|0|false"
        fi
    "#;
    let (stdout, code) = run_sudo(&state, &conn_id, script).await;
    if code != 0 {
        return Err(format!("Failed to retrieve /tmp information: {}", stdout.trim()));
    }
    let parts: Vec<&str> = stdout.trim().split('|').collect();
    let fs = parts.get(0).unwrap_or(&"unknown").to_string();
    let total_bytes: u64 = parts.get(1).and_then(|s| s.parse().ok()).unwrap_or(0);
    let used_bytes: u64 = parts.get(2).and_then(|s| s.parse().ok()).unwrap_or(0);
    let avail_bytes: u64 = parts.get(3).and_then(|s| s.parse().ok()).unwrap_or(0);
    let percent: f32 = parts.get(4).and_then(|s| s.parse().ok()).unwrap_or(0.0);
    let is_tmpfs = parts.get(5).map(|s| *s == "true").unwrap_or(false);

    Ok(TmpInfo {
        mount_point: "/tmp".to_string(),
        filesystem: fs,
        is_tmpfs,
        total_bytes,
        used_bytes,
        avail_bytes,
        size_formatted: format_bytes(total_bytes),
        used_formatted: format_bytes(used_bytes),
        avail_formatted: format_bytes(avail_bytes),
        percent,
    })
}

#[tauri::command]
pub async fn disk_manage_tmp(
    state: tauri::State<'_, AppState>,
    conn_id: String,
    size: String,        // e.g. "2G", "4G", "1G", "500M"
    persist: bool,
) -> Result<String, String> {
    let clean_size = size.trim().to_uppercase();
    let is_valid_size = !clean_size.is_empty()
        && clean_size.len() <= 16
        && clean_size.chars().enumerate().all(|(i, c)| {
            c.is_ascii_digit() || (i == clean_size.len() - 1 && matches!(c, 'K' | 'M' | 'G' | 'T' | '%'))
        })
        && clean_size.chars().next().map_or(false, |c| c.is_ascii_digit());
    if !is_valid_size {
        return Err("Invalid /tmp size: expected integer with optional K/M/G/T/% suffix (e.g. '2G', '512M').".to_string());
    }

    let script = format!(r#"
set -e
SIZE={size}

# Check if /tmp is already mounted as tmpfs
if findmnt -n -o FSTYPE /tmp 2>/dev/null | grep -qi "tmpfs"; then
    mount -o remount,size="$SIZE" /tmp
else
    mount -t tmpfs -o size="$SIZE",mode=1777 tmpfs /tmp
fi

# Persist in /etc/fstab if requested
if [ "{persist}" = "true" ]; then
    if grep -qEs '^[[:space:]]*[^#].*[[:space:]]/tmp[[:space:]]' /etc/fstab; then
        sed -i -E "s|^([[:space:]]*[^#].*[[:space:]]/tmp[[:space:]].*)|tmpfs /tmp tmpfs defaults,noatime,mode=1777,size=$SIZE 0 0|" /etc/fstab
    else
        printf '\ntmpfs /tmp tmpfs defaults,noatime,mode=1777,size=%s 0 0\n' "$SIZE" >> /etc/fstab
    fi
fi

systemctl daemon-reload 2>/dev/null || true
echo "Successfully updated /tmp space to $SIZE (tmpfs active)."
"#, size = shell_quote(&clean_size), persist = persist);

    let (stdout, code) = run_sudo(&state, &conn_id, &script).await;
    if code != 0 {
        return Err(format!("Failed to adjust /tmp space: {}", stdout.trim()));
    }

    Ok(stdout.trim().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn disk_validation_rejects_traversal_and_host_paths() {
        assert!(valid_device_path("/dev/sda1"));
        assert!(valid_device_path("nvme0n1p1"));
        assert!(!valid_device_path("/etc/passwd"));
        assert!(!valid_device_path("/dev/../etc/shadow"));
        assert!(!valid_device_path("/dev/sda1;rm -rf /"));
        assert!(!valid_device_path(" /dev/sda1 "));

        assert!(valid_absolute_path("/mnt/data"));
        assert!(!valid_absolute_path("relative/path"));
        assert!(!valid_absolute_path("/mnt/bad\nline"));
        assert_eq!(fstab_escape("/mnt/my data#1"), "/mnt/my\\040data\\0431");
    }

    #[test]
    fn disk_unmount_script_has_valid_sh_syntax() {
        let script = build_disk_unmount_script("/mnt/nvme1n1p1", true, true, true);
        assert!(
            !script.lines().any(|line| {
                let trimmed = line.trim_start();
                trimmed.starts_with(';') && !trimmed.starts_with(";;")
            }),
            "Generated unmount script must never start a line with ';':\n{}",
            script
        );
        assert!(script.contains("esac\numount -f -l -- '/mnt/nvme1n1p1'"));
        assert!(script.contains("if [ -f /etc/fstab ]; then"));
        assert!(script.contains("TARGET_FSTAB='/mnt/nvme1n1p1' awk"));

        let simple = build_disk_unmount_script("/mnt/data", false, false, false);
        assert!(simple.contains("esac\numount -- '/mnt/data'"));
        assert!(!simple.contains("/etc/fstab"));
    }
}
