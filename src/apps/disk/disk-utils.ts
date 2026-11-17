/**
 * Disk Utility & Storage Manager - Enterprise Utility Suite
 * 
 * Provides robust device/mount validation, SATA & NVMe S.M.A.R.T. telemetry parsing,
 * inode exhaustion tracking, non-destructive First Aid diagnostic script generation,
 * disk benchmark commands, filesystem TRIM operations, and disaster recovery exports.
 */

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

export interface SmartTelemetry {
  status: 'PASSED' | 'FAILED' | 'UNKNOWN';
  temperature: string;
  powerOnHours: string;
  reallocatedSectors: number;
  healthPct: number;
  deviceType: 'SATA' | 'NVMe' | 'Generic';
  wearLevelPct?: number;
  availableSparePct?: number;
  criticalWarning?: string;
  rawText: string;
}

export interface InodeInfo {
  mountPoint: string;
  filesystem: string;
  inodesTotal: number;
  inodesUsed: number;
  inodesFree: number;
  inodesPercent: number;
  isExhausted: boolean;
  warning?: string;
}

export interface DiskExportItem {
  name: string;
  path: string;
  size: string;
  sizeBytes?: number;
  typeName: string;
  fstype?: string | null;
  mountpoint?: string | null;
  uuid?: string | null;
  isSystem?: boolean;
}

/**
 * Validates a block device path (e.g. /dev/sda, /dev/nvme0n1p1, /dev/mapper/vg-root).
 * Rejects illegal shell metacharacters and traversal.
 */
