/**
 * Package Manager - Enterprise Utility Suite
 * 
 * Provides robust Linux package name validation, multi-distro lock detection,
 * batch queue execution, export to JSON/CSV/Markdown/Text/Bash, column sorting,
 * byte size parsing, inventory statistics, and system maintenance synthesis.
 */

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

export interface PackageItemLike {
  name: string;
  version: string;
  arch?: string;
  size?: string;
  description?: string;
  upgradable?: boolean;
  newVersion?: string;
  section?: string;
  held?: boolean;
}

export type SupportedPackageManager = 'apt' | 'dnf' | 'yum' | 'pacman' | 'zypper' | 'apk' | 'unknown';
export type PackageSortField = 'name' | 'version' | 'arch' | 'size' | 'status';
export type SortDirection = 'asc' | 'desc';

/**
 * Validates a package name against standard POSIX/Debian/RPM/Arch/Alpine naming conventions.
 * Strictly rejects leading hyphens (flag injection) and dangerous shell metacharacters.
 */
export function validatePackageName(name: string): ValidationResult {
  const s = (name || '').trim();
  if (!s) {
    return { valid: false, error: 'Package name cannot be empty.' };
  }

  if (s.startsWith('-')) {
    return { valid: false, error: 'Package name cannot start with a hyphen or dash (-).' };
  }

  if (s.length > 128) {
    return { valid: false, error: `Package name is too long (${s.length} chars, max 128).` };
  }

  // Reject illegal shell metacharacters or control characters
  if (/[\r\n\0;&|`$"'<>\\(){}\[\]*?~!]/.test(s)) {
    return { valid: false, error: 'Package name contains illegal shell metacharacters.' };
  }

  // Valid package characters: alphanumeric, dots, pluses, underscores, colons, at-signs, hyphens
  if (!/^[a-zA-Z0-9.+_:@=-]+$/.test(s)) {
    return { valid: false, error: `Invalid characters in package name: '${s}'.` };
  }

  return { valid: true };
}

/**
 * Validates and deduplicates a batch array of package names.
 */
export interface BatchPackageValidation {
  valid: boolean;
  validPackages: string[];
  invalidPackages: { name: string; error: string }[];
}

export function validateBatchPackages(packages: string[]): BatchPackageValidation {
  const seen = new Set<string>();
  const validPackages: string[] = [];
  const invalidPackages: { name: string; error: string }[] = [];

  for (const raw of packages) {
    const s = (raw || '').trim();
    if (!s) continue;
    if (seen.has(s)) continue;
    seen.add(s);

    const res = validatePackageName(s);
    if (res.valid) {
      validPackages.push(s);
    } else {
      invalidPackages.push({ name: s, error: res.error || 'Invalid package name' });
    }
  }

  return {
    valid: invalidPackages.length === 0,
    validPackages,
    invalidPackages
  };
}

/**
 * Generates a non-destructive shell script that checks if package manager locks are active.
 */
export function buildCheckLockScript(pm: SupportedPackageManager): string {
  switch (pm) {
    case 'dnf':
    case 'yum':
      return [
        'echo "=== CHECK_LOCK ==="',
        'for f in /var/run/dnf.pid /var/run/yum.pid /var/lib/rpm/.rpm.lock; do',
        '  if [ -f "$f" ]; then',
        '    PID=$(cat "$f" 2>/dev/null || true)',
        '    COMM=$(ps -p "$PID" -o comm= 2>/dev/null || true)',
        '    echo "LOCKED: $f (PID: $PID, COMM: $COMM)"',
        '  fi',
        'done',
        'echo "=== END_CHECK ==="'
      ].join('\n');

    case 'pacman':
      return [
        'echo "=== CHECK_LOCK ==="',
        'if [ -f /var/lib/pacman/db.lck ]; then',
        '  PID=$(fuser /var/lib/pacman/db.lck 2>/dev/null || true)',
        '  COMM=$(ps -p "$PID" -o comm= 2>/dev/null || true)',
        '  echo "LOCKED: /var/lib/pacman/db.lck (PID: $PID, COMM: $COMM)"',
        'fi',
        'echo "=== END_CHECK ==="'
      ].join('\n');

    case 'zypper':
      return [
        'echo "=== CHECK_LOCK ==="',
        'if [ -f /var/run/zypp.pid ]; then',
        '  PID=$(cat /var/run/zypp.pid 2>/dev/null || true)',
        '  COMM=$(ps -p "$PID" -o comm= 2>/dev/null || true)',
        '  echo "LOCKED: /var/run/zypp.pid (PID: $PID, COMM: $COMM)"',
        'fi',
        'echo "=== END_CHECK ==="'
      ].join('\n');

    case 'apk':
      return [
        'echo "=== CHECK_LOCK ==="',
        'if [ -f /lib/apk/db/lock ]; then',
        '  PID=$(fuser /lib/apk/db/lock 2>/dev/null || true)',
        '  COMM=$(ps -p "$PID" -o comm= 2>/dev/null || true)',
        '  echo "LOCKED: /lib/apk/db/lock (PID: $PID, COMM: $COMM)"',
        'fi',
        'echo "=== END_CHECK ==="'
      ].join('\n');

    case 'apt':
    default:
      return [
        'echo "=== CHECK_LOCK ==="',
        'for f in /var/lib/dpkg/lock-frontend /var/lib/dpkg/lock /var/lib/apt/lists/lock; do',
        '  if [ -f "$f" ]; then',
        '    PID=$(fuser "$f" 2>/dev/null || true)',
        '    if [ -n "$PID" ]; then',
        '      COMM=$(ps -p "$PID" -o comm= 2>/dev/null || true)',
        '      echo "LOCKED: $f (PID: $PID, COMM: $COMM)"',
        '    fi',
        '  fi',
        'done',
        'echo "=== END_CHECK ==="'
      ].join('\n');
  }
}

export interface LockStatusResult {
  isLocked: boolean;
  lockDetails: string[];
  summary?: string;
}

/**
 * Parses the output of the lock check probe script.
 */
export function parseLockStatus(output: string): LockStatusResult {
  const lines = (output || '').split('\n');
  const lockDetails: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('LOCKED:')) {
      lockDetails.push(trimmed.substring(7).trim());
    }
  }

  if (lockDetails.length > 0) {
    return {
      isLocked: true,
      lockDetails,
      summary: `Package manager lock is active: ${lockDetails.join('; ')}. An active installation or automated update is currently running on the server.`
    };
  }

  return { isLocked: false, lockDetails: [] };
}

/**
 * Shell-escapes a string safely using POSIX single-quote wrapping.
 */
export function escapePosixArg(arg: string): string {
  return `'${String(arg).replace(/'/g, "'\\''")}'`;
}

