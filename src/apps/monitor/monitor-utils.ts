/**
 * System Monitor Enterprise Utilities
 *
 * Process hierarchy tree calculation, category filtering, RFC-4180 CSV & JSON snapshot
 * generation, critical process safety guards, and signal definitions.
 */

export interface ProcessItem {
  pid: number;
  ppid: number;
  name: string;
  user: string;
  cpu: number;
  mem: number;
  vsz: string;
  rss: string;
  status: string;
  command: string;
  cpuTime: string;
  threads: number;
  energyImpact: number;
  diskRead: number;
  diskWrite: number;
  netSent: number;
  netRcvd: number;
}

export interface ProcessTreeNode extends ProcessItem {
  children: ProcessTreeNode[];
  depth: number;
  hasChildren: boolean;
  isExpanded: boolean;
  totalSubtreeCpu: number;
  totalSubtreeMem: number;
  totalSubtreeThreads: number;
}

export type ProcessCategoryFilter = 'all' | 'my' | 'root' | 'high-cpu' | 'high-mem';

export interface SignalDefinition {
  signal: string;
  num: number;
  label: string;
  description: string;
  danger: 'safe' | 'warning' | 'critical';
}

export const SUPPORTED_SIGNALS: SignalDefinition[] = [
  {
    signal: 'SIGTERM',
    num: 15,
    label: 'SIGTERM (15)',
    description: 'Graceful termination - allows process to run cleanup handlers before exiting',
    danger: 'warning',
  },
  {
    signal: 'SIGKILL',
    num: 9,
    label: 'SIGKILL (9)',
    description: 'Immediate force kill - kernel terminates process without executing cleanup',
    danger: 'critical',
  },
  {
    signal: 'SIGHUP',
    num: 1,
    label: 'SIGHUP (1)',
    description: 'Hangup / Reload - prompts daemons to reload configuration files without stopping',
    danger: 'safe',
  },
  {
    signal: 'SIGINT',
    num: 2,
    label: 'SIGINT (2)',
    description: 'Interrupt - equivalent to pressing Ctrl+C in an interactive terminal',
    danger: 'safe',
  },
  {
    signal: 'SIGSTOP',
    num: 19,
    label: 'SIGSTOP (19)',
    description: 'Pause execution - freezes process execution in place without terminating',
    danger: 'safe',
  },
  {
    signal: 'SIGCONT',
    num: 18,
    label: 'SIGCONT (18)',
    description: 'Resume execution - unfreezes a previously paused or stopped process',
    danger: 'safe',
  },
  {
    signal: 'SIGUSR1',
    num: 10,
    label: 'SIGUSR1 (10)',
    description: 'User-defined signal 1 - application-specific diagnostic or log rotation trigger',
    danger: 'safe',
  },
  {
    signal: 'SIGUSR2',
    num: 12,
    label: 'SIGUSR2 (12)',
    description: 'User-defined signal 2 - application-specific worker reload or status dump',
    danger: 'safe',
  },
];

/**
 * Validates whether a signal name is supported by POSIX process management.
 */
export function isValidSignal(signal: string): boolean {
  if (!signal || typeof signal !== 'string') return false;
  const upper = signal.toUpperCase().trim();
  return SUPPORTED_SIGNALS.some(s => s.signal === upper);
}

/**
 * Identifies core system daemons or init processes whose termination could crash
 * the OS or terminate the current SSH control session.
 */
