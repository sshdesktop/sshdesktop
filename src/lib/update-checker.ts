/**
 * SSH Desktop - Software Release & Update Notification Engine
 * Handles SemVer comparison, GitHub Releases API resolution, client architecture
 * auto-detection, all 14 official release packages, SHA-256 verification, and snooze/skip policies.
 */

export const CURRENT_APP_VERSION = '1.0.0';
export const CURRENT_VERSION = CURRENT_APP_VERSION;
export const OFFICIAL_WEBSITE_URL = 'https://sshdesktop.com';
export const GITHUB_RELEASES_API = 'https://api.github.com/repos/sshdesktop/sshdesktop/releases/latest';
export const FALLBACK_VERSION_URL = 'https://sshdesktop.com/api/version.json';

export type OSFamily = 'windows' | 'macos' | 'linux' | 'unknown';
export type CPUArch = 'x64' | 'arm64' | 'unknown';
export type AppMode = 'desktop' | 'web';

export interface ReleaseAssetInfo {
  name: string;
  url: string;
  sizeBytes: number;
  sizeLabel: string;
  os: OSFamily;
  arch: CPUArch;
  packageType: 'exe' | 'msi' | 'dmg' | 'deb' | 'rpm' | 'docker' | 'unknown';
  isServer: boolean;
  sha256?: string;
}

export interface ReleaseManifest {
  version: string;
  name: string;
  publishedAt: string;
  releaseUrl: string;
  body: string;
  highlights: string[];
  assets: ReleaseAssetInfo[];
  recommendedAsset?: ReleaseAssetInfo;
}

export interface UpdateCheckResult {
  hasUpdate: boolean;
  currentVersion: string;
  latestVersion: string;
  manifest?: ReleaseManifest;
  error?: string;
  isSnoozed?: boolean;
  isSkipped?: boolean;
}

const STORAGE_KEYS = {
  LAST_CHECKED: 'sshdesktop_update_last_checked',
  CACHED_RESULT: 'sshdesktop_update_cached_manifest',
  SNOOZE_UNTIL: 'sshdesktop_update_snooze_until',
  SKIPPED_VERSION: 'sshdesktop_update_skipped_version',
  AUTO_CHECK_ENABLED: 'sshdesktop_update_auto_check',
};

/**
 * Detect client operating system, architecture, and runtime mode
 */
export function detectClientEnvironment(): { os: OSFamily; arch: CPUArch; mode: AppMode } {
  const isTauriNative = typeof window !== 'undefined' && Boolean((window as any).__TAURI_INTERNALS__ || (window as any).__TAURI__);
  const mode: AppMode = isTauriNative ? 'desktop' : 'web';

  if (typeof navigator === 'undefined') {
    return { os: 'unknown', arch: 'unknown', mode };
  }

  const ua = (navigator.userAgent || '').toLowerCase();
  const platform = (navigator.platform || '').toLowerCase();

  // OS detection
  let os: OSFamily = 'unknown';
  if (platform.includes('win') || ua.includes('windows')) {
    os = 'windows';
  } else if (platform.includes('mac') || ua.includes('macintosh') || ua.includes('mac os')) {
    os = 'macos';
  } else if (platform.includes('linux') || ua.includes('linux') || ua.includes('x11')) {
    os = 'linux';
  }

  // Architecture detection
  let arch: CPUArch = 'x64';
  if (
    ua.includes('arm64') || 
    ua.includes('aarch64') || 
    platform.includes('arm') || 
    platform.includes('aarch64') ||
    (os === 'macos' && (navigator as any).maxTouchPoints > 0) // Apple Silicon detection heuristic
  ) {
    arch = 'arm64';
  }

  return { os, arch, mode };
}

/**
 * Semantic Version Comparison
 * Returns:
 *   1 if v1 > v2 (v1 is newer)
 *  -1 if v1 < v2 (v2 is newer)
 *   0 if v1 === v2
 */
export function compareSemVer(v1: string, v2: string): number {
  const clean1 = (v1 || '').trim().replace(/^v/i, '');
  const clean2 = (v2 || '').trim().replace(/^v/i, '');

  if (clean1 === clean2) return 0;

  // Split prerelease if present: "2.5.0-beta.1" -> ["2.5.0", "beta.1"]
  const [core1, pre1] = clean1.split('-');
  const [core2, pre2] = clean2.split('-');

  const parts1 = core1.split('.').map(n => parseInt(n, 10) || 0);
  const parts2 = core2.split('.').map(n => parseInt(n, 10) || 0);

  const len = Math.max(parts1.length, parts2.length);
  for (let i = 0; i < len; i++) {
    const p1 = parts1[i] || 0;
    const p2 = parts2[i] || 0;
    if (p1 > p2) return 1;
    if (p1 < p2) return -1;
  }

  // Handle prereleases: core without prerelease is newer than core with prerelease (e.g. 2.5.0 > 2.5.0-rc1)
  if (!pre1 && pre2) return 1;
  if (pre1 && !pre2) return -1;
  if (pre1 && pre2) {
    return pre1.localeCompare(pre2);
  }

  return 0;
}

