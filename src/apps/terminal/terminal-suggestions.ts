/**
 * Enterprise Terminal Command Suggestions, Snippets, History & Safety Engine
 * Provides offline prefix/fuzzy command ranking, placeholder extraction,
 * sensitive secret redaction, destructive command detection, and prompt buffer tracking.
 */

export type TerminalSuggestionCategory =
  | 'Systemd & Services'
  | 'Docker & Containers'
  | 'Network & Firewall'
  | 'Disk & Storage'
  | 'Logs & Triage'
  | 'Packages & Updates'
  | 'Security & Audit'
  | 'Git & Files'
  | 'Database'
  | 'History'
  | 'Custom';

export type CommandRiskLevel = 'safe' | 'elevated' | 'destructive';

export interface TerminalCommandSuggestion {
  id: string;
  title: string;
  command: string;
  description: string;
  category: TerminalSuggestionCategory;
  tags: string[];
  riskLevel: CommandRiskLevel;
  source?: 'catalog' | 'history' | 'custom';
  lastUsedAt?: number;
}

export interface CustomSnippet {
  id: string;
  title: string;
  command: string;
  description: string;
  category: TerminalSuggestionCategory;
  createdAt: number;
}

export const TERMINAL_SUGGESTION_CATEGORIES: readonly (TerminalSuggestionCategory | 'All')[] = [
  'All',
  'History',
  'Custom',
  'Systemd & Services',
  'Docker & Containers',
  'Network & Firewall',
  'Disk & Storage',
  'Logs & Triage',
  'Packages & Updates',
  'Security & Audit',
  'Git & Files',
  'Database',
] as const;

