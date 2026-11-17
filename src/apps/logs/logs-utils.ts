import { redactSensitiveLogText } from '../../lib/security-utils';

export type LogSeverity = 'info' | 'warn' | 'error' | 'debug';

export interface LogEntry {
  id: string;
  timestamp: string;
  level: LogSeverity;
  subsystem: string;
  pid?: string;
  message: string;
  raw: string;
  httpStatus?: number;
  httpMethod?: string;
}

export interface LogTelemetry {
  total: number;
  errorCount: number;
  warnCount: number;
  infoCount: number;
  debugCount: number;
  errorPercentage: number;
  warnPercentage: number;
  topErrorSubsystems: { subsystem: string; count: number }[];
  isSpike: boolean;
}

export interface LogFilterOptions {
  level?: 'all' | LogSeverity;
  search?: string;
  isRegex?: boolean;
  subsystem?: string;
  exclude?: string;
  caseSensitive?: boolean;
}

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

export interface JournalOptions {
  unit?: string;
  priority?: string;
  since?: string;
  lines?: number;
  grep?: string;
  boot?: boolean;
}

/**
 * Deterministic hash ID generation for log lines.
 * Prevents React DOM re-mount thrashing and preserves selected row state across background polls.
 */
export function computeLineId(timestamp: string, subsystem: string, line: string, idx: number): string {
  let hash = 0;
  const key = `${timestamp}|${subsystem}|${line.slice(0, 80)}`;
  for (let i = 0; i < key.length; i++) {
    hash = ((hash << 5) - hash) + key.charCodeAt(i);
    hash |= 0;
  }
  return `log-${idx}-${Math.abs(hash).toString(36)}`;
}

/**
 * Validates a target log file path.
 * Must be an absolute path and free from dangerous characters or command injection vectors.
 */
