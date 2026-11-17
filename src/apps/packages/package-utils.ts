/**
 * Package Manager - Enterprise Utility Suite
 * 
 * Provides robust Linux package name validation, multi-distro lock detection,
 * batch queue execution, export to JSON/Text/Bash, and system cleanup command synthesis.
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
}

export type SupportedPackageManager = 'apt' | 'dnf' | 'yum' | 'pacman' | 'zypper' | 'apk' | 'unknown';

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
  const names = packages.map(p => p.name).filter(Boolean);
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

  if (pm === 'dnf') {
    lines.push(`sudo dnf install -y ${names.join(' ')}`);
  } else if (pm === 'yum') {
    lines.push(`sudo yum install -y ${names.join(' ')}`);
  } else if (pm === 'pacman') {
    lines.push(`sudo pacman -S --noconfirm ${names.join(' ')}`);
  } else if (pm === 'zypper') {
    lines.push(`sudo zypper --non-interactive in ${names.join(' ')}`);
  } else if (pm === 'apk') {
    lines.push(`sudo apk add --no-cache ${names.join(' ')}`);
  } else {
    lines.push(`sudo DEBIAN_FRONTEND=noninteractive apt-get update`);
    lines.push(`sudo DEBIAN_FRONTEND=noninteractive apt-get install -y ${names.join(' ')}`);
  }

  lines.push('');
  lines.push('echo "==> Package restoration completed successfully!"');
  return lines.join('\n');
}