export const SYSTEM_COMMAND_CATALOG: TerminalCommandSuggestion[] = [
  // Systemd & Services
  {
    id: 'sys-list-failed',
    title: 'List Failed Systemd Units',
    command: 'systemctl --failed --no-pager',
    description: 'Inspect any crashed or failed systemd services on this server.',
    category: 'Systemd & Services',
    tags: ['systemd', 'service', 'failed', 'status'],
    riskLevel: 'safe',
  },
  {
    id: 'sys-running-services',
    title: 'List Running Services',
    command: 'systemctl list-units --type=service --state=running --no-pager',
    description: 'Show all actively running systemd service units.',
    category: 'Systemd & Services',
    tags: ['systemd', 'services', 'running'],
    riskLevel: 'safe',
  },
  {
    id: 'sys-status-unit',
    title: 'Check Service Status',
    command: 'systemctl status {{service}} --no-pager -l',
    description: 'Inspect status, PID, memory, and recent log lines for a service.',
    category: 'Systemd & Services',
    tags: ['systemctl', 'status', 'nginx', 'service'],
    riskLevel: 'safe',
  },
  {
    id: 'sys-restart-unit',
    title: 'Restart Service (Sudo)',
    command: 'sudo systemctl restart {{service}} && sudo systemctl status {{service}} --no-pager',
    description: 'Restart a systemd service and confirm its active status.',
    category: 'Systemd & Services',
    tags: ['systemctl', 'restart', 'sudo'],
    riskLevel: 'elevated',
  },
  {
    id: 'sys-daemon-reload',
    title: 'Reload Systemd Daemon',
    command: 'sudo systemctl daemon-reload',
    description: 'Reload systemd manager configuration after editing unit files.',
    category: 'Systemd & Services',
    tags: ['systemctl', 'daemon-reload', 'unit'],
    riskLevel: 'elevated',
  },

  // Docker & Containers
  {
    id: 'dkr-ps',
    title: 'List All Containers',
    command: 'docker ps -a --format "table {{.Names}}\\t{{.Status}}\\t{{.Ports}}"',
    description: 'View container names, runtime health/uptime, and published ports.',
    category: 'Docker & Containers',
    tags: ['docker', 'containers', 'ps'],
    riskLevel: 'safe',
  },
  {
    id: 'dkr-stats',
    title: 'Live Container Resource Usage',
    command: 'docker stats --no-stream',
    description: 'Snapshot CPU, memory, net I/O, and block I/O across containers.',
    category: 'Docker & Containers',
    tags: ['docker', 'stats', 'cpu', 'memory'],
    riskLevel: 'safe',
  },
  {
    id: 'dkr-logs',
    title: 'Tail Container Logs',
    command: 'docker logs -f --tail 100 {{container}}',
    description: 'Follow the last 100 lines of container stdout/stderr logs.',
    category: 'Docker & Containers',
    tags: ['docker', 'logs', 'tail'],
    riskLevel: 'safe',
  },
  {
    id: 'dkr-exec',
    title: 'Shell into Container',
    command: 'docker exec -it {{container}} sh -c "command -v bash >/dev/null && exec bash || exec sh"',
    description: 'Open an interactive bash or sh shell inside a running container.',
    category: 'Docker & Containers',
    tags: ['docker', 'exec', 'shell', 'bash'],
    riskLevel: 'elevated',
  },
  {
    id: 'dkr-compose-up',
    title: 'Docker Compose Up (Detached)',
    command: 'docker compose up -d --remove-orphans',
    description: 'Start or recreate Compose stack containers cleanly in background.',
    category: 'Docker & Containers',
    tags: ['docker', 'compose', 'deploy'],
    riskLevel: 'elevated',
  },
  {
    id: 'dkr-prune',
    title: 'Prune Unused Docker Data',
    command: 'docker system prune -af',
    description: 'Remove all stopped containers, unused networks, and dangling images.',
    category: 'Docker & Containers',
    tags: ['docker', 'prune', 'cleanup'],
    riskLevel: 'destructive',
  },

  // Network & Firewall
  {
    id: 'net-ports',
    title: 'Show Listening TCP/UDP Ports',
    command: 'ss -tulpn',
    description: 'Inspect listening sockets with bound addresses and owning processes.',
    category: 'Network & Firewall',
    tags: ['ss', 'ports', 'netstat', 'network', 'tcp'],
    riskLevel: 'safe',
  },
  {
    id: 'net-ip-routes',
    title: 'Show Interfaces & Routing Table',
    command: 'ip -br addr && echo "---" && ip route',
    description: 'Compact overview of network interfaces, IP addresses, and routes.',
    category: 'Network & Firewall',
    tags: ['ip', 'route', 'interfaces', 'network'],
    riskLevel: 'safe',
  },
  {
    id: 'net-ufw-status',
    title: 'Check UFW Firewall Rules',
    command: 'sudo ufw status verbose',
    description: 'Display firewall activation status, default policies, and rules.',
    category: 'Network & Firewall',
    tags: ['ufw', 'firewall', 'rules'],
    riskLevel: 'elevated',
  },
  {
    id: 'net-curl-headers',
    title: 'Inspect HTTP Endpoint Headers',
    command: 'curl -sSIL --max-time 8 {{url}}',
    description: 'Follow redirects and print HTTP response status & headers.',
    category: 'Network & Firewall',
    tags: ['curl', 'http', 'headers', 'debug'],
    riskLevel: 'safe',
  },
  {
    id: 'net-test-port',
    title: 'Test Remote TCP Port Reachability',
    command: 'timeout 4 bash -c "</dev/tcp/{{host}}/{{port}}" && echo "OPEN" || echo "CLOSED"',
    description: 'Verify outbound TCP connectivity to a target host and port.',
    category: 'Network & Firewall',
    tags: ['tcp', 'port', 'ping', 'reachability'],
    riskLevel: 'safe',
  },

  // Disk & Storage
  {
    id: 'dsk-usage',
    title: 'Disk Filesystem Usage (df)',
    command: 'df -hT --total -x tmpfs -x devtmpfs',
    description: 'Check mounted filesystem sizes, free space, and types.',
    category: 'Disk & Storage',
    tags: ['df', 'disk', 'storage', 'space'],
    riskLevel: 'safe',
  },
  {
    id: 'dsk-lsblk',
    title: 'Block Devices & Partitions',
    command: 'lsblk -f',
    description: 'Inspect physical disks, partitions, UUIDs, filesystems, and mountpoints.',
    category: 'Disk & Storage',
    tags: ['lsblk', 'disk', 'partitions', 'nvme'],
    riskLevel: 'safe',
  },
  {
    id: 'dsk-top-dirs',
    title: 'Find Largest Directories',
    command: 'sudo du -xh --max-depth=1 {{path}} | sort -hr | head -n 20',
    description: 'Rank the 20 largest subdirectories inside a path on the same filesystem.',
    category: 'Disk & Storage',
    tags: ['du', 'disk', 'space', 'hogs'],
    riskLevel: 'elevated',
  },
  {
    id: 'dsk-inodes',
    title: 'Check Inode Utilization',
    command: 'df -ih',
    description: 'Detect inode exhaustion across mounted filesystems.',
    category: 'Disk & Storage',
    tags: ['inodes', 'df', 'disk'],
    riskLevel: 'safe',
  },

  // Logs & Triage
  {
    id: 'log-journal-err',
    title: 'Systemd Errors (Current Boot)',
    command: 'sudo journalctl -p err..alert -b --no-pager -n 100',
    description: 'Read the latest 100 error/critical systemd journal entries.',
    category: 'Logs & Triage',
    tags: ['journalctl', 'logs', 'errors', 'boot'],
    riskLevel: 'elevated',
  },
  {
    id: 'log-service-tail',
    title: 'Follow Unit Logs Live',
    command: 'sudo journalctl -u {{service}} -f -n 80',
    description: 'Stream real-time systemd journal logs for a specific service.',
    category: 'Logs & Triage',
    tags: ['journalctl', 'tail', 'service', 'logs'],
    riskLevel: 'elevated',
  },
  {
    id: 'log-sys-health',
    title: 'Quick CPU, RAM & Load Triage',
    command: 'uptime && free -h && echo "--- Top CPU ---" && ps aux --sort=-%cpu | head -n 10',
    description: 'Single-glance server load averages, RAM usage, and top CPU processes.',
    category: 'Logs & Triage',
    tags: ['uptime', 'free', 'ps', 'cpu', 'memory', 'triage'],
    riskLevel: 'safe',
  },
  {
    id: 'log-auth-fails',
    title: 'Recent SSH Authentication Failures',
    command: 'sudo grep -iE "failed password|invalid user|authentication failure" /var/log/auth.log /var/log/secure 2>/dev/null | tail -n 30',
    description: 'Inspect recent failed SSH login attempts across Debian/RHEL auth logs.',
    category: 'Logs & Triage',
    tags: ['ssh', 'auth', 'security', 'logs'],
    riskLevel: 'elevated',
  },

  // Packages & Updates
  {
    id: 'pkg-apt-upgradable',
    title: 'List Upgradable Packages (APT)',
    command: 'apt list --upgradable 2>/dev/null',
    description: 'Check pending Ubuntu/Debian package updates without modifying state.',
    category: 'Packages & Updates',
    tags: ['apt', 'updates', 'packages'],
    riskLevel: 'safe',
  },
  {
    id: 'pkg-apt-update',
    title: 'Refresh & Upgrade APT Packages',
    command: 'sudo apt-get update && sudo apt-get upgrade -y',
    description: 'Update package index and install available package upgrades.',
    category: 'Packages & Updates',
    tags: ['apt', 'upgrade', 'update', 'sudo'],
    riskLevel: 'elevated',
  },
  {
    id: 'pkg-nginx-test',
    title: 'Validate & Reload Nginx Config',
    command: 'sudo nginx -t && sudo systemctl reload nginx',
    description: 'Syntax-check nginx configuration safely before graceful reload.',
    category: 'Packages & Updates',
    tags: ['nginx', 'reload', 'config'],
    riskLevel: 'elevated',
  },

  // Security & Audit
  {
    id: 'sec-who-logins',
    title: 'Active Sessions & Recent Logins',
    command: 'w && echo "--- Recent Logins ---" && last -n 10',
    description: 'Inspect currently logged-in terminals and last 10 logins.',
    category: 'Security & Audit',
    tags: ['who', 'last', 'sessions', 'audit'],
    riskLevel: 'safe',
  },
  {
    id: 'sec-sudoers',
    title: 'Inspect User Sudo Privileges',
    command: 'id && sudo -l',
    description: 'Show UID/GID groups and permitted sudo commands.',
    category: 'Security & Audit',
    tags: ['sudo', 'id', 'groups', 'permissions'],
    riskLevel: 'elevated',
  },
  {
    id: 'sec-ssl-expiry',
    title: 'Inspect TLS Certificate Expiry',
    command: 'echo | openssl s_client -servername {{domain}} -connect {{domain}}:443 2>/dev/null | openssl x509 -noout -subject -issuer -dates',
    description: 'Check remote TLS certificate subject, issuer, and expiration dates.',
    category: 'Security & Audit',
    tags: ['ssl', 'tls', 'openssl', 'cert'],
    riskLevel: 'safe',
  },

  // Git & Files
  {
    id: 'git-status-log',
    title: 'Git Status & Recent Commits',
    command: 'git status -sb && echo "---" && git log -n 8 --oneline --decorate',
    description: 'Inspect branch status and last 8 commits concisely.',
    category: 'Git & Files',
    tags: ['git', 'status', 'log'],
    riskLevel: 'safe',
  },
  {
    id: 'file-find-recent',
    title: 'Find Recently Modified Files (24h)',
    command: 'find {{path}} -maxdepth 3 -type f -mtime -1 2>/dev/null | head -n 40',
    description: 'Locate files modified within the last 24 hours inside a folder.',
    category: 'Git & Files',
    tags: ['find', 'files', 'modified'],
    riskLevel: 'safe',
  },

  // Database
  {
    id: 'db-pg-conns',
    title: 'PostgreSQL Active Connections',
    command: 'sudo -u postgres psql -c "SELECT pid, usename, datname, state, left(query, 80) FROM pg_stat_activity WHERE state <> \'idle\' ORDER BY query_start;"',
    description: 'Inspect non-idle queries and active connections on PostgreSQL.',
    category: 'Database',
    tags: ['postgres', 'psql', 'sql', 'queries'],
    riskLevel: 'elevated',
  },
  {
    id: 'db-mysql-proc',
    title: 'MySQL/MariaDB Processlist',
    command: 'sudo mysql -e "SHOW FULL PROCESSLIST;"',
    description: 'List active threads and running queries on MySQL or MariaDB.',
    category: 'Database',
    tags: ['mysql', 'mariadb', 'sql', 'processlist'],
    riskLevel: 'elevated',
  },

  // Utilities / Terminal Setup
  {
    id: 'util-colorize',
    title: 'Enable 256-Color & Alias Defaults',
    command: "alias ls='ls --color=auto' grep='grep --color=auto' ll='ls -la --color=auto' 2>/dev/null; export TERM=xterm-256color COLORTERM=truecolor CLICOLOR=1",
    description: 'Activate TrueColor shell aliases for ls, ll, and grep.',
    category: 'Git & Files',
    tags: ['color', 'alias', 'ls', 'term'],
    riskLevel: 'safe',
  },
];