/**
 * Synthesizes a system cleanup / cache purge command based on package manager.
 */
export function generateCleanCommand(pm: SupportedPackageManager): string {
  switch (pm) {
    case 'dnf':
      return 'dnf autoremove -y && dnf clean all';
    case 'yum':
      return 'yum autoremove -y && yum clean all';
    case 'pacman':
      return 'pacman -Sc --noconfirm';
    case 'zypper':
      return 'zypper clean --all';
    case 'apk':
      return 'apk cache clean';
    case 'apt':
    default:
      return 'DEBIAN_FRONTEND=noninteractive apt-get autoremove -y && apt-get clean';
  }
}

/**
 * Evaluates whether an upgradable package version indicates a security patch.
 */
export function isSecurityRelatedUpdate(pkg: PackageItemLike): boolean {
  const combined = `${pkg.name} ${pkg.version} ${pkg.newVersion || ''} ${pkg.description || ''} ${pkg.section || ''}`.toLowerCase();
  return (
    combined.includes('security') ||
    combined.includes('-sec') ||
    combined.includes('cve') ||
    combined.includes('esm') ||
    combined.includes('patch')
  );
}

/**
 * Parses human-readable package size strings into absolute numeric bytes.
 * Handles "14.2 MB", "450 KB", "1.2 GB", "512 B", etc.
 */
export function parsePackageSizeBytes(sizeStr?: string): number {
  if (!sizeStr) return 0;
  const s = String(sizeStr).trim().toLowerCase();
  if (s === '—' || s === '-' || s === 'unknown' || s === '0' || s === '') return 0;

  const match = s.match(/^([\d.]+)\s*(gb|mb|kb|k|m|g|b|bytes)?$/);
  if (!match) {
    const fallback = parseFloat(s);
    return isNaN(fallback) ? 0 : fallback;
  }

  const val = parseFloat(match[1]);
  if (isNaN(val) || val <= 0) return 0;
  const unit = match[2] || 'b';

  switch (unit) {
    case 'gb':
    case 'g':
      return Math.round(val * 1024 * 1024 * 1024);
    case 'mb':
    case 'm':
      return Math.round(val * 1024 * 1024);
    case 'kb':
    case 'k':
      return Math.round(val * 1024);
    case 'b':
    case 'bytes':
    default:
      return Math.round(val);
  }
}