export function isCriticalSystemProcess(pid: number, name: string): boolean {
  if (pid === 1 || pid === 2) return true;
  const normName = (name || '').toLowerCase().trim();
  const criticalNames = [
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
  return criticalNames.includes(normName);
}

/**
 * Filters processes by search query and category filter.
 */
export function filterProcesses(
  processes: ProcessItem[],
  searchQuery: string,
  category: ProcessCategoryFilter = 'all',
  currentUser?: string
): ProcessItem[] {
  if (!Array.isArray(processes)) return [];
  const q = searchQuery.toLowerCase().trim();
  const normalizedUser = (currentUser || '').toLowerCase().trim();

  return processes.filter(p => {
    // 1. Text Search Filter
    if (q) {
      const matchName = p.name.toLowerCase().includes(q);
      const matchUser = p.user.toLowerCase().includes(q);
      const matchPid = String(p.pid).includes(q);
      const matchCmd = p.command.toLowerCase().includes(q);
      if (!matchName && !matchUser && !matchPid && !matchCmd) {
        return false;
      }
    }

    // 2. Category Filter
    switch (category) {
      case 'my':
        if (normalizedUser) {
          return p.user.toLowerCase() === normalizedUser;
        }
        return p.user.toLowerCase() !== 'root' && p.user.toLowerCase() !== 'daemon';
      case 'root':
        return p.user.toLowerCase() === 'root' || p.pid <= 2;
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
 * Builds a hierarchical process tree from a list of processes.
 * Returns flattened visible tree items with indent depths and subtree totals.
 */
export function buildProcessTree(
  processes: ProcessItem[],
  expandedPids: Set<number>,
  searchQuery?: string,
  category: ProcessCategoryFilter = 'all'
): ProcessTreeNode[] {
  if (!Array.isArray(processes) || processes.length === 0) return [];

  // Create map of PID -> Node
  const nodeMap = new Map<number, ProcessTreeNode>();
  const childrenMap = new Map<number, number[]>();

  processes.forEach(p => {
    nodeMap.set(p.pid, {
      ...p,
      children: [],
      depth: 0,
      hasChildren: false,
      isExpanded: expandedPids.has(p.pid),
      totalSubtreeCpu: p.cpu,
      totalSubtreeMem: p.mem,
      totalSubtreeThreads: p.threads,
    });
  });

  // Connect child PIDs to parents
  const rootPids: number[] = [];
  nodeMap.forEach(node => {
    const parentPid = node.ppid;
    if (parentPid > 0 && parentPid !== node.pid && nodeMap.has(parentPid)) {
      if (!childrenMap.has(parentPid)) {
        childrenMap.set(parentPid, []);
      }
      childrenMap.get(parentPid)!.push(node.pid);
    } else {
      rootPids.push(node.pid);
    }
  });

  // Calculate subtree aggregates & attach children
  function aggregateNode(pid: number, depth: number): ProcessTreeNode | null {
    const node = nodeMap.get(pid);
    if (!node) return null;
    node.depth = depth;

    const childPids = childrenMap.get(pid) || [];
    node.hasChildren = childPids.length > 0;
    node.children = [];

    let sumCpu = node.cpu;
    let sumMem = node.mem;
    let sumThreads = node.threads;

    for (const cPid of childPids) {
      const childNode = aggregateNode(cPid, depth + 1);
      if (childNode) {
        node.children.push(childNode);
        sumCpu += childNode.totalSubtreeCpu;
        sumMem += childNode.totalSubtreeMem;
        sumThreads += childNode.totalSubtreeThreads;
      }
    }

    node.totalSubtreeCpu = parseFloat(sumCpu.toFixed(1));
    node.totalSubtreeMem = parseFloat(sumMem.toFixed(1));
    node.totalSubtreeThreads = sumThreads;
    return node;
  }

  const rootNodes: ProcessTreeNode[] = [];
  for (const rPid of rootPids) {
    const rootNode = aggregateNode(rPid, 0);
    if (rootNode) rootNodes.push(rootNode);
  }

  // If search query is active, auto-expand ancestors of matching nodes
  const q = (searchQuery || '').toLowerCase().trim();
  const autoExpandSet = new Set<number>(expandedPids);

  if (q) {
    function markMatches(node: ProcessTreeNode): boolean {
      const match =
        node.name.toLowerCase().includes(q) ||
        node.user.toLowerCase().includes(q) ||
        String(node.pid).includes(q) ||
        node.command.toLowerCase().includes(q);

      let childMatch = false;
      for (const child of node.children) {
        if (markMatches(child)) {
          childMatch = true;
        }
      }

      if (childMatch) {
        autoExpandSet.add(node.pid);
      }
      return match || childMatch;
    }

    rootNodes.forEach(markMatches);
  }

  // Flatten visible nodes
  const visibleList: ProcessTreeNode[] = [];

  function traverse(node: ProcessTreeNode) {
    // Check category filter
    let visibleByCategory = true;
    switch (category) {
      case 'root':
        visibleByCategory = node.user.toLowerCase() === 'root' || node.pid <= 2;
        break;
      case 'my':
        visibleByCategory = node.user.toLowerCase() !== 'root';
        break;
      case 'high-cpu':
        visibleByCategory = node.cpu >= 5.0 || node.totalSubtreeCpu >= 10.0;
        break;
      case 'high-mem':
        visibleByCategory = node.mem >= 5.0 || node.totalSubtreeMem >= 10.0;
        break;
      case 'all':
      default:
        visibleByCategory = true;
    }

    const isExpanded = autoExpandSet.has(node.pid);
    const nodeCopy = { ...node, isExpanded };

    if (visibleByCategory) {
      visibleList.push(nodeCopy);
    }

    if (isExpanded && node.children.length > 0) {
      for (const child of node.children) {
        traverse(child);
      }
    }
  }

  for (const rNode of rootNodes) {
    traverse(rNode);
  }

  return visibleList;
}

/**
 * Escapes a single CSV field following RFC 4180 rules.
 */
export function escapeCsvField(val: unknown): string {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Exports process list to an RFC 4180 compliant CSV string.
 */
export function exportProcessesCsv(processes: ProcessItem[], hostname: string = 'server'): string {
  const headers = [
    'PID',
    'PPID',
    'Name',
    'User',
    'CPU_Percent',
    'Mem_Percent',
    'Threads',
    'CPU_Time',
    'RSS',
    'VSZ',
    'Status',
    'Energy_Impact',
    'Disk_Read_MB',
    'Disk_Write_MB',
    'Net_Rcvd_MB',
    'Net_Sent_MB',
    'Command',
  ];

  const lines = [headers.join(',')];

  for (const p of processes) {
    const row = [
      p.pid,
      p.ppid,
      escapeCsvField(p.name),
      escapeCsvField(p.user),
      p.cpu.toFixed(1),
      p.mem.toFixed(1),
      p.threads,
      escapeCsvField(p.cpuTime),
      escapeCsvField(p.rss),
      escapeCsvField(p.vsz),
      escapeCsvField(p.status),
      p.energyImpact.toFixed(1),
      p.diskRead.toFixed(1),
      p.diskWrite.toFixed(1),
      p.netRcvd.toFixed(2),
      p.netSent.toFixed(2),
      escapeCsvField(p.command),
    ];
    lines.push(row.join(','));
  }

  return `# SSH Desktop Activity Monitor Export - Host: ${hostname} - Generated: ${new Date().toISOString()}\r\n` + lines.join('\r\n');
}

/**
 * Exports complete system diagnostics, hardware specs, disk partitions,
 * network interfaces, and running processes to formatted JSON.
 */
export function exportSystemSnapshotJson(
  liveStats: any,
  processes: ProcessItem[],
  disks: any[],
  netInterfaces: any[]
): string {
  const snapshot = {
    exportedAt: new Date().toISOString(),
    system: {
      hostname: liveStats.hostname,
      osName: liveStats.osName,
      osVersion: liveStats.osVersion,
      kernel: liveStats.kernel,
      arch: liveStats.arch,
      cpuModel: liveStats.cpuModel,
      cpuCores: liveStats.cpuCores,
      uptime: liveStats.uptime,
      loadAverage: liveStats.loadAvg,
      cpuUtilization: {
        total: liveStats.cpuPercent,
        user: liveStats.userPercent,
        system: liveStats.sysPercent,
        idle: liveStats.idlePercent,
      },
      memory: {
        totalBytes: liveStats.ramTotal,
        usedBytes: liveStats.ramUsed,
        freeBytes: liveStats.ramFree,
        cachedBytes: liveStats.ramCached,
        usedPercent: liveStats.ramPercent,
        swapTotal: liveStats.swapTotal,
        swapUsed: liveStats.swapUsed,
      },
      processCounts: {
        totalProcesses: liveStats.processesCount,
        totalThreads: liveStats.threadsCount,
      },
    },
    disks: disks.map(d => ({
      mountPoint: d.mount_point,
      filesystem: d.filesystem,
      totalBytes: d.total,
      usedBytes: d.used,
      availableBytes: d.available,
      usedPercent: d.percent,
    })),
    networkInterfaces: netInterfaces.map(n => ({
      name: n.name,
      ip: n.ip,
      mac: n.mac,
      rxBytes: n.rx_bytes,
      txBytes: n.tx_bytes,
    })),
    topProcesses: processes.slice(0, 100).map(p => ({
      pid: p.pid,
      ppid: p.ppid,
      name: p.name,
      user: p.user,
      cpu: p.cpu,
      mem: p.mem,
      rss: p.rss,
      vsz: p.vsz,
      threads: p.threads,
      cpuTime: p.cpuTime,
      status: p.status,
      command: p.command,
    })),
  };

  return JSON.stringify(snapshot, null, 2);
}

/**
 * Formats data throughput into human-readable rate string (e.g. 1.2 MB/s).
 */
export function formatThroughput(kiloBytesPerSec: number): string {
  if (kiloBytesPerSec <= 0) return '0 KB/s';
  if (kiloBytesPerSec < 1024) {
    return `${kiloBytesPerSec} KB/s`;
  }
  const mb = kiloBytesPerSec / 1024;
  if (mb < 1024) {
    return `${mb.toFixed(1)} MB/s`;
  }
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB/s`;
}
