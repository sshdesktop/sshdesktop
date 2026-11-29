export interface UserLogEntry {
  id: string;
  type: 'login' | 'failed_login' | 'sudo' | 'auth' | 'lastlog';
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
}

export interface UserLogMetrics {
  totalSessions: number;
  failedAttempts: number;
  sudoExecutions: number;
  uniqueUsers: number;
  mostActiveUser: string;
}

/**
 * Parses multi-section user logs fetched from remote Linux server.
 * Sections: ===LAST===, ===LASTB===, ===SUDO===, ===SSHD===, ===LASTLOG===
 */
export function parseAllUserLogs(rawOutput: string): UserLogEntry[] {
  if (!rawOutput || !rawOutput.trim()) return [];

  const entries: UserLogEntry[] = [];
  const sections = rawOutput.split(/===(LAST|LASTB|SUDO|SSHD|LASTLOG)===/g);

  let currentSection = '';
  for (let i = 0; i < sections.length; i++) {
    const part = sections[i].trim();
    if (['LAST', 'LASTB', 'SUDO', 'SSHD', 'LASTLOG'].includes(part)) {
      currentSection = part;
      continue;
    }

    if (!currentSection || !part) continue;

    switch (currentSection) {
      case 'LAST':
        entries.push(...parseLastOutput(part));
        break;
      case 'LASTB':
        entries.push(...parseLastbOutput(part));
        break;
      case 'SUDO':
        entries.push(...parseSudoOutput(part));
        break;
      case 'SSHD':
        entries.push(...parseSshdOutput(part));
        break;
      case 'LASTLOG':
        entries.push(...parseLastlogOutput(part));
        break;
    }
  }

  // Deduplicate and sort descending by timeMs
  const seen = new Set<string>();
  const deduped: UserLogEntry[] = [];
  for (const entry of entries) {
    const key = `${entry.type}-${entry.username}-${entry.timestamp}-${entry.action}`;
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(entry);
    }
  }

  deduped.sort((a, b) => b.timeMs - a.timeMs);
  return deduped;
}

/**
 * Parses Linux `last` command output
 * Example: ubuntu   pts/0   192.168.1.50   Sun Nov 29 17:30   still logged in
 * Example: root     pts/1   10.0.0.1       Sun Nov 29 14:15 - 15:30  (01:15)
 */
export function parseLastOutput(section: string): UserLogEntry[] {
  const lines = section.split('\n');
  const entries: UserLogEntry[] = [];

  for (let idx = 0; idx < lines.length; idx++) {
    const rawLine = lines[idx].trim();
    if (!rawLine || rawLine.startsWith('wtmp begins') || rawLine.startsWith('btmp begins')) continue;

    // Tokens split by whitespace
    const tokens = rawLine.split(/\s+/);
    if (tokens.length < 4) continue;

    const username = tokens[0];
    const terminal = tokens[1] || '';
    const sourceIp = tokens[2] || '';

    // Handle special system boot line
    if (username === 'reboot') {
      const rest = tokens.slice(3).join(' ');
      entries.push({
        id: `last-boot-${idx}-${Date.now()}`,
        type: 'login',
        username: 'system',
        terminal,
        sourceIp: 'kernel',
        action: 'System Boot / Restart',
        details: rest,
        status: 'info',
        timestamp: parseDateFromTokens(tokens.slice(3)),
        timeMs: parseTimestampMs(tokens.slice(3)),
        duration: rawLine.includes('still running') ? 'still running' : undefined,
        rawLine
      });
      continue;
    }

    const isStillLoggedIn = rawLine.includes('still logged in');
    const durationMatch = rawLine.match(/\(([^)]+)\)\s*$/);
    const duration = isStillLoggedIn ? 'still logged in' : (durationMatch ? durationMatch[1] : undefined);

    const timeTokens = tokens.slice(3);
    const timeMs = parseTimestampMs(timeTokens);

    entries.push({
      id: `last-${username}-${idx}-${timeMs}`,
      type: 'login',
      username,
      terminal,
      sourceIp: sourceIp === ':0' || sourceIp.startsWith(':') ? 'Local X11 Display' : sourceIp,
      action: isStillLoggedIn ? 'Active Login Session' : 'User Session Logout',
      details: isStillLoggedIn ? 'Currently connected' : (duration ? `Duration: ${duration}` : 'Session ended'),
      status: isStillLoggedIn ? 'success' : 'info',
      timestamp: parseDateFromTokens(timeTokens),
      timeMs,
      duration,
      rawLine
    });
  }

  return entries;
}