/**
 * Formats numeric byte values into human-readable size notation.
 */
export function formatPackageSizeBytes(bytes: number): string {
  if (isNaN(bytes) || bytes <= 0) return '—';
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  }
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  if (bytes >= 1024) {
    return `${(bytes / 1024).toFixed(0)} KB`;
  }
  return `${bytes} B`;
}

/**
 * Compares two package version strings naturally with numeric sub-segment awareness.
 */
export function comparePackageVersions(vA: string = '', vB: string = ''): number {
  return vA.localeCompare(vB, undefined, { numeric: true, sensitivity: 'base' });
}

/**
 * Sorts package lists deterministically across names, versions, arch, size, and status.
 */
export function sortPackages<T extends PackageItemLike>(
  packages: T[],
  field: PackageSortField,
  direction: SortDirection = 'asc'
): T[] {
  const factor = direction === 'asc' ? 1 : -1;
  const clone = [...packages];

  return clone.sort((a, b) => {
    switch (field) {
      case 'name':
        return factor * a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
      case 'version':
        return factor * comparePackageVersions(a.version, b.version);
      case 'arch': {
        const archA = (a.arch || '').toLowerCase();
        const archB = (b.arch || '').toLowerCase();
        return factor * archA.localeCompare(archB);
      }
      case 'size': {
        const sizeA = parsePackageSizeBytes(a.size);
        const sizeB = parsePackageSizeBytes(b.size);
        if (sizeA !== sizeB) return factor * (sizeA - sizeB);
        return a.name.localeCompare(b.name);
      }
      case 'status': {
        const weightA = a.upgradable ? (isSecurityRelatedUpdate(a) ? 2 : 1) : 0;
        const weightB = b.upgradable ? (isSecurityRelatedUpdate(b) ? 2 : 1) : 0;
        if (weightA !== weightB) return factor * (weightB - weightA);
        return a.name.localeCompare(b.name);
      }
      default:
        return 0;
    }
  });
}

/**
 * Calculates aggregate inventory statistics including total disk footprint and pending CVE patches.
 */
export interface PackageInventoryStats {
  totalPackages: number;
  upgradableCount: number;
  securityCount: number;
  totalSizeBytes: number;
  formattedTotalSize: string;
}

export function calculatePackageInventoryStats(packages: PackageItemLike[]): PackageInventoryStats {
  let upgradableCount = 0;
  let securityCount = 0;
  let totalSizeBytes = 0;

  for (const p of packages) {
    if (p.upgradable) {
      upgradableCount++;
      if (isSecurityRelatedUpdate(p)) {
        securityCount++;
      }
    }
    totalSizeBytes += parsePackageSizeBytes(p.size);
  }

  return {
    totalPackages: packages.length,
    upgradableCount,
    securityCount,
    totalSizeBytes,
    formattedTotalSize: formatPackageSizeBytes(totalSizeBytes)
  };
}

/**
 * Synthesizes cross-distro package install commands.
 */
