/**
 * Process Manager Enterprise Utilities
 *
 * Safe command construction, process hierarchy calculation, output parsers,
 * signal validation, and snapshot export.
 */

export interface ProcessRow {
  pid: number;
  ppid?: number;
  user: string;
  cpu: number;
  mem: number;
  vsz: string;
  rss: string;
  stat: string;
  start: string;
  command: string;
  name: string;
  children?: ProcessRow[];
  depth?: number;
  hasChildren?: boolean;
  isExpanded?: boolean;
  childCount?: number;
}

export interface ProcessDetails {
  pid: number;
  ppid?: number;
  name: string;
  user: string;
  cpu: number;
  mem: number;
  rss: string;
  vsz: string;
  stat: string;
  start: string;
  command: string;
  threads?: number;
  nice?: number;
  openFiles?: string[];
  sampleStack?: string;
}

export type ProcessFilterCategory = 'all' | 'user' | 'system' | 'active' | 'high-cpu' | 'high-mem';

export const ALLOWED_SIGNALS = [
  'TERM',
  'KILL',
  'HUP',
  'STOP',
  'CONT',
  'INT',
  'USR1',
  'USR2',
  'SIGTERM',
  'SIGKILL',
  'SIGHUP',
  'SIGSTOP',
  'SIGCONT',
  'SIGINT',
  'SIGUSR1',
  'SIGUSR2',
] as const;

/**
 * Normalizes signal input into standard name without prefix (e.g. 'SIGTERM' -> 'TERM').
 */
export function normalizeSignal(signal: string): string {
  if (!signal || typeof signal !== 'string') return 'TERM';
  const clean = signal.toUpperCase().trim();
  return clean.startsWith('SIG') ? clean.slice(3) : clean;
}

/**
 * Validates signal against POSIX allowed set.
 */
export function isValidSignal(signal: string): boolean {
  if (!signal || typeof signal !== 'string') return false;
  const norm = normalizeSignal(signal);
  return ['TERM', 'KILL', 'HUP', 'STOP', 'CONT', 'INT', 'USR1', 'USR2'].includes(norm);
}

/**
 * Validates that a PID is a strictly positive safe integer.
 */
export function isValidPid(pid: unknown): boolean {
  return typeof pid === 'number' && Number.isInteger(pid) && pid > 0 && pid <= 4194304;
}

/**
 * Checks if a process is a critical system daemon or init process.
 */
export function isCriticalSystemProcess(pid: number, name: string): boolean {
  if (pid === 1 || pid === 2) return true;
  const lower = (name || '').toLowerCase().trim();
  const critical = [
    'systemd',
    'init',
    'kthreadd',
    'systemd-journald',
    'systemd-logind',
    'sshd',
    'launchd',
    'kernel_task',
    'wininit.exe',
    'csrss.exe',
  ];
  return critical.includes(lower);
}

/**
 * Builds a safe, injection-proof shell pipeline to inspect PID diagnostics.
 */
export function buildInspectCommand(pid: number): string {
  if (!isValidPid(pid)) {
    throw new Error(`Invalid process ID: ${pid}`);
  }
  return `ps -o ppid=,nlwp=,nice= -p ${pid} 2>/dev/null; ls -l /proc/${pid}/fd 2>/dev/null | head -n 50 | awk '{print $9, "->", $11}'; cat /proc/${pid}/wchan 2>/dev/null; cat /proc/${pid}/stack 2>/dev/null`;
}

/**
 * Builds a safe signal delivery command.
 */
export function buildSignalCommand(pid: number, signal: string): string {
  if (!isValidPid(pid)) {
    throw new Error(`Invalid process ID: ${pid}`);
  }
  const norm = normalizeSignal(signal);
  if (!isValidSignal(norm)) {
    throw new Error(`Unsupported or invalid signal: ${signal}`);
  }
  return `kill -${norm} ${pid}`;
}

/**
 * Robustly parses multi-line stdout from process inspection.
 */
export function parseInspectorOutput(stdout: string): {
  ppid: number;
  threads: number;
  nice: number;
  openFiles: string[];
  sampleStack: string;
} {
  const lines = (stdout || '').split('\n');
  const firstLine = lines[0]?.trim() || '';
  const psStats = firstLine.split(/\s+/);

  const ppid = psStats[0] ? parseInt(psStats[0], 10) || 1 : 1;
  const threads = psStats[1] ? parseInt(psStats[1], 10) || 1 : 1;
  const nice = psStats[2] ? parseInt(psStats[2], 10) || 0 : 0;

  const fdLines: string[] = [];
  const otherLines: string[] = [];

  for (let i = 1; i < lines.length; i++) {
    const l = lines[i].trim();
    if (!l) continue;
    if (l.includes('->')) {
      fdLines.push(l);
    } else {
      otherLines.push(l);
    }
  }

  const stackText = otherLines.join('\n').trim();

  return {
    ppid,
    threads,
    nice,
    openFiles: fdLines.length > 0 ? fdLines : ['(No accessible file descriptors or sockets)'],
    sampleStack: stackText || 'Process is currently idling or waiting on epoll/select I/O events.',
  };
}

/**
 * Filters a list of process rows by category and search text.
 */