/**
 * Parses Linux `lastb` command output (failed login attempts)
 * Example: admin   ssh:notty   203.0.113.4   Sun Nov 29 16:45 - 16:45  (00:00)
 */
export function parseLastbOutput(section: string): UserLogEntry[] {
  const lines = section.split('\n');
  const entries: UserLogEntry[] = [];

  for (let idx = 0; idx < lines.length; idx++) {
    const rawLine = lines[idx].trim();
    if (!rawLine || rawLine.startsWith('btmp begins')) continue;

    const tokens = rawLine.split(/\s+/);
    if (tokens.length < 4) continue;

    const username = tokens[0];
    const terminal = tokens[1] || '';
    const sourceIp = tokens[2] || '';
    const timeTokens = tokens.slice(3);
    const timeMs = parseTimestampMs(timeTokens);

    entries.push({
      id: `lastb-${username}-${idx}-${timeMs}`,
      type: 'failed_login',
      username,
      terminal,
      sourceIp: sourceIp === ':0' ? 'Local Display' : sourceIp,
      action: 'Failed Login (Invalid User/Password)',
      details: `Source: ${sourceIp} | Terminal: ${terminal}`,
      status: 'failed',
      timestamp: parseDateFromTokens(timeTokens),
      timeMs,
      rawLine
    });
  }

  return entries;
}

/**
 * Parses sudo audit execution logs from journalctl or auth.log
 * Example: Nov 29 17:35:10 host sudo:   ubuntu : TTY=pts/0 ; PWD=/home/ubuntu ; USER=root ; COMMAND=/bin/systemctl restart nginx
 */
export function parseSudoOutput(section: string): UserLogEntry[] {
  const lines = section.split('\n');
  const entries: UserLogEntry[] = [];

  for (let idx = 0; idx < lines.length; idx++) {
    const rawLine = lines[idx].trim();
    if (!rawLine || !rawLine.includes('sudo:')) continue;

    // Extract calling user: `sudo:   username :`
    const userMatch = rawLine.match(/sudo:\s+([a-zA-Z0-9._-]+)\s*:/);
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

    // Extract syslog timestamp: `Nov 29 17:35:10`
    const dateMatch = rawLine.match(/^([A-Za-z]{3}\s+\d+\s+\d{2}:\d{2}:\d{2})/);
    const timestamp = dateMatch ? dateMatch[1] : 'Recent';
    const timeMs = parseSyslogDate(timestamp);

    entries.push({
      id: `sudo-${username}-${idx}-${timeMs}`,
      type: 'sudo',
      username,
      terminal,
      sourceIp: 'localhost',
      action: `sudo ${command}`,
      details: `Target: ${targetUser} · Directory: ${pwd}`,
      status: 'warning',
      timestamp,
      timeMs,
      rawLine
    });
  }

  return entries;
}

/**
 * Parses SSH daemon authentication logs (Accepted, Failed, Invalid user)
 * Example: Nov 29 17:30:00 host sshd[1234]: Accepted publickey for ubuntu from 192.168.1.50 port 54321 ssh2
 * Example: Nov 29 16:45:00 host sshd[1200]: Failed password for invalid user admin from 203.0.113.4 port 43210 ssh2
 */
export function parseSshdOutput(section: string): UserLogEntry[] {
  const lines = section.split('\n');
  const entries: UserLogEntry[] = [];

  for (let idx = 0; idx < lines.length; idx++) {
    const rawLine = lines[idx].trim();
    if (!rawLine || !rawLine.includes('sshd')) continue;

    const dateMatch = rawLine.match(/^([A-Za-z]{3}\s+\d+\s+\d{2}:\d{2}:\d{2})/);
    const timestamp = dateMatch ? dateMatch[1] : 'Recent';
    const timeMs = parseSyslogDate(timestamp);

    if (rawLine.includes('Accepted')) {
      const authMatch = rawLine.match(/Accepted\s+(publickey|password|keyboard-interactive)\s+for\s+([^\s]+)\s+from\s+([^\s]+)\s+port\s+(\d+)/);
      if (authMatch) {
        const authType = authMatch[1];
        const username = authMatch[2];
        const sourceIp = authMatch[3];
        const port = authMatch[4];

        entries.push({
          id: `sshd-acc-${username}-${idx}-${timeMs}`,
          type: 'auth',
          username,
          terminal: 'sshd',
          sourceIp,
          action: `SSH Login Accepted (${authType})`,
          details: `Port: ${port} | Auth: ${authType}`,
          status: 'success',
          timestamp,
          timeMs,
          rawLine
        });
      }
    } else if (rawLine.includes('Failed')) {
      const failMatch = rawLine.match(/Failed\s+(publickey|password|keyboard-interactive)\s+for\s+(?:invalid user\s+)?([^\s]+)\s+from\s+([^\s]+)\s+port\s+(\d+)/);
      const isInvalidUser = rawLine.includes('invalid user');
      if (failMatch) {
        const authType = failMatch[1];
        const username = failMatch[2];
        const sourceIp = failMatch[3];
        const port = failMatch[4];

        entries.push({
          id: `sshd-fail-${username}-${idx}-${timeMs}`,
          type: 'failed_login',
          username,
          terminal: 'sshd',
          sourceIp,
          action: isInvalidUser ? 'Failed SSH (Invalid User)' : `Failed SSH (${authType})`,
          details: `Remote IP: ${sourceIp} | Port: ${port}`,
          status: 'failed',
          timestamp,
          timeMs,
          rawLine
        });
      }
    }
  }

  return entries;
}