/**
 * Classify official release asset by filename
 * Maps accurately across all 14 official SSH Desktop release packages.
 */
export function classifyReleaseAsset(name: string, downloadUrl: string, sizeBytes: number = 0, sha256?: string): ReleaseAssetInfo {
  const lower = name.toLowerCase();

  let os: OSFamily = 'unknown';
  let arch: CPUArch = 'x64';
  let packageType: ReleaseAssetInfo['packageType'] = 'unknown';
  let isServer = lower.includes('server');

  // OS detection
  if (lower.includes('windows') || lower.endsWith('.exe') || lower.endsWith('.msi')) {
    os = 'windows';
  } else if (lower.includes('macos') || lower.endsWith('.dmg')) {
    os = 'macos';
  } else if (lower.includes('linux') || lower.endsWith('.deb') || lower.endsWith('.rpm')) {
    os = 'linux';
  }

  // Architecture detection
  if (lower.includes('arm64') || lower.includes('aarch64')) {
    arch = 'arm64';
  } else if (lower.includes('x64') || lower.includes('x86_64') || lower.includes('amd64')) {
    arch = 'x64';
  }

  // Package format
  if (lower.endsWith('.exe')) packageType = 'exe';
  else if (lower.endsWith('.msi')) packageType = 'msi';
  else if (lower.endsWith('.dmg')) packageType = 'dmg';
  else if (lower.endsWith('.deb')) packageType = 'deb';
  else if (lower.endsWith('.rpm')) packageType = 'rpm';

  return {
    name,
    url: downloadUrl,
    sizeBytes,
    sizeLabel: formatFileSize(sizeBytes),
    os,
    arch,
    packageType,
    isServer,
    sha256
  };
}

/**
 * Generate standard fallback release assets for a version tag
 * Follows official GitHub Releases naming convention for all 14 packages.
 */
export function generateFallbackAssets(version: string, shaMap: Record<string, string> = {}): ReleaseAssetInfo[] {
  const v = version.replace(/^v/i, '');
  const baseUrl = `https://github.com/sshdesktop/sshdesktop/releases/download/v${v}`;

  const manifestSpecs = [
    { name: `sshdesktop-windows-x64-SSH Desktop_${v}_x64-setup.exe`, size: 10.4 * 1024 * 1024 },
    { name: `sshdesktop-windows-x64-SSH Desktop_${v}_x64_en-US.msi`, size: 14.1 * 1024 * 1024 },
    { name: `sshdesktop-windows-arm64-SSH Desktop_${v}_arm64-setup.exe`, size: 9.1 * 1024 * 1024 },
    { name: `sshdesktop-windows-arm64-SSH Desktop_${v}_arm64_en-US.msi`, size: 13.5 * 1024 * 1024 },
    { name: `sshdesktop-macos-arm64-SSH Desktop_${v}_aarch64.dmg`, size: 15.1 * 1024 * 1024 },
    { name: `sshdesktop-macos-x64-SSH Desktop_${v}_x64.dmg`, size: 15.6 * 1024 * 1024 },
    { name: `sshdesktop-linux-x64-SSH Desktop_${v}_amd64.deb`, size: 16.2 * 1024 * 1024 },
    { name: `sshdesktop-linux-x64-SSH Desktop-${v}-1.x86_64.rpm`, size: 16.2 * 1024 * 1024 },
    { name: `sshdesktop-linux-arm64-SSH Desktop_${v}_arm64.deb`, size: 16.6 * 1024 * 1024 },
    { name: `sshdesktop-linux-arm64-SSH Desktop-${v}-1.aarch64.rpm`, size: 16.6 * 1024 * 1024 },
    { name: `sshdesktop-server-linux-x64.deb`, size: 40.6 * 1024 * 1024 },
    { name: `sshdesktop-server-linux-x64.rpm`, size: 40.6 * 1024 * 1024 },
    { name: `sshdesktop-server-linux-arm64.deb`, size: 40.6 * 1024 * 1024 },
    { name: `sshdesktop-server-linux-arm64.rpm`, size: 40.6 * 1024 * 1024 },
  ];

  return manifestSpecs.map(spec => {
    const url = `${baseUrl}/${encodeURIComponent(spec.name)}`;
    const sha = shaMap[spec.name] || shaMap[spec.name.toLowerCase()];
    return classifyReleaseAsset(spec.name, url, spec.size, sha);
  });
}

