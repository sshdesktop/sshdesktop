export interface SettingsValidationResult {
  valid: boolean;
  error?: string;
  cleanData?: any;
}

export interface DefaultDesktopSettings {
  theme: 'dark' | 'light' | 'auto';
  accentColor: string;
  wallpaper: string;
  dockPosition: 'bottom' | 'left' | 'right' | 'top';
  terminalFontSize: number;
  desktopIconSize: 'small' | 'medium' | 'large';
  showHiddenFiles: boolean;
  pollingInterval: number;
  autoHideDock: boolean;
  autoFullScreen: boolean;
  favorites: string[];
}

/**
 * Returns standard factory default settings for SSH Desktop.
 */
export function getDefaultSettings(): DefaultDesktopSettings {
  return {
    theme: 'dark',
    accentColor: '#89B4FA',
    wallpaper: 'sonoma',
    dockPosition: 'bottom',
    terminalFontSize: 14,
    desktopIconSize: 'medium',
    showHiddenFiles: false,
    pollingInterval: 15,
    autoHideDock: false,
    autoFullScreen: false,
    favorites: ['/', '/home', '/etc', '/var/log', '/tmp'],
  };
}

/**
 * Validates timezone input string before invoking `timedatectl set-timezone`.
 * Strictly prevents shell metacharacter injection.
 */
export function validateTimezone(tz: string): SettingsValidationResult {
  const clean = (tz || '').trim();
  if (!clean) {
    return { valid: false, error: 'Timezone cannot be empty.' };
  }

  // Reject newlines, quotes, shell metacharacters
  if (/[\r\n\0;&|`$"'<>\\(){}\[\]*?~!\s]/.test(clean)) {
    return { valid: false, error: 'Timezone contains illegal characters.' };
  }

  // Standard IANA timezone pattern (e.g. UTC, America/New_York, Etc/GMT+5)
  const tzRegex = /^(?:[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+)*|UTC)$/;
  if (!tzRegex.test(clean)) {
    return { valid: false, error: `Invalid timezone identifier: '${clean}'. Expected format: Region/City or UTC.` };
  }

  return { valid: true, cleanData: clean };
}

/**
 * Validates date and time format before invoking `timedatectl set-time`.
 * Strictly prevents shell breakout.
 */
export function validateDateTime(dateStr: string, timeStr: string): SettingsValidationResult {
  const d = (dateStr || '').trim();
  const t = (timeStr || '').trim();

  if (!d || !t) {
    return { valid: false, error: 'Both date and time must be provided.' };
  }

  // Reject shell metacharacters
  if (/[\r\n\0;&|`$"'<>\\(){}\[\]*?~!\s]/.test(d) || /[\r\n\0;&|`$"'<>\\(){}\[\]*?~!\s]/.test(t)) {
    return { valid: false, error: 'Date or time contains illegal characters.' };
  }

  // Date format: YYYY-MM-DD
  const dateMatch = d.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!dateMatch) {
    return { valid: false, error: 'Invalid date format. Expected: YYYY-MM-DD.' };
  }

  const year = parseInt(dateMatch[1], 10);
  const month = parseInt(dateMatch[2], 10);
  const day = parseInt(dateMatch[3], 10);

  if (year < 1970 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return { valid: false, error: 'Date values are out of realistic range.' };
  }

  // Time format: HH:MM or HH:MM:SS
  const timeMatch = t.match(/^(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!timeMatch) {
    return { valid: false, error: 'Invalid time format. Expected: HH:MM or HH:MM:SS.' };
  }

  const hour = parseInt(timeMatch[1], 10);
  const minute = parseInt(timeMatch[2], 10);
  const second = timeMatch[3] ? parseInt(timeMatch[3], 10) : 0;

  if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) {
    return { valid: false, error: 'Time values are out of range (00:00:00 to 23:59:59).' };
  }

  const formatted = `${d} ${timeMatch[3] ? t : `${t}:00`}`;
  return { valid: true, cleanData: formatted };
}

/**
 * Validates local wallpaper file upload size and MIME type to protect localStorage from QuotaExceededError.
 */
export function validateWallpaperUpload(file: { size: number; type: string; name?: string }): SettingsValidationResult {
  const MAX_SIZE_BYTES = 2.5 * 1024 * 1024; // 2.5 MB maximum to fit safely within browser storage

  if (!file) {
    return { valid: false, error: 'No file provided.' };
  }

  if (file.size > MAX_SIZE_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    return { valid: false, error: `Wallpaper image exceeds maximum size limit (${sizeMb} MB > 2.5 MB).` };
  }

  const validMimes = new Set([
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/svg+xml',
    'image/avif',
  ]);

  if (file.type && !validMimes.has(file.type.toLowerCase())) {
    return { valid: false, error: `Unsupported image format '${file.type}'. Allowed: JPEG, PNG, WebP, AVIF, SVG.` };
  }

  return { valid: true };
}

/**
 * Validates custom remote wallpaper URL. Disallows javascript: or file: schemes.
 */
export function validateWallpaperUrl(url: string): SettingsValidationResult {
  const clean = (url || '').trim();
  if (!clean) {
    return { valid: false, error: 'Wallpaper URL cannot be empty.' };
  }

  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { valid: false, error: `Invalid protocol '${parsed.protocol}'. Only http: and https: are allowed.` };
    }
    return { valid: true, cleanData: clean };
  } catch {
    return { valid: false, error: 'Invalid URL format.' };
  }
}

/**
 * Validates configuration backup payloads before importing into workspace storage.
 * Strips dangerous prototype keys and validates required schema structures.
 */
