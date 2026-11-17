import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { 
  Globe, Radio, Activity, Network as NetworkIcon, Search, Play, 
  CheckCircle2, RefreshCw, X, ArrowDownUp, HardDrive, Compass, Copy, 
  Terminal, ExternalLink, ChevronDown, ChevronUp, AlertCircle, Check, 
  ArrowRight, Zap, Laptop, Trash2, Route, Waypoints, FileDown, 
  FileCode, FileSpreadsheet, AlertTriangle, ShieldAlert, Filter 
} from 'lucide-react';
import { 
  networkPorts, networkConnections, systemGetNetwork, networkPing, 
  networkDnsLookup, sshExec, processKill, networkKillPort 
} from '../../lib/tauri-bridge';
import { useConnectionStore, useEditorStore } from '../../lib/store';
import { useWindowManager } from '../../lib/hooks/useWindowManager';
import { formatBytes } from '../../lib/utils';
import {
  validateHostOrDomain,
  parseRouteTable,
  buildTracerouteCommand,
  computeSocketSummary,
  exportNetworkInventoryToJson,
  exportSocketsToCsv,
  RouteEntry
} from './network-utils';

// Subcomponents and Modals
import NetworkContextMenu, { ContextMenuTarget } from './components/NetworkContextMenu';
import SpeedTestDashboard from './components/SpeedTestDashboard';
import KillPortModal from './modals/KillPortModal';

interface ListeningPort {
  protocol: string;
  port: number;
  bindAddr: string;
  process: string;
  pid: number;
}

interface ActiveConn {
  protocol: string;
  local: string;
  remote: string;
  state: string;
  pid: number;
}

interface InterfaceItem {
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

type TabType = 'interfaces' | 'speedtest' | 'ports' | 'conns' | 'routes' | 'traceroute' | 'ping' | 'dns';

export default function NetworkManager() {
  const [tab, setTab] = useState<TabType>('interfaces');
  const [ports, setPorts] = useState<ListeningPort[]>([]);
  const [conns, setConns] = useState<ActiveConn[]>([]);
  const [interfaces, setInterfaces] = useState<InterfaceItem[]>([]);
  const [routes, setRoutes] = useState<RouteEntry[]>([]);
  const [publicIp, setPublicIp] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  
  // Sockets tab state filter: ALL, ESTABLISHED, TIME_WAIT, CLOSE_WAIT, LISTEN
  const [socketFilter, setSocketFilter] = useState<'ALL' | 'ESTABLISHED' | 'TIME_WAIT' | 'CLOSE_WAIT' | 'LISTEN'>('ALL');

  // Selected items for macOS selection highlight
  const [selectedPort, setSelectedPort] = useState<ListeningPort | null>(null);
  const [selectedConnKey, setSelectedConnKey] = useState<string | null>(null);
  const [selectedIface, setSelectedIface] = useState<string | null>(null);

  // Ping Tool State
  const [pingHost, setPingHost] = useState('8.8.8.8');
  const [pingCount, setPingCount] = useState<number>(4);
  const [pingResults, setPingResults] = useState<string[]>([]);
  const [pinging, setPinging] = useState(false);

  // Traceroute Tool State
  const [traceTarget, setTraceTarget] = useState('8.8.8.8');
  const [traceMaxHops, setTraceMaxHops] = useState<number>(20);
  const [traceResults, setTraceResults] = useState<string[]>([]);
  const [tracing, setTracing] = useState(false);

  // DNS Lookup Tool State
  const [dnsDomain, setDnsDomain] = useState('google.com');
  const [dnsResults, setDnsResults] = useState<string>('');
  const [dnsLoading, setDnsLoading] = useState(false);

  // Export dropdown state
  const [showExportMenu, setShowExportMenu] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);

  // Kill Port Modal State
  const [killModalTarget, setKillModalTarget] = useState<{
    port?: number;
    protocol?: string;
    process?: string;
    pid?: number;
  } | null>(null);