export function validateLogFilePath(path: string): ValidationResult {
  const p = (path || '').trim();
  if (!p) {
    return { valid: false, error: 'Log file path cannot be empty.' };
  }

  if (!p.startsWith('/')) {
    return { valid: false, error: 'Log file path must be an absolute path starting with /.' };
  }

  if (p.length > 4096) {
    return { valid: false, error: 'Log file path exceeds maximum length of 4096 characters.' };
  }

  // Reject control characters and dangerous shell metacharacters
  if (/[\r\n\0\x00-\x1f\x7f]/.test(p)) {
    return { valid: false, error: 'Log file path contains illegal control characters.' };
  }

  if (/[;&|`$"'<>\\(){}\[\]*?~!]/.test(p)) {
    return { valid: false, error: 'Log file path contains illegal shell metacharacters.' };
  }

  // Prohibit raw block device nodes
  if (/^\/dev\/(?:sd[a-z]|nvme\d|vd[a-z]|hd[a-z])/.test(p)) {
    return { valid: false, error: 'Cannot open raw disk device as a text log file.' };
  }

  return { valid: true };
}

/**
 * Accurate log severity triage.
 * Uses strict word boundaries and structure patterns rather than naive substring matching,
 * preventing false-positive errors on words like 'referral', 'interrupted', 'carrier', or 'terry'.
 */
export function detectLogSeverity(rawText: string, httpStatusCode?: number): LogSeverity {
  // If an HTTP status code is present, it takes high precedence
  if (httpStatusCode !== undefined) {
    if (httpStatusCode >= 500) return 'error';
    if (httpStatusCode >= 400) return 'warn';
    return 'info';
  }

  // Check structured JSON or key=val flags first
  if (/(?:"level"|'level'|level)\s*[:=]\s*"?error"?/i.test(rawText) ||
      /(?:"level"|'level'|level)\s*[:=]\s*"?fatal"?/i.test(rawText) ||
      /(?:"level"|'level'|level)\s*[:=]\s*"?panic"?/i.test(rawText) ||
      /(?:"level"|'level'|level)\s*[:=]\s*"?crit(?:ical)?"?/i.test(rawText)) {
    return 'error';
  }

  if (/(?:"level"|'level'|level)\s*[:=]\s*"?warn(?:ing)?"?/i.test(rawText)) {
    return 'warn';
  }

  if (/(?:"level"|'level'|level)\s*[:=]\s*"?debug"?/i.test(rawText) ||
      /(?:"level"|'level'|level)\s*[:=]\s*"?trace"?/i.test(rawText)) {
    return 'debug';
  }

  // Check bracketed or tagged log indicators: [ERROR], <error>, ERROR:, etc.
  if (/\[(?:error|fatal|crit(?:ical)?|panic|emerg(?:ency)?)\]/i.test(rawText) ||
      /<(?:error|fatal|crit(?:ical)?|panic|emerg(?:ency)?)>/i.test(rawText) ||
      /\b(?:ERROR|FATAL|CRITICAL|PANIC|EMERGENCY|ALERT):\b/.test(rawText)) {
    return 'error';
  }

  if (/\[(?:warn(?:ing)?|notice)\]/i.test(rawText) ||
      /<(?:warn(?:ing)?|notice)>/i.test(rawText) ||
      /\b(?:WARN|WARNING):\b/.test(rawText)) {
    return 'warn';
  }

  if (/\[(?:debug|trace|verbose)\]/i.test(rawText) ||
      /<(?:debug|trace|verbose)>/i.test(rawText) ||
      /\b(?:DEBUG|TRACE|VERBOSE):\b/.test(rawText)) {
    return 'debug';
  }

  // Word boundary regex for natural language message lines
  if (/\b(?:error|fatal|segfault|segmentation fault|panic|deadlock|unhandled exception)\b/i.test(rawText) ||
      /\b(?:failed to (?:start|connect|bind|load|read|write|allocate)|connection refused)\b/i.test(rawText)) {
    return 'error';
  }

  if (/\b(?:warn|warning|deprecated|conflict|retry(?:ing)?|throttled|timeout exceeded)\b/i.test(rawText)) {
    return 'warn';
  }

  if (/\b(?:debug|trace|verbose)\b/i.test(rawText)) {
    return 'debug';
  }

  return 'info';
}

/**
 * Enterprise log line parser supporting:
 * 1. Standard RFC 3164 Syslog (Nov 17 06:45:12 host subsystem[pid]: message)
 * 2. RFC 5424 ISO timestamps (2026-11-17T06:45:12.123+00:00 host subsystem[pid]: message)
 * 3. Space-delimited ISO timestamps (2026-11-17 06:45:12 [ERROR] subsystem: message)
 * 4. Nginx / Apache Combined Access log format (IP - - [date] "METHOD /path HTTP/1.1" status bytes ...)
 * 5. Linux Kernel dmesg timestamps ([ 1234.567890] subsystem: message)
 * 6. Structured JSON log objects ({"timestamp":"...", "level":"...", "message":"..."})
 * 7. Graceful fallbacks with deterministic ID generation
 */
export function parseLogLine(line: string, idx: number): LogEntry {
  const trimmed = (line || '').trim();
  if (!trimmed) {
    return {
      id: `log-empty-${idx}`,
      timestamp: '—',
      level: 'info',
      subsystem: 'system',
      message: '',
      raw: ''
    };
  }

  // 1. Structured JSON Log
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsedJson = JSON.parse(trimmed);
      const msg = String(parsedJson.message || parsedJson.msg || parsedJson.log || trimmed);
      const ts = String(parsedJson.time || parsedJson.timestamp || parsedJson['@timestamp'] || new Date().toISOString().replace('T', ' ').slice(0, 19));
      const sub = String(parsedJson.subsystem || parsedJson.service || parsedJson.logger || parsedJson.app || 'json-app');
      const lvl = detectLogSeverity(trimmed);
      return {
        id: computeLineId(ts, sub, trimmed, idx),
        timestamp: ts,
        level: lvl,
        subsystem: sub,
        pid: parsedJson.pid ? String(parsedJson.pid) : undefined,
        message: msg,
        raw: trimmed
      };
    } catch {
      // Fall through if not valid JSON
    }
  }

  // 2. Nginx / Apache Combined Access Log
  // Example: 127.0.0.1 - - [17/Nov/2026:10:00:00 +0000] "GET /api/v1/metrics HTTP/1.1" 200 4523
  const accessMatch = trimmed.match(/^(\S+)\s+\S+\s+(\S+)\s+\[([^\]]+)\]\s+"([A-Z]+)\s+([^"\s]+)[^"]*"\s+(\d{3})\s+(\d+|-)/);
  if (accessMatch) {
    const clientIp = accessMatch[1];
    const rawTs = accessMatch[3]; // 17/Nov/2026:10:00:00 +0000
    const method = accessMatch[4];
    const path = accessMatch[5];
    const statusCode = parseInt(accessMatch[6], 10);
    const bytes = accessMatch[7] === '-' ? '0' : accessMatch[7];
    const level = detectLogSeverity(trimmed, statusCode);

    // Humanize timestamp: 17/Nov/2026 10:00:00
    const cleanTs = rawTs.split(' ')[0].replace(':', ' ');

    return {
      id: computeLineId(cleanTs, 'nginx-access', trimmed, idx),
      timestamp: cleanTs,
      level,
      subsystem: 'nginx-access',
      message: `${method} ${path} -> HTTP ${statusCode} (${bytes} B) from ${clientIp}`,
      raw: trimmed,
      httpStatus: statusCode,
      httpMethod: method
    };
  }

  // 3. Linux Kernel dmesg: [ 1234.567890] pci 0000:00:01.0: ... or [Tue Nov 17 06:45:12 2026] ...
  const dmesgMatch = trimmed.match(/^\[\s*([0-9.]+|[A-Za-z]{3}\s+[A-Za-z]{3}\s+\d+\s+[\d:]+\s+\d{4})\]\s*(?:([^:\[]+):\s*)?(.*)$/);
  if (dmesgMatch) {
    const ts = dmesgMatch[1];
    const sub = dmesgMatch[2] ? dmesgMatch[2].trim() : 'kernel';
    const msg = dmesgMatch[3] ? dmesgMatch[3].trim() : trimmed;
    const level = detectLogSeverity(trimmed);
    return {
      id: computeLineId(ts, sub, trimmed, idx),
      timestamp: ts,
      level,
      subsystem: sub,
      message: msg,
      raw: trimmed
    };
  }

  // 4. Standard RFC 3164 Syslog: "Nov 17 06:45:12 host subsystem[pid]: message"
  const syslogMatch = trimmed.match(/^([A-Z][a-z]{2}\s+\d+\s+\d+:\d+:\d+)\s+(\S+)\s+([^:\[]+)(?:\[(\d+)\])?:\s*(.*)$/);
  if (syslogMatch) {
    const ts = syslogMatch[1];
    const sub = syslogMatch[3].trim();
    const pid = syslogMatch[4];
    const msg = syslogMatch[5].trim();
    const level = detectLogSeverity(trimmed);
    return {
      id: computeLineId(ts, sub, trimmed, idx),
      timestamp: ts,
      level,
      subsystem: sub,
      pid,
      message: msg,
      raw: trimmed
    };
  }

  // 5. RFC 5424 ISO Timestamp: "2026-11-17T06:45:12.123+00:00 host subsystem[pid]: message"
  const isoMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2}T[\d:.]+)(?:[+-]\d{2}:?\d{2}|Z)?\s+\S+\s+([^:\[]+)(?:\[(\d+)\])?:\s*(.*)$/);
  if (isoMatch) {
    const ts = isoMatch[1].replace('T', ' ');
    const sub = isoMatch[2].trim();
    const pid = isoMatch[3];
    const msg = isoMatch[4].trim();
    const level = detectLogSeverity(trimmed);
    return {
      id: computeLineId(ts, sub, trimmed, idx),
      timestamp: ts,
      level,
      subsystem: sub,
      pid,
      message: msg,
      raw: trimmed
    };
  }

  // 6. Application Format: "2026-11-17 06:45:12 [LEVEL] [subsystem] message"
  const appMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2}\s+[\d:.]+)\s*(?:\[([A-Z]+)\])?\s*(?:\[([^\]]+)\])?\s*(.*)$/);
  if (appMatch) {
    const ts = appMatch[1];
    const sub = (appMatch[3] || 'app').trim();
    const msg = appMatch[4].trim();
    const level = detectLogSeverity(trimmed);
    return {
      id: computeLineId(ts, sub, trimmed, idx),
      timestamp: ts,
      level,
      subsystem: sub,
      message: msg,
      raw: trimmed
    };
  }

  // 7. Fallback with preserved message
  const level = detectLogSeverity(trimmed);
  return {
    id: computeLineId('general', 'system', trimmed, idx),
    timestamp: '—',
    level,
    subsystem: 'system',
    message: trimmed,
    raw: trimmed
  };
}

/**
 * Filter log entries with severity, regex/text search, subsystem match, and exclusion rules.
 */
export function filterLogEntries(entries: LogEntry[], options: LogFilterOptions): LogEntry[] {
  const {
    level = 'all',
    search = '',
    isRegex = false,
    subsystem = '',
    exclude = '',
    caseSensitive = false
  } = options;

  let compiledRegex: RegExp | null = null;
  if (search && isRegex) {
    try {
      compiledRegex = new RegExp(search, caseSensitive ? '' : 'i');
    } catch {
      // Return empty or fallback if regex invalid
      return [];
    }
  }

  const cleanSearch = caseSensitive ? search : search.toLowerCase();
  const cleanExclude = caseSensitive ? exclude : exclude.toLowerCase();
  const cleanSubsystem = subsystem.trim().toLowerCase();

  return entries.filter(log => {
    // 1. Level Filter
    if (level !== 'all' && log.level !== level) {
      return false;
    }

    // 2. Subsystem Filter
    if (cleanSubsystem && cleanSubsystem !== 'all' && log.subsystem.toLowerCase() !== cleanSubsystem) {
      return false;
    }

    // 3. Exclude Filter
    if (cleanExclude) {
      const matchExclude = caseSensitive
        ? log.message.includes(cleanExclude) || log.subsystem.includes(cleanExclude)
        : log.message.toLowerCase().includes(cleanExclude) || log.subsystem.toLowerCase().includes(cleanExclude);
      if (matchExclude) return false;
    }

    // 4. Search Filter
    if (search) {
      if (compiledRegex) {
        return (
          compiledRegex.test(log.message) ||
          compiledRegex.test(log.subsystem) ||
          (log.pid && compiledRegex.test(log.pid)) ||
          compiledRegex.test(log.raw)
        );
      }

      if (caseSensitive) {
        return (
          log.message.includes(cleanSearch) ||
          log.subsystem.includes(cleanSearch) ||
          (log.pid && log.pid.includes(cleanSearch)) ||
          log.raw.includes(cleanSearch)
        );
      }

      return (
        log.message.toLowerCase().includes(cleanSearch) ||
        log.subsystem.toLowerCase().includes(cleanSearch) ||
        (log.pid && log.pid.includes(cleanSearch)) ||
        log.raw.toLowerCase().includes(cleanSearch)
      );
    }

    return true;
  });
}

/**
 * Computes real-time telemetry metrics across the log buffer.
 * Provides breakdown percentages, top error subsystems, and anomaly spike detection.
 */
export function computeLogTelemetry(entries: LogEntry[]): LogTelemetry {
  const total = entries.length;
  let errorCount = 0;
  let warnCount = 0;
  let infoCount = 0;
  let debugCount = 0;
  const subsystemErrorCounts: Record<string, number> = {};

  for (const entry of entries) {
    if (entry.level === 'error') {
      errorCount++;
      const sub = entry.subsystem || 'system';
      subsystemErrorCounts[sub] = (subsystemErrorCounts[sub] || 0) + 1;
    } else if (entry.level === 'warn') {
      warnCount++;
    } else if (entry.level === 'debug') {
      debugCount++;
    } else {
      infoCount++;
    }
  }

  const errorPercentage = total > 0 ? Math.round((errorCount / total) * 100) : 0;
  const warnPercentage = total > 0 ? Math.round((warnCount / total) * 100) : 0;

  const topErrorSubsystems = Object.entries(subsystemErrorCounts)
    .map(([subsystem, count]) => ({ subsystem, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  const isSpike = errorPercentage >= 25 && errorCount >= 5;

  return {
    total,
    errorCount,
    warnCount,
    infoCount,
    debugCount,
    errorPercentage,
    warnPercentage,
    topErrorSubsystems,
    isSpike
  };
}

/**
 * Builds a secure, parameter-validated journalctl command.
 */
export function buildJournalCommand(options: JournalOptions): string {
  const parts: string[] = ['journalctl', '--no-pager'];

  const lines = Math.max(1, Math.min(10000, options.lines || 100));
  parts.push(`-n ${lines}`);

  if (options.boot) {
    parts.push('-b');
  }

  if (options.unit) {
    const cleanUnit = options.unit.trim().replace(/'/g, "'\\''");
    parts.push(`-u '${cleanUnit}'`);
  }

  if (options.priority) {
    const cleanPri = options.priority.trim().toLowerCase();
    const validPriorities = ['emerg', 'alert', 'crit', 'err', 'warning', 'notice', 'info', 'debug', '0', '1', '2', '3', '4', '5', '6', '7'];
    if (validPriorities.includes(cleanPri)) {
      parts.push(`-p '${cleanPri}'`);
    }
  }

  if (options.since) {
    const cleanSince = options.since.trim().replace(/'/g, "'\\''");
    parts.push(`--since '${cleanSince}'`);
  }

  if (options.grep) {
    const cleanGrep = options.grep.trim().replace(/'/g, "'\\''");
    parts.push(`-g '${cleanGrep}'`);
  }

  parts.push('2>&1');
  return parts.join(' ');
}

/**
 * Builds a safe dmesg kernel buffer command with journalctl -k fallback.
 */
export function buildDmesgCommand(lines: number = 200): string {
  const safeLines = Math.max(1, Math.min(10000, lines));
  return `dmesg -T 2>/dev/null | tail -n ${safeLines} || journalctl -k -n ${safeLines} --no-pager 2>&1`;
}

/**
 * Builds a safe tail command for reading a custom log file.
 */
export function buildTailLogCommand(path: string, lines: number = 200): string {
  const v = validateLogFilePath(path);
  if (!v.valid) {
    throw new Error(v.error);
  }

  const safeLines = Math.max(1, Math.min(10000, lines));
  const qPath = `'${path.trim().replace(/'/g, "'\\''")}'`;
  return `tail -n ${safeLines} -- ${qPath} 2>&1`;
}

