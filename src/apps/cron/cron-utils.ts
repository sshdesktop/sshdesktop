/**
 * Cron Task Studio - Enterprise Utility Suite
 * 
 * Provides POSIX-compliant 5-field cron parsing, human-readable explanations,
 * syntax validation, next execution calculation, security analysis, and safe
 * crontab file serialization with backup and flock locks.
 */

export interface CronValidationResult {
  valid: boolean;
  error?: string;
  field?: 'minute' | 'hour' | 'dom' | 'month' | 'dow' | 'format';
}

export interface ParsedCronJob {
  id: string;
  lineNumber: number;
  schedule: string;
  human: string;
  command: string;
  user: string;
  enabled: boolean;
  comment?: string;
  nextRuns: Date[];
  securityRisk: 'low' | 'medium' | 'high';
  securityWarnings: string[];
  source?: string;
}

export interface ParsedCrontabResult {
  jobs: ParsedCronJob[];
  envVars: Array<{ key: string; value: string; line: number }>;
  comments: Array<{ text: string; line: number }>;
  totalLines: number;
}

const MONTH_NAMES: Record<string, number> = {
  JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6,
  JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12
};

const DAY_NAMES: Record<string, number> = {
  SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6
};

/**
 * Validates a single cron sub-expression field (e.g. "1-5", every 15, "1,15,30").
 */
function validateSubField(
  val: string,
  min: number,
  max: number,
  nameMap?: Record<string, number>
): boolean {
  if (val === '*' || val === '?') return true;

  // Step expressions like */5 or 1-30/5
  if (val.includes('/')) {
    const [rangePart, stepPart] = val.split('/');
    if (!stepPart || !/^\d+$/.test(stepPart)) return false;
    const step = parseInt(stepPart, 10);
    if (step <= 0 || step > max) return false;
    if (rangePart === '*' || rangePart === '') return true;
    return validateSubField(rangePart, min, max, nameMap);
  }

  // Lists like 1,2,5
  if (val.includes(',')) {
    const items = val.split(',');
    return items.every(item => validateSubField(item.trim(), min, max, nameMap));
  }

  // Ranges like 1-5 or MON-FRI
  if (val.includes('-')) {
    const [startStr, endStr] = val.split('-');
    if (!startStr || !endStr) return false;
    const start = resolveFieldNum(startStr, nameMap);
    const end = resolveFieldNum(endStr, nameMap);
    if (start === null || end === null) return false;
    return start >= min && end <= max && start <= end;
  }

  // Single number or alias
  const num = resolveFieldNum(val, nameMap);
  if (num === null) return false;
  return num >= min && num <= max;
}

function resolveFieldNum(val: string, nameMap?: Record<string, number>): number | null {
  const upper = val.toUpperCase().trim();
  if (nameMap && upper in nameMap) {
    return nameMap[upper];
  }
  if (/^\d+$/.test(val)) {
    return parseInt(val, 10);
  }
  return null;
}

/**
 * Validates standard 5-part POSIX cron expression or recognized shorthand aliases.
 */