export function validateSettingsBackupPayload(data: unknown): SettingsValidationResult {
  if (!data || typeof data !== 'object') {
    return { valid: false, error: 'Backup payload must be a valid JSON object.' };
  }

  const obj = data as Record<string, any>;

  // Check if encrypted bundle
  if (obj.schema === 'sshdesktop-encrypted-v1') {
    if (!Array.isArray(obj.salt) || !Array.isArray(obj.iv) || !Array.isArray(obj.ciphertext)) {
      return { valid: false, error: 'Malformed encrypted backup: missing salt, iv, or ciphertext arrays.' };
    }
    return { valid: true, cleanData: obj };
  }

  // Plain configuration bundle
  const clean: Record<string, any> = {};

  // Check version / schema
  if (obj.version && typeof obj.version === 'string') {
    clean.version = obj.version;
  }

  // Check settings
  if (obj.settings && typeof obj.settings === 'object') {
    const s = obj.settings;
    clean.settings = {
      theme: typeof s.theme === 'string' ? s.theme : 'dark',
      accentColor: typeof s.accentColor === 'string' ? s.accentColor : '#89B4FA',
      wallpaper: typeof s.wallpaper === 'string' ? s.wallpaper : 'sonoma',
      dockPosition: ['bottom', 'left', 'right', 'top'].includes(s.dockPosition) ? s.dockPosition : 'bottom',
      terminalFontSize: typeof s.terminalFontSize === 'number' && s.terminalFontSize >= 8 && s.terminalFontSize <= 32 ? s.terminalFontSize : 14,
      desktopIconSize: ['small', 'medium', 'large'].includes(s.desktopIconSize) ? s.desktopIconSize : 'medium',
      showHiddenFiles: Boolean(s.showHiddenFiles),
      pollingInterval: typeof s.pollingInterval === 'number' && s.pollingInterval > 0 ? s.pollingInterval : 15,
      autoHideDock: Boolean(s.autoHideDock),
      autoFullScreen: Boolean(s.autoFullScreen),
    };
  }

  // Check connections array
  if (obj.connections) {
    if (!Array.isArray(obj.connections)) {
      return { valid: false, error: 'Invalid backup format: connections must be an array.' };
    }
    clean.connections = obj.connections.map((c: any) => ({
      id: String(c.id || Math.random().toString(36).slice(2)),
      name: String(c.name || 'Connection'),
      host: String(c.host || 'localhost'),
      port: typeof c.port === 'number' ? c.port : 22,
      username: String(c.username || 'root'),
      auth_type: c.auth_type === 'key' ? 'key' : 'password',
    }));
  }

  // Check security policy if present
  if (obj.securityPolicy && typeof obj.securityPolicy === 'object') {
    clean.securityPolicy = {
      role: ['admin', 'operator', 'read_only'].includes(obj.securityPolicy.role) ? obj.securityPolicy.role : 'admin',
      blockMetadataEgress: Boolean(obj.securityPolicy.blockMetadataEgress),
    };
  }

  return { valid: true, cleanData: clean };
}

/**
 * Compares local vs remote server settings timestamps to detect concurrent modification conflicts.
 */
export function compareSettingsTimestamps(
  localIso?: string,
  serverIso?: string
): 'local_newer' | 'server_newer' | 'in_sync' {
  if (!localIso && !serverIso) return 'in_sync';
  if (!localIso && serverIso) return 'server_newer';
  if (localIso && !serverIso) return 'local_newer';

  const localTime = new Date(localIso!).getTime();
  const serverTime = new Date(serverIso!).getTime();

  if (isNaN(localTime) || isNaN(serverTime)) return 'in_sync';

  const diffMs = localTime - serverTime;
  if (Math.abs(diffMs) < 2000) {
    return 'in_sync';
  }
  return diffMs > 0 ? 'local_newer' : 'server_newer';
}

/**
 * Exports settings inventory summary to Markdown for compliance and record-keeping.
 */
export function exportSettingsSummaryToMarkdown(
  settings: Record<string, any>,
  serverStatus?: { exists: boolean; path?: string; modified?: string; size?: number }
): string {
  const now = new Date().toISOString();
  return [
    '# SSH Desktop Workspace Configuration & Governance Audit',
    '',
    `- **Generated**: ${now}`,
    `- **Theme**: ${settings.theme || 'dark'} (Accent: \`${settings.accentColor || '#89B4FA'}\`)`,
    `- **Wallpaper**: \`${typeof settings.wallpaper === 'string' && settings.wallpaper.startsWith('data:') ? 'Custom Base64 Image' : settings.wallpaper || 'sonoma'}\``,
    `- **Dock Layout**: ${settings.dockPosition || 'bottom'} (AutoHide: ${Boolean(settings.autoHideDock)})`,
    `- **Terminal Font Size**: ${settings.terminalFontSize || 14}px`,
    `- **Show Hidden Files**: ${Boolean(settings.showHiddenFiles)}`,
    `- **Polling Interval**: ${settings.pollingInterval || 15} seconds`,
    '',
    '## Remote Server Synchronization Status',
    '',
    `- **Server Settings File**: \`${serverStatus?.path || '~/.sshdesktop/settings.json'}\``,
    `- **File Exists**: ${serverStatus?.exists ? 'Yes' : 'No'}`,
    serverStatus?.modified ? `- **Last Modified on Server**: ${serverStatus.modified}` : '',
    serverStatus?.size ? `- **Size**: ${serverStatus.size} bytes` : '',
    '',
    '---',
    '_Generated automatically by SSH Desktop Settings Application_',
  ].filter(Boolean).join('\n');
}
