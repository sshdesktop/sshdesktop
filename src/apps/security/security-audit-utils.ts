export type CheckSeverity = 'critical' | 'high' | 'medium' | 'low';
export type CheckStatus = 'passed' | 'warning' | 'failed';
export type CheckCategory = 'ssh' | 'firewall' | 'intrusion' | 'kernel' | 'filesystem' | 'access';

export interface SecurityCheck {
  id: string;
  category: CheckCategory;
  title: string;
  status: CheckStatus;
  severity: CheckSeverity;
  description: string;
  recommendation?: string;
  fixCommand?: string;
  cisBenchmarkId?: string;
}

export interface FailedLogin {
  ip: string;
  user: string;
  attempts: number;
  time: string;
  isBanned?: boolean;
}

export interface SshKeyItem {
  id: string;
  type: string;
  key: string;
  comment: string;
  fingerprint: string;
  isLegacyInsecure?: boolean;
}

export interface SslCertItem {
  domain: string;
  issuer: string;
  expiryDate: string;
  daysRemaining: number;
  status: 'valid' | 'expiring' | 'expired';
}

export interface ExposedPortItem {
  port: number;
  protocol: string;
  process: string;
  binding: string;
  isExposed: boolean;
  riskLevel: 'critical' | 'warning' | 'normal' | 'safe';
  serviceName: string;
  note?: string;
}

export interface SecurityPostureScore {
  score: number;
  grade: 'A+' | 'A' | 'B' | 'C' | 'D' | 'F';
  passedCount: number;
  totalCount: number;
  criticalFailures: number;
}

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

/**
 * Validates an SSH public key string before installation into ~/.ssh/authorized_keys.
 * Prevents command injection, newline breakout, and corrupted authorized_keys files.
 */
