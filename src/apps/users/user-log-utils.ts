export interface UserLogEntry {
  id: string;
  type: 'login' | 'failed_login' | 'sudo' | 'auth' | 'lastlog' | 'lockout';
  timestamp: string;
  timeMs: number;
  username: string;
  sourceIp: string;
  terminal: string;
  action: string;
  details: string;
  status: 'success' | 'failed' | 'warning' | 'info';
  duration?: string;
  rawLine: string;
  isElevated?: boolean;
  authMethod?: 'publickey' | 'password' | 'interactive' | 'local' | 'system' | 'unknown';
  targetUser?: string;
  workingDir?: string;
  command?: string;
}

export interface UserLogMetrics {
  totalSessions: number;
  failedAttempts: number;
  sudoExecutions: number;
  uniqueUsers: number;
  mostActiveUser: string;
  topAttackingIps: Array<{ ip: string; count: number }>;
  securityAlertLevel: 'normal' | 'elevated' | 'critical';
  activeAccountsCount: number;
}

const DOW_REGEX = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/i;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}/;

/**
 * Parses multi-section user logs fetched from remote Linux server.
 * Supported sections: ===LAST===, ===LASTB===, ===SUDO===, ===SSHD===, ===LASTLOG===, ===FAILLOG===
 */
export function parseAllUserLogs(rawOutput: string, isElevated: boolean = false): UserLogEntry[] {
  if (!rawOutput || !rawOutput.trim()) return [];

  const entries: UserLogEntry[] = [];
  const sections = rawOutput.split(/===(LAST|LASTB|SUDO|SSHD|LASTLOG|FAILLOG)===/g);

  let currentSection = '';
  for (let i = 0; i < sections.length; i++) {
    const part = sections[i].trim();
    if (['LAST', 'LASTB', 'SUDO', 'SSHD', 'LASTLOG', 'FAILLOG'].includes(part)) {
      currentSection = part;
      continue;
    }

    if (!currentSection || !part) continue;

    switch (currentSection) {
      case 'LAST':
        entries.push(...parseLastOutput(part, isElevated));
        break;
      case 'LASTB':
        entries.push(...parseLastbOutput(part, isElevated));
        break;
      case 'SUDO':
        entries.push(...parseSudoOutput(part, isElevated));
        break;
      case 'SSHD':
        entries.push(...parseSshdOutput(part, isElevated));
        break;
      case 'LASTLOG':
        entries.push(...parseLastlogOutput(part, isElevated));
        break;
      case 'FAILLOG':
        entries.push(...parseFaillogOutput(part, isElevated));
        break;
    }
  }

  // Deduplicate entries that may appear in both wtmp/btmp and syslog/journalctl
  const seen = new Set<string>();
  const deduped: UserLogEntry[] = [];
  for (const entry of entries) {
    const approxSec = Math.floor(entry.timeMs / 5000);
    const key = `${entry.type}-${entry.username.toLowerCase()}-${approxSec}-${entry.action.slice(0, 35).toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(entry);
    }
  }

  // Sort descending by timeMs (latest first)
  deduped.sort((a, b) => b.timeMs - a.timeMs);
  return deduped;
}

/**
 * Parses Linux `last` command output
 * Handles local logins, remote logins with IP, full dates with years, and ISO formats.
 */
export function parseLastOutput(section: string, isElevated: boolean = false): UserLogEntry[] {
  const lines = section.split('\n');
  const entries: UserLogEntry[] = [];

  for (let idx = 0; idx < lines.length; idx++) {
    const rawLine = lines[idx].trim();
    if (!rawLine || rawLine.startsWith('wtmp begins') || rawLine.startsWith('btmp begins')) continue;

    const tokens = rawLine.split(/\s+/);
    if (tokens.length < 3) continue;

    const username = tokens[0];
    const terminal = tokens[1] || '';

    // Handle system reboot
    if (username === 'reboot') {
      const rest = tokens.slice(2).join(' ');
      const dateTokens = tokens.slice(2);
      const timeMs = parseTimestampFromTokens(dateTokens);
      entries.push({
        id: `last-boot-${idx}-${timeMs}`,
        type: 'login',
        username: 'system',
        terminal,
        sourceIp: 'kernel',
        action: 'System Boot / Restart',
        details: rest,
        status: 'info',
        timestamp: formatTimestampHuman(timeMs, dateTokens),
        timeMs,
        duration: rawLine.includes('still running') ? 'still running' : undefined,
        rawLine,
        isElevated,
        authMethod: 'system'
      });
      continue;
    }

    // Determine if column 2 is an IP or day-of-week (local console login)
    let sourceIp = 'local (console)';
    let dateStartIndex = 2;

    const token2 = tokens[2] || '';
    const isDow = DOW_REGEX.test(token2) || ISO_DATE_REGEX.test(token2);
    if (!isDow) {
      sourceIp = token2 === ':0' || token2.startsWith(':') ? 'Local X11 Display' : token2;
      dateStartIndex = 3;
    }

    const isStillLoggedIn = rawLine.includes('still logged in');
    const isStillRunning = rawLine.includes('still running');
    const isDown = rawLine.includes('down');
    const isCrash = rawLine.includes('crash');

    const durationMatch = rawLine.match(/\(([^)]+)\)\s*$/);
    const duration = isStillLoggedIn
      ? 'still logged in'
      : isStillRunning
        ? 'still running'
        : isDown
          ? 'system down'
          : isCrash
            ? 'crash'
            : durationMatch ? durationMatch[1] : undefined;

    const dateTokens = tokens.slice(dateStartIndex);
    const timeMs = parseTimestampFromTokens(dateTokens);

    entries.push({
      id: `last-${username}-${idx}-${timeMs}`,
      type: 'login',
      username,
      terminal,
      sourceIp,
      action: isStillLoggedIn ? 'Active Login Session' : 'User Session Logout',
      details: isStillLoggedIn ? 'Currently connected to host' : (duration ? `Session duration: ${duration}` : 'Session ended'),
      status: isStillLoggedIn ? 'success' : 'info',
      timestamp: formatTimestampHuman(timeMs, dateTokens),
      timeMs,
      duration,
      rawLine,
      isElevated,
      authMethod: sourceIp.includes('local') || sourceIp.includes('Display') ? 'local' : 'unknown'
    });
  }

  return entries;
}

/**
 * Parses Linux `lastb` command output (failed authentication attempts)
 * Extracts brute force attempts, invalid users, and offending source IPs.
 */
export function parseLastbOutput(section: string, isElevated: boolean = false): UserLogEntry[] {
  const lines = section.split('\n');
  const entries: UserLogEntry[] = [];

  for (let idx = 0; idx < lines.length; idx++) {
    const rawLine = lines[idx].trim();
    if (!rawLine || rawLine.startsWith('btmp begins')) continue;

    const tokens = rawLine.split(/\s+/);
    if (tokens.length < 3) continue;

    const username = tokens[0];
    const terminal = tokens[1] || '';

    let sourceIp = 'local (console)';
    let dateStartIndex = 2;

    const token2 = tokens[2] || '';
    const isDow = DOW_REGEX.test(token2) || ISO_DATE_REGEX.test(token2);
    if (!isDow) {
      sourceIp = token2 === ':0' ? 'Local Display' : token2;
      dateStartIndex = 3;
    }

    const dateTokens = tokens.slice(dateStartIndex);
    const timeMs = parseTimestampFromTokens(dateTokens);

    entries.push({
      id: `lastb-${username}-${idx}-${timeMs}`,
      type: 'failed_login',
      username,
      terminal,
      sourceIp,
      action: 'Failed Login (Invalid Credentials / Bad Password)',
      details: `Terminal: ${terminal} | Source Host: ${sourceIp}`,
      status: 'failed',
      timestamp: formatTimestampHuman(timeMs, dateTokens),
      timeMs,
      rawLine,
      isElevated
    });
  }

  return entries;
}

/**
 * Parses sudo audit execution logs from journalctl or auth.log / secure.
 * Correctly matches both `sudo:` and `sudo[PID]:`, extracts target user, directory, and command.
 */
export function parseSudoOutput(section: string, isElevated: boolean = false): UserLogEntry[] {
  const lines = section.split('\n');
  const entries: UserLogEntry[] = [];

  for (let idx = 0; idx < lines.length; idx++) {
    const rawLine = lines[idx].trim();
    if (!rawLine) continue;

    // Check if this line is a sudo log
    const hasSudo = /sudo(?:\[\d+\])?:/.test(rawLine);
    if (!hasSudo) continue;

    // Extract timestamp
    const dateMatch = extractSyslogTimestamp(rawLine);
    const timeMs = parseSyslogDate(dateMatch.raw);

    // Check for PAM authentication failure: `pam_unix(sudo:auth): authentication failure; ... user=ubuntu`
    if (rawLine.includes('authentication failure')) {
      const authUserMatch = rawLine.match(/user=([a-zA-Z0-9._-]+)/);
      const user = authUserMatch ? authUserMatch[1] : 'unknown';
      entries.push({
        id: `sudo-fail-${idx}-${timeMs}`,
        type: 'sudo',
        username: user,
        terminal: 'sudo:auth',
        sourceIp: 'localhost',
        action: 'Sudo Authentication Failure (Incorrect Password)',
        details: 'Attempted elevated command execution with invalid sudo password',
        status: 'failed',
        timestamp: dateMatch.formatted,
        timeMs,
        rawLine,
        isElevated
      });
      continue;
    }

    // Extract calling user: `sudo[PID]:   username :` or `sudo:   username :`
    const userMatch = rawLine.match(/sudo(?:\[\d+\])?:\s+([a-zA-Z0-9._-]+)\s*:/);
    const username = userMatch ? userMatch[1] : 'unknown';

    // Extract command: `COMMAND=(.*)`
    const cmdMatch = rawLine.match(/COMMAND=(.*)$/);
    const command = cmdMatch ? cmdMatch[1].trim() : 'sudo execution';

    // Extract TTY: `TTY=(.*?) ;`
    const ttyMatch = rawLine.match(/TTY=([^;\s]+)/);
    const terminal = ttyMatch ? ttyMatch[1] : 'pts';

    // Extract PWD: `PWD=(.*?) ;`
    const pwdMatch = rawLine.match(/PWD=([^;\s]+)/);
    const pwd = pwdMatch ? pwdMatch[1] : '~';

    // Extract target user: `USER=(.*?) ;`
    const targetUserMatch = rawLine.match(/USER=([^;\s]+)/);
    const targetUser = targetUserMatch ? targetUserMatch[1] : 'root';

    entries.push({
      id: `sudo-${username}-${idx}-${timeMs}`,
      type: 'sudo',
      username,
      terminal,
      sourceIp: 'localhost',
      action: `sudo ${command}`,
      details: `Target: ${targetUser} · Dir: ${pwd}`,
      status: 'warning',
      timestamp: dateMatch.formatted,
      timeMs,
      rawLine,
      isElevated,
      command,
      targetUser,
      workingDir: pwd
    });
  }

  return entries;
}

/**
 * Parses SSH daemon authentication logs (Accepted, Failed, Invalid user, Pre-auth disconnects)
 * Works across Ubuntu, Debian, CentOS, RHEL, Fedora, Rocky, Alpine, and Arch.
 */
export function parseSshdOutput(section: string, isElevated: boolean = false): UserLogEntry[] {
  const lines = section.split('\n');
  const entries: UserLogEntry[] = [];

  for (let idx = 0; idx < lines.length; idx++) {
    const rawLine = lines[idx].trim();
    if (!rawLine || !rawLine.includes('sshd')) continue;

    const dateMatch = extractSyslogTimestamp(rawLine);
    const timeMs = parseSyslogDate(dateMatch.raw);

    // 1. Accepted authentication
    if (rawLine.includes('Accepted')) {
      const match = rawLine.match(/Accepted\s+([a-zA-Z0-9_-]+)\s+for\s+([^\s]+)\s+from\s+([^\s]+)\s+port\s+(\d+)/i);
      if (match) {
        const authType = match[1];
        const username = match[2];
        const sourceIp = match[3];
        const port = match[4];

        entries.push({
          id: `sshd-acc-${username}-${idx}-${timeMs}`,
          type: 'auth',
          username,
          terminal: 'sshd',
          sourceIp,
          action: `SSH Login Accepted (${authType})`,
          details: `Port: ${port} | Auth Method: ${authType}`,
          status: 'success',
          timestamp: dateMatch.formatted,
          timeMs,
          rawLine,
          isElevated,
          authMethod: authType.toLowerCase().includes('publickey') ? 'publickey' : 'password'
        });
      }
      continue;
    }

    // 2. Failed authentication
    if (rawLine.includes('Failed')) {
      const match = rawLine.match(/Failed\s+([a-zA-Z0-9_-]+)\s+for\s+(?:invalid user\s+)?([^\s]+)\s+from\s+([^\s]+)\s+port\s+(\d+)/i);
      const isInvalidUser = rawLine.includes('invalid user');

      if (match) {
        const authType = match[1];
        const username = match[2];
        const sourceIp = match[3];
        const port = match[4];

        entries.push({
          id: `sshd-fail-${username}-${idx}-${timeMs}`,
          type: 'failed_login',
          username,
          terminal: 'sshd',
          sourceIp,
          action: isInvalidUser ? `Failed SSH: Invalid User (${username})` : `Failed SSH (${authType})`,
          details: `Source IP: ${sourceIp}:${port} | ${isInvalidUser ? 'Unknown User' : 'Bad Credentials'}`,
          status: 'failed',
          timestamp: dateMatch.formatted,
          timeMs,
          rawLine,
          isElevated,
          authMethod: authType.toLowerCase().includes('publickey') ? 'publickey' : 'password'
        });
      }
      continue;
    }

    // 3. Invalid user scan: `Invalid user guest from 203.0.113.4 port 43211`
    if (rawLine.includes('Invalid user')) {
      const match = rawLine.match(/Invalid user\s+([^\s]+)\s+from\s+([^\s]+)\s+port\s+(\d+)/i);
      if (match) {
        const username = match[1];
        const sourceIp = match[2];
        const port = match[3];

        entries.push({
          id: `sshd-invalid-${username}-${idx}-${timeMs}`,
          type: 'failed_login',
          username,
          terminal: 'sshd',
          sourceIp,
          action: `Failed SSH: Non-Existent User (${username})`,
          details: `Remote Scanner IP: ${sourceIp}:${port}`,
          status: 'failed',
          timestamp: dateMatch.formatted,
          timeMs,
          rawLine,
          isElevated
        });
      }
      continue;
    }

    // 4. Preauth intrusion attempts: `Connection closed by authenticating user root 203.0.113.4 port 54321 [preauth]`
    if (rawLine.includes('Connection closed by authenticating user') || rawLine.includes('maximum authentication attempts exceeded')) {
      const userMatch = rawLine.match(/user\s+([^\s]+)\s+([0-9a-fA-F.:]+)\s+port\s+(\d+)/i);
      if (userMatch) {
        const username = userMatch[1];
        const sourceIp = userMatch[2];
        const port = userMatch[3];

        entries.push({
          id: `sshd-preauth-${username}-${idx}-${timeMs}`,
          type: 'failed_login',
          username,
          terminal: 'sshd',
          sourceIp,
          action: 'SSH Intrusion / Auth Exceeded',
          details: `Closed connection from ${sourceIp}:${port} [preauth]`,
          status: 'failed',
          timestamp: dateMatch.formatted,
          timeMs,
          rawLine,
          isElevated
        });
      }
      continue;
    }
  }

  return entries;
}

/**
 * Parses Linux `lastlog` table
 * Handles missing `From` column on local logins and formatted date tokens.
 */
export function parseLastlogOutput(section: string, isElevated: boolean = false): UserLogEntry[] {
  const lines = section.split('\n');
  const entries: UserLogEntry[] = [];

  for (let idx = 0; idx < lines.length; idx++) {
    const rawLine = lines[idx].trim();
    if (!rawLine || rawLine.startsWith('Username')) continue;

    const username = rawLine.split(/\s+/)[0];
    if (!username) continue;

    if (rawLine.includes('**Never logged in**')) {
      entries.push({
        id: `lastlog-${username}-${idx}`,
        type: 'lastlog',
        username,
        terminal: '-',
        sourceIp: '-',
        action: 'Never Logged In',
        details: 'System/Service or newly provisioned account with no interactive session',
        status: 'info',
        timestamp: 'Never',
        timeMs: 0,
        rawLine,
        isElevated
      });
    } else {
      const tokens = rawLine.split(/\s+/);
      const terminal = tokens[1] || '';
      let sourceIp = 'local';
      let dateStartIndex = 2;

      const token2 = tokens[2] || '';
      const isDow = DOW_REGEX.test(token2) || ISO_DATE_REGEX.test(token2);
      if (!isDow) {
        sourceIp = token2;
        dateStartIndex = 3;
      }

      const dateStr = tokens.slice(dateStartIndex).join(' ');
      const parsedMs = Date.parse(dateStr) || (Date.now() - idx * 86400000);

      entries.push({
        id: `lastlog-${username}-${idx}`,
        type: 'lastlog',
        username,
        terminal,
        sourceIp: sourceIp === ':0' ? 'Local Display' : sourceIp,
        action: 'Last Recorded Login',
        details: `From: ${sourceIp} on ${terminal}`,
        status: 'success',
        timestamp: dateStr || 'Recorded',
        timeMs: parsedMs,
        rawLine,
        isElevated
      });
    }
  }

  return entries;
}

/**
 * Parses Linux `faillog -a` table
 * Shows accounts with failed login counters and lockout thresholds.
 */
export function parseFaillogOutput(section: string, isElevated: boolean = false): UserLogEntry[] {
  const lines = section.split('\n');
  const entries: UserLogEntry[] = [];

  for (let idx = 0; idx < lines.length; idx++) {
    const rawLine = lines[idx].trim();
    if (!rawLine || rawLine.startsWith('Login') || rawLine.startsWith('Username')) continue;

    const tokens = rawLine.split(/\s+/);
    if (tokens.length < 3) continue;

    const username = tokens[0];
    const failures = parseInt(tokens[1], 10);
    const maxThreshold = parseInt(tokens[2], 10);

    // Only record if failures > 0
    if (!isNaN(failures) && failures > 0) {
      const isLocked = maxThreshold > 0 && failures >= maxThreshold;
      const latest = tokens.slice(3).join(' ') || 'Recorded in faillog';

      entries.push({
        id: `faillog-${username}-${idx}`,
        type: 'lockout',
        username,
        terminal: 'pam_tally',
        sourceIp: 'pam',
        action: isLocked ? `Account Locked (${failures} failed attempts)` : `Authentication Failures (${failures})`,
        details: `Failed count: ${failures} / Max: ${maxThreshold || 'unlimited'} · Latest: ${latest}`,
        status: isLocked ? 'failed' : 'warning',
        timestamp: latest,
        timeMs: Date.now() - (idx * 60000),
        rawLine,
        isElevated
      });
    }
  }

  return entries;
}

/**
 * Computes high-level security metrics from parsed user logs
 */
export function calculateUserLogMetrics(entries: UserLogEntry[]): UserLogMetrics {
  let totalSessions = 0;
  let failedAttempts = 0;
  let sudoExecutions = 0;
  const userCountMap = new Map<string, number>();
  const attackerIpMap = new Map<string, number>();

  for (const entry of entries) {
    if (entry.type === 'login' && entry.username !== 'system') {
      totalSessions++;
    }
    if (entry.type === 'failed_login' || entry.type === 'lockout') {
      failedAttempts++;
      if (entry.sourceIp && !entry.sourceIp.includes('local') && entry.sourceIp !== '-' && entry.sourceIp !== 'localhost') {
        attackerIpMap.set(entry.sourceIp, (attackerIpMap.get(entry.sourceIp) || 0) + 1);
      }
    }
    if (entry.type === 'sudo') {
      sudoExecutions++;
    }

    if (entry.username && entry.username !== 'system' && entry.username !== 'reboot') {
      userCountMap.set(entry.username, (userCountMap.get(entry.username) || 0) + 1);
    }
  }

  let mostActiveUser = 'None';
  let maxCount = 0;
  for (const [u, count] of userCountMap.entries()) {
    if (count > maxCount) {
      maxCount = count;
      mostActiveUser = `${u} (${count})`;
    }
  }

  // Top attacking IPs
  const topAttackingIps = Array.from(attackerIpMap.entries())
    .map(([ip, count]) => ({ ip, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 3);

  const securityAlertLevel = failedAttempts >= 10
    ? 'critical'
    : failedAttempts > 0
      ? 'elevated'
      : 'normal';

  return {
    totalSessions,
    failedAttempts,
    sudoExecutions,
    uniqueUsers: userCountMap.size,
    mostActiveUser: mostActiveUser === 'None' ? '-' : mostActiveUser,
    topAttackingIps,
    securityAlertLevel,
    activeAccountsCount: userCountMap.size
  };
}

/**
 * Formats user log entries into standard CSV text for enterprise reporting
 */
export function exportUserLogsToCsv(entries: UserLogEntry[]): string {
  const header = ['Type', 'User', 'Action', 'Terminal', 'Source IP', 'Timestamp', 'Status', 'Elevated', 'Details'];
  const rows = entries.map(e => [
    `"${e.type}"`,
    `"${e.username}"`,
    `"${(e.action || '').replace(/"/g, '""')}"`,
    `"${e.terminal || ''}"`,
    `"${e.sourceIp || ''}"`,
    `"${e.timestamp || ''}"`,
    `"${e.status || ''}"`,
    `"${e.isElevated ? 'Yes' : 'No'}"`,
    `"${(e.details || '').replace(/"/g, '""')}"`
  ]);

  return [header.join(','), ...rows.map(r => r.join(','))].join('\n');
}