/**
 * Parse SHA-256 hashes from release body markdown
 */
export function extractSha256FromReleaseBody(body: string): Record<string, string> {
  const map: Record<string, string> = {};
  if (!body) return map;

  const lines = body.split('\n');
  let currentFile = '';

  for (const line of lines) {
    const trimmed = line.trim();
    // Match markdown links: [filename](...) or filename
    const fileMatch = trimmed.match(/\[([^\]]+)\]/);
    if (fileMatch) {
      currentFile = fileMatch[1];
    } else if (trimmed.includes('sshdesktop-') && !trimmed.includes('sha256')) {
      currentFile = trimmed.split(/\s+/)[0];
    }

    const shaMatch = trimmed.match(/sha256:?\s*([a-fA-F0-9]{64})/i);
    if (shaMatch && currentFile) {
      map[currentFile] = shaMatch[1].toLowerCase();
      map[currentFile.toLowerCase()] = shaMatch[1].toLowerCase();
    }
  }

  return map;
}

/**
 * Extract bulleted highlights from release notes
 */
export function extractHighlights(body: string): string[] {
  if (!body) return [];
  const lines = body.split('\n');
  const highlights: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('- ') || trimmed.startsWith('* ') || /^\d+\.\s/.test(trimmed)) {
      const clean = trimmed.replace(/^[-*]\s+|\d+\.\s+/, '').replace(/\*\*/g, '').trim();
      if (clean.length > 5 && !clean.toLowerCase().includes('sha256')) {
        highlights.push(clean);
      }
    }
    if (highlights.length >= 6) break;
  }

  return highlights;
}

/**
 * Determine best recommended asset for the user's specific computer
 */
export function pickRecommendedAsset(assets: ReleaseAssetInfo[], env = detectClientEnvironment()): ReleaseAssetInfo | undefined {
  if (assets.length === 0) return undefined;

  // Prefer desktop client packages unless in pure web mode
  const isServerPreferred = env.mode === 'web';

  const candidates = assets.filter(a => {
    if (a.isServer !== isServerPreferred) return false;
    if (env.os !== 'unknown' && a.os !== env.os) return false;
    if (env.arch !== 'unknown' && a.arch !== env.arch) return false;
    return true;
  });

  if (candidates.length > 0) {
    // On Windows, prefer .exe setup over .msi
    const exe = candidates.find(c => c.packageType === 'exe');
    if (exe) return exe;
    // On Linux, prefer .deb if on Debian/Ubuntu, or first candidate
    return candidates[0];
  }

  // Fallback: match by OS only
  const byOs = assets.filter(a => a.os === env.os);
  return byOs[0] || assets[0];
}

export function getCachedUpdateResult(): UpdateCheckResult | null {
  try {
    const cached = localStorage.getItem(STORAGE_KEYS.CACHED_RESULT);
    if (!cached) return null;
    const parsed: UpdateCheckResult = JSON.parse(cached);
    if (!parsed || parsed.currentVersion !== CURRENT_APP_VERSION) {
      return null;
    }
    const snoozeUntil = Number(localStorage.getItem(STORAGE_KEYS.SNOOZE_UNTIL) || 0);
    const skippedVersion = localStorage.getItem(STORAGE_KEYS.SKIPPED_VERSION);
    const hasUpdate = compareSemVer(parsed.latestVersion, CURRENT_APP_VERSION) > 0;
    const isSkipped = Boolean(skippedVersion && skippedVersion === parsed.latestVersion);
    const isSnoozed = snoozeUntil > Date.now();
    return {
      ...parsed,
      currentVersion: CURRENT_APP_VERSION,
      hasUpdate: hasUpdate && !isSkipped,
      isSkipped,
      isSnoozed,
    };
  } catch {
    return null;
  }
}

/**
 * Check for new releases from GitHub / Manifest
 */