export function validateCronExpression(schedule: string): CronValidationResult {
  const s = (schedule || '').trim();
  if (!s) {
    return { valid: false, error: 'Cron expression cannot be empty.', field: 'format' };
  }

  // Reject dangerous shell control characters or injection payloads
  if (/[\r\n\0;&|`$]/.test(s)) {
    return { valid: false, error: 'Cron expression contains illegal control characters or metacharacters.', field: 'format' };
  }

  // Shorthand aliases
  const aliases = ['@reboot', '@yearly', '@annually', '@monthly', '@weekly', '@daily', '@midnight', '@hourly'];
  if (aliases.includes(s.toLowerCase())) {
    return { valid: true };
  }

  const parts = s.split(/\s+/);
  if (parts.length !== 5) {
    return {
      valid: false,
      error: `Expected exactly 5 fields (Minute Hour Day-of-Month Month Day-of-Week), but found ${parts.length}.`,
      field: 'format'
    };
  }

  const [min, hour, dom, mon, dow] = parts;

  // Minute (0 - 59)
  if (!validateSubField(min, 0, 59)) {
    return { valid: false, error: `Invalid Minute field '${min}'. Must be between 0 and 59, or valid range/step.`, field: 'minute' };
  }

  // Hour (0 - 23)
  if (!validateSubField(hour, 0, 23)) {
    return { valid: false, error: `Invalid Hour field '${hour}'. Must be between 0 and 23, or valid range/step.`, field: 'hour' };
  }

  // Day of Month (1 - 31)
  if (!validateSubField(dom, 1, 31)) {
    return { valid: false, error: `Invalid Day-of-Month field '${dom}'. Must be between 1 and 31.`, field: 'dom' };
  }

  // Month (1 - 12 or JAN-DEC)
  if (!validateSubField(mon, 1, 12, MONTH_NAMES)) {
    return { valid: false, error: `Invalid Month field '${mon}'. Must be 1-12 or JAN-DEC.`, field: 'month' };
  }

  // Day of Week (0 - 7 or SUN-SAT, where 0 and 7 are Sunday)
  if (!validateSubField(dow, 0, 7, DAY_NAMES)) {
    return { valid: false, error: `Invalid Day-of-Week field '${dow}'. Must be 0-7 (0/7=Sun) or SUN-SAT.`, field: 'dow' };
  }

  return { valid: true };
}

/**
 * Translates a cron schedule into clear, human-readable English.
 */
export function humanizeCron(schedule: string): string {
  const s = (schedule || '').trim();
  if (!s) return 'No schedule specified';

  const lower = s.toLowerCase();
  if (lower === '@reboot') return 'Once at system boot (@reboot)';
  if (lower === '@hourly' || s === '0 * * * *') return 'Hourly at minute :00';
  if (lower === '@daily' || lower === '@midnight' || s === '0 0 * * *') return 'Daily at midnight (00:00)';
  if (lower === '@weekly' || s === '0 0 * * 0' || s === '0 0 * * 7') return 'Weekly on Sunday at 00:00';
  if (lower === '@monthly' || s === '0 0 1 * *') return 'Monthly on the 1st at 00:00';
  if (lower === '@yearly' || lower === '@annually' || s === '0 0 1 1 *') return 'Yearly on Jan 1st at 00:00';

  const parts = s.split(/\s+/);
  if (parts.length < 5) return `Custom: ${s}`;

  const [min, hour, dom, mon, dow] = parts;

  // Every N minutes
  if (min === '*' && hour === '*' && dom === '*' && mon === '*' && dow === '*') {
    return 'Every minute';
  }
  if (min.startsWith('*/') && hour === '*' && dom === '*' && mon === '*' && dow === '*') {
    return `Every ${min.slice(2)} minutes`;
  }

  // Every N hours
  if (min === '0' && hour.startsWith('*/') && dom === '*' && mon === '*' && dow === '*') {
    return `Every ${hour.slice(2)} hours on the hour`;
  }

  const dowLabels: Record<string, string> = {
    '0': 'Sun', '1': 'Mon', '2': 'Tue', '3': 'Wed', '4': 'Thu', '5': 'Fri', '6': 'Sat', '7': 'Sun',
    'SUN': 'Sun', 'MON': 'Mon', 'TUE': 'Tue', 'WED': 'Wed', 'THU': 'Thu', 'FRI': 'Fri', 'SAT': 'Sat'
  };

  // Specific daily times
  if (/^\d+$/.test(min) && /^\d+$/.test(hour)) {
    const timeStr = `${hour.padStart(2, '0')}:${min.padStart(2, '0')}`;

    if (dom === '*' && mon === '*' && dow === '*') {
      return `Daily at ${timeStr}`;
    }

    if (dom === '*' && mon === '*' && (dow === '1-5' || dow.toUpperCase() === 'MON-FRI')) {
      return `Weekdays (Mon–Fri) at ${timeStr}`;
    }

    if (dom === '*' && mon === '*' && (dow === '6,0' || dow === '0,6' || dow.toUpperCase() === 'SAT,SUN')) {
      return `Weekends (Sat & Sun) at ${timeStr}`;
    }

    if (dom === '*' && mon === '*' && dow in dowLabels) {
      return `Weekly on ${dowLabels[dow]} at ${timeStr}`;
    }

    if (dom !== '*' && mon === '*' && dow === '*') {
      return `Monthly on day ${dom} at ${timeStr}`;
    }

    if (dom === '1' && mon.startsWith('*/3') && dow === '*') {
      return `Quarterly on the 1st at ${timeStr}`;
    }

    if (dom !== '*' && mon !== '*' && dow === '*') {
      const monthNames = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const mName = monthNames[parseInt(mon, 10)] || mon;
      return `Yearly on ${mName} ${dom} at ${timeStr}`;
    }
  }

  return `Scheduled as '${s}'`;
}

/**
 * Checks if a numeric value matches a single cron subfield rule.
 */
function fieldMatches(val: number, field: string, min: number, max: number, nameMap?: Record<string, number>): boolean {
  if (field === '*' || field === '?') return true;

  if (field.includes(',')) {
    return field.split(',').some(part => fieldMatches(val, part.trim(), min, max, nameMap));
  }

  if (field.includes('/')) {
    const [rangePart, stepPart] = field.split('/');
    const step = parseInt(stepPart, 10);
    if (!step) return false;
    let start = min;
    let end = max;
    if (rangePart && rangePart !== '*') {
      if (rangePart.includes('-')) {
        const [rStart, rEnd] = rangePart.split('-');
        start = resolveFieldNum(rStart, nameMap) ?? min;
        end = resolveFieldNum(rEnd, nameMap) ?? max;
      } else {
        start = resolveFieldNum(rangePart, nameMap) ?? min;
      }
    }
    if (val < start || val > end) return false;
    return (val - start) % step === 0;
  }

  if (field.includes('-')) {
    const [startStr, endStr] = field.split('-');
    const start = resolveFieldNum(startStr, nameMap);
    const end = resolveFieldNum(endStr, nameMap);
    if (start === null || end === null) return false;
    return val >= start && val <= end;
  }

  const target = resolveFieldNum(field, nameMap);
  if (target === null) return false;
  // Standardize dow 7 to 0 (Sunday)
  if (max === 7 && target === 7 && val === 0) return true;
  if (max === 7 && target === 0 && val === 7) return true;
  return val === target;
}

/**
 * Computes the next N execution timestamps for a cron expression.
 */
export function calculateNextRuns(schedule: string, count: number = 3, fromDate?: Date): Date[] {
  const s = (schedule || '').trim();
  const validation = validateCronExpression(s);
  if (!validation.valid) return [];

  const lower = s.toLowerCase();
  if (lower === '@reboot') return []; // Non-deterministic runtime

  // Convert aliases to 5-part schedules
  let expr = s;
  if (lower === '@hourly') expr = '0 * * * *';
  else if (lower === '@daily' || lower === '@midnight') expr = '0 0 * * *';
  else if (lower === '@weekly') expr = '0 0 * * 0';
  else if (lower === '@monthly') expr = '0 0 1 * *';
  else if (lower === '@yearly' || lower === '@annually') expr = '0 0 1 1 *';

  const parts = expr.split(/\s+/);
  if (parts.length !== 5) return [];

  const [minField, hourField, domField, monField, dowField] = parts;
  const results: Date[] = [];

  const current = fromDate ? new Date(fromDate.getTime()) : new Date();
  // Move to the next full minute
  current.setSeconds(0, 0);
  current.setMinutes(current.getMinutes() + 1);

  // Search forward up to 366 days (527,040 minutes)
  const maxIterations = 527040;
  let iterations = 0;

  while (results.length < count && iterations < maxIterations) {
    const m = current.getMinutes();
    const h = current.getHours();
    const dom = current.getDate();
    const mon = current.getMonth() + 1; // 1-12
    const dow = current.getDay(); // 0-6 (Sun-Sat)

    const monMatch = fieldMatches(mon, monField, 1, 12, MONTH_NAMES);
    if (!monMatch) {
      // Advance to 1st of next month
      current.setMonth(current.getMonth() + 1, 1);
      current.setHours(0, 0, 0, 0);
      iterations += 60;
      continue;
    }

    const domMatch = fieldMatches(dom, domField, 1, 31);
    const dowMatch = fieldMatches(dow, dowField, 0, 7, DAY_NAMES);

    // In standard crontab, if both dom and dow are restricted (not *), matching is OR; otherwise AND
    let dayMatch = false;
    if (domField !== '*' && dowField !== '*') {
      dayMatch = domMatch || dowMatch;
    } else {
      dayMatch = domMatch && dowMatch;
    }

    if (!dayMatch) {
      // Advance to next day at 00:00
      current.setDate(current.getDate() + 1);
      current.setHours(0, 0, 0, 0);
      iterations += 60;
      continue;
    }

    const hourMatch = fieldMatches(h, hourField, 0, 23);
    if (!hourMatch) {
      // Advance to next hour at :00
      current.setHours(current.getHours() + 1, 0, 0, 0);
      iterations += 60;
      continue;
    }

    const minMatch = fieldMatches(m, minField, 0, 59);
    if (minMatch) {
      results.push(new Date(current.getTime()));
    }

    current.setMinutes(current.getMinutes() + 1);
    iterations++;
  }

  return results;
}

/**
 * Formats a timestamp into a human relative string ("in 2h 15m" or "tomorrow at 02:00").
 */
export function formatNextRunRelative(target: Date, referenceDate?: Date): string {
  const ref = referenceDate || new Date();
  const diffMs = target.getTime() - ref.getTime();
  if (diffMs <= 0) return 'due now';

  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHours = Math.floor(diffMin / 60);
  const diffDays = Math.floor(diffHours / 24);

  const timeStr = `${String(target.getHours()).padStart(2, '0')}:${String(target.getMinutes()).padStart(2, '0')}`;

  if (diffMin < 60) {
    return `in ${diffMin}m`;
  }
  if (diffHours < 24) {
    const remMin = diffMin % 60;
    return `in ${diffHours}h ${remMin > 0 ? `${remMin}m` : ''}`.trim();
  }
  if (diffDays === 1) {
    return `tomorrow at ${timeStr}`;
  }
  if (diffDays < 7) {
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    return `${days[target.getDay()]} at ${timeStr} (in ${diffDays}d)`;
  }

  const yyyy = target.getFullYear();
  const mm = String(target.getMonth() + 1).padStart(2, '0');
  const dd = String(target.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${timeStr} (in ${diffDays}d)`;
}

/**
 * Static security analyzer for cron job commands.
 */
export function analyzeCronSecurity(command: string): { risk: 'low' | 'medium' | 'high'; warnings: string[] } {
  const warnings: string[] = [];
  const cmd = (command || '').trim();

  if (!cmd) {
    return { risk: 'low', warnings: [] };
  }

  // 1. Missing redirection: crond attempts to mail stdout/stderr, often filling /var/spool/mail
  if (!/(>|\/dev\/null|logger)/.test(cmd)) {
    warnings.push('No output redirection: Unredirected cron commands send mail to the local user spool, which can fill root disk space.');
  }

  // 2. Unquoted or unpinned binaries
  const firstWord = cmd.split(/\s+/)[0] || '';
  if (!firstWord.startsWith('/') && !firstWord.startsWith('~') && !firstWord.startsWith('.')) {
    warnings.push(`Command uses relative binary path ('${firstWord}'). In production cron, always specify full path (e.g. /usr/bin/${firstWord}) to avoid PATH hijacking.`);
  }

  // 3. Execution of world-writable scripts or downloads
  if (/(\/tmp\/|\/var\/tmp\/|\/dev\/shm\/)/.test(cmd)) {
    warnings.push('Command runs binaries or scripts located in temporary directories (/tmp, /dev/shm).');
  }

  // 4. Insecure pipe-to-shell patterns
  if (/(curl|wget).+\|\s*(bash|sh|zsh|python|perl)/i.test(cmd)) {
    warnings.push('Detected insecure pipe-to-interpreter pattern (curl ... | bash). Highly dangerous for automated execution.');
  }

  // 5. Destructive operations
  if (/\brm\s+-[a-zA-Z]*r[a-zA-Z]*f?\s+\/($|\s|\*)/.test(cmd)) {
    warnings.push('Detected potentially catastrophic root directory file deletion (rm -rf /).');
  }

  let risk: 'low' | 'medium' | 'high' = 'low';
  if (warnings.some(w => w.includes('catastrophic') || w.includes('pipe-to-interpreter'))) {
    risk = 'high';
  } else if (warnings.length > 0) {
    risk = 'medium';
  }

  return { risk, warnings };
}

/**
 * Parses a raw crontab file with line-number tracking, disabled job detection, and comment extraction.
 */
export function parseCrontab(rawText: string): ParsedCrontabResult {
  const lines = (rawText || '').split(/\r?\n/);
  const jobs: ParsedCronJob[] = [];
  const envVars: Array<{ key: string; value: string; line: number }> = [];
  const comments: Array<{ text: string; line: number }> = [];

  let pendingComment = '';

  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      pendingComment = '';
      continue;
    }

    // Check environment variable (e.g. MAILTO="", PATH=/bin:...)
    const envMatch = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (envMatch && !trimmed.startsWith('#')) {
      envVars.push({ key: envMatch[1], value: envMatch[2], line: lineNum });
      pendingComment = '';
      continue;
    }

    // Check for commented out disabled job (e.g. "# 0 0 * * * /path/to/script" or "# [DISABLED] 0 0 * * * /path")
    let isDisabled = false;
    let effectiveLine = trimmed;

    if (trimmed.startsWith('#')) {
      const stripped = trimmed.replace(/^#\s*(\[DISABLED\]\s*)?/i, '').trim();
      const testParts = stripped.split(/\s+/);
      if (testParts.length >= 6 || (testParts.length >= 2 && testParts[0].startsWith('@'))) {
        const potentialSchedule = testParts.length >= 6 ? testParts.slice(0, 5).join(' ') : testParts[0];
        if (validateCronExpression(potentialSchedule).valid) {
          isDisabled = true;
          effectiveLine = stripped;
        }
      }

      if (!isDisabled) {
        comments.push({ text: trimmed, line: lineNum });
        pendingComment = (pendingComment ? `${pendingComment} ` : '') + trimmed.replace(/^#+\s*/, '');
        continue;
      }
    }

    // Parse active or disabled cron job
    const p = effectiveLine.split(/\s+/);
    let schedule = '';
    let command = '';

    if (effectiveLine.startsWith('@')) {
      schedule = p[0];
      command = p.slice(1).join(' ');
    } else if (p.length >= 6) {
      schedule = p.slice(0, 5).join(' ');
      command = p.slice(5).join(' ');
    }

    if (schedule && command) {
      const nextRuns = calculateNextRuns(schedule, 3);
      const security = analyzeCronSecurity(command);
      jobs.push({
        id: `line-${lineNum}`,
        lineNumber: lineNum,
        schedule,
        human: humanizeCron(schedule),
        command,
        user: 'current',
        enabled: !isDisabled,
        comment: pendingComment || undefined,
        nextRuns,
        securityRisk: security.risk,
        securityWarnings: security.warnings,
        source: 'crontab'
      });
      pendingComment = '';
    }
  }

  return {
    jobs,
    envVars,
    comments,
    totalLines: lines.length
  };
}

/**
 * Builds a safe update script with flock lock and snapshot backup.
 */
export function buildSafeCrontabUpdateScript(actionCmd: string): string {
  return [
    'LOCK_FILE="/tmp/.sshdesktop_cron_$(id -u).lock";',
    'BAK_FILE="$HOME/.sshdesktop_crontab.bak";',
    'run_update() {',
    '  (crontab -l 2>/dev/null > "$BAK_FILE" || true);',
    `  ${actionCmd};`,
    '};',
    'if command -v flock >/dev/null 2>&1; then',
    '  (flock -w 5 9 || { echo "CRON_LOCK_TIMEOUT: Concurrent crontab update in progress." >&2; exit 4; }; run_update) 9>"$LOCK_FILE";',
    'else',
    '  run_update;',
    'fi'
  ].join(' ');
}