export function validateDevicePath(device: string): ValidationResult {
  const s = (device || '').trim();
  if (!s) {
    return { valid: false, error: 'Device path cannot be empty.' };
  }

  if (s.length > 128) {
    return { valid: false, error: 'Device path exceeds maximum length (128 chars).' };
  }

  // Reject dangerous shell metacharacters
  if (/[\r\n\0;&|`$"'<>\\(){}\[\]*?~!]/.test(s)) {
    return { valid: false, error: 'Device path contains illegal shell metacharacters.' };
  }

  // Must match standard Linux device path format
  if (!/^\/dev\/[A-Za-z0-9._\/-]+$/.test(s) && !/^(?:UUID|LABEL)=[A-Za-z0-9._-]+$/.test(s)) {
    return { valid: false, error: `Invalid block device path format: '${s}'.` };
  }

  return { valid: true };
}

/**
 * Validates a target mount point directory.
 * Prevents dangerous or invalid mount paths.
 */
export function validateMountPoint(mountPoint: string): ValidationResult {
  const mp = (mountPoint || '').trim();
  if (!mp) {
    return { valid: false, error: 'Mount point directory cannot be empty.' };
  }

  if (!mp.startsWith('/')) {
    return { valid: false, error: 'Mount point must be an absolute path starting with /.' };
  }

  if (/[\r\n\0;&|`$"'<>\\(){}\[\]*?~!]/.test(mp)) {
    return { valid: false, error: 'Mount point contains illegal characters.' };
  }

  // Cannot mount over critical dev/proc/sys virtual roots directly
  if (['/proc', '/sys', '/dev'].includes(mp)) {
    return { valid: false, error: `Mounting over virtual kernel filesystem '${mp}' is prohibited.` };
  }

  return { valid: true };
}

/**
 * Checks whether an unmount target is a critical root system filesystem.
 */
export function isProtectedSystemMount(target: string): boolean {
  const clean = (target || '').trim();
  return ['/', '/boot', '/boot/efi', '/proc', '/sys', '/dev', '/etc'].includes(clean);
}

/**
 * Robust S.M.A.R.T. output parser supporting both legacy SATA/SAS drives
 * and modern NVMe SSD telemetry (smartctl -a /dev/nvme0n1).
 */
export function parseSmartOutput(rawOutput: string): SmartTelemetry {
  const out = rawOutput || '';
  const isNvme = out.includes('NVMe Version') || out.includes('SMART/Health Information') || out.includes('Critical Warning:');
  const isSata = out.includes('ATA') || out.includes('SATA') || out.includes('ATTRIBUTE_NAME') || out.includes('Reallocated_Sector_Ct');
  const deviceType = isNvme ? 'NVMe' : isSata ? 'SATA' : 'Generic';

  let status: 'PASSED' | 'FAILED' | 'UNKNOWN' = 'UNKNOWN';
  if (/SMART overall-health self-assessment test result:\s*PASSED/i.test(out) ||
      /SMART Health Status:\s*OK/i.test(out) ||
      /test result:\s*PASSED/i.test(out)) {
    status = 'PASSED';
  } else if (/SMART overall-health self-assessment test result:\s*FAILED/i.test(out) ||
             /SMART Health Status:\s*FAILED/i.test(out) ||
             /Critical Warning:\s*0x[1-9a-f]/i.test(out)) {
    status = 'FAILED';
  } else if (out.includes('PASSED') || out.includes('OK')) {
    status = 'PASSED';
  }

  let temperature = '—';
  let powerOnHours = '—';
  let reallocatedSectors = 0;
  let wearLevelPct: number | undefined;
  let availableSparePct: number | undefined;
  let criticalWarning: string | undefined;

  if (isNvme) {
    // NVMe Temperature: e.g. "Temperature: 38 Celsius" or "Temperature: 38 C"
    const nvmeTempMatch = out.match(/Temperature:\s*(\d+)\s*Celsius/i) || out.match(/Temperature:\s*(\d+)/i);
    if (nvmeTempMatch) temperature = `${nvmeTempMatch[1]}°C`;

    // NVMe Power On Hours: e.g. "Power On Hours: 1,420" or "Power On Hours: 420"
    const nvmePowerMatch = out.match(/Power On Hours:\s*([0-9,]+)/i);
    if (nvmePowerMatch) powerOnHours = `${nvmePowerMatch[1].replace(/,/g, '')} hrs`;

    // NVMe Percentage Used (Wear Level)
    const nvmeWearMatch = out.match(/Percentage Used:\s*(\d+)%/i);
    if (nvmeWearMatch) {
      wearLevelPct = parseInt(nvmeWearMatch[1], 10);
    }

    // NVMe Available Spare
    const spareMatch = out.match(/Available Spare:\s*(\d+)%/i);
    if (spareMatch) {
      availableSparePct = parseInt(spareMatch[1], 10);
    }

    // NVMe Critical Warning
    const warnMatch = out.match(/Critical Warning:\s*(0x[0-9a-fA-F]+)/i);
    if (warnMatch && warnMatch[1] !== '0x00' && warnMatch[1] !== '0x0') {
      criticalWarning = `Critical hardware alert flag active (${warnMatch[1]}). Drive controller reported faults.`;
      status = 'FAILED';
    }
  } else {
    // SATA attribute lines: smartctl table format
    const lines = out.split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;

      // SATA Temperature_Celsius / Airflow_Temperature_Cel
      if (/Temperature_Celsius|Airflow_Temperature_Cel/i.test(trimmed)) {
        const m = trimmed.match(/\s+(\d+)(?:\s*\([^)]*\))?\s*$/);
        if (m) {
          temperature = `${m[1]}°C`;
        } else {
          const parts = trimmed.split(/\s+/);
          const raw = parts[parts.length - 1];
          const num = raw.match(/(\d+)/);
          if (num) temperature = `${num[1]}°C`;
        }
      }

      // SATA Power_On_Hours
      if (/Power_On_Hours/i.test(trimmed)) {
        const m = trimmed.match(/\s+(\d+)(?:\s*\([^)]*\))?\s*$/);
        if (m) {
          powerOnHours = `${m[1]} hrs`;
        } else {
          const parts = trimmed.split(/\s+/);
          const raw = parts[parts.length - 1];
          const num = raw.match(/(\d+)/);
          if (num) powerOnHours = `${num[1]} hrs`;
        }
      }

      // SATA Reallocated_Sector_Ct
      if (/Reallocated_Sector_Ct/i.test(trimmed)) {
        const m = trimmed.match(/\s+(\d+)(?:\s*\([^)]*\))?\s*$/);
        if (m) {
          reallocatedSectors = parseInt(m[1], 10);
        } else {
          const parts = trimmed.split(/\s+/);
          const raw = parts[parts.length - 1];
          const num = raw.match(/(\d+)/);
          if (num) reallocatedSectors = parseInt(num[1], 10);
        }
      }

      // SATA SSD Wear Indicator: Media_Wearout_Indicator or Wear_Leveling_Count
      if (/Media_Wearout_Indicator|Wear_Leveling_Count/i.test(trimmed)) {
        const parts = trimmed.split(/\s+/);
        if (parts.length >= 4 && /^\d+$/.test(parts[3])) {
          wearLevelPct = Math.max(0, 100 - parseInt(parts[3], 10));
        }
      }
    }
  }

  // Calculate realistic health score
  let healthPct = 100;
  if (status === 'FAILED') {
    healthPct = 25;
  } else if (reallocatedSectors > 50) {
    healthPct = Math.max(30, 100 - (reallocatedSectors * 2));
  } else if (reallocatedSectors > 0) {
    healthPct = Math.max(60, 100 - (reallocatedSectors * 5));
  } else if (wearLevelPct !== undefined && wearLevelPct > 80) {
    healthPct = Math.max(40, 100 - wearLevelPct);
  } else if (availableSparePct !== undefined && availableSparePct < 50) {
    healthPct = Math.max(50, availableSparePct);
  }

  return {
    status,
    temperature,
    powerOnHours,
    reallocatedSectors,
    healthPct,
    deviceType,
    wearLevelPct,
    availableSparePct,
    criticalWarning,
    rawText: out
  };
}

