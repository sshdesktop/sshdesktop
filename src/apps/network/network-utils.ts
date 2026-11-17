/**
 * Network Manager - Enterprise Utility Suite
 * 
 * Provides robust hostname/IP validation, SSH port kill risk evaluation,
 * Linux kernel routing table parsing, traceroute command generation,
 * socket connection state breakdown, and network inventory export.
 */

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

export interface ListeningPortItem {
  protocol: string;
  port: number;
  bindAddr: string;
  process: string;
  pid: number;
}

export interface ActiveConnItem {
  protocol: string;
  local: string;
  remote: string;
  state: string;
  pid: number;
}

export interface InterfaceItemLike {
  name: string;
  ipv4: string;
  ipv6: string;
  mac: string;
  state: string;
  mtu: number;
  rx: string;
  tx: string;
  rxBytes?: number;
  txBytes?: number;
  publicIp?: string;
}

export interface RouteEntry {
  destination: string;
  gateway: string;
  genmask?: string;
  iface: string;
  metric?: number;
  flags?: string;
  isDefault: boolean;
}

/**
 * Validates a hostname, domain name, IPv4, or IPv6 address.
 * Rejects illegal shell metacharacters and control characters.
 */
export function validateHostOrDomain(input: string): ValidationResult {
  const s = (input || '').trim();
  if (!s) {
    return { valid: false, error: 'Host or domain cannot be empty.' };
  }

  if (s.length > 255) {
    return { valid: false, error: 'Host or domain exceeds maximum length (255 chars).' };
  }

  // Reject dangerous shell characters
  if (/[\r\n\0;&|`$"'<>\\(){}\[\]*?~!]/.test(s)) {
    return { valid: false, error: 'Input contains illegal shell metacharacters.' };
  }

  // Standard hostname / domain / IP format check
  if (!/^[A-Za-z0-9._:-]+$/.test(s)) {
    return { valid: false, error: `Invalid characters in host or domain: '${s}'.` };
  }

  return { valid: true };
}

/**
 * Validates a TCP/UDP port number (1-65535).
 */
export function validatePortNumber(port: string | number): ValidationResult {
  const num = typeof port === 'number' ? port : parseInt(String(port).trim(), 10);
  if (isNaN(num) || num < 1 || num > 65535) {
    return { valid: false, error: `Port must be an integer between 1 and 65535 (got '${port}').` };
  }
  return { valid: true };
}

/**
 * Evaluates whether killing a port or process poses an immediate disconnection
 * risk to the active SSH management session or critical network infrastructure.
 */
export function evaluatePortKillRisk(
  targetPort: number,
  targetProtocol: string,
  activeSshPort: number = 22
): { atRisk: boolean; isSsh: boolean; warning?: string } {
  const proto = (targetProtocol || 'tcp').toLowerCase();

  // Active SSH Session Check
  if (targetPort === activeSshPort && proto === 'tcp') {
    return {
      atRisk: true,
      isSsh: true,
      warning: `CRITICAL CAUTION: Port :${targetPort} matches your active SSH remote session. Terminating this socket will immediately disconnect your current session and may lock you out of the server!`
    };
  }

  // Critical System Ports
  if (targetPort === 53) {
    return {
      atRisk: true,
      isSsh: false,
      warning: 'Warning: Port 53 is used for DNS name resolution. Terminating it may break domain resolution for local services.'
    };
  }

  if (targetPort === 67 || targetPort === 68) {
    return {
      atRisk: true,
      isSsh: false,
      warning: 'Warning: Ports 67/68 are used by DHCP client/server. Terminating it may cause network interface IP lease loss.'
    };
  }

  return { atRisk: false, isSsh: false };
}

/**
 * Parses Linux `ip route show` output into structured route entries.
 */
export function parseRouteTable(output: string): RouteEntry[] {
  const lines = (output || '').split('\n');
  const routes: RouteEntry[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const parts = line.split(/\s+/);
    const dest = parts[0];
    const isDefault = dest === 'default';

    let gateway = '*';
    let iface = 'unknown';
    let metric: number | undefined;

    for (let i = 0; i < parts.length; i++) {
      if (parts[i] === 'via' && parts[i + 1]) {
        gateway = parts[i + 1];
      } else if (parts[i] === 'dev' && parts[i + 1]) {
        iface = parts[i + 1];
      } else if (parts[i] === 'metric' && parts[i + 1]) {
        const m = parseInt(parts[i + 1], 10);
        if (!isNaN(m)) metric = m;
      }
    }

    routes.push({
      destination: isDefault ? '0.0.0.0/0 (Default)' : dest,
      gateway,
      iface,
      metric,
      isDefault
    });
  }

  return routes;
}

/**
 * Generates an automated, safe traceroute or tracepath diagnostic shell command.
 */
export function buildTracerouteCommand(target: string, maxHops: number = 20): string {
  const cleanTarget = target.trim();
  const qTarget = `'${cleanTarget.replace(/'/g, "'\\''")}'`;
  const hops = Math.max(1, Math.min(30, Math.floor(maxHops)));
  return `(command -v traceroute >/dev/null 2>&1 && traceroute -n -m ${hops} -w 2 -- ${qTarget}) || (command -v tracepath >/dev/null 2>&1 && tracepath -n -m ${hops} -- ${qTarget}) || (echo "traceroute or tracepath utility not installed on server" >&2; exit 1)`;
}