export function filterProcessRows(
  processes: ProcessRow[],
  search: string,
  category: ProcessFilterCategory = 'all',
  currentUsername: string = 'root'
): ProcessRow[] {
  const q = (search || '').toLowerCase().trim();
  const normalizedUser = currentUsername.toLowerCase().trim();

  return processes.filter(p => {
    if (q) {
      const matchName = p.name.toLowerCase().includes(q);
      const matchCmd = p.command.toLowerCase().includes(q);
      const matchUser = p.user.toLowerCase().includes(q);
      const matchPid = String(p.pid).includes(q);
      if (!matchName && !matchCmd && !matchUser && !matchPid) {
        return false;
      }
    }

    switch (category) {
      case 'user':
        return p.user.toLowerCase() === normalizedUser;
      case 'system':
        return p.user.toLowerCase() === 'root' || p.pid <= 2;
      case 'active':
        return p.cpu > 0.1 || p.mem > 0.5;
      case 'high-cpu':
        return p.cpu >= 5.0;
      case 'high-mem':
        return p.mem >= 5.0;
      case 'all':
      default:
        return true;
    }
  });
}

/**
 * Builds a hierarchical process tree from a flat process array.
 * Preserves ancestor chain during search matching and computes depth levels.
 */
export function buildProcessHierarchy(
  processes: ProcessRow[],
  expandedPids: Set<number>,
  searchQuery?: string,
  category: ProcessFilterCategory = 'all',
  currentUsername: string = 'root'
): ProcessRow[] {
  if (!Array.isArray(processes) || processes.length === 0) return [];

  const nodeMap = new Map<number, ProcessRow>();
  const childrenMap = new Map<number, number[]>();

  processes.forEach(p => {
    nodeMap.set(p.pid, {
      ...p,
      children: [],
      depth: 0,
      hasChildren: false,
      isExpanded: expandedPids.has(p.pid),
      childCount: 0,
    });
  });

  const rootPids: number[] = [];

  nodeMap.forEach(node => {
    const parentPid = node.ppid;
    if (parentPid && parentPid > 0 && parentPid !== node.pid && nodeMap.has(parentPid)) {
      if (!childrenMap.has(parentPid)) {
        childrenMap.set(parentPid, []);
      }
      childrenMap.get(parentPid)!.push(node.pid);
    } else {
      rootPids.push(node.pid);
    }
  });

  function attachChildren(pid: number, depth: number): ProcessRow | null {
    const node = nodeMap.get(pid);
    if (!node) return null;
    node.depth = depth;

    const childPids = childrenMap.get(pid) || [];
    node.hasChildren = childPids.length > 0;
    node.childCount = childPids.length;
    node.children = [];

    for (const cPid of childPids) {
      const child = attachChildren(cPid, depth + 1);
      if (child) {
        node.children.push(child);
      }
    }
    // Sort children by CPU descending
    node.children.sort((a, b) => b.cpu - a.cpu);
    return node;
  }

  const rootNodes: ProcessRow[] = [];
  for (const rPid of rootPids) {
    const rNode = attachChildren(rPid, 0);
    if (rNode) rootNodes.push(rNode);
  }
  rootNodes.sort((a, b) => b.cpu - a.cpu);

  // If search query is active, auto-expand ancestor paths so matching children are visible
  const q = (searchQuery || '').toLowerCase().trim();
  const autoExpand = new Set<number>(expandedPids);

  if (q) {
    function markVisible(node: ProcessRow): boolean {
      const isMatch =
        node.name.toLowerCase().includes(q) ||
        node.command.toLowerCase().includes(q) ||
        node.user.toLowerCase().includes(q) ||
        String(node.pid).includes(q);

      let childMatch = false;
      if (node.children) {
        for (const child of node.children) {
          if (markVisible(child)) {
            childMatch = true;
          }
        }
      }

      if (childMatch) {
        autoExpand.add(node.pid);
      }
      return isMatch || childMatch;
    }

    rootNodes.forEach(markVisible);
  }

  const flattened: ProcessRow[] = [];

  function traverse(node: ProcessRow) {
    let matchesCategory = true;
    switch (category) {
      case 'user':
        matchesCategory = node.user.toLowerCase() === currentUsername.toLowerCase();
        break;
      case 'system':
        matchesCategory = node.user.toLowerCase() === 'root' || node.pid <= 2;
        break;
      case 'active':
        matchesCategory = node.cpu > 0.1 || node.mem > 0.5;
        break;
      case 'high-cpu':
        matchesCategory = node.cpu >= 5.0;
        break;
      case 'high-mem':
        matchesCategory = node.mem >= 5.0;
        break;
      case 'all':
      default:
        matchesCategory = true;
    }

    const isExpanded = autoExpand.has(node.pid);
    const copy = { ...node, isExpanded };

    if (matchesCategory) {
      flattened.push(copy);
    }

    if (isExpanded && node.children && node.children.length > 0) {
      for (const child of node.children) {
        traverse(child);
      }
    }
  }

  rootNodes.forEach(traverse);
  return flattened;
}

/**
 * Escapes CSV field following RFC 4180 rules.
 */
export function escapeCsvField(val: unknown): string {
  if (val === null || val === undefined) return '';
  const s = String(val);
  if (s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Exports process list to CSV string.
 */
export function exportProcessesCsv(processes: ProcessRow[], hostname: string = 'server'): string {
  const headers = [
    'PID',
    'PPID',
    'Name',
    'User',
    'CPU_Percent',
    'Mem_Percent',
    'RSS',
    'VSZ',
    'State',
    'Command',
  ];

  const lines = [headers.join(',')];

  for (const p of processes) {
    const row = [
      p.pid,
      p.ppid || 1,
      escapeCsvField(p.name),
      escapeCsvField(p.user),
      p.cpu.toFixed(1),
      p.mem.toFixed(1),
      escapeCsvField(p.rss),
      escapeCsvField(p.vsz),
      escapeCsvField(p.stat),
      escapeCsvField(p.command),
    ];
    lines.push(row.join(','));
  }

  return `# SSH Desktop Process Manager Export - Host: ${hostname} - Generated: ${new Date().toISOString()}\r\n` + lines.join('\r\n');
}