export function buildInstallCommand(pm: SupportedPackageManager, pkg: string): string {
  const safePkg = pkg.replace(/'/g, "'\\''");
  switch (pm) {
    case 'dnf':
      return `dnf install -y '${safePkg}'`;
    case 'yum':
      return `yum install -y '${safePkg}'`;
    case 'pacman':
      return `pacman -S --noconfirm '${safePkg}'`;
    case 'zypper':
      return `zypper --non-interactive in '${safePkg}'`;
    case 'apk':
      return `apk add --no-cache '${safePkg}'`;
    case 'apt':
    default:
      return `DEBIAN_FRONTEND=noninteractive apt-get install -y '${safePkg}'`;
  }
}

/**
 * Synthesizes cross-distro single package upgrade or full-system upgrade commands.
 */
export function buildUpgradeCommand(pm: SupportedPackageManager, pkg?: string): string {
  if (!pkg || pkg === 'all') {
    switch (pm) {
      case 'dnf':
        return 'dnf upgrade -y';
      case 'yum':
        return 'yum update -y';
      case 'pacman':
        return 'pacman -Syu --noconfirm';
      case 'zypper':
        return 'zypper --non-interactive dup';
      case 'apk':
        return 'apk upgrade --update';
      case 'apt':
      default:
        return 'DEBIAN_FRONTEND=noninteractive apt-get update && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y';
    }
  }

  const safePkg = pkg.replace(/'/g, "'\\''");
  switch (pm) {
    case 'dnf':
      return `dnf upgrade -y '${safePkg}'`;
    case 'yum':
      return `yum update -y '${safePkg}'`;
    case 'pacman':
      return `pacman -S --noconfirm '${safePkg}'`;
    case 'zypper':
      return `zypper --non-interactive update '${safePkg}'`;
    case 'apk':
      return `apk upgrade '${safePkg}'`;
    case 'apt':
    default:
      return `DEBIAN_FRONTEND=noninteractive apt-get install --only-upgrade -y '${safePkg}'`;
  }
}

/**
 * Synthesizes cross-distro package removal commands.
 */
export function buildUninstallCommand(pm: SupportedPackageManager, pkg: string, purge: boolean = false): string {
  const safePkg = pkg.replace(/'/g, "'\\''");
  switch (pm) {
    case 'dnf':
      return `dnf remove -y '${safePkg}'`;
    case 'yum':
      return `yum remove -y '${safePkg}'`;
    case 'pacman':
      return `pacman -Rns --noconfirm '${safePkg}'`;
    case 'zypper':
      return `zypper --non-interactive rm '${safePkg}'`;
    case 'apk':
      return `apk del '${safePkg}'`;
    case 'apt':
    default:
      return purge
        ? `DEBIAN_FRONTEND=noninteractive apt-get purge -y '${safePkg}'`
        : `DEBIAN_FRONTEND=noninteractive apt-get remove -y '${safePkg}'`;
  }
}

/**
 * Synthesizes package hold (version pinning) commands to lock package versions from unintended upgrades.
 */
export function buildHoldCommand(pm: SupportedPackageManager, pkg: string): string {
  const safePkg = pkg.replace(/'/g, "'\\''");
  switch (pm) {
    case 'dnf':
      return `dnf versionlock add '${safePkg}'`;
    case 'yum':
      return `yum versionlock add '${safePkg}'`;
    case 'zypper':
      return `zypper addlock '${safePkg}'`;
    case 'apt':
    default:
      return `apt-mark hold '${safePkg}'`;
  }
}

/**
 * Synthesizes package unhold commands to release version locks.
 */
export function buildUnholdCommand(pm: SupportedPackageManager, pkg: string): string {
  const safePkg = pkg.replace(/'/g, "'\\''");
  switch (pm) {
    case 'dnf':
      return `dnf versionlock delete '${safePkg}'`;
    case 'yum':
      return `yum versionlock delete '${safePkg}'`;
    case 'zypper':
      return `zypper removelock '${safePkg}'`;
    case 'apt':
    default:
      return `apt-mark unhold '${safePkg}'`;
  }
}

/**
 * Generates inspection script to list held/locked packages.
 */
export function buildListHeldCommand(pm: SupportedPackageManager): string {
  switch (pm) {
    case 'dnf':
      return 'dnf versionlock list 2>/dev/null || true';
    case 'yum':
      return 'yum versionlock list 2>/dev/null || true';
    case 'zypper':
      return 'zypper locks 2>/dev/null || true';
    case 'apt':
    default:
      return 'apt-mark showhold 2>/dev/null || true';
  }
}

/**
 * Resolves curated application names for Alpine Linux (apk) and openSUSE (zypper).
 */
export function resolveCuratedPackageForDistro(
  appName: string,
  pm: SupportedPackageManager,
  defaultApt: string,
  defaultDnf: string
): string {
  if (pm === 'apk') {
    switch (appName) {
      case 'MySQL Server':
      case 'MariaDB Server':
        return 'mariadb';
      case 'PostgreSQL':
        return 'postgresql';
      case 'Docker Engine':
        return 'docker';
      case 'Docker Compose':
        return 'docker-cli-compose';
      case 'Apache2 / httpd':
        return 'apache2';
      case 'Redis Server':
      case 'redis-tools':
        return 'redis';
      case 'sqlite3':
        return 'sqlite';
      case 'AWS CLI':
        return 'aws-cli';
      case 'OpenJDK Java':
        return 'openjdk17';
      case 'Python 3 & PIP':
        return 'python3';
      case 'Go (Golang)':
        return 'go';
      case 'Rust & Cargo':
        return 'rust';
      case 'WireGuard':
        return 'wireguard-tools';
      case 'UFW / Firewalld':
        return 'ufw';
      default:
        return defaultApt || defaultDnf;
    }
  }

  if (pm === 'zypper') {
    switch (appName) {
      case 'MySQL Server':
      case 'MariaDB Server':
        return 'mariadb';
      case 'PostgreSQL':
        return 'postgresql-server';
      case 'Docker Engine':
        return 'docker';
      case 'Apache2 / httpd':
        return 'apache2';
      case 'Redis Server':
      case 'redis-tools':
        return 'redis';
      case 'sqlite3':
        return 'sqlite3';
      case 'AWS CLI':
        return 'aws-cli';
      case 'OpenJDK Java':
        return 'java-17-openjdk';
      case 'Python 3 & PIP':
        return 'python3';
      case 'UFW / Firewalld':
        return 'firewalld';
      default:
        return defaultDnf || defaultApt;
    }
  }

  if (pm === 'pacman') {
    switch (appName) {
      case 'MySQL Server':
      case 'MariaDB Server':
        return 'mariadb';
      case 'PostgreSQL':
        return 'postgresql';
      case 'Docker Engine':
        return 'docker';
      case 'Docker Compose':
        return 'docker-compose';
      case 'Apache2 / httpd':
        return 'apache';
      case 'Redis Server':
      case 'redis-tools':
        return 'redis';
      case 'sqlite3':
        return 'sqlite';
      case 'AWS CLI':
        return 'aws-cli';
      case 'OpenJDK Java':
        return 'jdk-openjdk';
      case 'Go (Golang)':
        return 'go';
      case 'Rust & Cargo':
        return 'rust';
      case 'WireGuard':
        return 'wireguard-tools';
      case 'QEMU / KVM':
        return 'qemu-base';
      case 'UFW / Firewalld':
        return 'firewalld';
      default:
        return defaultApt || defaultDnf;
    }
  }

  if (pm === 'dnf' || pm === 'yum') {
    switch (appName) {
      case 'MySQL Server':
        return 'mysql-server';
      case 'MariaDB Server':
        return 'mariadb-server';
      case 'Docker Engine':
        return 'docker';
      case 'Apache2 / httpd':
        return 'httpd';
      case 'Redis Server':
      case 'redis-tools':
        return 'redis';
      case 'sqlite3':
        return 'sqlite';
      case 'AWS CLI':
        return 'awscli';
      case 'PostgreSQL':
        return 'postgresql-server';
      case 'OpenJDK Java':
        return 'java-17-openjdk-devel';
      case 'WireGuard':
        return 'wireguard-tools';
      case 'UFW / Firewalld':
        return 'firewalld';
      default:
        return defaultDnf || defaultApt;
    }
  }

  // Default: APT
  switch (appName) {
    case 'MySQL Server':
      return 'mysql-server';
    case 'MariaDB Server':
      return 'mariadb-server';
    case 'Docker Engine':
      return 'docker.io';
    case 'Apache2 / httpd':
      return 'apache2';
    case 'Redis Server':
      return 'redis-server';
    case 'redis-tools':
      return 'redis-tools';
    case 'sqlite3':
      return 'sqlite3';
    case 'AWS CLI':
      return 'awscli';
    case 'PostgreSQL':
      return 'postgresql';
    case 'OpenJDK Java':
      return 'default-jdk';
    case 'WireGuard':
      return 'wireguard';
    case 'UFW / Firewalld':
      return 'ufw';
    default:
      return defaultApt || defaultDnf;
  }
}

/**
 * Sanitizes CSV field values against Spreadsheet Formula Injection (CSV DDE attacks).
 * Prefixes cells starting with '=', '+', '-', '@', '\t', '\r' with a neutralizing single-quote.
 */
export function sanitizeCsvCell(val: any): string {
  if (val === null || val === undefined) return '""';
  let str = String(val);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

/**
 * Exports installed packages to RFC 4180 CSV format with Formula Injection protection.
 */
export function exportPackagesToCsv(packages: PackageItemLike[], host: string = 'remote-host'): string {
  const headers = ['Package Name', 'Installed Version', 'Architecture', 'Size', 'Status', 'New Version', 'Description', 'Host'];
  const rows: string[] = [headers.join(',')];

  for (const p of packages) {
    const status = p.upgradable ? (isSecurityRelatedUpdate(p) ? 'SECURITY_UPGRADE' : 'UPGRADABLE') : 'INSTALLED';
    const row = [
      sanitizeCsvCell(p.name),
      sanitizeCsvCell(p.version),
      sanitizeCsvCell(p.arch || 'unknown'),
      sanitizeCsvCell(p.size || '—'),
      sanitizeCsvCell(status),
      sanitizeCsvCell(p.newVersion || ''),
      sanitizeCsvCell(p.description || ''),
      sanitizeCsvCell(host),
    ];
    rows.push(row.join(','));
  }

  return rows.join('\r\n');
}

/**
 * Exports installed packages to Markdown table format for audits.
 */
export function exportPackagesToMarkdown(
  packages: PackageItemLike[],
  host: string = 'remote-host',
  pm: string = 'apt'
): string {
  const stats = calculatePackageInventoryStats(packages);
  const lines: string[] = [
    `# Linux Package Inventory Report`,
    ``,
    `- **Host**: \`${host}\``,
    `- **Package Manager**: \`${pm.toUpperCase()}\``,
    `- **Exported At**: ${new Date().toISOString()}`,
    `- **Total Packages**: ${stats.totalPackages}`,
    `- **Total Disk Footprint**: ${stats.formattedTotalSize}`,
    `- **Pending Upgrades**: ${stats.upgradableCount} (${stats.securityCount} security advisories)`,
    ``,
    `| Package Name | Version | Arch | Size | Status | Description |`,
    `| :--- | :--- | :---: | :---: | :---: | :--- |`
  ];

  for (const p of packages) {
    const status = p.upgradable 
      ? (isSecurityRelatedUpdate(p) ? '⚠️ Security' : '⬆️ Upgradable')
      : '✅ Installed';
    const cleanDesc = (p.description || '—').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
    lines.push(`| \`${p.name}\` | ${p.version} | ${p.arch || '—'} | ${p.size || '—'} | ${status} | ${cleanDesc} |`);
  }

  return lines.join('\n');
}

/**
 * Exports installed packages list to formatted JSON.
 */
export function exportPackagesToJson(
  packages: PackageItemLike[],
  host: string = 'remote-host',
  pkgManager: string = 'apt'
): string {
  const payload = {
    exportedAt: new Date().toISOString(),
    host,
    packageManager: pkgManager,
    packageCount: packages.length,
    packages: packages.map(p => ({
      name: p.name,
      version: p.version,
      arch: p.arch || 'unknown',
      size: p.size || '—',
      description: p.description || '',
      upgradable: !!p.upgradable,
      newVersion: p.newVersion || null,
      held: !!p.held
    }))
  };

  return JSON.stringify(payload, null, 2);
}

/**
 * Exports installed packages to a line-separated plain text list.
 */
export function exportPackagesToText(packages: PackageItemLike[]): string {
  return packages.map(p => p.name).sort().join('\n');
}

/**
 * Generates an automated shell script to reinstall or deploy the package list.
 */
export function exportPackagesToScript(
  packages: PackageItemLike[],
  pm: SupportedPackageManager
): string {
  const names = packages.map(p => (p.name || '').trim()).filter(Boolean);
  const lines: string[] = [
    '#!/usr/bin/env bash',
    '# SSH Desktop - Automated Package Restore Script',
    `# Target Package Manager: ${pm.toUpperCase()}`,
    `# Exported: ${new Date().toISOString()}`,
    `# Total Packages: ${names.length}`,
    'set -euo pipefail',
    '',
    'echo "==> Restoring system packages..."',
  ];

  if (names.length === 0) {
    lines.push('echo "No packages to install."');
    return lines.join('\n');
  }

  const packageListStr = names.join(' ');

  if (pm === 'dnf') {
    lines.push(`sudo dnf install -y ${packageListStr}`);
  } else if (pm === 'yum') {
    lines.push(`sudo yum install -y ${packageListStr}`);
  } else if (pm === 'pacman') {
    lines.push(`sudo pacman -S --noconfirm ${packageListStr}`);
  } else if (pm === 'zypper') {
    lines.push(`sudo zypper --non-interactive in ${packageListStr}`);
  } else if (pm === 'apk') {
    lines.push(`sudo apk add --no-cache ${packageListStr}`);
  } else {
    lines.push(`sudo DEBIAN_FRONTEND=noninteractive apt-get update`);
    lines.push(`sudo DEBIAN_FRONTEND=noninteractive apt-get install -y ${packageListStr}`);
  }

  lines.push('');
  lines.push('echo "==> Package restoration completed successfully!"');
  return lines.join('\n');
}