/**
 * Computes socket connection state breakdown and flags connection leak risks.
 */
export function computeSocketSummary(connections: ActiveConnItem[]): {
  total: number;
  established: number;
  timeWait: number;
  closeWait: number;
  listen: number;
  other: number;
  hasLeaks: boolean;
  leakWarning?: string;
} {
  let established = 0;
  let timeWait = 0;
  let closeWait = 0;
  let listen = 0;
  let other = 0;

  for (const conn of connections) {
    const st = (conn.state || '').toUpperCase();
    if (st === 'ESTABLISHED') established++;
    else if (st === 'TIME_WAIT' || st === 'TIME-WAIT') timeWait++;
    else if (st === 'CLOSE_WAIT' || st === 'CLOSE-WAIT') closeWait++;
    else if (st === 'LISTEN' || st === 'LISTENING') listen++;
    else other++;
  }

  const hasLeaks = closeWait > 50 || timeWait > 500;
  let leakWarning: string | undefined;

  if (closeWait > 50) {
    leakWarning = `High CLOSE_WAIT socket count detected (${closeWait}). Local application processes may be leaking socket descriptors without closing them.`;
  } else if (timeWait > 500) {
    leakWarning = `Elevated TIME_WAIT socket count (${timeWait}). High connection churn or missing TCP connection reuse.`;
  }

  return {
    total: connections.length,
    established,
    timeWait,
    closeWait,
    listen,
    other,
    hasLeaks,
    leakWarning
  };
}

/**
 * Exports complete network inventory (interfaces, ports, active connections, routes) to formatted JSON.
 */
export function exportNetworkInventoryToJson(
  host: string,
  interfaces: InterfaceItemLike[],
  ports: ListeningPortItem[],
  connections: ActiveConnItem[],
  routes: RouteEntry[] = []
): string {
  const payload = {
    exportedAt: new Date().toISOString(),
    host,
    summary: {
      interfaceCount: interfaces.length,
      listeningPortCount: ports.length,
      activeConnectionCount: connections.length,
      routeCount: routes.length,
    },
    interfaces: interfaces.map(i => ({
      name: i.name,
      ipv4: i.ipv4,
      ipv6: i.ipv6,
      mac: i.mac,
      state: i.state,
      mtu: i.mtu,
      rx: i.rx,
      tx: i.tx,
    })),
    listeningPorts: ports.map(p => ({
      protocol: p.protocol,
      port: p.port,
      bindAddr: p.bindAddr,
      process: p.process,
      pid: p.pid,
    })),
    activeConnections: connections.map(c => ({
      protocol: c.protocol,
      local: c.local,
      remote: c.remote,
      state: c.state,
      pid: c.pid,
    })),
    routes
  };

  return JSON.stringify(payload, null, 2);
}

/**
 * Exports active sockets or listening ports to CSV format.
 */
export function exportSocketsToCsv(ports: ListeningPortItem[]): string {
  const headers = ['Protocol', 'Port', 'Bind Address', 'Process', 'PID'];
  const rows = ports.map(p => [
    p.protocol,
    String(p.port),
    p.bindAddr,
    `"${p.process.replace(/"/g, '""')}"`,
    String(p.pid || '')
  ]);

  return [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
}
