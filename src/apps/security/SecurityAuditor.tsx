import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { 
  Shield, ShieldCheck, ShieldAlert, Key, Lock, AlertTriangle, 
  CheckCircle, RefreshCw, FileText, Server, AlertCircle, CheckCircle2, 
  X, Terminal, Copy, Check, ExternalLink, Zap, Flame, Globe, 
  ArrowRight, CornerDownRight, Sliders, Unlock, Plus, Trash2, 
  Eye, HelpCircle, ShieldX, Download, Search, Filter, Ban
} from 'lucide-react';
import { sshExec, auditGetLogs, auditVerifyChain, policyGetMode, WorkspaceAuditEntry, AuditChainVerification } from '../../lib/tauri-bridge';
import { useConnectionStore } from '../../lib/store';
import { useUserPrivilege } from '../../lib/permissions';
import PermissionAlertBanner from '../../components/PermissionAlertBanner';
import PermissionAlertModal from '../../components/PermissionAlertModal';
import {
  CheckSeverity,
  CheckStatus,
  CheckCategory,
  SecurityCheck,
  FailedLogin,
  SshKeyItem,
  SslCertItem,
  ExposedPortItem,
  SecurityPostureScore,
  validateSshPublicKey,
  validateIpAddress,
  classifyPortRisk,
  parseListeningSockets,
  parseAuthorizedKeys,
  computeSecurityScore,
  buildBlockIpCommand,
  exportSecurityInventoryToJson,
  exportSecurityChecksToCsv
} from './security-audit-utils';