/**
 * Parses Linux `lastlog` table
 * Example: Username   Port   From             Latest
 * Example: ubuntu     pts/0  192.168.1.50     Sun Nov 29 17:30:00 +0000 2026
 * Example: daemon                             **Never logged in**
 */
export function parseLastlogOutput(section: string): UserLogEntry[] {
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
        details: 'System/Service account with no interactive login recorded',
        status: 'info',
        timestamp: 'Never',
        timeMs: 0,
        rawLine
      });
    } else {
      const tokens = rawLine.split(/\s+/);
      const terminal = tokens[1] || '';
      const sourceIp = tokens[2] || '';
      const dateStr = tokens.slice(3).join(' ');
      const parsedMs = Date.parse(dateStr) || (Date.now() - idx * 86400000);

      entries.push({
        id: `lastlog-${username}-${idx}`,
        type: 'lastlog',
        username,
        terminal,
        sourceIp,
        action: 'Last Recorded Login',
        details: `From: ${sourceIp || 'local'} on ${terminal}`,
        status: 'success',
        timestamp: dateStr || 'Recorded',
        timeMs: parsedMs,
        rawLine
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

  for (const entry of entries) {
    if (entry.type === 'login' && entry.username !== 'system') {
      totalSessions++;
    }
    if (entry.type === 'failed_login') {
      failedAttempts++;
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

  return {
    totalSessions,
    failedAttempts,
    sudoExecutions,
    uniqueUsers: userCountMap.size,
    mostActiveUser: mostActiveUser === 'None' ? '-' : mostActiveUser
  };
}

/**
 * Formats user log entries into standard CSV text for enterprise reporting
 */
export function exportUserLogsToCsv(entries: UserLogEntry[]): string {
  const header = ['Type', 'User', 'Action', 'Terminal', 'Source IP', 'Timestamp', 'Status', 'Details'];
  const rows = entries.map(e => [
    `"${e.type}"`,
    `"${e.username}"`,
    `"${e.action.replace(/"/g, '""')}"`,
    `"${e.terminal}"`,
    `"${e.sourceIp}"`,
    `"${e.timestamp}"`,
    `"${e.status}"`,
    `"${e.details.replace(/"/g, '""')}"`
  ]);

  return [header.join(','), ...rows.map(r => r.join(','))].join('\n');
}

/**
 * Helper to parse human date string from `last` tokens
 */
function parseDateFromTokens(tokens: string[]): string {
  // Looks like: ["Sun", "Nov", "29", "17:30", ...]
  if (tokens.length >= 4) {
    return tokens.slice(0, 4).join(' ');
  }
  return tokens.join(' ') || 'Recent';
}

/**
 * Helper to estimate timestamp milliseconds for sorting
 */
function parseTimestampMs(tokens: string[]): number {
  try {
    const now = new Date();
    const str = tokens.slice(0, 4).join(' ');
    // Attempt standard parse with current year
    const full = `${str} ${now.getFullYear()}`;
    const parsed = Date.parse(full);
    if (!isNaN(parsed)) return parsed;
  } catch {}
  return Date.now();
}

/**
 * Helper to parse syslog timestamp e.g. "Nov 29 17:35:10"
 */
function parseSyslogDate(dateStr: string): number {
  try {
    const now = new Date();
    const full = `${dateStr} ${now.getFullYear()}`;
    const parsed = Date.parse(full);
    if (!isNaN(parsed)) return parsed;
  } catch {}
  return Date.now();
}