/**
 * Exports user log entries as formatted JSON
 */
export function exportUserLogsToJson(entries: UserLogEntry[], metadata?: any): string {
  return JSON.stringify({
    reportDate: new Date().toISOString(),
    totalEntries: entries.length,
    metadata,
    entries
  }, null, 2);
}

// ----------------- Helpers -----------------

/**
 * Extracts syslog or ISO timestamp from the beginning of a log line
 */
function extractSyslogTimestamp(rawLine: string): { raw: string; formatted: string } {
  // 1. ISO 8601: `2026-11-29T17:35:10.123+00:00`
  const isoMatch = rawLine.match(/^(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[+-]\d{2}:?\d{2}|Z)?)/);
  if (isoMatch) {
    const raw = isoMatch[1];
    try {
      const d = new Date(raw);
      if (!isNaN(d.getTime())) {
        return { raw, formatted: d.toLocaleString() };
      }
    } catch {}
    return { raw, formatted: raw };
  }

  // 2. BSD syslog: `Nov 29 17:35:10`
  const bsdMatch = rawLine.match(/^([A-Za-z]{3}\s+\d+\s+\d{2}:\d{2}:\d{2})/);
  if (bsdMatch) {
    return { raw: bsdMatch[1], formatted: bsdMatch[1] };
  }

  return { raw: 'Recent', formatted: 'Recent' };
}