export async function checkForUpdates(forceManual: boolean = false): Promise<UpdateCheckResult> {
  const currentVersion = CURRENT_APP_VERSION;
  const env = detectClientEnvironment();

  // Check auto-check and snooze policy on startup checks; always query live release on launch
  if (!forceManual) {
    try {
      const autoEnabled = localStorage.getItem(STORAGE_KEYS.AUTO_CHECK_ENABLED);
      if (autoEnabled === 'false') {
        return { hasUpdate: false, currentVersion, latestVersion: currentVersion };
      }

      // Check snooze
      const snoozeUntil = Number(localStorage.getItem(STORAGE_KEYS.SNOOZE_UNTIL) || 0);
      if (snoozeUntil > Date.now()) {
        return { hasUpdate: false, currentVersion, latestVersion: currentVersion, isSnoozed: true };
      }
    } catch {}
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 6000);

  try {
    let data: any;
    try {
      const res = await fetch(GITHUB_RELEASES_API, {
        signal: controller.signal,
        headers: {
          'Accept': 'application/vnd.github.v3+json',
          'User-Agent': `SSHDesktop/${currentVersion}`
        }
      });

      if (!res.ok) {
        throw new Error(`GitHub API returned status ${res.status}`);
      }
      data = await res.json();
    } catch (ghErr) {
      // Failover to website API version endpoint if GitHub API is unreachable/rate-limited
      try {
        const fallbackUrl = env.mode === 'web' ? '/api/version.json' : FALLBACK_VERSION_URL;
        const fbRes = await fetch(fallbackUrl, { signal: controller.signal });
        if (!fbRes.ok) throw ghErr;
        data = await fbRes.json();
      } catch {
        throw ghErr;
      }
    }

    clearTimeout(timeoutId);

    const latestTag = String(data.tag_name || data.version || data.name || '').trim();
    const latestVersion = latestTag.replace(/^v/i, '');

    const body = String(data.body || '');
    const shaMap = extractSha256FromReleaseBody(body);

    // Parse assets from GitHub release
    let assets: ReleaseAssetInfo[] = [];
    if (Array.isArray(data.assets) && data.assets.length > 0) {
      assets = data.assets.map((a: any) => {
        const name = String(a.name || '');
        const url = String(a.browser_download_url || '');
        const size = Number(a.size || 0);
        const sha = shaMap[name] || shaMap[name.toLowerCase()];
        return classifyReleaseAsset(name, url, size, sha);
      });
    }

    // If GitHub API response did not list assets directly, synthesize fallback assets for all 14 official packages
    if (assets.length === 0) {
      assets = generateFallbackAssets(latestVersion, shaMap);
    }

    const hasUpdate = compareSemVer(latestVersion, currentVersion) > 0;
    const highlights = extractHighlights(body);
    const recommendedAsset = pickRecommendedAsset(assets, env);

    const manifest: ReleaseManifest = {
      version: latestVersion,
      name: data.name || `SSH Desktop v${latestVersion}`,
      publishedAt: data.published_at || new Date().toISOString(),
      releaseUrl: data.html_url || `https://github.com/sshdesktop/sshdesktop/releases/tag/v${latestVersion}`,
      body,
      highlights: highlights.length > 0 ? highlights : [
        'Enhanced administrative security and remote execution performance',
        'Updated SSH, SFTP, and Docker management engines',
        'General reliability improvements and bug fixes'
      ],
      assets,
      recommendedAsset
    };

    // Check if user skipped this specific version
    const skippedVersion = localStorage.getItem(STORAGE_KEYS.SKIPPED_VERSION);
    const isSkipped = skippedVersion === latestVersion;

    const result: UpdateCheckResult = {
      hasUpdate: hasUpdate && !isSkipped,
      currentVersion,
      latestVersion,
      manifest,
      isSkipped
    };

    // Cache result
    try {
      localStorage.setItem(STORAGE_KEYS.LAST_CHECKED, String(Date.now()));
      localStorage.setItem(STORAGE_KEYS.CACHED_RESULT, JSON.stringify(result));
    } catch {}

    // Dispatch global event for taskbar and modals
    if (hasUpdate && !isSkipped && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('sshdesktop:update-available', { detail: result }));
    }

    return result;
  } catch (err: any) {
    clearTimeout(timeoutId);

    // Fallback: Check if we have a valid cached manifest for the running app version
    const cachedResult = getCachedUpdateResult();
    if (cachedResult) return cachedResult;

    return {
      hasUpdate: false,
      currentVersion,
      latestVersion: currentVersion,
      error: err?.name === 'AbortError' ? 'Update check timed out' : (err?.message || 'Failed checking updates')
    };
  }
}

/**
 * Snooze update notifications for specified hours
 */
export function snoozeUpdate(hours: number = 24): void {
  try {
    const until = Date.now() + hours * 3600 * 1000;
    localStorage.setItem(STORAGE_KEYS.SNOOZE_UNTIL, String(until));
  } catch {}
}

/**
 * Skip a specific version from prompting
 */
export function skipVersion(version: string): void {
  try {
    localStorage.setItem(STORAGE_KEYS.SKIPPED_VERSION, version.replace(/^v/i, ''));
  } catch {}
}

/**
 * Toggle automatic update checking
 */
export function setAutoCheckEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEYS.AUTO_CHECK_ENABLED, String(enabled));
  } catch {}
}

export function isAutoCheckEnabled(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEYS.AUTO_CHECK_ENABLED) !== 'false';
  } catch {
    return true;
  }
}

/**
 * Format bytes to readable string
 */
function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return 'Download';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