/**
 * Exports log entries to structured JSON for SIEM, Loki, or Elasticsearch ingestion.
 */
export function exportLogsToJson(hostname: string, entries: LogEntry[], redact: boolean = true): string {
  const fmt = (s: string) => (redact ? redactSensitiveLogText(s) : s);
  const telemetry = computeLogTelemetry(entries);

  const payload = {
    host: hostname || 'unknown-host',
    exportedAt: new Date().toISOString(),
    summary: telemetry,
    entries: entries.map(e => ({
      id: e.id,
      timestamp: e.timestamp,
      level: e.level,
      subsystem: e.subsystem,
      pid: e.pid || null,
      message: fmt(e.message),
      raw: fmt(e.raw),
      httpStatus: e.httpStatus || null
    }))
  };

  return JSON.stringify(payload, null, 2);
}

/**
 * Exports log entries to standard CSV format.
 */
export function exportLogsToCsv(entries: LogEntry[], redact: boolean = true): string {
  const fmt = (s: string) => (redact ? redactSensitiveLogText(s) : s);
  const headers = ['ID', 'Timestamp', 'Level', 'Subsystem', 'PID', 'Message'];
  const lines: string[] = [headers.join(',')];

  for (const e of entries) {
    const row = [
      `"${e.id}"`,
      `"${e.timestamp}"`,
      `"${e.level.toUpperCase()}"`,
      `"${(e.subsystem || '').replace(/"/g, '""')}"`,
      `"${e.pid || ''}"`,
      `"${fmt(e.message || '').replace(/"/g, '""')}"`
    ];
    lines.push(row.join(','));
  }

  return lines.join('\n');
}

/**
 * Exports log entries to a standard .log plaintext file.
 */
export function exportLogsToPlaintext(entries: LogEntry[], redact: boolean = true): string {
  const fmt = (s: string) => (redact ? redactSensitiveLogText(s) : s);
  return entries
    .map(e => `[${e.timestamp}] [${e.level.toUpperCase()}] ${e.subsystem}${e.pid ? `[${e.pid}]` : ''}: ${fmt(e.message)}`)
    .join('\n');
}
