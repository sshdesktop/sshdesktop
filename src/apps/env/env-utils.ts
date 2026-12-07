import { isSensitiveEnvKey } from '../../lib/security-utils';

export type EnvScope = 'all' | 'user' | 'system' | 'session';

export interface EnvItem {
  key: string;
  value: string;
  scope: 'user' | 'system' | 'session';
  sourceFile: string;
  isMultiPath: boolean;
  paths?: string[];
  isCoreSystem?: boolean;
  liveValue?: string;
  hasDrift?: boolean;
  isSensitive?: boolean;
}

export interface ValidationResult {
  valid: boolean;
  error?: string;
  warning?: string;
}

export interface PathAnomalyReport {
  hasAnomalies: boolean;
  duplicates: string[];
  relativePaths: string[];
  emptySegments: boolean;
  cleanedPaths: string[];
}

export interface BatchImportResult {
  entries: { key: string; value: string; isExport: boolean }[];
  errors: string[];
  skippedCount: number;
}

export type EnvExportFormat = 'dotenv' | 'shell' | 'k8s' | 'compose' | 'json';

export const KNOWN_MULTI_PATH_KEYS = new Set([
  'PATH',
  'LD_LIBRARY_PATH',
  'PYTHONPATH',
  'PKG_CONFIG_PATH',
  'MANPATH',
  'INFOPATH',
  'CDPATH',
  'CLASSPATH',
  'NODE_PATH',
  'CMAKE_PREFIX_PATH',
  'XDG_DATA_DIRS',
  'XDG_CONFIG_DIRS'
]);

export const CORE_SYSTEM_VARS = new Set([
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'SHELL',
  'LANG',
  'TERM'
]);

/**
 * Validates a proposed environment variable name.
 * Strictly adheres to POSIX shell identifier requirements:
 * Must begin with a letter or underscore, followed by letters, digits, or underscores.
 */
export function validateEnvKey(key: string): ValidationResult {
  const k = (key || '').trim();
  if (!k) {
    return { valid: false, error: 'Variable name cannot be empty.' };
  }

  if (k.length > 256) {
    return { valid: false, error: 'Variable name exceeds maximum length of 256 characters.' };
  }

  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) {
    return {
      valid: false,
      error: 'Variable name must be a valid shell identifier (letters, digits, underscore; cannot start with a digit).'
    };
  }

  // Reserved shell keywords that should not be used as variable names
  const reservedShellKeywords = new Set([
    'if', 'then', 'else', 'elif', 'fi', 'case', 'esac', 'for', 'while', 'until', 'do', 'done',
    'in', 'function', 'select', 'time', 'true', 'false'
  ]);
  if (reservedShellKeywords.has(k.toLowerCase())) {
    return { valid: false, error: `'${k}' is a reserved shell keyword and cannot be used as an environment variable.` };
  }

  return { valid: true };
}

/**
 * Validates an environment variable value, checking for safety hazards (like stripping /bin from PATH).
 */
export function validateEnvValue(key: string, value: string): ValidationResult {
  const cleanKey = (key || '').trim();
  const v = value || '';

  if (cleanKey === 'PATH') {
    const paths = v.split(':').filter(Boolean);
    const hasBin = paths.some(p => p === '/bin' || p === '/usr/bin');
    if (!hasBin) {
      return {
        valid: true,
        warning: 'CRITICAL WARNING: The PATH does not include /bin or /usr/bin. Terminal commands and system utilities will fail to execute.'
      };
    }
  }

  // Check for control characters
  if (/[\0\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v)) {
    return { valid: false, error: 'Variable value contains illegal binary control characters.' };
  }

  return { valid: true };
}

/**
 * Detects whether an environment variable contains sensitive data.
 * Checks key-name heuristics and inspects values for tokens, keys, passwords, and private certificates.
 */
export function isSensitiveEnvVariable(key: string, value?: string): boolean {
  if (isSensitiveEnvKey(key)) return true;
  if (!value) return false;

  const v = String(value);
  // High-entropy token or private key indicators
  if (/^(?:ghp_|gho_|ghu_|ghs_|ghr_|glpat-|eyJh|xox[baprs]-|AKIA[0-9A-Z]{16})/i.test(v)) return true;
  if (/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/.test(v)) return true;
  if (/[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^:\s/@]+:[^@\s/]+@/.test(v)) return true; // DB connection strings with password

  return false;
}

/**
 * Parses multi-path variables (like PATH) and identifies anomalies:
 * - Duplicate entries
 * - Relative paths (CWE-426: Untrusted Search Path Vulnerability)
 * - Empty segments (e.g. '::' which implicitly refers to current working directory '.')
 * - Returns a cleaned, deduplicated array.
 */