/**
 * Parses syslog date string into epoch milliseconds
 */
function parseSyslogDate(dateStr: string): number {
  if (!dateStr || dateStr === 'Recent') return Date.now();
  try {
    // If ISO string
    if (dateStr.includes('-')) {
      const parsed = Date.parse(dateStr);
      if (!isNaN(parsed)) return parsed;
    }

    // BSD syslog: `Nov 29 17:35:10`
    const now = new Date();
    const curYear = now.getFullYear();
    const full = `${dateStr} ${curYear}`;
    const parsed = Date.parse(full);
    if (!isNaN(parsed)) {
      // If parsed date is > 30 days in the future, it must be from last year
      if (parsed - now.getTime() > 30 * 86400000) {
        const lastYear = `${dateStr} ${curYear - 1}`;
        return Date.parse(lastYear) || parsed;
      }
      return parsed;
    }
  } catch {}
  return Date.now();
}

/**
 * Estimates epoch milliseconds from `last` / `lastb` date tokens
 */
function parseTimestampFromTokens(tokens: string[]): number {
  if (!tokens || tokens.length === 0) return Date.now();
  try {
    // If first token is ISO: `2026-11-29T...`
    if (ISO_DATE_REGEX.test(tokens[0])) {
      const p = Date.parse(tokens[0]);
      if (!isNaN(p)) return p;
    }

    // Look for explicit 4-digit year in tokens e.g. ["Sun", "Nov", "29", "17:30:00", "2026"]
    const yearToken = tokens.find(t => /^\d{4}$/.test(t));
    if (yearToken && tokens.length >= 4) {
      const str = tokens.slice(0, 5).join(' ');
      const p = Date.parse(str);
      if (!isNaN(p)) return p;
    }

    // Standard tokens e.g. ["Sun", "Nov", "29", "17:30"]
    const now = new Date();
    const curYear = now.getFullYear();
    const str = tokens.slice(0, 4).join(' ');
    const full = `${str} ${curYear}`;
    const p = Date.parse(full);
    if (!isNaN(p)) {
      if (p - now.getTime() > 30 * 86400000) {
        return Date.parse(`${str} ${curYear - 1}`) || p;
      }
      return p;
    }
  } catch {}
  return Date.now();
}

/**
 * Formats timestamp for display in UI
 */
function formatTimestampHuman(timeMs: number, tokens: string[]): string {
  if (timeMs && timeMs > 0 && timeMs !== Date.now()) {
    try {
      const d = new Date(timeMs);
      return d.toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        year: 'numeric'
      });
    } catch {}
  }
  if (tokens && tokens.length >= 4) {
    return tokens.slice(0, 4).join(' ');
  }
  return tokens.join(' ') || 'Recent';
}