export function validateSshPublicKey(rawKey: string): ValidationResult {
  const k = (rawKey || '').trim();
  if (!k) {
    return { valid: false, error: 'SSH public key cannot be empty.' };
  }

  // Reject newlines, carriage returns, or null bytes (breakout injection prevention)
  if (/[\r\n\0\x00-\x1f\x7f]/.test(k)) {
    return { valid: false, error: 'SSH public key must be a single line without control characters.' };
  }

  // Reject shell metacharacters
  if (/[;&|`$"'<>\\(){}\[\]*?~!]/.test(k)) {
    return { valid: false, error: 'SSH public key contains illegal shell characters.' };
  }

  const parts = k.split(/\s+/);
  if (parts.length < 2) {
    return { valid: false, error: 'Invalid SSH key format. Expected: <key-type> <base64-data> [comment]' };
  }

  const keyType = parts[0];
  const validTypes = new Set([
    'ssh-ed25519',
    'ssh-rsa',
    'ecdsa-sha2-nistp256',
    'ecdsa-sha2-nistp384',
    'ecdsa-sha2-nistp521',
    'sk-ssh-ed25519@openssh.com',
    'sk-ecdsa-sha2-nistp256@openssh.com'
  ]);

  if (!validTypes.has(keyType)) {
    return {
      valid: false,
      error: `Unsupported SSH key algorithm '${keyType}'. Supported: ssh-ed25519, ssh-rsa, ecdsa-sha2-*, sk-*.`
    };
  }

  // Validate base64 key payload
  const keyData = parts[1];
  if (!/^[A-Za-z0-9+/=]{20,}$/.test(keyData)) {
    return { valid: false, error: 'Invalid cryptographic base64 key data.' };
  }

  return { valid: true };
}

/**
 * Validates an IPv4 or IPv6 address for firewall blocking commands.
 * Strictly prevents shell injection from attacker-controlled log fields.
 */
export function validateIpAddress(ip: string): ValidationResult {
  const clean = (ip || '').trim();
  if (!clean) {
    return { valid: false, error: 'IP address cannot be empty.' };
  }

  // Reject control chars and shell metacharacters
  if (/[\r\n\0;&|`$"'<>\\(){}\[\]*?~!\s]/.test(clean)) {
    return { valid: false, error: 'IP address contains illegal characters.' };
  }

  // IPv4 regex (0.0.0.0 to 255.255.255.255)
  const ipv4Regex = /^(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;
  // IPv6 regex
  const ipv6Regex = /^(?:[A-Fa-f0-9]{1,4}:){7}[A-Fa-f0-9]{1,4}$|^::1$|^[A-Fa-f0-9:]+::[A-Fa-f0-9:]*$/;

  if (!ipv4Regex.test(clean) && !ipv6Regex.test(clean)) {
    return { valid: false, error: `Invalid IP address format: '${clean}'.` };
  }

  return { valid: true };
}

/**
 * Classifies the security risk of a listening socket based on port and bind exposure.
 * For example: Databases (3306, 5432, 6379, 27017) or Docker (2375) bound to 0.0.0.0 is CRITICAL.
 */
export function classifyPortRisk(port: number, isExposed: boolean, processName?: string): {
  riskLevel: 'critical' | 'warning' | 'normal' | 'safe';
  serviceName: string;
  note?: string;
} {
  const proc = (processName || '').toLowerCase();

  // Known port mapping
  const wellKnown: Record<number, { name: string; isDb?: boolean; isInsecureProto?: boolean; isRemoteAdmin?: boolean }> = {
    21: { name: 'FTP', isInsecureProto: true },
    22: { name: 'SSH', isRemoteAdmin: true },
    23: { name: 'Telnet', isInsecureProto: true },
    25: { name: 'SMTP' },
    53: { name: 'DNS' },
    80: { name: 'HTTP', isInsecureProto: true },
    110: { name: 'POP3', isInsecureProto: true },
    143: { name: 'IMAP', isInsecureProto: true },
    443: { name: 'HTTPS' },
    2375: { name: 'Docker Daemon (Plaintext)', isRemoteAdmin: true },
    2376: { name: 'Docker Daemon (TLS)' },
    3306: { name: 'MySQL / MariaDB', isDb: true },
    5432: { name: 'PostgreSQL', isDb: true },
    6379: { name: 'Redis', isDb: true },
    8080: { name: 'HTTP Alt / Dev Server' },
    8443: { name: 'HTTPS Alt' },
    9200: { name: 'Elasticsearch', isDb: true },
    11211: { name: 'Memcached', isDb: true },
    27017: { name: 'MongoDB', isDb: true }
  };

  const info = wellKnown[port];
  const serviceName = info?.name || (proc ? proc : `Port ${port}`);

  if (!isExposed) {
    return {
      riskLevel: 'safe',
      serviceName,
      note: 'Bound to loopback (127.0.0.1) only. Not reachable from public network.'
    };
  }

  // Exposed to 0.0.0.0 or [::]
  if (info?.isDb || port === 2375 || port === 11211 || proc.includes('redis') || proc.includes('mysql') || proc.includes('postgres') || proc.includes('mongo')) {
    return {
      riskLevel: 'critical',
      serviceName,
      note: 'CRITICAL: Database or privileged API exposed to public internet without loopback restriction!'
    };
  }

  if (info?.isInsecureProto || port === 23 || port === 21) {
    return {
      riskLevel: 'warning',
      serviceName,
      note: 'Unencrypted plaintext communication protocol exposed.'
    };
  }

  if (port === 22) {
    return {
      riskLevel: 'normal',
      serviceName,
      note: 'Standard SSH remote management endpoint.'
    };
  }

  return {
    riskLevel: 'normal',
    serviceName,
    note: 'Listening socket exposed to network interfaces.'
  };
}

/**
 * Robust listening socket parser for `ss -tlnp` and `netstat -tlnp`.
 * Handles both root (with users:(...)) and non-root outputs, and IPv4/IPv6 sockets.
 */
export function parseListeningSockets(rawOutput: string): ExposedPortItem[] {
  const lines = (rawOutput || '').split(/\r?\n/);
  const results: ExposedPortItem[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('State') || trimmed.startsWith('Active') || trimmed.startsWith('Proto')) {
      continue;
    }

    // Match ss format: LISTEN  <recv-q> <send-q> <local-addr>:<port> <peer-addr>:* [users:(("proc",...))]
    // Example: LISTEN 0 4096 0.0.0.0:22 0.0.0.0:* users:(("sshd",pid=850,fd=3))
    // Example IPv6: LISTEN 0 4096 [::]:22 [::]:* users:(("sshd",...))
    // Example non-root: LISTEN 0 4096 127.0.0.1:3306 0.0.0.0:*
    const ssMatch = trimmed.match(/LISTEN\s+\d+\s+\d+\s+(?:\[([0-9a-fA-F:]+)\]|([0-9.]+)|(\*)):(\d+)(?:.*?users:\(\("([^"]+)"\))?/);
    if (ssMatch) {
      const bindAddr = ssMatch[1] || ssMatch[2] || ssMatch[3] || '0.0.0.0';
      const portNum = parseInt(ssMatch[4], 10);
      const procName = ssMatch[5] || 'unknown (requires root/sudo)';
      const isExposed = bindAddr === '0.0.0.0' || bindAddr === '*' || bindAddr === '::' || bindAddr === '';
      const classification = classifyPortRisk(portNum, isExposed, procName);

      results.push({
        port: portNum,
        protocol: 'TCP',
        process: procName,
        binding: bindAddr === '' ? '0.0.0.0' : bindAddr,
        isExposed,
        riskLevel: classification.riskLevel,
        serviceName: classification.serviceName,
        note: classification.note
      });
      continue;
    }

    // Fallback: netstat format
    // tcp 0 0 0.0.0.0:22 0.0.0.0:* LISTEN 850/sshd
    const netstatMatch = trimmed.match(/tcp\d?\s+\d+\s+\d+\s+([0-9a-fA-F.:*]+):(\d+).*?LISTEN(?:\s+(\d+)\/(\S+))?/);
    if (netstatMatch) {
      const bindAddr = netstatMatch[1];
      const portNum = parseInt(netstatMatch[2], 10);
      const procName = netstatMatch[4] || 'unknown (requires root/sudo)';
      const isExposed = bindAddr === '0.0.0.0' || bindAddr === '*' || bindAddr === ':::';
      const classification = classifyPortRisk(portNum, isExposed, procName);

      results.push({
        port: portNum,
        protocol: 'TCP',
        process: procName,
        binding: bindAddr,
        isExposed,
        riskLevel: classification.riskLevel,
        serviceName: classification.serviceName,
        note: classification.note
      });
    }
  }

  // Sort: critical risk first, then by port ascending
  results.sort((a, b) => {
    const riskPriority: Record<string, number> = { critical: 0, warning: 1, normal: 2, safe: 3 };
    const pDiff = riskPriority[a.riskLevel] - riskPriority[b.riskLevel];
    if (pDiff !== 0) return pDiff;
    return a.port - b.port;
  });

  return results;
}

/**
 * Parses authorized_keys lines, extracting key type, comment, and detecting legacy/weak keys.
 */
export function parseAuthorizedKeys(rawContent: string): SshKeyItem[] {
  const lines = (rawContent || '').split(/\r?\n/).filter(l => l.trim() && !l.startsWith('#'));
  const list: SshKeyItem[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const parts = line.split(/\s+/);
    if (parts.length < 2) continue;

    const type = parts[0];
    const keyBody = parts[1];
    const comment = parts.slice(2).join(' ') || `Key #${i + 1}`;
    const isLegacyInsecure = type === 'ssh-dss' || (type === 'ssh-rsa' && keyBody.length < 350);

    // Compute simple fingerprint snippet
    const fingerprint = keyBody.length >= 16 ? `SHA256:${keyBody.slice(0, 16)}...` : '—';

    list.push({
      id: String(i + 1),
      type,
      key: line,
      comment,
      fingerprint,
      isLegacyInsecure
    });
  }

  return list;
}

/**
 * Computes a weighted CIS hardening security score and grade.
 */
export function computeSecurityScore(checks: SecurityCheck[]): SecurityPostureScore {
  if (checks.length === 0) {
    return {
      score: 100,
      grade: 'A+',
      passedCount: 0,
      totalCount: 0,
      criticalFailures: 0
    };
  }

  const weights: Record<CheckSeverity, number> = {
    critical: 4,
    high: 3,
    medium: 2,
    low: 1
  };

  let maxPossibleScore = 0;
  let earnedScore = 0;
  let passedCount = 0;
  let criticalFailures = 0;

  for (const c of checks) {
    const w = weights[c.severity] || 1;
    maxPossibleScore += w;

    if (c.status === 'passed') {
      earnedScore += w;
      passedCount++;
    } else if (c.status === 'warning') {
      earnedScore += w * 0.5;
    } else if (c.status === 'failed') {
      if (c.severity === 'critical') criticalFailures++;
    }
  }

  const rawScore = maxPossibleScore > 0 ? Math.round((earnedScore / maxPossibleScore) * 100) : 0;
  // If there are critical failures, cap maximum grade
  const score = Math.max(0, Math.min(100, rawScore));

  let grade: 'A+' | 'A' | 'B' | 'C' | 'D' | 'F' = 'F';
  if (criticalFailures > 0 && score > 70) {
    grade = 'C';
  } else if (score >= 95) {
    grade = 'A+';
  } else if (score >= 85) {
    grade = 'A';
  } else if (score >= 70) {
    grade = 'B';
  } else if (score >= 50) {
    grade = 'C';
  } else if (score >= 30) {
    grade = 'D';
  }

  return {
    score,
    grade,
    passedCount,
    totalCount: checks.length,
    criticalFailures
  };
}

/**
 * Generates a safe, parameter-validated shell command to block an attacker IP.
 */
export function buildBlockIpCommand(ip: string, backend: 'ufw' | 'firewalld' | 'iptables' = 'ufw'): string {
  const v = validateIpAddress(ip);
  if (!v.valid) {
    throw new Error(v.error);
  }

  const cleanIp = ip.trim();
  if (backend === 'firewalld') {
    return `sudo firewall-cmd --permanent --add-rich-rule='rule family="ipv4" source address="${cleanIp}" drop' && sudo firewall-cmd --reload`;
  }
  if (backend === 'iptables') {
    return `sudo iptables -I INPUT -s ${cleanIp} -j DROP`;
  }
  return `sudo ufw insert 1 deny from ${cleanIp} to any comment "Brute-force attacker"`;
}

/**
 * Exports complete security audit inventory to structured JSON.
 */
export function exportSecurityInventoryToJson(
  hostname: string,
  checks: SecurityCheck[],
  ports: ExposedPortItem[],
  keys: SshKeyItem[],
  failedLogins: FailedLogin[]
): string {
  const posture = computeSecurityScore(checks);

  const payload = {
    host: hostname || 'unknown-host',
    auditDate: new Date().toISOString(),
    posture,
    checks: checks.map(c => ({
      id: c.id,
      cisBenchmarkId: c.cisBenchmarkId || null,
      category: c.category,
      title: c.title,
      status: c.status,
      severity: c.severity,
      description: c.description,
      recommendation: c.recommendation || null,
      fixCommand: c.fixCommand || null
    })),
    attackSurface: {
      totalListeningPorts: ports.length,
      exposedCount: ports.filter(p => p.isExposed).length,
      criticalExposures: ports.filter(p => p.riskLevel === 'critical').length,
      ports
    },
    authorizedKeys: {
      count: keys.length,
      legacyInsecureCount: keys.filter(k => k.isLegacyInsecure).length,
      keys: keys.map(k => ({ type: k.type, comment: k.comment, fingerprint: k.fingerprint, isLegacyInsecure: k.isLegacyInsecure }))
    },
    failedLoginLog: {
      recentOffenderCount: failedLogins.length,
      offenders: failedLogins
    }
  };

  return JSON.stringify(payload, null, 2);
}

/**
 * Exports security hardening checks to CSV format.
 */
export function exportSecurityChecksToCsv(checks: SecurityCheck[]): string {
  const headers = ['ID', 'CIS Benchmark', 'Category', 'Severity', 'Status', 'Title', 'Description', 'Recommendation'];
  const esc = (s?: string) => `"${(s || '').replace(/"/g, '""')}"`;
  const lines: string[] = [headers.join(',')];

  for (const c of checks) {
    lines.push([
      esc(c.id),
      esc(c.cisBenchmarkId),
      esc(c.category),
      esc(c.severity.toUpperCase()),
      esc(c.status.toUpperCase()),
      esc(c.title),
      esc(c.description),
      esc(c.recommendation)
    ].join(','));
  }

  return lines.join('\n');
}