export function detectPathAnomalies(paths: string[]): PathAnomalyReport {
  const duplicates: string[] = [];
  const relativePaths: string[] = [];
  let emptySegments = false;
  const seen = new Set<string>();
  const cleanedPaths: string[] = [];

  for (const rawPath of paths) {
    const p = rawPath.trim();
    if (!p) {
      emptySegments = true;
      continue;
    }

    if (seen.has(p)) {
      if (!duplicates.includes(p)) duplicates.push(p);
    } else {
      seen.add(p);
      cleanedPaths.push(p);
    }

    // Relative path check: '.' or not starting with '/' or '~'
    if (p === '.' || (!p.startsWith('/') && !p.startsWith('~') && !p.startsWith('$'))) {
      if (!relativePaths.includes(p)) relativePaths.push(p);
    }
  }

  const hasAnomalies = duplicates.length > 0 || relativePaths.length > 0 || emptySegments;

  return {
    hasAnomalies,
    duplicates,
    relativePaths,
    emptySegments,
    cleanedPaths
  };
}

/**
 * Detects drift between a statically configured environment variable (in ~/.bashrc or /etc/environment)
 * and the live session value returned by `printenv`.
 */
export function detectEnvDrift(configuredValue: string | undefined, liveValue: string | undefined): boolean {
  if (configuredValue === undefined || liveValue === undefined) return false;
  const c = configuredValue.trim();
  const l = liveValue.trim();
  return c !== l;
}

/**
 * Escapes values safely for double-quoted bash export lines (`export KEY="..."`).
 */
export function escapeEnvDoubleQuoted(value: string): string {
  return String(value)
    .replace(/[\r\n]/g, ' ')
    .replace(/[\\"$`]/g, '\\$&');
}

/**
 * Escapes values safely for /etc/environment.
 * PAM pam_env does NOT perform shell expansion; values should be double-quoted with escaped quotes and backslashes.
 */
export function escapeSystemEnvValue(value: string): string {
  const clean = String(value).replace(/[\r\n]/g, ' ').replace(/"/g, '\\"');
  return `"${clean}"`;
}

/**
 * Parses batch .env or shell script content into structured key-value pairs.
 */
export function parseBatchDotEnv(rawContent: string): BatchImportResult {
  const lines = (rawContent || '').split(/\r?\n/);
  const entries: { key: string; value: string; isExport: boolean }[] = [];
  const errors: string[] = [];
  let skippedCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith('#')) {
      skippedCount++;
      continue;
    }

    // Support both "export KEY=val" and "KEY=val"
    const match = trimmed.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (!match) {
      errors.push(`Line ${i + 1}: Invalid format '${trimmed.slice(0, 40)}'`);
      continue;
    }

    const key = match[1];
    let val = match[2].trim();
    const isExport = trimmed.startsWith('export');

    // Strip wrapping quotes
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }

    entries.push({ key, value: val, isExport });
  }

  return { entries, errors, skippedCount };
}

/**
 * Serializes environment variables into various industry-standard formats:
 * - dotenv (.env)
 * - shell script (export KEY="...")
 * - Kubernetes ConfigMap YAML
 * - Docker Compose environment block
 * - JSON backup
 */
export function serializeEnvironment(
  variables: { key: string; value: string; scope?: string; isSensitive?: boolean }[],
  format: EnvExportFormat,
  redact: boolean = true
): string {
  const getVal = (v: { key: string; value: string; isSensitive?: boolean }) => {
    const sensitive = v.isSensitive ?? isSensitiveEnvVariable(v.key, v.value);
    return redact && sensitive ? '[REDACTED_SECRET]' : v.value;
  };

  switch (format) {
    case 'dotenv': {
      return variables
        .map(v => {
          const val = getVal(v);
          const needsQuotes = /[\s#"'\\$`]/.test(val) || val === '';
          return `${v.key}=${needsQuotes ? `"${escapeEnvDoubleQuoted(val)}"` : val}`;
        })
        .join('\n');
    }

    case 'shell': {
      return [
        '#!/usr/bin/env bash',
        '# Generated by SSH Desktop Environment Studio',
        `# Exported at: ${new Date().toISOString()}`,
        '',
        ...variables.map(v => `export ${v.key}="${escapeEnvDoubleQuoted(getVal(v))}"`)
      ].join('\n');
    }

    case 'k8s': {
      const dataLines = variables.map(v => `  ${v.key}: "${escapeEnvDoubleQuoted(getVal(v))}"`);
      return [
        'apiVersion: v1',
        'kind: ConfigMap',
        'metadata:',
        '  name: server-env-config',
        '  labels:',
        '    app.kubernetes.io/managed-by: ssh-desktop',
        'data:',
        ...dataLines
      ].join('\n');
    }

    case 'compose': {
      const envLines = variables.map(v => `      - ${v.key}=${getVal(v)}`);
      return [
        '# Docker Compose Environment Block',
        'services:',
        '  app:',
        '    environment:',
        ...envLines
      ].join('\n');
    }

    case 'json': {
      const payload = {
        schema: 'sshdesktop-env-backup-v2',
        exportedAt: new Date().toISOString(),
        total: variables.length,
        variables: variables.map(v => ({
          key: v.key,
          value: getVal(v),
          scope: v.scope || 'user',
          isSensitive: v.isSensitive ?? isSensitiveEnvVariable(v.key, v.value)
        }))
      };
      return JSON.stringify(payload, null, 2);
    }

    default:
      return '';
  }
}