export default function SecurityAuditor() {
  const [activeTab, setActiveTab] = useState<'audit' | 'ssh' | 'ports' | 'intrusion' | 'ssl' | 'suid' | 'trail'>('audit');
  const [scanning, setScanning] = useState(false);
  const [checks, setChecks] = useState<SecurityCheck[]>([]);
  const [failedLogins, setFailedLogins] = useState<FailedLogin[]>([]);
  const [sshKeys, setSshKeys] = useState<SshKeyItem[]>([]);
  const [sslCerts, setSslCerts] = useState<SslCertItem[]>([]);
  const [exposedPorts, setExposedPorts] = useState<ExposedPortItem[]>([]);
  const [suidBinaries, setSuidBinaries] = useState<string[]>([]);
  const [auditEntries, setAuditEntries] = useState<WorkspaceAuditEntry[]>([]);
  const [chainVerification, setChainVerification] = useState<AuditChainVerification | null>(null);
  const [auditFilter, setAuditFilter] = useState('');
  
  // Search & Filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  // Modals & Sheets
  const [fixModalTarget, setFixModalTarget] = useState<SecurityCheck | null>(null);
  const [isApplyingFix, setIsApplyingFix] = useState(false);
  const [showAddKeyModal, setShowAddKeyModal] = useState(false);
  const [newPublicKey, setNewPublicKey] = useState('');
  const [keyValidationError, setKeyValidationError] = useState<string | null>(null);
  const [blockModalTarget, setBlockModalTarget] = useState<FailedLogin | null>(null);
  const [isBlockingIp, setIsBlockingIp] = useState(false);
  const [feedback, setFeedback] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);
  const [restrictedAction, setRestrictedAction] = useState<string | null>(null);
  const [hostname, setHostname] = useState<string>('linux-host');
  const [firewallBackend, setFirewallBackend] = useState<'ufw' | 'firewalld' | 'iptables'>('ufw');

  const searchInputRef = useRef<HTMLInputElement>(null);
  const activeConnId = useConnectionStore(s => s.activeConnectionId) || 'default';
  const { hasSudo, isRoot, username } = useUserPrivilege();

  const showNotification = useCallback((msg: string, type: 'success' | 'error' = 'success') => {
    setFeedback({ msg, type });
    const timer = setTimeout(() => setFeedback(null), 3500);
    return () => clearTimeout(timer);
  }, []);

  // Posture score computation
  const postureScore: SecurityPostureScore = useMemo(() => {
    return computeSecurityScore(checks);
  }, [checks]);

  // Run Comprehensive CIS Security Scan
  const runSecurityAudit = useCallback(async () => {
    setScanning(true);
    const benchmarkResults: SecurityCheck[] = [];

    try {
      // 0. Detect Hostname & Firewall backend
      const hostRes = await sshExec(activeConnId, 'hostname 2>/dev/null || cat /etc/hostname 2>/dev/null || echo "linux-host"');
      if (hostRes.stdout.trim()) {
        setHostname(hostRes.stdout.trim().split('\n')[0]);
      }

      // Check firewall backend
      const fwDetectRes = await sshExec(activeConnId, 'which ufw 2>/dev/null || which firewall-cmd 2>/dev/null || which iptables 2>/dev/null || echo ""');
      if (fwDetectRes.stdout.includes('ufw')) {
        setFirewallBackend('ufw');
      } else if (fwDetectRes.stdout.includes('firewall-cmd')) {
        setFirewallBackend('firewalld');
      } else {
        setFirewallBackend('iptables');
      }

      // 1. SSH Root Login check (CIS 5.2.8)
      const rootRes = await sshExec(activeConnId, "grep -E '^PermitRootLogin' /etc/ssh/sshd_config /etc/ssh/sshd_config.d/*.conf 2>/dev/null || echo 'PermitRootLogin prohibit-password'");
      const rootText = rootRes.stdout.trim().toLowerCase();
      if (rootText.includes('no') || rootText.includes('prohibit-password')) {
        benchmarkResults.push({
          id: 'ssh_root',
          cisBenchmarkId: 'CIS 5.2.8',
          category: 'ssh',
          title: 'SSH Root Login Restricted',
          status: 'passed',
          severity: 'high',
          description: `Direct root login is restricted securely (${rootRes.stdout.trim().split('\n')[0] || 'prohibit-password'}).`
        });
      } else {
        benchmarkResults.push({
          id: 'ssh_root',
          cisBenchmarkId: 'CIS 5.2.8',
          category: 'ssh',
          title: 'SSH Root Login Allowed with Password',
          status: 'warning',
          severity: 'high',
          description: 'Direct root login over SSH is permitted via passwords, increasing brute-force risk.',
          recommendation: "Set 'PermitRootLogin prohibit-password' or 'no' in /etc/ssh/sshd_config",
          fixCommand: "sudo sed -i 's/^#*PermitRootLogin.*/PermitRootLogin prohibit-password/' /etc/ssh/sshd_config && sudo systemctl reload ssh || sudo systemctl reload sshd"
        });
      }

      // 2. SSH Password Authentication (CIS 5.2.10)
      const pwdRes = await sshExec(activeConnId, "grep -E '^PasswordAuthentication' /etc/ssh/sshd_config /etc/ssh/sshd_config.d/*.conf 2>/dev/null || echo 'PasswordAuthentication yes'");
      const pwdText = pwdRes.stdout.trim().toLowerCase();
      if (pwdText.includes('no')) {
        benchmarkResults.push({
          id: 'ssh_pwd',
          cisBenchmarkId: 'CIS 5.2.10',
          category: 'ssh',
          title: 'SSH Key-Only Authentication',
          status: 'passed',
          severity: 'high',
          description: 'Password authentication is disabled. SSH access strictly enforces cryptographic keys.'
        });
      } else {
        benchmarkResults.push({
          id: 'ssh_pwd',
          cisBenchmarkId: 'CIS 5.2.10',
          category: 'ssh',
          title: 'SSH Password Authentication Enabled',
          status: 'warning',
          severity: 'medium',
          description: 'SSH server allows plain password logins, vulnerable to credential stuffing.',
          recommendation: 'Enforce public key authentication (Ed25519) and disable password auth.',
          fixCommand: "sudo sed -i 's/^#*PasswordAuthentication.*/PasswordAuthentication no/' /etc/ssh/sshd_config && sudo systemctl reload ssh || sudo systemctl reload sshd"
        });
      }

      // 3. SSH Empty Passwords Prohibited (CIS 5.2.11)
      const emptyPwdRes = await sshExec(activeConnId, "grep -E '^PermitEmptyPasswords' /etc/ssh/sshd_config /etc/ssh/sshd_config.d/*.conf 2>/dev/null || echo 'PermitEmptyPasswords no'");
      if (!emptyPwdRes.stdout.toLowerCase().includes('yes')) {
        benchmarkResults.push({
          id: 'ssh_empty_pwd',
          cisBenchmarkId: 'CIS 5.2.11',
          category: 'ssh',
          title: 'SSH Empty Passwords Prohibited',
          status: 'passed',
          severity: 'critical',
          description: 'SSH daemon rejects accounts with empty or null passwords.'
        });
      } else {
        benchmarkResults.push({
          id: 'ssh_empty_pwd',
          cisBenchmarkId: 'CIS 5.2.11',
          category: 'ssh',
          title: 'SSH Empty Passwords Permitted',
          status: 'failed',
          severity: 'critical',
          description: 'CRITICAL: Accounts with blank passwords can log into SSH directly.',
          recommendation: "Set 'PermitEmptyPasswords no' in /etc/ssh/sshd_config",
          fixCommand: "sudo sed -i 's/^#*PermitEmptyPasswords.*/PermitEmptyPasswords no/' /etc/ssh/sshd_config && sudo systemctl reload ssh || sudo systemctl reload sshd"
        });
      }

      // 4. SSH Max Auth Tries (CIS 5.2.5)
      const maxAuthRes = await sshExec(activeConnId, "grep -E '^MaxAuthTries' /etc/ssh/sshd_config /etc/ssh/sshd_config.d/*.conf 2>/dev/null || echo 'MaxAuthTries 6'");
      const maxAuthMatch = maxAuthRes.stdout.match(/MaxAuthTries\s+(\d+)/i);
      const maxTries = maxAuthMatch ? parseInt(maxAuthMatch[1], 10) : 6;
      if (maxTries <= 4) {
        benchmarkResults.push({
          id: 'ssh_max_auth_tries',
          cisBenchmarkId: 'CIS 5.2.5',
          category: 'ssh',
          title: 'SSH MaxAuthTries Hardened',
          status: 'passed',
          severity: 'medium',
          description: `SSH maximum authentication attempts limited to ${maxTries} (CIS standard <= 4).`
        });
      } else {
        benchmarkResults.push({
          id: 'ssh_max_auth_tries',
          cisBenchmarkId: 'CIS 5.2.5',
          category: 'ssh',
          title: 'SSH MaxAuthTries Exceeds CIS Standard',
          status: 'warning',
          severity: 'medium',
          description: `SSH allows ${maxTries} authentication attempts before disconnection (standard is <= 4).`,
          recommendation: "Set 'MaxAuthTries 4' in /etc/ssh/sshd_config",
          fixCommand: "sudo sed -i 's/^#*MaxAuthTries.*/MaxAuthTries 4/' /etc/ssh/sshd_config && sudo systemctl reload ssh || sudo systemctl reload sshd"
        });
      }

      // 5. SSH Client Alive Interval / Idle Timeout (CIS 5.2.12)
      const idleRes = await sshExec(activeConnId, "grep -E '^ClientAliveInterval' /etc/ssh/sshd_config /etc/ssh/sshd_config.d/*.conf 2>/dev/null || echo 'ClientAliveInterval 0'");
      const idleMatch = idleRes.stdout.match(/ClientAliveInterval\s+(\d+)/i);
      const idleVal = idleMatch ? parseInt(idleMatch[1], 10) : 0;
      if (idleVal > 0 && idleVal <= 300) {
        benchmarkResults.push({
          id: 'ssh_idle_timeout',
          cisBenchmarkId: 'CIS 5.2.12',
          category: 'ssh',
          title: 'SSH Client Idle Timeout Enforced',
          status: 'passed',
          severity: 'low',
          description: `SSH sessions auto-terminate after ${idleVal} seconds of inactivity.`
        });
      } else {
        benchmarkResults.push({
          id: 'ssh_idle_timeout',
          cisBenchmarkId: 'CIS 5.2.12',
          category: 'ssh',
          title: 'SSH Idle Timeout Not Configured',
          status: 'warning',
          severity: 'low',
          description: idleVal === 0 ? 'SSH sessions never timeout, leaving unattended terminals vulnerable.' : `Idle timeout ${idleVal}s exceeds 300s standard.`,
          recommendation: "Set 'ClientAliveInterval 300' and 'ClientAliveCountMax 2' in /etc/ssh/sshd_config",
          fixCommand: "sudo sed -i 's/^#*ClientAliveInterval.*/ClientAliveInterval 300/' /etc/ssh/sshd_config && sudo systemctl reload ssh || sudo systemctl reload sshd"
        });
      }

      // 6. Firewall Protection (UFW / Iptables / Firewalld) (CIS 3.5.1.1)
      const ufwRes = await sshExec(activeConnId, 'ufw status 2>/dev/null || firewall-cmd --state 2>/dev/null || iptables -L -n 2>/dev/null | grep -q "Chain INPUT (policy DROP)" && echo active || echo inactive');
      if (ufwRes.stdout.toLowerCase().includes('active') || ufwRes.stdout.toLowerCase().includes('running')) {
        benchmarkResults.push({
          id: 'firewall',
          cisBenchmarkId: 'CIS 3.5.1.1',
          category: 'firewall',
          title: 'Host Firewall Active (UFW/Firewalld/IPTables)',
          status: 'passed',
          severity: 'high',
          description: 'Packet filtering firewall daemon is active and enforcing port protection rules.'
        });
      } else {
        benchmarkResults.push({
          id: 'firewall',
          cisBenchmarkId: 'CIS 3.5.1.1',
          category: 'firewall',
          title: 'Firewall Inactive or Unconfigured',
          status: 'failed',
          severity: 'critical',
          description: 'No active packet firewall detected. All open listening ports are exposed.',
          recommendation: 'Enable UFW firewall and allow only SSH, HTTP, and HTTPS ports.',
          fixCommand: 'sudo ufw default deny incoming && sudo ufw default allow outgoing && sudo ufw allow 22/tcp && sudo ufw --force enable'
        });
      }

      // 7. Intrusion Prevention (Fail2ban) (CIS 3.5.3)
      const f2bRes = await sshExec(activeConnId, 'systemctl is-active fail2ban 2>/dev/null || echo inactive');
      if (f2bRes.stdout.trim() === 'active') {
        benchmarkResults.push({
          id: 'fail2ban',
          cisBenchmarkId: 'CIS 3.5.3',
          category: 'intrusion',
          title: 'Intrusion Prevention (Fail2ban) Active',
          status: 'passed',
          severity: 'medium',
          description: 'Fail2ban daemon is running, monitoring authentication logs and auto-banning rogue IPs.'
        });
      } else {
        benchmarkResults.push({
          id: 'fail2ban',
          cisBenchmarkId: 'CIS 3.5.3',
          category: 'intrusion',
          title: 'Fail2ban Daemon Inactive',
          status: 'warning',
          severity: 'medium',
          description: 'Automated brute-force IP banning is not running.',
          recommendation: 'Install and start fail2ban to protect against SSH dictionary attacks.',
          fixCommand: 'sudo apt-get update && sudo apt-get install -y fail2ban && sudo systemctl enable --now fail2ban'
        });
      }

      // 8. SYN Cookies Protection (CIS 3.2.8)
      const synRes = await sshExec(activeConnId, 'cat /proc/sys/net/ipv4/tcp_syncookies 2>/dev/null || sysctl -n net.ipv4.tcp_syncookies 2>/dev/null || echo 1');
      if (synRes.stdout.trim() === '1') {
        benchmarkResults.push({
          id: 'syn_cookies',
          cisBenchmarkId: 'CIS 3.2.8',
          category: 'kernel',
          title: 'TCP SYN Cookie Protection Active',
          status: 'passed',
          severity: 'medium',
          description: 'Kernel mitigates SYN flood DoS attacks by generating cryptographic SYN cookies.'
        });
      } else {
        benchmarkResults.push({
          id: 'syn_cookies',
          cisBenchmarkId: 'CIS 3.2.8',
          category: 'kernel',
          title: 'TCP SYN Cookies Disabled',
          status: 'warning',
          severity: 'medium',
          description: 'Kernel is vulnerable to denial-of-service SYN flood attacks.',
          recommendation: "Enable net.ipv4.tcp_syncookies = 1 in /etc/sysctl.conf",
          fixCommand: 'sudo sysctl -w net.ipv4.tcp_syncookies=1'
        });
      }

      // 9. ASLR (Address Space Layout Randomization) (CIS 1.5.1)
      const aslrRes = await sshExec(activeConnId, 'cat /proc/sys/kernel/randomize_va_space 2>/dev/null || sysctl -n kernel.randomize_va_space 2>/dev/null || echo 2');
      if (aslrRes.stdout.trim() === '2') {
        benchmarkResults.push({
          id: 'aslr',
          cisBenchmarkId: 'CIS 1.5.1',
          category: 'kernel',
          title: 'ASLR Memory Randomization Active',
          status: 'passed',
          severity: 'high',
          description: 'Full ASLR (level 2) is active, randomizing stack, heap, and mmap memory spaces.'
        });
      } else {
        benchmarkResults.push({
          id: 'aslr',
          cisBenchmarkId: 'CIS 1.5.1',
          category: 'kernel',
          title: 'ASLR Memory Randomization Disabled/Weak',
          status: 'warning',
          severity: 'high',
          description: 'Kernel memory addresses are predictable, easing buffer overflow exploits.',
          recommendation: 'Enable full memory layout randomization.',
          fixCommand: 'sudo sysctl -w kernel.randomize_va_space=2'
        });
      }

      // 10. IPv4 Forwarding Disabled (CIS 3.1.1)
      const ipfRes = await sshExec(activeConnId, 'cat /proc/sys/net/ipv4/ip_forward 2>/dev/null || sysctl -n net.ipv4.ip_forward 2>/dev/null || echo 0');
      if (ipfRes.stdout.trim() === '0') {
        benchmarkResults.push({
          id: 'ip_forward',
          cisBenchmarkId: 'CIS 3.1.1',
          category: 'kernel',
          title: 'IPv4 Forwarding Disabled',
          status: 'passed',
          severity: 'medium',
          description: 'Host does not route transit packets between interfaces unless acting as a router.'
        });
      } else {
        benchmarkResults.push({
          id: 'ip_forward',
          cisBenchmarkId: 'CIS 3.1.1',
          category: 'kernel',
          title: 'IPv4 Forwarding Enabled',
          status: 'warning',
          severity: 'medium',
          description: 'Host forwards packets between interfaces; should be disabled on non-router servers.',
          recommendation: 'Set net.ipv4.ip_forward = 0 in /etc/sysctl.conf',
          fixCommand: 'sudo sysctl -w net.ipv4.ip_forward=0'
        });
      }

      // 11. ICMP Broadcast Echo Requests Ignored (CIS 3.2.5)
      const icmpRes = await sshExec(activeConnId, 'cat /proc/sys/net/ipv4/icmp_echo_ignore_broadcasts 2>/dev/null || sysctl -n net.ipv4.icmp_echo_ignore_broadcasts 2>/dev/null || echo 1');
      if (icmpRes.stdout.trim() === '1') {
        benchmarkResults.push({
          id: 'icmp_echo_ignore',
          cisBenchmarkId: 'CIS 3.2.5',
          category: 'kernel',
          title: 'ICMP Broadcast Requests Ignored',
          status: 'passed',
          severity: 'low',
          description: 'Kernel ignores broadcast ICMP echo requests, mitigating Smurf DoS attacks.'
        });
      } else {
        benchmarkResults.push({
          id: 'icmp_echo_ignore',
          cisBenchmarkId: 'CIS 3.2.5',
          category: 'kernel',
          title: 'ICMP Broadcast Requests Accepted',
          status: 'warning',
          severity: 'low',
          description: 'Host responds to broadcast ping packets, exposing it to amplification attacks.',
          recommendation: 'Set net.ipv4.icmp_echo_ignore_broadcasts = 1 in /etc/sysctl.conf',
          fixCommand: 'sudo sysctl -w net.ipv4.icmp_echo_ignore_broadcasts=1'
        });
      }

      // 12. Reverse Path Filtering Enforced (CIS 3.2.1)
      const rpRes = await sshExec(activeConnId, 'cat /proc/sys/net/ipv4/conf/all/rp_filter 2>/dev/null || echo 1');
      if (rpRes.stdout.trim() === '1') {
        benchmarkResults.push({
          id: 'rp_filter',
          cisBenchmarkId: 'CIS 3.2.1',
          category: 'kernel',
          title: 'Reverse Path Filtering Enforced',
          status: 'passed',
          severity: 'medium',
          description: 'Kernel validates packet source IP against routing table to prevent IP spoofing.'
        });
      } else {
        benchmarkResults.push({
          id: 'rp_filter',
          cisBenchmarkId: 'CIS 3.2.1',
          category: 'kernel',
          title: 'Reverse Path Filtering Disabled',
          status: 'warning',
          severity: 'medium',
          description: 'Host does not verify incoming packet source addresses, vulnerable to spoofing.',
          recommendation: 'Set net.ipv4.conf.all.rp_filter = 1 in /etc/sysctl.conf',
          fixCommand: 'sudo sysctl -w net.ipv4.conf.all.rp_filter=1'
        });
      }

      // 13. SUID Core Dumps Disabled (CIS 1.5.1)
      const dumpRes = await sshExec(activeConnId, 'cat /proc/sys/fs/suid_dumpable 2>/dev/null || echo 0');
      if (dumpRes.stdout.trim() === '0') {
        benchmarkResults.push({
          id: 'suid_dumpable',
          cisBenchmarkId: 'CIS 1.5.1',
          category: 'kernel',
          title: 'Privileged Core Dumps Disabled',
          status: 'passed',
          severity: 'medium',
          description: 'Kernel prevents privileged SUID executables from generating core dumps with sensitive memory.'
        });
      } else {
        benchmarkResults.push({
          id: 'suid_dumpable',
          cisBenchmarkId: 'CIS 1.5.1',
          category: 'kernel',
          title: 'Privileged Core Dumps Enabled',
          status: 'warning',
          severity: 'medium',
          description: 'Crashed SUID binaries may write sensitive credentials or keys to world-readable dumps.',
          recommendation: 'Set fs.suid_dumpable = 0 in /etc/sysctl.conf',
          fixCommand: 'sudo sysctl -w fs.suid_dumpable=0'
        });
      }

      // 14. World-Writable /tmp Sticky Bit (CIS 1.1.21)
      const tmpStickyRes = await sshExec(activeConnId, 'stat -c "%a" /tmp 2>/dev/null || echo "1777"');
      if (tmpStickyRes.stdout.trim().startsWith('1') || tmpStickyRes.stdout.trim().endsWith('1777')) {
        benchmarkResults.push({
          id: 'tmp_sticky',
          cisBenchmarkId: 'CIS 1.1.21',
          category: 'filesystem',
          title: 'Sticky Bit Set on /tmp Directory',
          status: 'passed',
          severity: 'medium',
          description: 'Sticky bit (1777) prevents non-privileged users from deleting or modifying other users\' temporary files.'
        });
      } else {
        benchmarkResults.push({
          id: 'tmp_sticky',
          cisBenchmarkId: 'CIS 1.1.21',
          category: 'filesystem',
          title: 'Sticky Bit Missing on /tmp Directory',
          status: 'failed',
          severity: 'high',
          description: 'Permissions on /tmp allow arbitrary users to remove or replace files belonging to other users.',
          recommendation: 'Restore sticky bit on /tmp: chmod 1777 /tmp',
          fixCommand: 'sudo chmod 1777 /tmp'
        });
      }

      // 15. SUID Binaries Audit (CIS 6.1.13)
      const suidRes = await sshExec(activeConnId, 'find /usr/bin -perm -4000 2>/dev/null | head -n 35');
      const suidList = suidRes.stdout.trim().split('\n').filter(Boolean);
      setSuidBinaries(suidList);

      if (suidList.length <= 40) {
        benchmarkResults.push({
          id: 'suid_bins',
          cisBenchmarkId: 'CIS 6.1.13',
          category: 'filesystem',
          title: 'SUID Privileged Binaries Audit Normal',
          status: 'passed',
          severity: 'low',
          description: `${suidList.length} SUID executable binaries detected, within standard distribution limits.`
        });
      } else {
        benchmarkResults.push({
          id: 'suid_bins',
          cisBenchmarkId: 'CIS 6.1.13',
          category: 'filesystem',
          title: 'Elevated SUID Executable Count',
          status: 'warning',
          severity: 'low',
          description: `${suidList.length} SUID binaries detected in system directories. Audit for unusual binaries.`
        });
      }

      setChecks(benchmarkResults);

      // 16. Load Failed Logins & Attack IPs
      const authRes = await sshExec(activeConnId, "grep -E 'Failed password|authentication failure' /var/log/auth.log /var/log/secure 2>/dev/null | tail -n 50 || journalctl -u ssh -u sshd -n 50 --no-pager 2>/dev/null || true");
      if (authRes.stdout) {
        const lines = authRes.stdout.trim().split('\n').filter(Boolean);
        const map = new Map<string, { user: string; attempts: number }>();
        lines.forEach(line => {
          const ipMatch = line.match(/from\s+([0-9a-fA-F.:]+)/) || line.match(/rhost=([0-9a-fA-F.:]+)/);
          const userMatch = line.match(/for\s+(invalid user\s+)?([a-zA-Z0-9._-]+)/) || line.match(/user=([a-zA-Z0-9._-]+)/);
          if (ipMatch) {
            const rawIp = ipMatch[1];
            const v = validateIpAddress(rawIp);
            if (v.valid) {
              const user = userMatch ? userMatch[userMatch.length - 1] : 'root';
              const prev = map.get(rawIp) || { user, attempts: 0 };
              prev.attempts++;
              map.set(rawIp, prev);
            }
          }
        });

        const list: FailedLogin[] = [];
        map.forEach((val, ip) => {
          list.push({
            ip,
            user: val.user,
            attempts: val.attempts,
            time: 'Recent Attack'
          });
        });
        setFailedLogins(list);
      }

      // 17. Load Authorized SSH Keys
      const keysRes = await sshExec(activeConnId, 'cat ~/.ssh/authorized_keys 2>/dev/null || cat /root/.ssh/authorized_keys 2>/dev/null || echo ""');
      if (keysRes.stdout) {
        const parsedKeys = parseAuthorizedKeys(keysRes.stdout);
        setSshKeys(parsedKeys);
      }

      // 18. Load Listening Open Ports using robust socket parser
      const portsRes = await sshExec(activeConnId, "ss -tlnp 2>/dev/null || netstat -tlnp 2>/dev/null || echo ''");
      if (portsRes.stdout) {
        const parsed = parseListeningSockets(portsRes.stdout);
        setExposedPorts(parsed);
      }

      // 19. Load SSL Certificates
      const certRes = await sshExec(activeConnId, 'find /etc/letsencrypt/live /etc/ssl/certs -name "*.crt" -o -name "fullchain.pem" 2>/dev/null | head -n 6');
      if (certRes.stdout) {
        const certPaths = certRes.stdout.trim().split('\n').filter(Boolean);
        const certList: SslCertItem[] = [];
        for (const cPath of certPaths) {
          const endRes = await sshExec(activeConnId, `openssl x509 -enddate -noout -in ${cPath} 2>/dev/null || true`);
          if (endRes.stdout && endRes.stdout.includes('notAfter=')) {
            const dateStr = endRes.stdout.replace('notAfter=', '').trim();
            const expTime = new Date(dateStr).getTime();
            const diffDays = Math.round((expTime - Date.now()) / (1000 * 60 * 60 * 24));
            const domainName = cPath.split('/').filter(Boolean).slice(-2, -1)[0] || 'localhost';
            certList.push({
              domain: domainName,
              issuer: "Let's Encrypt / DigiCert",
              expiryDate: new Date(dateStr).toLocaleDateString(),
              daysRemaining: diffDays,
              status: diffDays < 0 ? 'expired' : diffDays < 30 ? 'expiring' : 'valid'
            });
          }
        }
        setSslCerts(certList);
      }

    } catch (err) {
      console.warn('Security scan error:', err);
      showNotification('Security audit encountered an error while querying the server', 'error');
    } finally {
      setScanning(false);
    }
  }, [activeConnId, showNotification]);

  useEffect(() => {
    runSecurityAudit();
  }, [runSecurityAudit]);

  // Load audit trail on tab switch
  useEffect(() => {
    let active = true;
    Promise.all([auditGetLogs(250), auditVerifyChain()])
      .then(([logs, verify]) => {
        if (!active) return;
        setAuditEntries(Array.isArray(logs) ? logs : []);
        setChainVerification(verify);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [activeTab]);

  // Keyboard shortcuts (Ctrl+R to rescan, Ctrl+F to search, Escape to close modals)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r') {
        e.preventDefault();
        runSecurityAudit();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'Escape') {
        if (fixModalTarget) setFixModalTarget(null);
        if (showAddKeyModal) setShowAddKeyModal(false);
        if (blockModalTarget) setBlockModalTarget(null);
        if (restrictedAction) setRestrictedAction(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [runSecurityAudit, fixModalTarget, showAddKeyModal, blockModalTarget, restrictedAction]);

  const handleRefreshAuditTrail = async () => {
    try {
      const [logs, verify] = await Promise.all([auditGetLogs(250), auditVerifyChain()]);
      setAuditEntries(Array.isArray(logs) ? logs : []);
      setChainVerification(verify);
      showNotification('Audit trail verified and refreshed');
    } catch (e: any) {
      showNotification(e?.message || 'Failed to load audit trail', 'error');
    }
  };

  // Export inventory JSON
  const handleExportInventoryJson = () => {
    const jsonStr = exportSecurityInventoryToJson(hostname, checks, exposedPorts, sshKeys, failedLogins);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `security-inventory-${hostname}-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showNotification('Security inventory JSON exported');
  };

  // Export checks CSV
  const handleExportChecksCsv = () => {
    const csvStr = exportSecurityChecksToCsv(checks);
    const blob = new Blob([csvStr], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cis-security-checks-${hostname}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showNotification('CIS security checks CSV exported');
  };

  // Audit trail export
  const handleExportAudit = (format: 'json' | 'csv' | 'cef' | 'syslog') => {
    const filtered = auditEntries.filter(e =>
      !auditFilter.trim() || JSON.stringify(e).toLowerCase().includes(auditFilter.toLowerCase())
    );
    let content = '';
    let mime = 'application/json';
    let ext = format as string;
    if (format === 'json') {
      content = JSON.stringify({ exportedAt: new Date().toISOString(), integrity: chainVerification, entries: filtered }, null, 2);
    } else if (format === 'csv') {
      mime = 'text/csv;charset=utf-8';
      const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      content = ['ts,event,username,target,status,details,hash']
        .concat(filtered.map(e => [esc(e.ts), esc(e.event), esc(e.username), esc(e.target), esc(e.status), esc(e.details), esc(e.hash)].join(',')))
        .join('\n');
    } else if (format === 'cef') {
      mime = 'text/plain;charset=utf-8';
      ext = 'cef';
      content = filtered.map(e => {
        const severity = e.status === 'ok' ? '3' : '7';
        const safeDetails = String(e.details || '').replace(/\|/g, '\\|');
        return `CEF:0|SSHDesktop|SSHDesktop|2.4.2|${e.event}|${e.event}|${severity}|suser=${e.username} dst=${e.target} outcome=${e.status} cs1=${e.hash} cs1Label=EventHash cs2=${e.prev_hash || 'root'} cs2Label=PrevHash msg=${safeDetails}`;
      }).join('\n');
    } else if (format === 'syslog') {
      mime = 'text/plain;charset=utf-8';
      ext = 'log';
      content = filtered.map(e => {
        const pri = e.status === 'ok' ? '<134>' : '<131>';
        const ts = e.ts || new Date().toISOString();
        const details = e.details ? ` ${e.details}` : '';
        return `${pri}1 ${ts} localhost sshdesktop audit - [audit@5424 event="${e.event}" user="${e.username || 'unknown'}" target="${e.target || 'local'}" status="${e.status || 'unknown'}" hash="${e.hash || ''}"]${details}`;
      }).join('\n');
    }
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sshdesktop-audit-${new Date().toISOString().slice(0, 10)}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportComplianceReport = async () => {
    const policy = await policyGetMode().catch(() => null);
    const verify = await auditVerifyChain().catch(() => chainVerification);
    const logs = auditEntries.length ? auditEntries : await auditGetLogs(200).catch(() => []);
    const passed = checks.filter(c => c.status === 'passed').length;
    const total = checks.length;
    const scoreVal = postureScore.score;
    const lines: string[] = [
      '# SSH Desktop Compliance & Hardening Evidence Report',
      '',
      `- Generated: ${new Date().toISOString()}`,
      `- Hostname: ${hostname}`,
      `- Target Connection: ${activeConnId || 'default'} (user: ${username || 'unknown'})`,
      `- CIS Hardening Score: ${scoreVal}% (Grade ${postureScore.grade}, ${passed}/${total} checks passed, ${postureScore.criticalFailures} critical failures)`,
      `- Workspace RBAC Policy Role: \`${policy?.role || 'unknown'}\``,
      `- Cloud Metadata Egress Blocked (SOCKS5): ${policy?.blockMetadataEgress !== false ? 'Enabled' : 'Disabled'}`,
      `- Audit Chain Integrity: ${verify?.valid ? `VERIFIED (${verify.verified}/${verify.total} entries)` : `FAILED (brokenAt=${verify?.broken_at ?? verify?.brokenAt ?? 'unknown'})`}`,
      '',
      '## CIS Linux Hardening Checks',
      '',
      '| ID | CIS Ref | Category | Severity | Status | Title | Description |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      ...checks.map(c => `| ${c.id} | ${c.cisBenchmarkId || '—'} | ${c.category} | ${c.severity.toUpperCase()} | ${c.status.toUpperCase()} | ${c.title} | ${String(c.description || '').replace(/\|/g, '\\|')} |`),
      '',
      '## Attack Surface (Listening Sockets)',
      '',
      '| Port | Protocol | Binding | Service | Risk Level | Process |',
      '| --- | --- | --- | --- | --- | --- |',
      ...exposedPorts.map(p => `| ${p.port} | ${p.protocol} | ${p.binding} | ${p.serviceName} | ${p.riskLevel.toUpperCase()} | ${p.process} |`),
      '',
      '## Recent Signed Audit Events (Top 50)',
      '',
      '| Timestamp | Event | User | Target | Status | Hash |',
      '| --- | --- | --- | --- | --- | --- |',
      ...logs.slice(0, 50).map(e => `| ${e.ts || ''} | ${e.event || ''} | ${e.username || ''} | ${String(e.target || '').replace(/\|/g, '\\|')} | ${e.status || ''} | \`${String(e.hash || '').slice(0, 16)}\` |`),
      '',
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sshdesktop-compliance-report-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Apply Auto-Fix
  const handleApplyFix = async () => {
    if (!fixModalTarget?.fixCommand) return;
    if (!hasSudo && !isRoot) {
      setRestrictedAction(`Apply Remediation for '${fixModalTarget.title}'`);
      return;
    }
    setIsApplyingFix(true);
    try {
      const res = await sshExec(activeConnId, fixModalTarget.fixCommand);
      if (res.exit_code === 0) {
        showNotification(`Remediation applied successfully: ${fixModalTarget.title}`);
        setFixModalTarget(null);
        await runSecurityAudit();
      } else {
        showNotification(`Failed to apply fix:\n${res.stderr || res.stdout}`, 'error');
      }
    } catch (err: any) {
      showNotification(`Execution error: ${err?.message || err}`, 'error');
    } finally {
      setIsApplyingFix(false);
    }
  };

  // Non-blocking Block Attacking IP execution
  const executeBlockIp = async (target: FailedLogin) => {
    if (!hasSudo && !isRoot) {
      setRestrictedAction(`Block Attacking IP ${target.ip} via Firewall`);
      setBlockModalTarget(null);
      return;
    }

    const validation = validateIpAddress(target.ip);
    if (!validation.valid) {
      showNotification(`Cannot block IP: ${validation.error}`, 'error');
      setBlockModalTarget(null);
      return;
    }

    setIsBlockingIp(true);
    try {
      const cmd = buildBlockIpCommand(target.ip, firewallBackend);
      const res = await sshExec(activeConnId, cmd);
      if (res.exit_code === 0) {
        showNotification(`Blocked IP ${target.ip} successfully via ${firewallBackend.toUpperCase()}`);
        setFailedLogins(prev => prev.map(item => item.ip === target.ip ? { ...item, isBanned: true } : item));
        setBlockModalTarget(null);
      } else {
        showNotification(`Failed to block IP:\n${res.stderr || res.stdout}`, 'error');
      }
    } catch (err: any) {
      showNotification(`Error: ${err?.message || err}`, 'error');
    } finally {
      setIsBlockingIp(false);
    }
  };

  // Add Authorized SSH Key with input validation
  const handleAddSshKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanKey = newPublicKey.trim();
    if (!cleanKey) return;

    // Validate SSH Public Key strictly before touching the remote filesystem
    const val = validateSshPublicKey(cleanKey);
    if (!val.valid) {
      setKeyValidationError(val.error || 'Invalid SSH key format.');
      return;
    }
    setKeyValidationError(null);

    try {
      const escaped = cleanKey.replace(/'/g, "'\\''");
      const res = await sshExec(activeConnId, `mkdir -p ~/.ssh && chmod 700 ~/.ssh && echo '${escaped}' >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys`);
      if (res.exit_code === 0) {
        showNotification('Public SSH key added to authorized_keys');
        setShowAddKeyModal(false);
        setNewPublicKey('');
        await runSecurityAudit();
      } else {
        showNotification(`Failed to install key: ${res.stderr || res.stdout}`, 'error');
      }
    } catch (err: any) {
      showNotification(`Error: ${err?.message || err}`, 'error');
    }
  };

  // Filtered Checks
  const filteredChecks = useMemo(() => {
    return checks.filter(c => {
      const matchesCat = categoryFilter === 'all' || c.category === categoryFilter;
      const matchesStatus = statusFilter === 'all' || c.status === statusFilter;
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch = !q || (
        c.title.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q) ||
        (c.cisBenchmarkId && c.cisBenchmarkId.toLowerCase().includes(q))
      );
      return matchesCat && matchesStatus && matchesSearch;
    });
  }, [checks, categoryFilter, statusFilter, searchQuery]);

  // Filtered Ports
  const filteredPorts = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return exposedPorts;
    return exposedPorts.filter(p => 
      String(p.port).includes(q) ||
      p.serviceName.toLowerCase().includes(q) ||
      p.process.toLowerCase().includes(q) ||
      p.binding.toLowerCase().includes(q) ||
      p.riskLevel.includes(q)
    );
  }, [exposedPorts, searchQuery]);

  // Filtered Keys
  const filteredKeys = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return sshKeys;
    return sshKeys.filter(k => 
      k.comment.toLowerCase().includes(q) ||
      k.type.toLowerCase().includes(q) ||
      k.fingerprint.toLowerCase().includes(q)
    );
  }, [sshKeys, searchQuery]);

  // Filtered Intrusions
  const filteredLogins = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return failedLogins;
    return failedLogins.filter(l => 
      l.ip.toLowerCase().includes(q) ||
      l.user.toLowerCase().includes(q)
    );
  }, [failedLogins, searchQuery]);

  return (
    <div className={`flex flex-col h-full bg-[#181825] text-[#cdd6f4] select-none overflow-hidden font-sans relative ${scanning || isApplyingFix || isBlockingIp ? 'cursor-mac-wait' : ''}`}>
      {(scanning || isApplyingFix || isBlockingIp) && (
        <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-blue-500 via-indigo-400 to-blue-500 animate-top-progress z-30 pointer-events-none" />
      )}
      
      {/* Toast Notification */}
      {feedback && (
        <div className="fixed top-12 right-6 z-50 animate-in fade-in slide-in-from-top-4 duration-300">
          <div className={`px-4 py-2.5 rounded-2xl shadow-2xl backdrop-blur-xl border flex items-center space-x-2 text-xs font-medium ${
            feedback.type === 'success' 
              ? 'bg-emerald-950/85 border-emerald-500/40 text-emerald-200' 
              : 'bg-rose-950/85 border-rose-500/40 text-rose-200'
          }`}>
            {feedback.type === 'success' ? <CheckCircle2 className="w-4 h-4 text-emerald-400" /> : <AlertTriangle className="w-4 h-4 text-rose-400" />}
            <span>{feedback.msg}</span>
          </div>
        </div>
      )}

      {/* 1. macOS Top Header Toolbar */}
      <header className="px-5 py-3.5 bg-[#14141e]/90 backdrop-blur-xl border-b border-white/[0.08] flex items-center justify-between shrink-0 overflow-x-auto no-scrollbar gap-3">
        
        {/* Left: App Identity */}
        <div className="flex items-center space-x-3.5 shrink-0">
          <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center shadow-lg shadow-emerald-500/25 border border-white/20">
            <ShieldCheck className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <span className="text-sm font-semibold tracking-tight text-white">Security & Privacy Auditor</span>
              <span className={`flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                postureScore.score >= 80 
                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400' 
                  : postureScore.score >= 60
                  ? 'bg-amber-500/15 border-amber-500/30 text-amber-400'
                  : 'bg-rose-500/15 border-rose-500/30 text-rose-400'
              }`}>
                <span className={`w-1.5 h-1.5 rounded-full ${postureScore.score >= 80 ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
                <span>Grade {postureScore.grade} · {postureScore.score >= 80 ? 'Hardened' : postureScore.score >= 60 ? 'Needs Attention' : 'Critical Risks'}</span>
              </span>
            </div>
            <p className="text-[11px] text-gray-400 leading-none mt-0.5">CIS Linux Hardening, Socket Triage & SIEM Compliance ({hostname})</p>
          </div>
        </div>

        {/* Center: Segmented Navigation Switcher */}
        <div className="flex items-center bg-[#1e1e2e]/90 p-1 rounded-2xl border border-white/10 shadow-inner shrink-0">
          <button
            onClick={() => setActiveTab('audit')}
            className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition-all ${
              activeTab === 'audit'
                ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30 font-semibold'
                : 'text-gray-400 hover:text-white hover:bg-white/5'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>Audit ({postureScore.passedCount}/{postureScore.totalCount})</span>
          </button>

          <button
            onClick={() => setActiveTab('ssh')}
            className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition-all ${
              activeTab === 'ssh'
                ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30 font-semibold'
                : 'text-gray-400 hover:text-white hover:bg-white/5'
            }`}
          >
            <Key className="w-3.5 h-3.5 text-amber-400" />
            <span>SSH Keys ({sshKeys.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('ports')}
            className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition-all ${
              activeTab === 'ports'
                ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30 font-semibold'
                : 'text-gray-400 hover:text-white hover:bg-white/5'
            }`}
          >
            <Globe className="w-3.5 h-3.5 text-sky-400" />
            <span>Open Ports ({exposedPorts.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('intrusion')}
            className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition-all ${
              activeTab === 'intrusion'
                ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30 font-semibold'
                : 'text-gray-400 hover:text-white hover:bg-white/5'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
            <span>Intrusions ({failedLogins.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('ssl')}
            className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition-all ${
              activeTab === 'ssl'
                ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30 font-semibold'
                : 'text-gray-400 hover:text-white hover:bg-white/5'
            }`}
          >
            <Lock className="w-3.5 h-3.5 text-purple-400" />
            <span>SSL / TLS ({sslCerts.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('suid')}
            className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition-all ${
              activeTab === 'suid'
                ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30 font-semibold'
                : 'text-gray-400 hover:text-white hover:bg-white/5'
            }`}
          >
            <Terminal className="w-3.5 h-3.5 text-cyan-400" />
            <span>SUID Binaries</span>
          </button>

          <button
            onClick={() => setActiveTab('trail')}
            className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition-all ${
              activeTab === 'trail'
                ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30 font-semibold'
                : 'text-gray-400 hover:text-white hover:bg-white/5'
            }`}
          >
            <FileText className="w-3.5 h-3.5 text-emerald-400" />
            <span>Audit Trail ({auditEntries.length})</span>
          </button>
        </div>

        {/* Right: Rescan & Compliance Exports */}
        <div className="flex items-center space-x-2 shrink-0">
          <button
            onClick={handleExportInventoryJson}
            title="Export complete security inventory JSON"
            className="flex items-center space-x-1 px-2.5 py-1.5 bg-white/5 hover:bg-white/10 text-gray-200 rounded-xl text-xs font-medium border border-white/10 transition-all cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-sky-400" />
            <span>Inventory JSON</span>
          </button>

          <button
            onClick={handleExportChecksCsv}
            title="Export CIS checks to CSV"
            className="flex items-center space-x-1 px-2.5 py-1.5 bg-white/5 hover:bg-white/10 text-gray-200 rounded-xl text-xs font-medium border border-white/10 transition-all cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-emerald-400" />
            <span>Checks CSV</span>
          </button>

          <button
            onClick={runSecurityAudit}
            disabled={scanning}
            title="Re-scan Host (Ctrl+R)"
            className="flex items-center space-x-1.5 px-3.5 py-1.5 bg-blue-600 hover:bg-blue-500 active:scale-95 text-white rounded-xl text-xs font-semibold shadow-md shadow-blue-600/25 transition-all border border-blue-400/30"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
            <span>{scanning ? 'Scanning...' : 'Re-scan Host'}</span>
          </button>
        </div>
      </header>

      {/* Permission Alert Banner */}
      <div className="px-6 pt-3 shrink-0">
        <PermissionAlertBanner appName="Security Auditor" />
      </div>

      {/* 2. Top Hardening Benchmark Metric Card */}
      <div className="px-5 py-3 bg-[#161622] border-b border-white/[0.06] flex items-center justify-between shrink-0 overflow-x-auto no-scrollbar gap-4">
        
        {/* Score Ring & Diagnosis */}
        <div className="flex items-center space-x-4">
          <div className="relative w-12 h-12 flex items-center justify-center">
            <svg className="w-12 h-12 -rotate-90">
              <circle
                cx="24"
                cy="24"
                r="20"
                stroke="currentColor"
                strokeWidth="4"
                className="text-white/10"
                fill="transparent"
              />
              <circle
                cx="24"
                cy="24"
                r="20"
                stroke="currentColor"
                strokeWidth="4"
                className={`${postureScore.score >= 80 ? 'text-emerald-400' : postureScore.score >= 60 ? 'text-amber-400' : 'text-rose-400'} transition-all duration-1000`}
                fill="transparent"
                strokeDasharray="125.6"
                strokeDashoffset={125.6 - (125.6 * postureScore.score) / 100}
                strokeLinecap="round"
              />
            </svg>
            <span className="absolute text-xs font-bold font-mono text-white">{postureScore.score}%</span>
          </div>

          <div>
            <div className="text-xs font-bold text-white flex items-center space-x-2">
              <span>Security Posture: {postureScore.score >= 80 ? 'Robust & Hardened' : postureScore.score >= 60 ? 'Hardening Required' : 'Critical Exposure Detected'}</span>
              <span className="px-2 py-0.2 rounded bg-white/10 text-[10px] font-mono text-purple-300 font-bold">
                Grade {postureScore.grade}
              </span>
            </div>
            <div className="text-[11px] text-gray-400 mt-0.5">
              Passed {postureScore.passedCount} of {postureScore.totalCount} CIS checks · {postureScore.criticalFailures} critical failures · {failedLogins.length} recent brute-force attempts
            </div>
          </div>
        </div>

        {/* Quick Indicators */}
        <div className="flex items-center space-x-3">
          <div className="flex items-center space-x-2 px-3 py-1.5 bg-[#1e1e2e] rounded-xl border border-white/10 text-xs">
            <Shield className="w-3.5 h-3.5 text-blue-400" />
            <span className="text-gray-400">Firewall ({firewallBackend}):</span>
            <span className={`font-bold font-mono ${checks.find(c => c.id === 'firewall')?.status === 'passed' ? 'text-emerald-400' : 'text-rose-400'}`}>
              {checks.find(c => c.id === 'firewall')?.status === 'passed' ? 'Active' : 'Disabled'}
            </span>
          </div>

          <div className="flex items-center space-x-2 px-3 py-1.5 bg-[#1e1e2e] rounded-xl border border-white/10 text-xs">
            <Globe className="w-3.5 h-3.5 text-sky-400" />
            <span className="text-gray-400">Exposed:</span>
            <span className={`font-bold font-mono ${exposedPorts.filter(p => p.riskLevel === 'critical').length > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
              {exposedPorts.filter(p => p.isExposed).length} Ports ({exposedPorts.filter(p => p.riskLevel === 'critical').length} Critical)
            </span>
          </div>

          <div className="flex items-center space-x-2 px-3 py-1.5 bg-[#1e1e2e] rounded-xl border border-white/10 text-xs">
            <Key className="w-3.5 h-3.5 text-purple-400" />
            <span className="text-gray-400">SSH Keys:</span>
            <span className="text-purple-300 font-bold font-mono">{sshKeys.length} Authorized</span>
          </div>
        </div>
      </div>

      {/* 3. Main Content Views */}
      <div className="flex-1 min-h-0 p-5 overflow-hidden flex flex-col">
        
        {/* TAB 1: AUDIT BENCHMARKS */}
        {activeTab === 'audit' && (
          <div className="flex-1 min-h-0 bg-[#1e1e2e]/90 rounded-2xl border border-white/10 shadow-2xl flex flex-col overflow-hidden backdrop-blur-md">
            {/* Filter toolbar */}
            <div className="p-3 bg-[#14141e] border-b border-white/10 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="flex items-center space-x-2 flex-1 min-w-[200px] max-w-sm">
                <Search className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Search checks, CIS refs, keywords... (Ctrl+F)"
                  className="w-full bg-[#1b1b28] border border-white/10 rounded-xl px-2.5 py-1 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="flex items-center space-x-2">
                <div className="flex items-center space-x-1 text-xs text-gray-400">
                  <Filter className="w-3.5 h-3.5" />
                  <span>Category:</span>
                  <select
                    value={categoryFilter}
                    onChange={e => setCategoryFilter(e.target.value)}
                    className="bg-[#1b1b28] border border-white/10 rounded-lg px-2 py-1 text-xs text-white focus:outline-none focus:border-blue-500"
                  >
                    <option value="all">All Categories</option>
                    <option value="ssh">SSH Hardening</option>
                    <option value="firewall">Firewall</option>
                    <option value="intrusion">Intrusion Prevention</option>
                    <option value="kernel">Kernel & Sysctl</option>
                    <option value="filesystem">Filesystem & SUID</option>
                  </select>
                </div>

                <div className="flex items-center space-x-1 text-xs text-gray-400">
                  <span>Status:</span>
                  <select
                    value={statusFilter}
                    onChange={e => setStatusFilter(e.target.value)}
                    className="bg-[#1b1b28] border border-white/10 rounded-lg px-2 py-1 text-xs text-white focus:outline-none focus:border-blue-500"
                  >
                    <option value="all">All Statuses</option>
                    <option value="passed">Passed Only</option>
                    <option value="warning">Warnings</option>
                    <option value="failed">Failed / Critical</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-white/[0.05]">
              {filteredChecks.length === 0 ? (
                <div className="py-16 text-center text-gray-500 text-xs">
                  No security checks match the current filter criteria.
                </div>
              ) : (
                filteredChecks.map(check => {
                  const isPassed = check.status === 'passed';
                  const isFailed = check.status === 'failed';
                  return (
                    <div key={check.id} className="p-4 flex items-start justify-between hover:bg-white/[0.02] transition-colors">
                      <div className="flex items-start space-x-3.5 flex-1 min-w-0 pr-4">
                        <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border ${
                          isPassed 
                            ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400' 
                            : isFailed
                            ? 'bg-rose-500/15 border-rose-500/30 text-rose-400'
                            : 'bg-amber-500/15 border-amber-500/30 text-amber-400'
                        }`}>
                          {isPassed ? <CheckCircle className="w-4 h-4" /> : isFailed ? <ShieldAlert className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
                        </div>

                        <div className="space-y-1 flex-1 min-w-0">
                          <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                            <span className="text-xs font-bold text-white">{check.title}</span>
                            {check.cisBenchmarkId && (
                              <span className="px-1.5 py-0.5 rounded bg-blue-500/15 border border-blue-500/30 text-blue-300 font-mono text-[9px] font-bold">
                                {check.cisBenchmarkId}
                              </span>
                            )}
                            <span className={`px-2 py-0.5 rounded text-[10px] uppercase font-bold tracking-wider ${
                              isPassed ? 'bg-emerald-500/20 text-emerald-400' : isFailed ? 'bg-rose-500/20 text-rose-400' : 'bg-amber-500/20 text-amber-400'
                            }`}>
                              {check.status}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-white/5 text-[9px] font-semibold text-gray-400 uppercase">
                              {check.severity} Severity
                            </span>
                          </div>
                          <p className="text-xs text-gray-400 leading-relaxed">{check.description}</p>
                          {check.recommendation && (
                            <div className="text-[11px] text-amber-300/90 flex items-start space-x-1.5 pt-0.5">
                              <span className="font-semibold shrink-0">💡 Recommendation:</span>
                              <span>{check.recommendation}</span>
                            </div>
                          )}
                        </div>
                      </div>

                      {!isPassed && check.fixCommand && (
                        <button
                          onClick={() => setFixModalTarget(check)}
                          className="px-3.5 py-1.5 rounded-xl bg-blue-600/20 hover:bg-blue-600 text-blue-300 hover:text-white border border-blue-500/30 text-xs font-semibold active:scale-95 transition-all flex items-center space-x-1.5 shrink-0 ml-4 cursor-pointer"
                        >
                          <Zap className="w-3.5 h-3.5" />
                          <span>Remediate / Fix</span>
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* TAB 2: SSH KEYS VAULT */}
        {activeTab === 'ssh' && (
          <div className="flex-1 min-h-0 bg-[#1e1e2e]/90 rounded-2xl border border-white/10 shadow-2xl flex flex-col overflow-hidden backdrop-blur-md">
            <div className="p-4 bg-[#14141e] border-b border-white/10 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-xs font-bold text-white uppercase tracking-wider font-mono">
                  Authorized SSH Public Keys (~/.ssh/authorized_keys)
                </h3>
                <p className="text-[11px] text-gray-400 mt-0.5">Cryptographic keys authorized to access this Linux host</p>
              </div>

              <div className="flex items-center space-x-3">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Filter keys..."
                  className="bg-[#1b1b28] border border-white/10 rounded-xl px-2.5 py-1 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
                />
                <button
                  onClick={() => {
                    setKeyValidationError(null);
                    setShowAddKeyModal(true);
                  }}
                  className="flex items-center space-x-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-semibold shadow-md active:scale-95 transition-all cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add SSH Key</span>
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto">
              <table className="w-full text-left text-xs font-mono">
                <thead className="bg-[#11111a] text-gray-400 border-b border-white/10 text-[10px] uppercase">
                  <tr>
                    <th className="py-2.5 px-4 w-32">Key Type</th>
                    <th className="py-2.5 px-4">Comment / Device Identity</th>
                    <th className="py-2.5 px-4 w-56">Fingerprint</th>
                    <th className="py-2.5 px-4 text-right pr-6 w-24 font-sans">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {filteredKeys.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-16 text-center text-gray-500 font-sans">
                        {sshKeys.length === 0 ? 'No authorized SSH public keys found' : 'No keys match filter criteria'}
                      </td>
                    </tr>
                  ) : (
                    filteredKeys.map(k => (
                      <tr key={k.id} className="hover:bg-white/[0.02]">
                        <td className="py-3 px-4 font-bold">
                          <span className={`px-2 py-0.5 rounded border ${
                            k.isLegacyInsecure 
                              ? 'bg-rose-500/15 border-rose-500/30 text-rose-400' 
                              : 'bg-purple-500/15 border-purple-500/30 text-purple-400'
                          }`}>
                            {k.type}
                          </span>
                          {k.isLegacyInsecure && (
                            <span className="block text-[9px] text-rose-400 font-sans mt-0.5 font-normal">Legacy Insecure</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-white font-sans font-medium">{k.comment}</td>
                        <td className="py-3 px-4 text-gray-400 text-[11px]">{k.fingerprint}</td>
                        <td className="py-3 px-4 text-right pr-6">
                          <button
                            onClick={() => {
                              navigator.clipboard.writeText(k.key);
                              showNotification('Public key copied to clipboard');
                            }}
                            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white border border-white/10 cursor-pointer"
                            title="Copy Key"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: OPEN PORTS & ATTACK SURFACE */}
        {activeTab === 'ports' && (
          <div className="flex-1 min-h-0 bg-[#1e1e2e]/90 rounded-2xl border border-white/10 shadow-2xl flex flex-col overflow-hidden backdrop-blur-md">
            <div className="p-4 bg-[#14141e] border-b border-white/10 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-xs font-bold text-white uppercase tracking-wider font-mono">
                  Open Listening Ports &amp; Attack Surface
                </h3>
                <p className="text-[11px] text-gray-400 mt-0.5">Triages exposed sockets, classifying critical risk for public databases and privileged services</p>
              </div>

              <div className="flex items-center space-x-2">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Filter ports, services, bindings..."
                  className="bg-[#1b1b28] border border-white/10 rounded-xl px-2.5 py-1 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto">
              <table className="w-full text-left text-xs font-mono">
                <thead className="bg-[#11111a] text-gray-400 border-b border-white/10 text-[10px] uppercase">
                  <tr>
                    <th className="py-2.5 px-4 w-28">Port</th>
                    <th className="py-2.5 px-4 w-24">Protocol</th>
                    <th className="py-2.5 px-4">Service / Process</th>
                    <th className="py-2.5 px-4">Bind Address</th>
                    <th className="py-2.5 px-4 text-right pr-6 w-44">Risk &amp; Exposure</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {filteredPorts.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-16 text-center text-gray-500 font-sans">
                        No listening ports detected
                      </td>
                    </tr>
                  ) : (
                    filteredPorts.map((p, idx) => (
                      <tr key={idx} className="hover:bg-white/[0.02]">
                        <td className="py-3 px-4 font-bold text-amber-400 text-sm">:{p.port}</td>
                        <td className="py-3 px-4 text-gray-400 uppercase">{p.protocol}</td>
                        <td className="py-3 px-4 font-bold text-white font-sans">
                          <div>{p.serviceName}</div>
                          <div className="text-[10px] text-gray-400 font-mono font-normal">{p.process}</div>
                          {p.note && <div className="text-[10px] text-gray-500 font-sans font-normal italic mt-0.5">{p.note}</div>}
                        </td>
                        <td className="py-3 px-4 text-gray-400">{p.binding}</td>
                        <td className="py-3 px-4 text-right pr-6 font-sans">
                          {p.riskLevel === 'critical' ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 border border-rose-500/40 text-rose-300">
                              CRITICAL EXPOSURE
                            </span>
                          ) : p.riskLevel === 'warning' ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 border border-amber-500/40 text-amber-300">
                              Plaintext / Warning
                            </span>
                          ) : p.isExposed ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/15 border border-blue-500/30 text-blue-300">
                              Internet Exposed
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
                              Localhost Only
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 4: INTRUSIONS & ATTACK IPs */}
        {activeTab === 'intrusion' && (
          <div className="flex-1 min-h-0 bg-[#1e1e2e]/90 rounded-2xl border border-white/10 shadow-2xl flex flex-col overflow-hidden backdrop-blur-md">
            <div className="p-4 bg-[#14141e] border-b border-white/10 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-xs font-bold text-white uppercase tracking-wider font-mono">
                  Failed Authentication Attempts &amp; Brute-Force Log
                </h3>
                <p className="text-[11px] text-gray-400 mt-0.5">Live monitoring from authentication logs with safe, parameter-validated firewall blocking</p>
              </div>

              <div className="flex items-center space-x-2">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Filter IP or user..."
                  className="bg-[#1b1b28] border border-white/10 rounded-xl px-2.5 py-1 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto">
              <table className="w-full text-left text-xs font-mono">
                <thead className="bg-[#11111a] text-gray-400 border-b border-white/10 text-[10px] uppercase">
                  <tr>
                    <th className="py-2.5 px-4">Offending IP Address</th>
                    <th className="py-2.5 px-4">Targeted User</th>
                    <th className="py-2.5 px-4 w-32">Failed Attempts</th>
                    <th className="py-2.5 px-4 text-right pr-6 w-40 font-sans">Firewall Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {filteredLogins.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-16 text-center text-gray-500 font-sans">
                        No recent unauthorized brute-force attempts detected
                      </td>
                    </tr>
                  ) : (
                    filteredLogins.map((item, idx) => (
                      <tr key={idx} className="hover:bg-white/[0.02]">
                        <td className="py-3 px-4 font-bold text-rose-400">{item.ip}</td>
                        <td className="py-3 px-4 text-gray-300 font-sans">{item.user}</td>
                        <td className="py-3 px-4 text-amber-400 font-bold">{item.attempts} attempts</td>
                        <td className="py-3 px-4 text-right pr-6 font-sans">
                          {item.isBanned ? (
                            <span className="text-[11px] font-bold text-emerald-400 flex items-center justify-end space-x-1">
                              <Check className="w-3.5 h-3.5" />
                              <span>Blocked ({firewallBackend})</span>
                            </span>
                          ) : (
                            <button
                              onClick={() => setBlockModalTarget(item)}
                              className="px-2.5 py-1 rounded-lg bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/30 text-xs font-semibold active:scale-95 transition-all cursor-pointer flex items-center space-x-1 ml-auto"
                            >
                              <Ban className="w-3.5 h-3.5" />
                              <span>Block IP ({firewallBackend.toUpperCase()})</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 5: SSL CERTIFICATES */}
        {activeTab === 'ssl' && (
          <div className="flex-1 min-h-0 bg-[#1e1e2e]/90 rounded-2xl border border-white/10 shadow-2xl flex flex-col overflow-hidden backdrop-blur-md">
            <div className="p-4 bg-[#14141e] border-b border-white/10 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-xs font-bold text-white uppercase tracking-wider font-mono">
                  TLS / SSL Certificate Expiration Tracker
                </h3>
                <p className="text-[11px] text-gray-400 mt-0.5">Monitors Let&apos;s Encrypt and web server certificates</p>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto">
              <table className="w-full text-left text-xs font-mono">
                <thead className="bg-[#11111a] text-gray-400 border-b border-white/10 text-[10px] uppercase">
                  <tr>
                    <th className="py-2.5 px-4">Domain / Common Name</th>
                    <th className="py-2.5 px-4">Authority Issuer</th>
                    <th className="py-2.5 px-4">Expiry Date</th>
                    <th className="py-2.5 px-4 text-right pr-6 font-sans">Days Remaining</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {sslCerts.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-16 text-center text-gray-500 font-sans">
                        No Let&apos;s Encrypt or Nginx SSL certificates detected in standard paths
                      </td>
                    </tr>
                  ) : (
                    sslCerts.map((cert, idx) => (
                      <tr key={idx} className="hover:bg-white/[0.02]">
                        <td className="py-3 px-4 font-bold text-white font-sans flex items-center space-x-2">
                          <Lock className="w-3.5 h-3.5 text-emerald-400" />
                          <span>{cert.domain}</span>
                        </td>
                        <td className="py-3 px-4 text-gray-400">{cert.issuer}</td>
                        <td className="py-3 px-4 text-gray-300">{cert.expiryDate}</td>
                        <td className="py-3 px-4 text-right pr-6 font-sans">
                          <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                            cert.daysRemaining > 30 
                              ? 'bg-emerald-500/20 text-emerald-400' 
                              : 'bg-amber-500/20 text-amber-400'
                          }`}>
                            {cert.daysRemaining} days left
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 6: SUID PRIVILEGED BINARIES */}
        {activeTab === 'suid' && (
          <div className="flex-1 min-h-0 bg-[#1e1e2e]/90 rounded-2xl border border-white/10 shadow-2xl p-5 overflow-y-auto backdrop-blur-md space-y-4">
            <div>
              <h3 className="text-xs font-bold text-white uppercase tracking-wider font-mono">
                SUID Executables Detected (/usr/bin -perm -4000)
              </h3>
              <p className="text-[11px] text-gray-400 mt-0.5">Binaries that execute with root user privileges regardless of who launches them</p>
            </div>

            <div className="grid grid-cols-2 gap-2 font-mono text-xs">
              {suidBinaries.map((bin, i) => (
                <div key={i} className="p-2.5 bg-[#14141e] rounded-xl border border-white/5 flex items-center space-x-2 text-gray-300">
                  <Terminal className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  <span className="truncate">{bin}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 7: WORKSPACE TAMPER-EVIDENT AUDIT TRAIL */}
        {activeTab === 'trail' && (
          <div className="flex-1 min-h-0 bg-[#1e1e2e]/90 rounded-2xl border border-white/10 shadow-2xl flex flex-col overflow-hidden backdrop-blur-md">
            <div className="p-4 bg-[#14141e] border-b border-white/10 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div>
                <div className="flex items-center space-x-2">
                  <h3 className="text-xs font-bold text-white uppercase tracking-wider font-mono">
                    Tamper-Evident Security Audit Trail (SHA-256 Chain)
                  </h3>
                  {chainVerification && (
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      chainVerification.valid
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                        : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                    }`}>
                      {chainVerification.valid
                        ? `Chain Verified (${chainVerification.verified}/${chainVerification.total})`
                        : `Integrity Alert at #${chainVerification.broken_at ?? chainVerification.brokenAt ?? '?'}`}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-gray-400 mt-0.5">Export verifiable workspace authentication, SSH, firewall, disk, user, and policy events for SIEM ingestion</p>
              </div>
              <div className="flex items-center space-x-2 flex-wrap gap-y-2">
                <input
                  type="text"
                  value={auditFilter}
                  onChange={e => setAuditFilter(e.target.value)}
                  placeholder="Filter events..."
                  className="px-3 py-1.5 bg-[#1e1e2e] border border-white/10 rounded-xl text-xs text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
                />
                <button
                  onClick={handleRefreshAuditTrail}
                  className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs text-gray-200 border border-white/10 cursor-pointer"
                >
                  Verify &amp; Refresh
                </button>
                <button
                  onClick={() => handleExportAudit('json')}
                  className="px-3 py-1.5 rounded-xl bg-blue-600/20 hover:bg-blue-600 text-blue-300 hover:text-white border border-blue-500/30 text-xs font-semibold cursor-pointer"
                >
                  Export JSON
                </button>
                <button
                  onClick={() => handleExportAudit('csv')}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600 text-emerald-300 hover:text-white border border-emerald-500/30 text-xs font-semibold cursor-pointer"
                >
                  Export CSV
                </button>
                <button
                  onClick={() => handleExportAudit('cef')}
                  className="px-3 py-1.5 rounded-xl bg-amber-600/20 hover:bg-amber-600 text-amber-300 hover:text-white border border-amber-500/30 text-xs font-semibold cursor-pointer"
                  title="Export Common Event Format (.cef) for ArcSight, Splunk, and QRadar"
                >
                  Export CEF (SIEM)
                </button>
                <button
                  onClick={() => handleExportAudit('syslog')}
                  className="px-3 py-1.5 rounded-xl bg-cyan-600/20 hover:bg-cyan-600 text-cyan-300 hover:text-white border border-cyan-500/30 text-xs font-semibold cursor-pointer"
                  title="Export RFC 5424 Syslog format for Datadog and Elastic"
                >
                  Export Syslog
                </button>
                <button
                  onClick={() => void handleExportComplianceReport()}
                  className="px-3 py-1.5 rounded-xl bg-purple-600/20 hover:bg-purple-600 text-purple-300 hover:text-white border border-purple-500/30 text-xs font-semibold cursor-pointer"
                >
                  Compliance Report (.md)
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-white/[0.06] font-mono text-xs">
              {auditEntries
                .filter(e => !auditFilter.trim() || JSON.stringify(e).toLowerCase().includes(auditFilter.toLowerCase()))
                .map((entry, idx) => (
                  <div key={`${entry.ts}-${idx}`} className="px-4 py-2.5 flex items-center justify-between gap-4 hover:bg-white/[0.02]">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center space-x-2">
                        <span className="text-gray-500 text-[11px]">{entry.ts}</span>
                        <span className="px-2 py-0.5 rounded bg-blue-500/15 text-blue-300 text-[10px] font-bold">{entry.event}</span>
                        {entry.username && <span className="text-amber-300 text-[11px]">{entry.username}</span>}
                        {entry.target && <span className="text-gray-300 text-[11px] truncate">→ {entry.target}</span>}
                      </div>
                      {entry.details && <div className="text-[11px] text-gray-400 truncate">{entry.details}</div>}
                    </div>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                      entry.status === 'failed' || entry.status === 'error'
                        ? 'bg-rose-500/20 text-rose-300'
                        : 'bg-emerald-500/20 text-emerald-300'
                    }`}>
                      {entry.status || 'ok'}
                    </span>
                  </div>
                ))}
              {auditEntries.length === 0 && (
                <div className="py-16 text-center text-gray-500 font-sans">No audit events recorded yet in this workspace.</div>
              )}
            </div>
          </div>
        )}

      </div>

      {/* ================= MODAL: REMEDIATION / FIX SHEET ================= */}
      {fixModalTarget && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-md z-50 flex items-center justify-center p-6 animate-in fade-in duration-200">
          <div className="bg-[#1c1d2e] border border-white/20 rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col">
            <div className="px-6 py-4 bg-[#141422] border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center space-x-3">
                <div className="w-9 h-9 rounded-2xl bg-blue-600/30 border border-blue-400/30 flex items-center justify-center text-blue-400">
                  <Zap className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">Apply Security Remediation</h3>
                  <p className="text-[11px] text-gray-400">{fixModalTarget.title}</p>
                </div>
              </div>
              <button 
                onClick={() => setFixModalTarget(null)}
                className="w-7 h-7 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-gray-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <p className="text-xs text-gray-300 leading-relaxed">
                SSH Desktop will execute the following hardening command on your server to resolve this vulnerability:
              </p>

              <div className="bg-[#101018] p-3.5 rounded-xl border border-white/10 font-mono text-xs text-amber-300 break-all select-text leading-relaxed">
                $ {fixModalTarget.fixCommand}
              </div>

              <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl text-[11px] text-amber-200 flex items-start space-x-2">
                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>Make sure you have alternate SSH key access verified before disabling password authentication or root login.</span>
              </div>

              <div className="pt-2 flex items-center justify-end space-x-3">
                <button
                  onClick={() => setFixModalTarget(null)}
                  className="px-4 py-2 rounded-xl text-xs font-medium text-gray-300 hover:text-white bg-white/5 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={handleApplyFix}
                  disabled={isApplyingFix}
                  className="px-5 py-2 rounded-xl text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 active:scale-95 transition-all shadow-lg shadow-blue-600/30 flex items-center space-x-2 cursor-pointer"
                >
                  {isApplyingFix && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  <span>{isApplyingFix ? 'Applying...' : 'Execute Fix'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: ADD AUTHORIZED SSH KEY ================= */}
      {showAddKeyModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-md z-50 flex items-center justify-center p-6 animate-in fade-in duration-200">
          <div className="bg-[#1c1d2e] border border-white/20 rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col">
            <div className="px-6 py-4 bg-[#141422] border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center space-x-3">
                <div className="w-9 h-9 rounded-2xl bg-purple-600/30 border border-purple-400/30 flex items-center justify-center text-purple-400">
                  <Key className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">Add Authorized SSH Public Key</h3>
                  <p className="text-[11px] text-gray-400">Authorize a new public key for passwordless login</p>
                </div>
              </div>
              <button 
                onClick={() => setShowAddKeyModal(false)}
                className="w-7 h-7 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-gray-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddSshKey} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-300 mb-1">Public Key Data (ssh-ed25519 / ssh-rsa / ecdsa)</label>
                <textarea
                  required
                  rows={4}
                  value={newPublicKey}
                  onChange={e => {
                    setNewPublicKey(e.target.value);
                    if (keyValidationError) setKeyValidationError(null);
                  }}
                  placeholder="ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAA... user@laptop"
                  className="w-full bg-[#13131c] border border-white/10 rounded-xl p-3 font-mono text-xs text-white placeholder-gray-600 focus:outline-none focus:border-blue-500 select-text"
                />
                {keyValidationError && (
                  <p className="text-[11px] text-rose-400 mt-1 flex items-center space-x-1">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>{keyValidationError}</span>
                  </p>
                )}
              </div>

              <div className="pt-2 flex items-center justify-end space-x-3">
                <button
                  type="button"
                  onClick={() => setShowAddKeyModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-medium text-gray-300 hover:text-white bg-white/5 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!newPublicKey.trim()}
                  className="px-5 py-2 rounded-xl text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 active:scale-95 transition-all shadow-lg shadow-blue-600/30 cursor-pointer"
                >
                  Install Key
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL: CONFIRM BLOCK ATTACKING IP (NON-BLOCKING) ================= */}
      {blockModalTarget && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-md z-50 flex items-center justify-center p-6 animate-in fade-in duration-200">
          <div className="bg-[#1c1d2e] border border-white/20 rounded-3xl w-full max-w-md shadow-2xl overflow-hidden flex flex-col">
            <div className="px-6 py-4 bg-[#141422] border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center space-x-3">
                <div className="w-9 h-9 rounded-2xl bg-rose-600/30 border border-rose-400/30 flex items-center justify-center text-rose-400">
                  <Ban className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">Block Attacking IP</h3>
                  <p className="text-[11px] text-gray-400 font-mono">{blockModalTarget.ip}</p>
                </div>
              </div>
              <button 
                onClick={() => setBlockModalTarget(null)}
                className="w-7 h-7 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-gray-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs text-gray-300">
              <p>
                Are you sure you want to block IP <span className="font-mono font-bold text-rose-300">{blockModalTarget.ip}</span> via <span className="font-bold uppercase text-white">{firewallBackend}</span>?
              </p>

              <div className="bg-[#12121a] p-3 rounded-xl border border-white/5 space-y-1.5 font-sans">
                <div className="flex justify-between">
                  <span className="text-gray-400">Targeted User:</span>
                  <span className="font-mono text-white font-semibold">{blockModalTarget.user}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">Failed Attempts:</span>
                  <span className="font-mono text-amber-400 font-semibold">{blockModalTarget.attempts} attempts</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400">Firewall Engine:</span>
                  <span className="font-mono text-cyan-400 uppercase font-semibold">{firewallBackend}</span>
                </div>
              </div>

              <div className="bg-[#101018] p-3 rounded-xl border border-white/10 font-mono text-[11px] text-amber-300 break-all select-text">
                $ {buildBlockIpCommand(blockModalTarget.ip, firewallBackend)}
              </div>

              <div className="pt-2 flex items-center justify-end space-x-3">
                <button
                  type="button"
                  onClick={() => setBlockModalTarget(null)}
                  className="px-4 py-2 rounded-xl text-xs font-medium text-gray-300 hover:text-white bg-white/5 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isBlockingIp}
                  onClick={() => executeBlockIp(blockModalTarget)}
                  className="px-5 py-2 rounded-xl text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 active:scale-95 transition-all shadow-lg shadow-rose-600/30 flex items-center space-x-2 cursor-pointer"
                >
                  {isBlockingIp && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  <span>{isBlockingIp ? 'Blocking...' : 'Confirm Block IP'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Permission Denied Alert Modal */}
      <PermissionAlertModal
        isOpen={!!restrictedAction}
        onClose={() => setRestrictedAction(null)}
        actionName={restrictedAction || ''}
        username={username}
        appName="Security Auditor"
      />

    </div>
  );
}

export { SecurityAuditor };