  // Notification Toast
  const [notice, setNotice] = useState<{ text: string; isError: boolean } | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; target: ContextMenuTarget } | null>(null);

  const activeConnId = useConnectionStore(s => s.activeConnectionId) || 'default';
  const connections = useConnectionStore(s => s.connections);
  const activeServer = connections.find(c => c.id === activeConnId);
  const { openApp } = useWindowManager();
  const { runTerminalCommand } = useEditorStore();

  const showToast = (text: string, isError: boolean = false) => {
    setNotice({ text, isError });
    setTimeout(() => setNotice(null), 4000);
  };

  const triggerDownload = (content: string, filename: string, type: string) => {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportJson = () => {
    const jsonStr = exportNetworkInventoryToJson(
      activeServer?.host || 'server',
      interfaces,
      ports,
      conns,
      routes
    );
    triggerDownload(jsonStr, `network-inventory-${activeConnId}-${Date.now()}.json`, 'application/json');
    showToast('Exported network inventory to JSON.');
    setShowExportMenu(false);
  };

  const handleExportCsv = () => {
    const csvStr = exportSocketsToCsv(ports);
    triggerDownload(csvStr, `listening-ports-${activeConnId}-${Date.now()}.csv`, 'text/csv');
    showToast('Exported listening ports to CSV.');
    setShowExportMenu(false);
  };

  // Close export dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setShowExportMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const loadNetworkData = useCallback(async () => {
    setLoading(true);
    try {
      const [pList, cList, ifList, routeRes] = await Promise.all([
        networkPorts(activeConnId).catch(() => []),
        networkConnections(activeConnId).catch(() => []),
        systemGetNetwork(activeConnId).catch(() => []),
        sshExec(activeConnId, 'ip route show 2>/dev/null || route -n 2>/dev/null || netstat -rn 2>/dev/null').catch(() => ({ stdout: '' }))
      ]);

      if (pList && Array.isArray(pList)) {
        setPorts(pList.map((p: any) => ({
          protocol: p.protocol || 'TCP',
          port: p.local_port || p.port || 0,
          bindAddr: p.local_addr || p.bindAddr || '0.0.0.0',
          process: p.process_name || p.process || 'system',
          pid: p.pid || 0
        })));
      } else {
        setPorts([]);
      }

      if (cList && Array.isArray(cList)) {
        setConns(cList.map((c: any) => ({
          protocol: (c.protocol || 'TCP').toUpperCase(),
          local: c.local_addr || c.local || '',
          remote: c.remote_addr || c.remote || '',
          state: c.state || 'ESTABLISHED',
          pid: c.pid || 0
        })));
      } else {
        setConns([]);
      }

      if (ifList && Array.isArray(ifList)) {
        const foundPub = ifList.find((i: any) => i.public_ip)?.public_ip || '';
        if (foundPub) {
          setPublicIp(foundPub);
        } else if (activeServer?.host && /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(activeServer.host) && !activeServer.host.startsWith('127.') && !activeServer.host.startsWith('10.') && !activeServer.host.startsWith('192.168.')) {
          setPublicIp(activeServer.host);
        }

        setInterfaces(ifList.map((i: any) => ({
          name: i.name,
          ipv4: i.ipv4 || i.ip || '—',
          ipv6: i.ipv6 && i.ipv6 !== 'fe80::/64' ? i.ipv6 : (i.ipv6 || '—'),
          mac: i.mac || (i.name === 'lo' ? '00:00:00:00:00:00' : '—'),
          state: i.state || (i.name === 'lo' ? 'UP' : 'UNKNOWN'),
          mtu: i.mtu || (i.name === 'lo' ? 65536 : 1500),
          rx: formatBytes(i.rx_bytes || 0),
          tx: formatBytes(i.tx_bytes || 0),
          rxBytes: i.rx_bytes || 0,
          txBytes: i.tx_bytes || 0,
          publicIp: foundPub || '',
        })));
      } else {
        setInterfaces([]);
      }

      if (routeRes && routeRes.stdout) {
        setRoutes(parseRouteTable(routeRes.stdout));
      } else {
        setRoutes([]);
      }
    } catch (err) {
      console.warn('Failed to load network stats:', err);
    } finally {
      setLoading(false);
    }
  }, [activeConnId, activeServer]);

  // Background public IP resolution if still empty
  useEffect(() => {
    if (!publicIp && activeConnId) {
      sshExec(activeConnId, 'curl -4s --connect-timeout 2 https://api.ipify.org 2>/dev/null || curl -4s --connect-timeout 2 https://ifconfig.me 2>/dev/null || curl -4s --connect-timeout 2 https://icanhazip.com 2>/dev/null')
        .then(res => {
          const ip = (res.stdout || '').trim();
          if (ip && /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(ip)) {
            setPublicIp(ip);
          }
        })
        .catch(() => {});
    }
  }, [activeConnId, publicIp]);

  useEffect(() => {
    loadNetworkData();
  }, [loadNetworkData]);

  // Global Keyboard Shortcuts (Ctrl+R reload, Ctrl+K kill modal, Escape reset)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Reload network: Ctrl+R or Cmd+R or F5
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r') {
        e.preventDefault();
        loadNetworkData();
        return;
      }

      // Kill modal: Ctrl+K or Cmd+K
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setKillModalTarget({
          port: selectedPort?.port,
          protocol: selectedPort?.protocol || 'TCP',
          process: selectedPort?.process,
          pid: selectedPort?.pid
        });
        return;
      }

      // Escape key to reset search or selection
      if (e.key === 'Escape') {
        if (search) setSearch('');
        if (selectedPort) setSelectedPort(null);
        if (selectedConnKey) setSelectedConnKey(null);
        if (showExportMenu) setShowExportMenu(false);
      }

      // Delete/Backspace when a port row is selected
      if (tab === 'ports' && selectedPort) {
        if (e.key === 'Delete' || e.key === 'Backspace') {
          if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) return;
          e.preventDefault();
          setKillModalTarget({
            port: selectedPort.port,
            protocol: selectedPort.protocol,
            process: selectedPort.process,
            pid: selectedPort.pid,
          });
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [tab, selectedPort, search, selectedConnKey, showExportMenu, loadNetworkData]);

  // Kill port execution
  const handleExecuteKillPort = async (
    port: number,
    protocol: string,
    pid?: number,
    signal: string = 'KILL'
  ) => {
    try {
      const res = await networkKillPort(
        activeConnId,
        port,
        protocol.toLowerCase(),
        pid && pid > 0 ? pid : undefined,
        signal
      );
      showToast(res || `Port :${port} (${protocol}) terminated.`);
      await loadNetworkData();
      if (selectedPort?.port === port) {
        setSelectedPort(null);
      }
    } catch (err: any) {
      showToast(`Failed to kill port :${port}: ${err?.message || err}`, true);
    }
  };

  const runPing = async () => {
    const hostValidation = validateHostOrDomain(pingHost);
    if (!hostValidation.valid) {
      setPingResults([hostValidation.error || 'Invalid hostname or IP address.']);
      return;
    }
    const cleanHost = pingHost.trim();
    const safeCount = Math.max(1, Math.min(20, Math.floor(Number(pingCount) || 4)));
    setPinging(true);
    setPingResults([`PING ${cleanHost} (${safeCount} packets) from Linux server...`]);
    try {
      const qHost = `'${cleanHost.replace(/'/g, "'\\''")}'`;
      const res = await sshExec(activeConnId, `ping -c ${safeCount} -- ${qHost}`);
      const output = res.stdout || res.stderr || 'No response.';
      const lines = output.split('\n').filter(Boolean);
      setPingResults(lines);
    } catch (err: any) {
      setPingResults([`Ping failed: ${err?.message || err}`]);
    } finally {
      setPinging(false);
    }
  };

  const runTraceroute = async () => {
    const hostValidation = validateHostOrDomain(traceTarget);
    if (!hostValidation.valid) {
      setTraceResults([hostValidation.error || 'Invalid destination hostname or IP.']);
      return;
    }
    setTracing(true);
    setTraceResults([`Tracing route to ${traceTarget.trim()} (max ${traceMaxHops} hops)...`]);
    try {
      const cmd = buildTracerouteCommand(traceTarget, traceMaxHops);
      const res = await sshExec(activeConnId, cmd);
      const output = res.stdout || res.stderr || 'No response from traceroute utility.';
      const lines = output.split('\n').filter(Boolean);
      setTraceResults(lines);
    } catch (err: any) {
      setTraceResults([`Traceroute error: ${err?.message || err}`]);
    } finally {
      setTracing(false);
    }
  };

  const runDnsLookup = async () => {
    const domainValidation = validateHostOrDomain(dnsDomain);
    if (!domainValidation.valid) {
      setDnsResults(domainValidation.error || 'Invalid domain name or IP address.');
      return;
    }
    const cleanDomain = dnsDomain.trim();
    setDnsLoading(true);
    setDnsResults('Running DNS query on Linux server...');
    try {
      const qDomain = `'${cleanDomain.replace(/'/g, "'\\''")}'`;
      const res = await sshExec(activeConnId, `dig +noall +answer ${qDomain} ANY || nslookup -- ${qDomain}`);
      setDnsResults(res.stdout || res.stderr || 'No DNS records found.');
    } catch (err: any) {
      setDnsResults(`DNS lookup error: ${err?.message || err}`);
    } finally {
      setDnsLoading(false);
    }
  };

  const filteredPorts = useMemo(() => {
    return ports.filter(p => 
      String(p.port).includes(search) || 
      p.process.toLowerCase().includes(search.toLowerCase()) ||
      p.bindAddr.includes(search) ||
      p.protocol.toLowerCase().includes(search.toLowerCase())
    );
  }, [ports, search]);

  const socketSummary = useMemo(() => {
    return computeSocketSummary(conns);
  }, [conns]);

  const filteredConns = useMemo(() => {
    return conns.filter(c => {
      // 1. State Filter
      if (socketFilter !== 'ALL') {
        const stateUpper = (c.state || '').toUpperCase();
        if (socketFilter === 'ESTABLISHED' && stateUpper !== 'ESTABLISHED') return false;
        if (socketFilter === 'TIME_WAIT' && stateUpper !== 'TIME_WAIT' && stateUpper !== 'TIME-WAIT') return false;
        if (socketFilter === 'CLOSE_WAIT' && stateUpper !== 'CLOSE_WAIT' && stateUpper !== 'CLOSE-WAIT') return false;
        if (socketFilter === 'LISTEN' && stateUpper !== 'LISTEN' && stateUpper !== 'LISTENING') return false;
      }
      // 2. Search Text
      if (!search.trim()) return true;
      return (
        c.local.includes(search) || 
        c.remote.includes(search) || 
        c.state.toLowerCase().includes(search.toLowerCase()) ||
        c.protocol.toLowerCase().includes(search.toLowerCase())
      );
    });
  }, [conns, socketFilter, search]);

  return (
    <div className={`flex flex-col h-full bg-[#181825] text-[#cdd6f4] select-none font-sans overflow-hidden relative ${loading ? 'cursor-mac-wait' : ''}`}>
      {loading && (
        <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-blue-500 via-indigo-400 to-blue-500 animate-top-progress z-30 pointer-events-none" />
      )}

      {/* macOS Top Navigation Toolbar */}
      <div className="bg-[#14141e]/90 backdrop-blur-2xl border-b border-white/[0.08] px-4 py-2.5 flex items-center justify-between shrink-0 space-x-3 overflow-x-auto scrollbar-thin gap-2">
        {/* macOS Segmented Tab Bar */}
        <div className="flex items-center space-x-2 shrink-0">
          <div className="flex items-center bg-white/[0.06] rounded-xl p-0.5 border border-white/10">
            {/* Hardware Interfaces Tab */}
            <button
              onClick={() => setTab('interfaces')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition-all ${
                tab === 'interfaces' ? 'bg-blue-600 text-white shadow-sm' : 'text-gray-400 hover:text-white'
              }`}
            >
              <NetworkIcon className="w-3.5 h-3.5" />
              <span>Interfaces ({interfaces.length})</span>
            </button>

            {/* Speed Test Tab */}
            <button
              onClick={() => setTab('speedtest')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition-all ${
                tab === 'speedtest' ? 'bg-blue-600 text-white shadow-sm' : 'text-gray-400 hover:text-white'
              }`}
            >
              <Zap className="w-3.5 h-3.5 text-amber-400" />
              <span>Speed Test</span>
            </button>

            {/* Listening Ports Tab */}
            <button
              onClick={() => setTab('ports')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition-all ${
                tab === 'ports' ? 'bg-blue-600 text-white shadow-sm' : 'text-gray-400 hover:text-white'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              <span>Listening Ports ({ports.length})</span>
            </button>

            {/* Active Sockets Tab */}
            <button
              onClick={() => setTab('conns')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition-all ${
                tab === 'conns' ? 'bg-blue-600 text-white shadow-sm' : 'text-gray-400 hover:text-white'
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              <span>Active Sockets ({conns.length})</span>
            </button>

            {/* Kernel Routes Tab */}
            <button
              onClick={() => setTab('routes')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition-all ${
                tab === 'routes' ? 'bg-blue-600 text-white shadow-sm' : 'text-gray-400 hover:text-white'
              }`}
            >
              <Route className="w-3.5 h-3.5 text-emerald-400" />
              <span>Routes ({routes.length})</span>
            </button>

            {/* Traceroute Tab */}
            <button
              onClick={() => setTab('traceroute')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition-all ${
                tab === 'traceroute' ? 'bg-blue-600 text-white shadow-sm' : 'text-gray-400 hover:text-white'
              }`}
            >
              <Waypoints className="w-3.5 h-3.5 text-indigo-400" />
              <span>Traceroute</span>
            </button>

            {/* Diagnostic Ping Tab */}
            <button
              onClick={() => setTab('ping')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition-all ${
                tab === 'ping' ? 'bg-blue-600 text-white shadow-sm' : 'text-gray-400 hover:text-white'
              }`}
            >
              <Compass className="w-3.5 h-3.5" />
              <span>Ping</span>
            </button>

            {/* DNS Lookup Tab */}
            <button
              onClick={() => setTab('dns')}
              className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition-all ${
                tab === 'dns' ? 'bg-blue-600 text-white shadow-sm' : 'text-gray-400 hover:text-white'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>DNS Lookup</span>
            </button>
          </div>
        </div>

        {/* Right Tools: Export, Port Kill Action, Search, Refresh */}
        <div className="flex items-center space-x-2 shrink-0">
          {/* Export Dropdown */}
          <div className="relative" ref={exportMenuRef}>
            <button
              onClick={() => setShowExportMenu(!showExportMenu)}
              className="flex items-center space-x-1.5 bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white text-xs px-2.5 py-1.5 rounded-xl border border-white/10 transition-colors"
              title="Export Network Snapshot"
            >
              <FileDown className="w-3.5 h-3.5 text-blue-400" />
              <span>Export</span>
              <ChevronDown className="w-3 h-3 text-gray-400" />
            </button>

            {showExportMenu && (
              <div className="absolute right-0 mt-1 w-56 bg-[#181825]/95 backdrop-blur-xl border border-white/15 rounded-2xl shadow-2xl py-1.5 z-40 text-xs font-sans animate-in fade-in slide-in-from-top-1">
                <button
                  onClick={handleExportJson}
                  className="w-full text-left px-3.5 py-2 hover:bg-blue-600/20 text-gray-200 hover:text-white flex items-center space-x-2 transition-colors"
                >
                  <FileCode className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Network Inventory (.json)</span>
                </button>
                <button
                  onClick={handleExportCsv}
                  className="w-full text-left px-3.5 py-2 hover:bg-blue-600/20 text-gray-200 hover:text-white flex items-center space-x-2 transition-colors"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-blue-400" />
                  <span>Listening Sockets (.csv)</span>
                </button>
              </div>
            )}
          </div>

          {tab === 'ports' && (
            <button
              onClick={() => {
                setKillModalTarget({
                  port: selectedPort ? selectedPort.port : undefined,
                  protocol: selectedPort ? selectedPort.protocol : 'TCP',
                  process: selectedPort ? selectedPort.process : '',
                  pid: selectedPort ? selectedPort.pid : undefined,
                });
              }}
              className="flex items-center space-x-1.5 bg-rose-600/90 hover:bg-rose-500 text-white text-xs px-3 py-1 rounded-xl transition-all font-semibold shadow-md active:scale-95 border border-rose-500/50"
              title="Kill Port / Terminate Process (Delete or Ctrl+K)"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>{selectedPort ? `Kill Port :${selectedPort.port}` : 'Kill Port...'}</span>
            </button>
          )}

          {['ports', 'conns', 'routes'].includes(tab) && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                placeholder={tab === 'routes' ? 'Filter routes...' : 'Filter sockets...'}
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="bg-[#101018] border border-white/10 rounded-xl pl-8 pr-7 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-500 w-36 focus:w-52 transition-all shadow-inner"
              />
              {search && (
                <button onClick={() => setSearch('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white p-0.5">
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          )}

          <button
            onClick={loadNetworkData}
            disabled={loading}
            className="p-1.5 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-gray-300 hover:text-white transition-all active:scale-95 disabled:opacity-50"
            title="Refresh Network Data (Ctrl+R)"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-blue-400' : ''}`} />
          </button>
        </div>
      </div>

      {/* Notice Toast */}
      {notice && (
        <div className={`mx-4 mt-2 px-3 py-2 rounded-xl text-xs flex items-center justify-between animate-in fade-in slide-in-from-top-1 ${
          notice.isError ? 'bg-red-500/20 text-red-300 border border-red-500/40' : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
        }`}>
          <span className="font-mono">{notice.text}</span>
          <button onClick={() => setNotice(null)} className="text-gray-400 hover:text-white">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-h-0 bg-[#161622] flex flex-col overflow-hidden relative">
        {/* 1. SPEED TEST TAB */}
        {tab === 'speedtest' && (
          <SpeedTestDashboard
            connId={activeConnId}
            onInspectTerminal={(cmd) => {
              runTerminalCommand(cmd, { title: 'Speed Test Console', newTab: true });
              openApp('terminal', 'Terminal', undefined, true);
            }}
          />
        )}

        {/* 2. INTERFACES TAB */}
        {tab === 'interfaces' && (
          <div className="flex-1 overflow-y-auto p-4 scrollbar-thin">
            {/* Server Public IP & Internet Gateway Card */}
            <div className="mb-4 p-4 rounded-2xl bg-gradient-to-r from-blue-900/30 via-indigo-900/20 to-purple-900/30 border border-blue-500/30 shadow-lg flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center space-x-3.5">
                <div className="w-11 h-11 rounded-2xl bg-blue-500/20 border border-blue-400/30 flex items-center justify-center text-blue-400 shadow-inner">
                  <Globe className="w-6 h-6 animate-pulse" />
                </div>
                <div>
                  <div className="flex items-center space-x-2">
                    <span className="text-xs uppercase tracking-wider text-blue-400 font-bold">Public IPv4 Address</span>
                    <span className="text-[10px] bg-blue-500/20 text-blue-300 px-1.5 py-0.5 rounded font-mono">WAN Gateway</span>
                  </div>
                  <div className="text-xl font-bold font-mono text-white mt-0.5 flex items-center space-x-2">
                    <span>{publicIp || (loading ? 'Resolving public address...' : 'Not Available')}</span>
                    {publicIp && (
                      <button
                        onClick={() => {
                          navigator.clipboard.writeText(publicIp);
                          showToast(`Copied Public IP: ${publicIp}`);
                        }}
                        className="p-1 hover:bg-white/10 rounded-lg text-gray-400 hover:text-white transition-colors"
                        title="Copy Public IP"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center space-x-2">
                <button
                  onClick={() => setTab('speedtest')}
                  className="px-3.5 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30 text-xs font-semibold flex items-center space-x-1.5 transition-all active:scale-95"
                >
                  <Zap className="w-3.5 h-3.5 text-amber-400" />
                  <span>Run WAN Benchmark</span>
                </button>
                <button
                  onClick={() => {
                    runTerminalCommand('ip -brief addr show && ip -s link\n');
                    openApp('terminal', 'Terminal');
                  }}
                  className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white border border-white/10 text-xs flex items-center space-x-1.5 transition-all"
                >
                  <Terminal className="w-3.5 h-3.5 text-blue-400" />
                  <span>ip route / link</span>
                </button>
              </div>
            </div>

            {/* Hardware Interface Cards Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {interfaces.length === 0 ? (
                <div className="col-span-full py-16 text-center text-gray-500 font-sans text-xs">
                  {loading ? 'Discovering network adapters via ip addr...' : 'No network interfaces detected.'}
                </div>
              ) : (
                interfaces.map((iface) => {
                  const isUp = iface.state.toLowerCase() === 'up';
                  const isLoopback = iface.name === 'lo';
                  const isSelected = selectedIface === iface.name;

                  return (
                    <div
                      key={iface.name}
                      onClick={() => setSelectedIface(iface.name)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setSelectedIface(iface.name);
                        setContextMenu({
                          x: e.clientX,
                          y: e.clientY,
                          target: { type: 'iface', data: iface }
                        });
                      }}
                      className={`p-4 rounded-2xl border transition-all cursor-pointer space-y-3 ${
                        isSelected
                          ? 'bg-blue-600/15 border-blue-500/50 shadow-md ring-1 ring-blue-500/30'
                          : 'bg-[#1a1d2e] hover:bg-[#202438] border-white/[0.08]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center space-x-2.5">
                          <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                            isLoopback ? 'bg-purple-500/20 text-purple-400' : 'bg-blue-500/20 text-blue-400'
                          }`}>
                            <NetworkIcon className="w-4 h-4" />
                          </div>
                          <div>
                            <span className="font-bold text-sm text-white font-mono">{iface.name}</span>
                            <span className="text-[10px] text-gray-400 block font-sans">
                              {isLoopback ? 'Local Loopback' : 'Ethernet Adapter'}
                            </span>
                          </div>
                        </div>

                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold flex items-center space-x-1 ${
                          isUp 
                            ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' 
                            : 'bg-gray-500/20 text-gray-400 border border-gray-500/30'
                        }`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${isUp ? 'bg-emerald-400 animate-pulse' : 'bg-gray-500'}`} />
                          <span>{isUp ? 'Connected' : iface.state}</span>
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-3 text-xs font-mono bg-[#11111b] p-3 rounded-xl border border-white/[0.05]">
                        <div>
                          <span className="text-gray-500 block text-[10px] uppercase font-bold tracking-wider">IPv4 Address</span>
                          <span className="text-white font-semibold flex items-center space-x-1">
                            <span>{iface.ipv4}</span>
                            {iface.ipv4 !== '—' && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  navigator.clipboard.writeText(iface.ipv4.split('/')[0]);
                                  showToast(`Copied ${iface.ipv4.split('/')[0]}`);
                                }}
                                className="opacity-60 hover:opacity-100 p-0.5"
                                title="Copy IPv4"
                              >
                                <Copy className="w-2.5 h-2.5" />
                              </button>
                            )}
                          </span>
                        </div>
                        <div>
                          <span className="text-gray-500 block text-[10px] uppercase font-bold tracking-wider">MAC Address</span>
                          <span className="text-gray-300 truncate block">{iface.mac}</span>
                        </div>
                        <div>
                          <span className="text-gray-500 block text-[10px] uppercase font-bold tracking-wider">IPv6 Address</span>
                          <span className="text-gray-400 truncate block text-[11px]">{iface.ipv6}</span>
                        </div>
                        <div>
                          <span className="text-gray-500 block text-[10px] uppercase font-bold tracking-wider">MTU</span>
                          <span className="text-gray-400 block">{iface.mtu || 1500} Bytes</span>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between text-xs text-gray-400">
                        <div className="flex items-center space-x-3 font-mono text-[11px]">
                          <span className="flex items-center space-x-1 text-emerald-400" title="Received Bytes">
                            <span>↓</span>
                            <span>{iface.rx}</span>
                          </span>
                          <span className="flex items-center space-x-1 text-blue-400" title="Transmitted Bytes">
                            <span>↑</span>
                            <span>{iface.tx}</span>
                          </span>
                        </div>

                        <div className="flex items-center space-x-2">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              runTerminalCommand(`ip -s link show ${iface.name}\n`);
                              openApp('terminal', 'Terminal');
                            }}
                            className="px-2 py-1 bg-white/5 hover:bg-white/10 rounded-lg text-gray-300 text-[11px] flex items-center space-x-1 transition-colors"
                          >
                            <Terminal className="w-3 h-3 text-blue-400" />
                            <span>Inspect</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* 3. LISTENING PORTS TAB */}
        {tab === 'ports' && (
          <div className="flex-1 overflow-y-auto overflow-x-auto scrollbar-thin">
            <table className="w-full text-left text-xs font-mono border-collapse">
              <thead className="bg-[#11111a] text-gray-400 border-b border-white/[0.08] select-none sticky top-0 z-10 shadow-sm">
                <tr>
                  <th className="py-2.5 px-4 w-24">Protocol</th>
                  <th className="py-2.5 px-4 w-28">Port</th>
                  <th className="py-2.5 px-4">Bind Address</th>
                  <th className="py-2.5 px-4">Listening Process</th>
                  <th className="py-2.5 px-4 w-24">PID</th>
                  <th className="py-2.5 px-4 w-28 text-center">Exposure</th>
                  <th className="py-2.5 px-4 text-right w-28">Port Kill</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04]">
                {filteredPorts.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-16 text-center text-gray-500 font-sans text-xs">
                      {loading ? 'Scanning listening sockets via ss -tunlp...' : 'No matching listening ports found'}
                    </td>
                  </tr>
                ) : (
                  filteredPorts.map((port, idx) => {
                    const isSelected = selectedPort?.port === port.port && selectedPort?.protocol === port.protocol;
                    const isPublic = port.bindAddr === '0.0.0.0' || port.bindAddr === '*' || port.bindAddr === '::';
                    const isUdp = port.protocol.toUpperCase().includes('UDP');

                    return (
                      <tr
                        key={`${port.protocol}-${port.port}-${idx}`}
                        onClick={() => setSelectedPort(port)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          setSelectedPort(port);
                          setContextMenu({
                            x: e.clientX,
                            y: e.clientY,
                            target: { type: 'port', data: port }
                          });
                        }}
                        className={`cursor-pointer transition-colors group ${
                          isSelected
                            ? 'bg-blue-600/25 border-l-2 border-l-blue-500 text-white font-medium'
                            : idx % 2 === 1
                            ? 'bg-white/[0.015] hover:bg-white/[0.04]'
                            : 'bg-transparent hover:bg-white/[0.04]'
                        }`}
                      >
                        <td className="py-2.5 px-4">
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                            isUdp 
                              ? 'bg-purple-500/20 text-purple-300 border border-purple-500/30' 
                              : 'bg-blue-500/20 text-blue-300 border border-blue-500/30'
                          }`}>
                            {port.protocol}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 font-bold text-white text-sm">
                          :{port.port}
                        </td>
                        <td className="py-2.5 px-4 text-gray-300">
                          {port.bindAddr}
                        </td>
                        <td className="py-2.5 px-4 font-semibold text-emerald-400 font-sans truncate max-w-xs">
                          {port.process}
                        </td>
                        <td className="py-2.5 px-4 text-gray-400">
                          {port.pid > 0 ? (
                            <span className="text-gray-300 font-bold">{port.pid}</span>
                          ) : (
                            <span className="text-gray-600">—</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-center">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            isPublic
                              ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                              : 'bg-blue-500/15 text-blue-300 border border-blue-500/30'
                          }`}>
                            {isPublic ? 'Public' : 'Localhost'}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setKillModalTarget({
                                port: port.port,
                                protocol: port.protocol,
                                process: port.process,
                                pid: port.pid,
                              });
                            }}
                            className="px-2.5 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/25 text-rose-400 border border-rose-500/30 text-[11px] font-semibold transition-all inline-flex items-center space-x-1 active:scale-95"
                            title={`Kill Port :${port.port}`}
                          >
                            <Zap className="w-3 h-3 text-rose-400" />
                            <span>Kill</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* 4. ACTIVE CONNECTIONS TAB */}
        {tab === 'conns' && (
          <div className="flex-1 flex flex-col min-h-0">
            {/* Socket State Filter Bar & Leak Warning */}
            <div className="bg-[#12121b] border-b border-white/[0.06] px-4 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center space-x-1.5 overflow-x-auto text-xs">
                <span className="text-gray-500 font-sans text-[11px] mr-1 flex items-center space-x-1">
                  <Filter className="w-3 h-3 text-gray-400" />
                  <span>State:</span>
                </span>
                <button
                  onClick={() => setSocketFilter('ALL')}
                  className={`px-2.5 py-1 rounded-lg font-mono text-[11px] transition-all ${
                    socketFilter === 'ALL' ? 'bg-blue-600 text-white font-bold' : 'bg-white/5 text-gray-400 hover:text-white'
                  }`}
                >
                  All ({socketSummary.total})
                </button>
                <button
                  onClick={() => setSocketFilter('ESTABLISHED')}
                  className={`px-2.5 py-1 rounded-lg font-mono text-[11px] transition-all ${
                    socketFilter === 'ESTABLISHED' ? 'bg-emerald-600 text-white font-bold' : 'bg-white/5 text-emerald-400 hover:bg-white/10'
                  }`}
                >
                  ESTABLISHED ({socketSummary.established})
                </button>
                <button
                  onClick={() => setSocketFilter('TIME_WAIT')}
                  className={`px-2.5 py-1 rounded-lg font-mono text-[11px] transition-all ${
                    socketFilter === 'TIME_WAIT' ? 'bg-amber-600 text-white font-bold' : 'bg-white/5 text-amber-300 hover:bg-white/10'
                  }`}
                >
                  TIME_WAIT ({socketSummary.timeWait})
                </button>
                <button
                  onClick={() => setSocketFilter('CLOSE_WAIT')}
                  className={`px-2.5 py-1 rounded-lg font-mono text-[11px] transition-all ${
                    socketFilter === 'CLOSE_WAIT' ? 'bg-rose-600 text-white font-bold' : 'bg-white/5 text-rose-300 hover:bg-white/10'
                  }`}
                >
                  CLOSE_WAIT ({socketSummary.closeWait})
                </button>
                <button
                  onClick={() => setSocketFilter('LISTEN')}
                  className={`px-2.5 py-1 rounded-lg font-mono text-[11px] transition-all ${
                    socketFilter === 'LISTEN' ? 'bg-blue-600 text-white font-bold' : 'bg-white/5 text-blue-300 hover:bg-white/10'
                  }`}
                >
                  LISTEN ({socketSummary.listen})
                </button>
              </div>

              {socketSummary.hasLeaks && (
                <div className="flex items-center space-x-1.5 px-2.5 py-1 bg-amber-500/15 border border-amber-500/30 rounded-xl text-[11px] text-amber-300 font-sans">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>{socketSummary.leakWarning}</span>
                </div>
              )}
            </div>

            {/* Sockets Table */}
            <div className="flex-1 overflow-y-auto overflow-x-auto scrollbar-thin">
              <table className="w-full text-left text-xs font-mono border-collapse">
                <thead className="bg-[#11111b] text-gray-400 border-b border-white/[0.08] select-none sticky top-0 z-10 shadow-sm">
                  <tr>
                    <th className="py-2.5 px-4 w-20">Protocol</th>
                    <th className="py-2.5 px-4">Local Address & Port</th>
                    <th className="py-2.5 px-4">Remote Host & Port</th>
                    <th className="py-2.5 px-4 w-36">Socket State</th>
                    <th className="py-2.5 px-4 w-20 text-right">PID</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {filteredConns.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-16 text-center text-gray-500 font-sans text-xs">
                        {loading ? 'Reading active TCP/UDP connections...' : 'No matching connections'}
                      </td>
                    </tr>
                  ) : (
                    filteredConns.map((c, i) => {
                      const key = `${c.local}-${c.remote}-${i}`;
                      const isSelected = selectedConnKey === key;

                      return (
                        <tr 
                          key={key}
                          onClick={() => setSelectedConnKey(key)}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            setSelectedConnKey(key);
                            setContextMenu({
                              x: e.clientX,
                              y: e.clientY,
                              target: { type: 'conn', data: c }
                            });
                          }}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-blue-600/25 border-l-2 border-l-blue-500 text-white font-medium'
                              : i % 2 === 1
                              ? 'bg-white/[0.015] hover:bg-white/[0.04]'
                              : 'bg-transparent hover:bg-white/[0.04]'
                          }`}
                        >
                          <td className="py-2.5 px-4 uppercase text-blue-400 font-bold">{c.protocol}</td>
                          <td className="py-2.5 px-4 text-white font-semibold">{c.local}</td>
                          <td className="py-2.5 px-4 text-gray-300">{c.remote}</td>
                          <td className="py-2.5 px-4">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              c.state === 'ESTABLISHED'
                                ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                                : c.state === 'LISTEN'
                                ? 'bg-blue-500/20 text-blue-400 border border-blue-500/30'
                                : c.state === 'CLOSE_WAIT'
                                ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                                : c.state === 'TIME_WAIT'
                                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                : 'bg-gray-500/20 text-gray-400'
                            }`}>
                              {c.state}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-right text-gray-400">{c.pid || '—'}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 5. KERNEL ROUTES TAB */}
        {tab === 'routes' && (
          <div className="flex-1 overflow-y-auto overflow-x-auto scrollbar-thin">
            <table className="w-full text-left text-xs font-mono border-collapse">
              <thead className="bg-[#11111a] text-gray-400 border-b border-white/[0.08] select-none sticky top-0 z-10 shadow-sm">
                <tr>
                  <th className="py-2.5 px-4 w-44">Destination</th>
                  <th className="py-2.5 px-4 w-40">Gateway</th>
                  <th className="py-2.5 px-4 w-32">Interface</th>
                  <th className="py-2.5 px-4 w-28">Metric</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04]">
                {routes.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-16 text-center text-gray-500 font-sans text-xs">
                      {loading ? 'Reading Linux routing table via ip route show...' : 'No routing table entries discovered'}
                    </td>
                  </tr>
                ) : (
                  routes
                    .filter(r => !search.trim() || r.destination.includes(search) || r.gateway.includes(search) || r.iface.includes(search))
                    .map((r, idx) => (
                      <tr
                        key={`${r.destination}-${r.iface}-${idx}`}
                        className={`hover:bg-white/[0.03] transition-colors ${idx % 2 === 1 ? 'bg-white/[0.015]' : ''}`}
                      >
                        <td className="py-2.5 px-4 font-semibold">
                          <div className="flex items-center space-x-2">
                            <span className={r.isDefault ? 'text-emerald-400 font-bold' : 'text-white'}>
                              {r.destination}
                            </span>
                            {r.isDefault && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                Default GW
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-gray-300">
                          {r.gateway}
                        </td>
                        <td className="py-2.5 px-4">
                          <span className="px-2 py-0.5 rounded bg-blue-500/15 text-blue-300 border border-blue-500/30 text-[11px]">
                            {r.iface}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-gray-400">
                          {r.metric !== undefined ? r.metric : '—'}
                        </td>
                        <td className="py-2.5 px-4 text-right space-x-2">
                          <button
                            onClick={() => {
                              navigator.clipboard.writeText(r.destination.split(' ')[0]);
                              showToast(`Copied ${r.destination.split(' ')[0]}`);
                            }}
                            className="p-1 hover:bg-white/10 rounded-lg text-gray-400 hover:text-white"
                            title="Copy Destination"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => {
                              runTerminalCommand(`ip route get ${r.gateway !== '*' ? r.gateway : '8.8.8.8'}\n`);
                              openApp('terminal', 'Terminal');
                            }}
                            className="px-2 py-1 bg-white/5 hover:bg-white/10 rounded-lg text-gray-300 text-[11px] inline-flex items-center space-x-1"
                            title="Inspect Route Path in Terminal"
                          >
                            <Terminal className="w-3 h-3 text-blue-400" />
                            <span>Inspect</span>
                          </button>
                        </td>
                      </tr>
                    ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* 6. TRACEROUTE TAB */}
        {tab === 'traceroute' && (
          <div className="flex-1 p-6 flex flex-col space-y-4 overflow-y-auto">
            <div className="bg-[#1a1d2e] p-5 rounded-2xl border border-white/[0.08] shadow-sm space-y-4 max-w-2xl">
              <div>
                <h3 className="font-bold text-sm text-white flex items-center space-x-2">
                  <Waypoints className="w-4 h-4 text-indigo-400" />
                  <span>Hop-by-Hop Traceroute / Tracepath</span>
                </h3>
                <p className="text-xs text-gray-400 mt-0.5">
                  Trace router hops, round-trip latency, and MTU boundaries from Linux host to destination.
                </p>
              </div>

              <div className="flex items-center space-x-3">
                <input
                  type="text"
                  value={traceTarget}
                  onChange={e => setTraceTarget(e.target.value)}
                  placeholder="e.g. 8.8.8.8, 1.1.1.1, google.com"
                  className="bg-[#101018] border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-blue-500 flex-1 font-mono shadow-inner"
                />

                <select
                  value={traceMaxHops}
                  onChange={e => setTraceMaxHops(Number(e.target.value))}
                  className="bg-[#101018] border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none font-mono"
                >
                  <option value="15">15 Hops</option>
                  <option value="20">20 Hops</option>
                  <option value="30">30 Hops</option>
                </select>

                <button
                  onClick={runTraceroute}
                  disabled={tracing}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold shadow-md transition-all active:scale-95 disabled:opacity-50 flex items-center space-x-1.5"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{tracing ? 'Tracing...' : 'Trace Path'}</span>
                </button>
              </div>

              {/* Quick Presets */}
              <div className="flex items-center space-x-2 pt-1">
                <span className="text-[11px] text-gray-500 font-sans">Presets:</span>
                {['8.8.8.8', '1.1.1.1', 'github.com'].map(preset => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setTraceTarget(preset)}
                    className="px-2 py-0.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-mono text-gray-300"
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            {/* Traceroute Output Console */}
            <div className="flex-1 bg-[#101018] rounded-2xl p-4 font-mono text-xs text-gray-300 overflow-y-auto border border-white/10 space-y-1.5 max-w-2xl min-h-[220px]">
              {traceResults.length === 0 ? (
                <div className="text-gray-500 py-6 text-center">Click Trace Path to run network hop analysis.</div>
              ) : (
                traceResults.map((line, idx) => (
                  <div key={idx} className={line.includes('ms') ? 'text-indigo-300' : ''}>
                    {line}
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* 7. PING DIAGNOSTICS TAB */}
        {tab === 'ping' && (
          <div className="flex-1 p-6 flex flex-col space-y-4 overflow-y-auto">
            <div className="bg-[#1a1d2e] p-5 rounded-2xl border border-white/[0.08] shadow-sm space-y-4 max-w-2xl">
              <div>
                <h3 className="font-bold text-sm text-white">Ping Remote Host from Linux Server</h3>
                <p className="text-xs text-gray-400 mt-0.5">Test network latency and packet loss from the remote server to any target.</p>
              </div>

              <div className="flex items-center space-x-3">
                <input
                  type="text"
                  value={pingHost}
                  onChange={e => setPingHost(e.target.value)}
                  placeholder="e.g. 8.8.8.8, 1.1.1.1, google.com"
                  className="bg-[#101018] border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-blue-500 flex-1 font-mono shadow-inner"
                />

                <select
                  value={pingCount}
                  onChange={e => setPingCount(Number(e.target.value))}
                  className="bg-[#101018] border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none font-mono"
                >
                  <option value="4">4 Packets</option>
                  <option value="8">8 Packets</option>
                  <option value="16">16 Packets</option>
                </select>

                <button
                  onClick={runPing}
                  disabled={pinging}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-semibold shadow-md transition-all active:scale-95 disabled:opacity-50 flex items-center space-x-1.5"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{pinging ? 'Pinging...' : 'Start Ping'}</span>
                </button>
              </div>
            </div>

            {/* Ping Output Console */}
            <div className="flex-1 bg-[#101018] rounded-2xl p-4 font-mono text-xs text-gray-300 overflow-y-auto border border-white/10 space-y-1.5 max-w-2xl min-h-[220px]">
              {pingResults.length === 0 ? (
                <div className="text-gray-500 py-6 text-center">Click Start Ping to run diagnostic ICMP echo from server.</div>
              ) : (
                pingResults.map((line, idx) => (
                  <div key={idx} className={line.includes('rtt') || line.includes('packet loss') ? 'text-emerald-400 font-bold pt-1' : ''}>
                    {line}
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* 8. DNS LOOKUP TAB */}
        {tab === 'dns' && (
          <div className="flex-1 p-6 flex flex-col space-y-4 overflow-y-auto">
            <div className="bg-[#1a1d2e] p-5 rounded-2xl border border-white/[0.08] shadow-sm space-y-4 max-w-2xl">
              <div>
                <h3 className="font-bold text-sm text-white">DNS Lookup & Dig</h3>
                <p className="text-xs text-gray-400 mt-0.5">Query domain nameservers, A, AAAA, MX, and TXT records directly from the server.</p>
              </div>

              <div className="flex items-center space-x-3">
                <input
                  type="text"
                  value={dnsDomain}
                  onChange={e => setDnsDomain(e.target.value)}
                  placeholder="e.g. google.com, github.com"
                  className="bg-[#101018] border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-blue-500 flex-1 font-mono shadow-inner"
                />

                <button
                  onClick={runDnsLookup}
                  disabled={dnsLoading}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-semibold shadow-md transition-all active:scale-95 disabled:opacity-50 flex items-center space-x-1.5"
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>{dnsLoading ? 'Resolving...' : 'Lookup DNS'}</span>
                </button>
              </div>
            </div>

            {/* DNS Output Console */}
            <div className="flex-1 bg-[#101018] rounded-2xl p-4 font-mono text-xs text-gray-300 overflow-y-auto border border-white/10 max-w-2xl min-h-[220px] whitespace-pre-wrap select-text">
              {dnsResults || <div className="text-gray-500 py-6 text-center">Enter a domain and click Lookup DNS.</div>}
            </div>
          </div>
        )}

        {/* macOS Bottom Status Bar */}
        <div className="bg-[#11111a] border-t border-white/[0.08] px-4 py-2 flex items-center justify-between text-xs text-gray-400 shrink-0 font-sans">
          <div className="flex items-center space-x-4">
            <span>Listening Ports: <b className="text-white font-mono">{ports.length}</b></span>
            <span>·</span>
            <span>Active Connections: <b className="text-white font-mono">{conns.length}</b></span>
            <span>·</span>
            <span>Routes: <b className="text-white font-mono">{routes.length}</b></span>
            <span>·</span>
            <span>Network Devices: <b className="text-white font-mono">{interfaces.length}</b></span>
          </div>

          <div className="flex items-center space-x-3 text-[11px]">
            {tab === 'ports' && selectedPort ? (
              <div className="flex items-center space-x-2 text-rose-300 font-mono">
                <span>Selected: :{selectedPort.port} ({selectedPort.process})</span>
                <button
                  onClick={() => {
                    setKillModalTarget({
                      port: selectedPort.port,
                      protocol: selectedPort.protocol,
                      process: selectedPort.process,
                      pid: selectedPort.pid,
                    });
                  }}
                  className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[10px] font-bold hover:bg-rose-500/30"
                >
                  Kill (Del)
                </button>
              </div>
            ) : (
              <span className="text-gray-500">
                Right-click rows for actions & port kill options · Ctrl+R to refresh · Ctrl+K to kill
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Kill Port Modal */}
      {killModalTarget && (
        <KillPortModal
          initialPort={killModalTarget.port}
          initialProtocol={killModalTarget.protocol}
          initialProcess={killModalTarget.process}
          initialPid={killModalTarget.pid}
          connId={activeConnId}
          onClose={() => setKillModalTarget(null)}
          onSuccess={(msg) => {
            showToast(msg);
            loadNetworkData();
          }}
        />
      )}

      {/* Right-Click Context Menu */}
      {contextMenu && (
        <NetworkContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          target={contextMenu.target}
          onClose={() => setContextMenu(null)}
          onKillPort={(port, protocol, pid, signal) => {
            handleExecuteKillPort(port, protocol, pid, signal);
          }}
          onOpenKillModal={(port, protocol, process, pid) => {
            setKillModalTarget({ port, protocol, process, pid });
          }}
          onInspectTerminal={(cmd) => {
            runTerminalCommand(cmd);
            openApp('terminal', 'Terminal');
          }}
          onOpenProcessManager={(pid) => {
            openApp('processes', 'Processes');
          }}
          onSwitchToSpeedTest={() => {
            setTab('speedtest');
          }}
          onPingHost={(host) => {
            setTab('ping');
            setPingHost(host);
            setTimeout(() => runPing(), 200);
          }}
        />
      )}
    </div>
  );
}