/**
 * Parses Linux `df -i -P` output to identify Inode exhaustion risks.
 */
export function parseInodeUsage(dfInodeOutput: string): InodeInfo[] {
  const lines = (dfInodeOutput || '').split('\n');
  const results: InodeInfo[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('Filesystem')) continue;

    const parts = line.split(/\s+/);
    if (parts.length >= 6) {
      const fs = parts[0];
      const iTotal = parseInt(parts[1], 10) || 0;
      const iUsed = parseInt(parts[2], 10) || 0;
      const iFree = parseInt(parts[3], 10) || 0;
      const iPercent = parseInt(parts[4].replace('%', ''), 10) || 0;
      const mount = parts[5];

      const isExhausted = iPercent >= 85;
      let warning: string | undefined;
      if (iPercent >= 95) {
        warning = `CRITICAL: Inode usage at ${iPercent}% on ${mount}. New file creation will fail immediately even if byte space is available.`;
      } else if (iPercent >= 85) {
        warning = `WARNING: Inode usage elevated at ${iPercent}% on ${mount}.`;
      }

      results.push({
        mountPoint: mount,
        filesystem: fs,
        inodesTotal: iTotal,
        inodesUsed: iUsed,
        inodesFree: iFree,
        inodesPercent: iPercent,
        isExhausted,
        warning
      });
    }
  }

  return results;
}

/**
 * Generates an automated, non-destructive First Aid diagnostic shell script.
 * Validates partition structures, filesystem headers, mount options, TRIM support,
 * and overall drive integrity with actual live telemetry output.
 */