const PLACEHOLDER_REGEX = /\{\{([A-Za-z0-9_.-]+)\}\}/g;

/**
 * Extracts unique ordered placeholder parameter names from a template command,
 * ignoring Go-template directives like {{.Names}}.
 */
export function extractCommandPlaceholders(command: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  const matches = command.matchAll(PLACEHOLDER_REGEX);
  for (const m of matches) {
    const key = m[1];
    if (!key || key.startsWith('.')) continue;
    if (!seen.has(key)) {
      seen.add(key);
      found.push(key);
    }
  }
  return found;
}

/**
 * Replaces `{{key}}` placeholders with provided values, leaving unfilled ones intact.
 */
export function fillCommandPlaceholders(command: string, values: Record<string, string>): string {
  return command.replace(PLACEHOLDER_REGEX, (full, key: string) => {
    if (key.startsWith('.')) return full;
    const val = values[key]?.trim();
    return val ? val : full;
  });
}

/**
 * Classifies whether a command is safe, elevated (sudo/restart), or destructive.
 */
export function classifyCommandRisk(command: string): CommandRiskLevel {
  const trimmed = (command || '').trim();
  if (!trimmed) return 'safe';

  const destructivePatterns = [
    /(?:^|[;&|\s])rm\s+-[a-zA-Z]*[rf][a-zA-Z]*\s+\/(?:\s|$|\*)/i,
    /(?:^|[;&|\s])rm\s+-[a-zA-Z]*rf[a-zA-Z]*\s+--no-preserve-root/i,
    /(?:^|[;&|\s])mkfs(?:\.[a-z0-9]+)?\b/i,
    /(?:^|[;&|\s])dd\s+.*of=\/dev\//i,
    /(?:^|[;&|\s])wipefs\b/i,
    /(?:^|[;&|\s])shred\b/i,
    /(?:^|[;&|\s])chmod\s+-[a-zA-Z]*R[a-zA-Z]*\s+777\s+\/(?:\s|$)/i,
    /(?:^|[;&|\s])(?:shutdown|poweroff|halt|init\s+0|telinit\s+0)\b/i,
    /(?:^|[;&|\s])(?:iptables|nft)\s+(?:-F|flush\s+ruleset)\b/i,
    /docker\s+system\s+prune\b/i,
    /:\(\)\{\s*:\|:&\s*\};:/,
    />\s*\/dev\/(?:sd[a-z]|nvme\d+n\d+|vd[a-z]|xvd[a-z])/i,
  ];
  if (destructivePatterns.some((rx) => rx.test(trimmed))) {
    return 'destructive';
  }

  const elevatedPatterns = [
    /(?:^|[;&|\s])sudo\b/i,
    /(?:^|[;&|\s])su\s+-?\s*$/i,
    /(?:^|[;&|\s])systemctl\s+(?:restart|stop|reload|enable|disable|mask|daemon-reload)\b/i,
    /(?:^|[;&|\s])(?:apt|apt-get|dnf|yum|pacman)\s+(?:install|remove|purge|upgrade)\b/i,
    /(?:^|[;&|\s])docker\s+(?:exec|rm|rmi|stop|kill|compose\s+(?:up|down))\b/i,
    /(?:^|[;&|\s])(?:ufw|chown|chmod|usermod|userdel|groupdel)\b/i,
  ];
  if (elevatedPatterns.some((rx) => rx.test(trimmed))) {
    return 'elevated';
  }

  return 'safe';
}

