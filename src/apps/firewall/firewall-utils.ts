/**
 * Firewall Manager - Enterprise Utility Suite
 * 
 * Provides robust port, service, and CIDR/IP validation, SSH session lockout prevention,
 * accurate multi-backend shell command generation (UFW, Firewalld, iptables),
 * and portable rule export/import serialization.
 */

import { FirewallRuleItem, FirewallStatusInfo } from '../../lib/tauri-bridge';

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

/**
 * Validates a port number (1-65535) or a well-known alphanumeric service name.
 */
export function validateFirewallPortOrService(portOrService: string): ValidationResult {
  const s = (portOrService || '').trim();
  if (!s) {
    return { valid: false, error: 'Port or service name cannot be empty.' };
  }

  // Reject dangerous shell control characters or injection payloads
  if (/[\r\n\0;&|`$"'<>\\]/.test(s)) {
    return { valid: false, error: 'Input contains illegal shell metacharacters.' };
  }

  // Pure integer port check
  if (/^\d+$/.test(s)) {
    const num = parseInt(s, 10);
    if (num < 1 || num > 65535) {
      return { valid: false, error: `Port number must be between 1 and 65535 (got ${num}).` };
    }
    return { valid: true };
  }

  // Port range (e.g. "8000:8010" or "8000-8010")
  if (/^\d+[:\-]\d+$/.test(s)) {
    const [startStr, endStr] = s.split(/[:\-]/);
    const start = parseInt(startStr, 10);
    const end = parseInt(endStr, 10);
    if (start < 1 || start > 65535 || end < 1 || end > 65535 || start > end) {
      return { valid: false, error: `Invalid port range: ${s}. Must be 1-65535 with start <= end.` };
    }
    return { valid: true };
  }

  // Known service name check: alphanumeric with hyphens/underscores (e.g. "ssh", "http", "https")
  if (/^[a-zA-Z][a-zA-Z0-9_-]{1,31}$/.test(s)) {
    return { valid: true };
  }

  return { valid: false, error: `Invalid port or service name format: '${s}'.` };
}

/**
 * Validates an IPv4, IPv6, or CIDR range, or the keywords "Anywhere" / "any".
 */
export function validateIpOrCidr(ipOrCidr: string): ValidationResult {
  const s = (ipOrCidr || '').trim();
  if (!s) {
    return { valid: true }; // empty indicates Anywhere
  }

  const lower = s.toLowerCase();
  if (lower === 'anywhere' || lower === 'any' || lower === '0.0.0.0/0' || lower === '::/0') {
    return { valid: true };
  }

  // Reject control characters / shell metacharacters
  if (/[\r\n\0;&|`$"'<>\\]/.test(s)) {
    return { valid: false, error: 'IP / CIDR contains illegal characters.' };
  }

  // IPv4 or IPv4 CIDR
  const ipv4CidrRegex = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(\/(\d{1,2}))?$/;
  const matchV4 = s.match(ipv4CidrRegex);
  if (matchV4) {
    const octets = [parseInt(matchV4[1], 10), parseInt(matchV4[2], 10), parseInt(matchV4[3], 10), parseInt(matchV4[4], 10)];
    if (octets.some(o => o < 0 || o > 255)) {
      return { valid: false, error: `Invalid IPv4 address '${s}': octets must be 0-255.` };
    }
    if (matchV4[6] !== undefined) {
      const mask = parseInt(matchV4[6], 10);
      if (mask < 0 || mask > 32) {
        return { valid: false, error: `Invalid IPv4 CIDR mask '/${mask}': must be between 0 and 32.` };
      }
    }
    return { valid: true };
  }

  // Basic IPv6 check
  if (s.includes(':')) {
    const [ipPart, maskPart] = s.split('/');
    if (maskPart !== undefined) {
      const mask = parseInt(maskPart, 10);
      if (isNaN(mask) || mask < 0 || mask > 128) {
        return { valid: false, error: `Invalid IPv6 CIDR mask '/${maskPart}': must be 0-128.` };
      }
    }
    if (/^[0-9a-fA-F:]+$/.test(ipPart)) {
      return { valid: true };
    }
  }

  return { valid: false, error: `Invalid IP address or CIDR range: '${s}'.` };
}

/**
 * Evaluates whether toggling on or resetting the firewall poses a risk of locking out
 * the active SSH remote session.
 */
export function evaluateSshLockoutRisk(
  rules: FirewallRuleItem[],
  activeSshPort: string | number = 22,
  incomingPolicy: string = 'deny'
): { atRisk: boolean; port: string; warning?: string } {
  const portStr = String(activeSshPort || '22').trim();
  const incomingDeny = incomingPolicy.toLowerCase() === 'deny' || incomingPolicy.toLowerCase() === 'reject';

  // If incoming policy is allow, the default permits traffic
  if (!incomingDeny) {
    return { atRisk: false, port: portStr };
  }

  // Check if there is an explicit ALLOW rule for the active SSH port or service name
  const hasAllow = rules.some(r => {
    const rulePort = r.to_port.trim().toLowerCase();
    const actionAllow = r.action.toUpperCase() === 'ALLOW';
    const isInbound = !r.direction || r.direction.toUpperCase() === 'IN' || r.direction.toUpperCase() === 'INBOUND';

    if (!actionAllow || !isInbound) return false;

    if (rulePort === portStr) return true;
    if (portStr === '22' && (rulePort === 'ssh' || rulePort === '22/tcp')) return true;

    // Check port range inclusion (e.g. 20-25)
    if (rulePort.includes(':') || rulePort.includes('-')) {
      const [start, end] = rulePort.split(/[:\-]/).map(n => parseInt(n, 10));
      const target = parseInt(portStr, 10);
      if (!isNaN(start) && !isNaN(end) && !isNaN(target) && target >= start && target <= end) {
        return true;
      }
    }

    return false;
  });

  if (!hasAllow) {
    return {
      atRisk: true,
      port: portStr,
      warning: `Active SSH session is connected via port ${portStr}. No inbound ALLOW rule for port ${portStr} exists in your firewall rules list. Enabling the firewall or enforcing default DENY will immediately disconnect your SSH session!`
    };
  }

  return { atRisk: false, port: portStr };
}

/**
 * Shell-escapes a string safely using POSIX single-quote wrapping.
 */
function escapePosixArg(arg: string): string {
  return `'${String(arg).replace(/'/g, "'\\''")}'`;
}

/**
 * Generates an accurate, ready-to-run shell command reproducing a firewall rule.
 */
export function generateShellCommand(
  rule: FirewallRuleItem,
  backend: 'ufw' | 'firewalld' | 'iptables'
): string {
  const act = rule.action.toLowerCase();
  const port = rule.to_port.trim();
  const proto = (rule.protocol || 'tcp').toLowerCase();
  const direction = (rule.direction || 'IN').toLowerCase();
  const fromIp = rule.from_ip && rule.from_ip !== 'Anywhere' ? rule.from_ip.trim() : '';

  if (backend === 'firewalld') {
    const zoneFlag = rule.zone ? ` --zone=${rule.zone}` : '';
    if (fromIp) {
      const target = act === 'allow' ? 'accept' : act === 'reject' ? 'reject' : 'drop';
      const richRule = `rule family="ipv4" source address="${fromIp}" port port="${port}" protocol="${proto === 'any' ? 'tcp' : proto}" ${target}`;
      return `sudo firewall-cmd --permanent${zoneFlag} --add-rich-rule=${escapePosixArg(richRule)} && sudo firewall-cmd --reload`;
    }

    if (act === 'allow') {
      if (proto === 'any') {
        return `sudo firewall-cmd --permanent${zoneFlag} --add-port=${port}/tcp && sudo firewall-cmd --permanent${zoneFlag} --add-port=${port}/udp && sudo firewall-cmd --reload`;
      }
      return `sudo firewall-cmd --permanent${zoneFlag} --add-port=${port}/${proto} && sudo firewall-cmd --reload`;
    } else {
      const target = act === 'reject' ? 'reject' : 'drop';
      const richRule = `rule family="ipv4" port port="${port}" protocol="${proto === 'any' ? 'tcp' : proto}" ${target}`;
      return `sudo firewall-cmd --permanent${zoneFlag} --add-rich-rule=${escapePosixArg(richRule)} && sudo firewall-cmd --reload`;
    }
  }

  if (backend === 'iptables') {
    const chain = direction === 'out' ? 'OUTPUT' : 'INPUT';
    const target = act === 'allow' ? 'ACCEPT' : act === 'reject' ? 'REJECT' : 'DROP';
    const srcClause = fromIp ? ` -s ${fromIp}` : '';
    const protoClause = proto === 'any' ? '-p tcp' : `-p ${proto}`;
    return `sudo iptables -A ${chain}${srcClause} ${protoClause} --dport ${port} -j ${target}`;
  }

  // UFW
  let cmd = `sudo ufw ${act}`;
  if (direction === 'out') {
    cmd += ' out';
  }
  if (fromIp) {
    cmd += ` from ${fromIp} to any port ${port}`;
    if (proto !== 'any') {
      cmd += ` proto ${proto}`;
    }
  } else if (proto !== 'any') {
    cmd += ` ${port}/${proto}`;
  } else {
    cmd += ` ${port}`;
  }
  if (rule.comment) {
    cmd += ` comment ${escapePosixArg(rule.comment)}`;
  }
  return cmd;
}

/**
 * Exports current firewall configuration and rule set to portable JSON format.
 */
export function exportRulesToJson(
  rules: FirewallRuleItem[],
  statusInfo: FirewallStatusInfo,
  activeBackend: string,
  host: string = 'remote-host'
): string {
  const exportPayload = {
    exportedAt: new Date().toISOString(),
    host,
    backend: activeBackend,
    status: {
      active: statusInfo.active,
      default_incoming: statusInfo.default_incoming,
      default_outgoing: statusInfo.default_outgoing,
      default_routed: statusInfo.default_routed,
      active_zone: statusInfo.active_zone,
    },
    rulesCount: rules.length,
    rules: rules.map(r => ({
      number: r.number,
      to_port: r.to_port,
      protocol: r.protocol,
      action: r.action,
      direction: r.direction,
      from_ip: r.from_ip,
      comment: r.comment,
      zone: r.zone,
    }))
  };

  return JSON.stringify(exportPayload, null, 2);
}

/**
 * Generates an automated shell script containing all rule additions.
 */
export function exportRulesToShellScript(
  rules: FirewallRuleItem[],
  backend: 'ufw' | 'firewalld' | 'iptables'
): string {
  const lines: string[] = [
    '#!/usr/bin/env bash',
    '# SSH Desktop - Automated Firewall Rule Restore Script',
    `# Target Backend: ${backend.toUpperCase()}`,
    `# Exported: ${new Date().toISOString()}`,
    'set -euo pipefail',
    '',
    'echo "==> Applying firewall rules..."',
  ];

  for (const rule of rules) {
    lines.push(`echo "==> Setting up rule #${rule.number}: ${rule.action} ${rule.to_port}/${rule.protocol}..."`);
    lines.push(generateShellCommand(rule, backend));
  }

  lines.push('');
  lines.push('echo "==> Firewall rules applied successfully!"');
  return lines.join('\n');
}