export function buildFirstAidScript(devicePath: string, mountPoint?: string): string {
  const cleanDev = (devicePath || '').trim();
  const qDev = `'${cleanDev.replace(/'/g, "'\\''")}'`;
  const qMp = mountPoint ? `'${mountPoint.replace(/'/g, "'\\''")}'` : '""';

  return `
set -e
DEV=${qDev}
MP=${qMp}

echo "=== FIRST AID: INSPECTING BLOCK DEVICE $DEV ==="
[ -b "$DEV" ] || { echo "ERROR: $DEV is not an accessible block device" >&2; exit 1; }

echo "[Step 1/5] Verifying partition table and block geometry..."
if command -v parted >/dev/null 2>&1; then
  sudo parted -s "$DEV" print 2>/dev/null || parted -s "$DEV" print 2>/dev/null || true
elif command -v fdisk >/dev/null 2>&1; then
  sudo fdisk -l "$DEV" 2>/dev/null || fdisk -l "$DEV" 2>/dev/null || true
fi

echo "[Step 2/5] Inspecting mount status and active filesystem options..."
if [ -n "$MP" ] && [ "$MP" != '""' ]; then
  findmnt -n "$MP" 2>/dev/null || echo "Volume currently unmounted."
else
  findmnt -n -S "$DEV" 2>/dev/null || echo "Volume currently unmounted."
fi

echo "[Step 3/5] Validating filesystem superblock and inode health..."
FSTYPE=$(lsblk -no FSTYPE "$DEV" 2>/dev/null || true)
if [ "$FSTYPE" = "ext4" ] || [ "$FSTYPE" = "ext3" ] || [ "$FSTYPE" = "ext2" ]; then
  sudo tune2fs -l "$DEV" 2>/dev/null | grep -E "Filesystem state|Inode count|Free inodes|Block count|Free blocks" || true
elif [ "$FSTYPE" = "xfs" ]; then
  sudo xfs_info "$DEV" 2>/dev/null || true
fi

echo "[Step 4/5] Checking SSD TRIM / Discard capability..."
lsblk --discard "$DEV" 2>/dev/null || true

echo "[Step 5/5] Checking hardware S.M.A.R.T. overall assessment..."
if command -v smartctl >/dev/null 2>&1; then
  sudo smartctl -H "$DEV" 2>/dev/null || smartctl -H "$DEV" 2>/dev/null || echo "SMART not supported on virtual disk."
else
  echo "smartctl utility not installed on server."
fi

echo "=== FIRST AID COMPLETED SUCCESSFULLY ==="
`;
}

/**
 * Builds a safe non-destructive read-throughput benchmark command (MB/s).
 */
export function buildDiskBenchmarkCommand(devicePath: string): string {
  const cleanDev = (devicePath || '').trim();
  const qDev = `'${cleanDev.replace(/'/g, "'\\''")}'`;

  return `
set -e
DEV=${qDev}
[ -b "$DEV" ] || { echo "Invalid block device $DEV" >&2; exit 1; }
if command -v hdparm >/dev/null 2>&1; then
  sudo hdparm -tT "$DEV" 2>&1
else
  echo "Running direct I/O read throughput test (256 MB)..."
  sudo dd if="$DEV" of=/dev/null bs=1M count=256 iflag=direct 2>&1
fi
`;
}

/**
 * Builds an automated fstrim shell command to release deleted blocks.
 */
export function buildFstrimCommand(mountPoint: string = '/'): string {
  const mp = (mountPoint || '/').trim();
  const qMp = `'${mp.replace(/'/g, "'\\''")}'`;
  return `sudo fstrim -v -- ${qMp} 2>&1 || (command -v fstrim >/dev/null 2>&1 && fstrim -v -- ${qMp} 2>&1) || echo "fstrim not supported on this volume"`;
}

/**
 * Exports full disk and storage inventory to structured JSON.
 */
export function exportDiskInventoryToJson(
  host: string,
  devices: DiskExportItem[],
  mounts: any[],
  fstab: any[],
  inodes: InodeInfo[] = []
): string {
  const payload = {
    exportedAt: new Date().toISOString(),
    host,
    summary: {
      physicalDiskCount: devices.filter(d => d.typeName === 'disk').length,
      partitionCount: devices.filter(d => d.typeName === 'part').length,
      activeMountCount: mounts.length,
      fstabEntryCount: fstab.length,
    },
    blockDevices: devices,
    mountedVolumes: mounts,
    fstabEntries: fstab,
    inodeUsage: inodes,
  };

  return JSON.stringify(payload, null, 2);
}

/**
 * Exports partitions and block devices to CSV.
 */
export function exportPartitionsToCsv(devices: DiskExportItem[]): string {
  const headers = ['Name', 'Device Path', 'Size', 'Type', 'Filesystem', 'Mount Point', 'UUID', 'OS System'];
  const rows = devices.map(d => [
    d.name,
    d.path,
    d.size,
    d.typeName,
    d.fstype || '',
    d.mountpoint || '',
    d.uuid || '',
    d.isSystem ? 'YES' : 'NO'
  ]);

  return [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
}