/**
 * Returns true if a command appears to carry inline credentials or secrets
 * and must be excluded from persisted command history.
 */
export function containsSensitiveSecret(command: string): boolean {
  const c = command || '';
  return (
    /(?:PASS(?:WORD)?|SECRET|TOKEN|API_?KEY|PRIVATE_?KEY|AUTH_?TOKEN)\s*=\s*\S+/i.test(c) ||
    /Authorization:\s*Bearer\s+\S+/i.test(c) ||
    /echo\s+['"][^'"]+['"]\s*\|\s*sudo\s+-S/i.test(c) ||
    /printf\s+[^\n]+\|\s*sudo\s+-S/i.test(c) ||
    /-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(c)
  );
}

const HISTORY_STORAGE_PREFIX = 'sshdesktop_terminal_history_';
const CUSTOM_SNIPPETS_KEY = 'sshdesktop_terminal_custom_snippets';
const MAX_HISTORY_ENTRIES = 200;

export function loadServerHistory(connId: string): TerminalCommandSuggestion[] {
  try {
    const raw = localStorage.getItem(`${HISTORY_STORAGE_PREFIX}${connId || 'default'}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item.command === 'string' && item.command.trim().length > 0)
      .slice(0, MAX_HISTORY_ENTRIES);
  } catch {
    return [];
  }
}

export function recordServerHistory(connId: string, rawCommand: string): TerminalCommandSuggestion[] {
  const clean = (rawCommand || '').trim();
  if (clean.length < 2 || clean.length > 512 || containsSensitiveSecret(clean)) {
    return loadServerHistory(connId);
  }
  const existing = loadServerHistory(connId).filter((h) => h.command !== clean);
  const entry: TerminalCommandSuggestion = {
    id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: clean.length > 48 ? `${clean.slice(0, 45)}...` : clean,
    command: clean,
    description: 'Recently executed on this server',
    category: 'History',
    tags: ['recent', 'history'],
    riskLevel: classifyCommandRisk(clean),
    source: 'history',
    lastUsedAt: Date.now(),
  };
  const next = [entry, ...existing].slice(0, MAX_HISTORY_ENTRIES);
  try {
    localStorage.setItem(`${HISTORY_STORAGE_PREFIX}${connId || 'default'}`, JSON.stringify(next));
  } catch {}
  return next;
}

export function clearServerHistory(connId: string): void {
  try {
    localStorage.removeItem(`${HISTORY_STORAGE_PREFIX}${connId || 'default'}`);
  } catch {}
}

export function loadCustomSnippets(): CustomSnippet[] {
  try {
    const raw = localStorage.getItem(CUSTOM_SNIPPETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((s) => s && typeof s.command === 'string' && typeof s.title === 'string');
  } catch {
    return [];
  }
}

export function saveCustomSnippet(input: {
  title: string;
  command: string;
  description?: string;
  category?: TerminalSuggestionCategory;
}): CustomSnippet[] {
  const existing = loadCustomSnippets();
  const item: CustomSnippet = {
    id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: input.title.trim() || input.command.trim().slice(0, 36),
    command: input.command.trim(),
    description: (input.description || 'User saved command snippet').trim(),
    category: input.category || 'Custom',
    createdAt: Date.now(),
  };
  const next = [item, ...existing];
  try {
    localStorage.setItem(CUSTOM_SNIPPETS_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

export function deleteCustomSnippet(id: string): CustomSnippet[] {
  const next = loadCustomSnippets().filter((s) => s.id !== id);
  try {
    localStorage.setItem(CUSTOM_SNIPPETS_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

/**
 * Deterministic prefix + multi-token fuzzy ranking across history, custom snippets, and catalog.
 */
export function rankTerminalSuggestions(
  query: string,
  history: TerminalCommandSuggestion[] = [],
  customSnippets: CustomSnippet[] = [],
  category: TerminalSuggestionCategory | 'All' = 'All',
  limit = 20
): TerminalCommandSuggestion[] {
  const cleanQuery = (query || '').trim().toLowerCase();

  const customItems: TerminalCommandSuggestion[] = customSnippets.map((s) => ({
    id: s.id,
    title: s.title,
    command: s.command,
    description: s.description,
    category: 'Custom',
    tags: ['custom', 'snippet'],
    riskLevel: classifyCommandRisk(s.command),
    source: 'custom',
    lastUsedAt: s.createdAt,
  }));

  const poolMap = new Map<string, TerminalCommandSuggestion>();
  const catalogByCmd = new Map<string, TerminalCommandSuggestion>();
  for (const catItem of SYSTEM_COMMAND_CATALOG) {
    catalogByCmd.set(catItem.command, catItem);
  }

  for (const item of customItems) {
    if (!poolMap.has(item.command)) {
      poolMap.set(item.command, item);
    }
  }

  for (const h of history) {
    const existing = poolMap.get(h.command);
    if (existing) {
      existing.lastUsedAt = Math.max(existing.lastUsedAt || 0, h.lastUsedAt || 0);
      continue;
    }
    const catMatch = catalogByCmd.get(h.command);
    if (catMatch) {
      poolMap.set(h.command, {
        ...catMatch,
        id: h.id,
        tags: Array.from(new Set([...catMatch.tags, ...h.tags])),
        source: 'history',
        lastUsedAt: h.lastUsedAt,
      });
    } else {
      poolMap.set(h.command, { source: 'history', ...h });
    }
  }

  for (const item of SYSTEM_COMMAND_CATALOG) {
    if (!poolMap.has(item.command)) {
      poolMap.set(item.command, { source: 'catalog', ...item });
    }
  }

  const pool = Array.from(poolMap.values());

  const filteredByCategory =
    category === 'All'
      ? pool
      : category === 'History'
      ? pool.filter((item) => item.source === 'history' || item.category === 'History')
      : category === 'Custom'
      ? pool.filter((item) => item.source === 'custom' || item.category === 'Custom')
      : pool.filter((item) => item.category === category);

  if (!cleanQuery) {
    return filteredByCategory.slice(0, limit);
  }

  const tokens = cleanQuery.split(/\s+/).filter(Boolean);
  const scored: Array<{ item: TerminalCommandSuggestion; score: number }> = [];

  for (const item of filteredByCategory) {
    const cmdLower = item.command.toLowerCase();
    const titleLower = item.title.toLowerCase();
    const descLower = item.description.toLowerCase();
    const tagsLower = item.tags.join(' ').toLowerCase();
    const combined = `${cmdLower} ${titleLower} ${descLower} ${tagsLower}`;

    if (!tokens.every((t) => combined.includes(t))) continue;

    let score = 0;
    if (cmdLower.startsWith(cleanQuery)) score += 120;
    else if (cmdLower.includes(cleanQuery)) score += 70;

    if (titleLower.startsWith(cleanQuery)) score += 60;
    else if (titleLower.includes(cleanQuery)) score += 35;

    if (tagsLower.includes(cleanQuery)) score += 25;
    if (descLower.includes(cleanQuery)) score += 15;

    if (item.source === 'custom') score += 18;
    else if (item.source === 'history') score += 14;

    scored.push({ item, score });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return (b.item.lastUsedAt || 0) - (a.item.lastUsedAt || 0);
  });

  return scored.slice(0, limit).map((s) => s.item);
}

/**
 * Lightweight line-buffer tracker over xterm onData chunks so inline suggestions
 * reflect what the user is currently typing at the prompt without interrupting raw PTY I/O.
 */
export function applyTerminalLineBuffer(
  current: string,
  chunk: string
): { nextBuffer: string; committedCommand: string | null } {
  if (!chunk) return { nextBuffer: current, committedCommand: null };

  // Ignore pure ANSI escape sequences (arrow keys, home/end, mouse reports, etc.)
  if (chunk.startsWith('\x1b')) {
    return { nextBuffer: current, committedCommand: null };
  }

  let buf = current;
  let committed: string | null = null;

  for (let i = 0; i < chunk.length; i++) {
    const ch = chunk[i];
    const code = ch.charCodeAt(0);
    if (ch === '\r' || ch === '\n') {
      const candidate = buf.trim();
      if (candidate.length > 0) {
        committed = candidate;
      }
      buf = '';
    } else if (code === 0x7f || code === 0x08) {
      // Backspace / DEL
      buf = buf.slice(0, -1);
    } else if (code === 0x03 || code === 0x15 || code === 0x04) {
      // Ctrl+C / Ctrl+U / Ctrl+D clears current line buffer
      buf = '';
    } else if (code >= 0x20) {
      buf += ch;
      if (buf.length > 512) {
        buf = buf.slice(-512);
      }
    }
  }

  return { nextBuffer: buf, committedCommand: committed };
}

/**
 * Detects VT alternate screen buffer transitions emitted by full-screen TUI
 * programs (`vim`, `nano`, `top`, `htop`, `less`, `man`) so inline suggestions pause cleanly.
 */
export function detectAlternateScreenTransition(chunk: string, currentlyInAltScreen: boolean): boolean {
  if (!chunk) return currentlyInAltScreen;
  const enterIdx = Math.max(
    chunk.lastIndexOf('\x1b[?1049h'),
    chunk.lastIndexOf('\x1b[?1047h'),
    chunk.lastIndexOf('\x1b[?47h')
  );
  const exitIdx = Math.max(
    chunk.lastIndexOf('\x1b[?1049l'),
    chunk.lastIndexOf('\x1b[?1047l'),
    chunk.lastIndexOf('\x1b[?47l')
  );
  if (enterIdx === -1 && exitIdx === -1) return currentlyInAltScreen;
  return enterIdx > exitIdx;
}
