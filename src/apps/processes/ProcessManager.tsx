import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { 
  Activity, Search, Sliders, RefreshCw, AlertCircle, 
  Play, Square, Copy, ShieldAlert, X, Terminal, CornerDownRight,
  Info, Pause, PlayCircle, RotateCcw, Filter, ChevronUp, ChevronDown,
  Cpu, MemoryStick, OctagonX, CheckCircle2, GitFork, List, Download,
  FileSpreadsheet, ChevronRight, PauseCircle, AlertTriangle, Loader2
} from 'lucide-react';
import { processList, processKill, processRenice, sshExec, systemGetStats } from '../../lib/tauri-bridge';
import { useConnectionStore, useEditorStore } from '../../lib/store';
import { useWindowManager } from '../../lib/hooks/useWindowManager';
import { useCancellableSshRequest } from '../../lib/hooks/useCancellableSshRequest';
import { useWindowedList } from '../../lib/hooks/useWindowedList';
import { PortalContextMenu } from '../../components/PortalContextMenu';
import {
  ProcessRow,
  ProcessDetails,
  ProcessFilterCategory,
  ALLOWED_SIGNALS,
  isValidSignal,
  normalizeSignal,
  isValidPid,
  isCriticalSystemProcess,
  buildInspectCommand,
  buildSignalCommand,
  parseInspectorOutput,
  filterProcessRows,
  buildProcessHierarchy,
  exportProcessesCsv
} from './process-utils';

interface ContextMenuState {
  x: number;
  y: number;
  process: ProcessRow;
}

export default function ProcessManager() {
  const [processes, setProcesses] = useState<ProcessRow[]>([]);
  const [selectedPid, setSelectedPid] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const [filterCategory, setFilterCategory] = useState<ProcessFilterCategory>('all');
  const [viewLayout, setViewLayout] = useState<'flat' | 'tree'>('flat');
  const [expandedPids, setExpandedPids] = useState<Set<number>>(() => new Set([1]));
  const [activeTab, setActiveTab] = useState<'cpu' | 'memory' | 'status'>('cpu');
  const [sortBy, setSortBy] = useState<'cpu' | 'mem' | 'pid' | 'name' | 'user'>('cpu');
  const [sortAsc, setSortAsc] = useState(false);
  const [refreshInterval, setRefreshInterval] = useState<number>(5); // seconds, 0 = paused
  const lastIntervalRef = useRef<number>(5);
  const [isLoading, setIsLoading] = useState(false);
  const [isSignaling, setIsSignaling] = useState(false);
  const [systemStats, setSystemStats] = useState<any>(null);
  const isFetchingRef = useRef(false);
  const isMountedRef = useRef(true);
  
  // Modals & Inspector
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [inspectProcess, setInspectProcess] = useState<ProcessDetails | null>(null);
  const [inspectorTab, setInspectorTab] = useState<'stats' | 'files' | 'sample'>('stats');
  const [loadingInspectorData, setLoadingInspectorData] = useState(false);
  const [reniceValue, setReniceValue] = useState<number>(0);

  const [showQuitModal, setShowQuitModal] = useState<ProcessRow | null>(null);
  const [quitSignal, setQuitSignal] = useState<string>('TERM');
  const [criticalConfirmed, setCriticalConfirmed] = useState<boolean>(false);
  const [actionNotice, setActionNotice] = useState<{ text: string; isError: boolean } | null>(null);

  const activeConnId = useConnectionStore(s => s.activeConnectionId) || 'default';
  const activeServer = useConnectionStore(s => {
    const id = s.activeConnectionId;
    return id ? s.connections.find(c => c.id === id) : null;
  });
  const currentUsername = activeServer?.username || 'root';
  const { openApp } = useWindowManager();
  const { runTerminalCommand } = useEditorStore();
  const { runCancellable } = useCancellableSshRequest(activeConnId);

  // Lifecycle
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadProcesses = useCallback(async () => {
    if (isFetchingRef.current || (typeof document !== 'undefined' && document.hidden)) return;
    isFetchingRef.current = true;
    setIsLoading(true);
    try {
      const batch = await runCancellable(async () => {
        const [list, stats] = await Promise.all([
          processList(activeConnId).catch(() => []),
          systemGetStats(activeConnId).catch(() => null),
        ]);
        return { list, stats };
      });
      if (!batch || !isMountedRef.current) return;
      const { list, stats } = batch;
      if (stats) {
        setSystemStats(stats);
      }
      if (list && Array.isArray(list)) {
        setProcesses(list.map((p: any) => {
          const cmd = p.command || p.name || 'process';
          const parts = cmd.trim().split(/\s+/);
          const fullExe = parts[0] || 'process';
          const exeName = fullExe.split('/').pop() || fullExe;

          return {
            pid: p.pid,
            ppid: p.ppid || 1,
            user: p.user || 'root',
            cpu: Number(p.cpu_percent) || 0,
            mem: Number(p.mem_percent) || 0,
            vsz: p.vsz ? `${(p.vsz / 1024).toFixed(0)}M` : '—',
            rss: p.rss ? `${(p.rss / 1024).toFixed(0)}M` : '—',
            stat: p.status || 'S',
            start: p.start_time || '',
            command: cmd,
            name: exeName
          };
        }));
      } else {
        setProcesses([]);
      }
    } catch (err) {
      console.warn('Process list failed:', err);
    } finally {
      if (isMountedRef.current) {
        setIsLoading(false);
        isFetchingRef.current = false;
      }
    }
  }, [activeConnId, runCancellable]);

  useEffect(() => {
    loadProcesses();
  }, [loadProcesses]);

  useEffect(() => {
    if (refreshInterval <= 0) return;
    const interval = setInterval(loadProcesses, refreshInterval * 1000);
    return () => clearInterval(interval);
  }, [refreshInterval, loadProcesses]);

  // Immediate refresh on visibility change (re-focusing window/tab)
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (!document.hidden && refreshInterval > 0) {
        loadProcesses();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [loadProcesses, refreshInterval]);

  // One-click Pause / Resume Live Polling
  const togglePolling = useCallback(() => {
    if (refreshInterval === 0) {
      const nextInterval = lastIntervalRef.current || 5;
      setRefreshInterval(nextInterval);
      setActionNotice({ text: `Live process monitoring resumed (${nextInterval}s).`, isError: false });
    } else {
      lastIntervalRef.current = refreshInterval;
      setRefreshInterval(0);
      setActionNotice({ text: 'Live process monitoring paused.', isError: false });
    }
  }, [refreshInterval]);

  // Close context menu on outside click
  useEffect(() => {
    const handleCloseMenu = () => setContextMenu(null);
    window.addEventListener('click', handleCloseMenu);
    return () => window.removeEventListener('click', handleCloseMenu);
  }, []);

  // Auto-dismiss action notice
  useEffect(() => {
    if (actionNotice) {
      const timer = setTimeout(() => {
        if (isMountedRef.current) setActionNotice(null);
      }, 3500);
      return () => clearTimeout(timer);
    }
  }, [actionNotice]);

  const selectedProcess = useMemo(() => {
    return processes.find(p => p.pid === selectedPid) || null;
  }, [processes, selectedPid]);

  // Inspector opener with injection-proof safe diagnostic pipeline
  const handleOpenInspector = async (proc: ProcessRow) => {
    setInspectorTab('stats');
    setInspectProcess({
      ...proc,
      threads: 1,
      nice: 0,
      openFiles: [],
      sampleStack: 'Sampling kernel state...'
    });

    setLoadingInspectorData(true);
    try {
      if (!isValidPid(proc.pid)) {
        throw new Error('Invalid PID');
      }
      const inspectCmd = buildInspectCommand(proc.pid);
      const res = await sshExec(activeConnId, inspectCmd);
      if (!isMountedRef.current) return;

      const parsed = parseInspectorOutput(res.stdout || '');
      setReniceValue(parsed.nice);

      setInspectProcess(prev => prev ? {
        ...prev,
        ppid: parsed.ppid,
        threads: parsed.threads,
        nice: parsed.nice,
        openFiles: parsed.openFiles,
        sampleStack: parsed.sampleStack
      } : null);
    } catch {
      if (isMountedRef.current) {
        setInspectProcess(prev => prev ? {
          ...prev,
          openFiles: ['(Unable to retrieve file descriptors)'],
          sampleStack: 'Kernel stack sampling unavailable or permission denied.'
        } : null);
      }
    } finally {
      if (isMountedRef.current) {
        setLoadingInspectorData(false);
      }
    }
  };

  // Safe Signal Delivery with PID Recycling Protection
  const handleSignal = async (pid: number, signal: string, label?: string) => {
    setContextMenu(null);
    setShowQuitModal(null);
    setCriticalConfirmed(false);
    setIsSignaling(true);
    const targetProc = processes.find(p => p.pid === pid);
    const norm = normalizeSignal(signal);

    try {
      if (!isValidSignal(norm) || !isValidPid(pid)) {
        throw new Error(`Invalid signal "${signal}" or PID ${pid}`);
      }

      // First try native processKill with expectedName verification
      try {
        await processKill(activeConnId, pid, norm, targetProc?.name);
      } catch (nativeErr: any) {
        // Fallback to safe POSIX command
        const cmd = buildSignalCommand(pid, norm);
        await sshExec(activeConnId, cmd);
      }

      setActionNotice({ 
        text: `Signal SIG${norm} (${label || norm}) sent to PID ${pid} (${targetProc?.name || 'process'}).`, 
        isError: false 
      });

      await loadProcesses();
      if (inspectProcess?.pid === pid && norm === 'KILL') {
        setInspectProcess(null);
      }
    } catch (err: any) {
      setActionNotice({ text: `Signal failed: ${err?.message || err}`, isError: true });
    } finally {
      if (isMountedRef.current) {
        setIsSignaling(false);
      }
    }
  };

  const handleApplyRenice = async (pid: number, val: number) => {
    try {
      if (!isValidPid(pid)) throw new Error('Invalid PID');
      await processRenice(activeConnId, pid, val);
      setActionNotice({ text: `Priority for PID ${pid} set to ${val}`, isError: false });
      await loadProcesses();
    } catch (err: any) {
      setActionNotice({ text: `Renice failed: ${err?.message || err}`, isError: true });
    }
  };

  const handleOpenTerminalInspect = (proc: ProcessRow) => {
    setContextMenu(null);
    runTerminalCommand(`ps -fp ${proc.pid} && top -p ${proc.pid}\n`);
    openApp('terminal', 'Terminal');
  };

  // Tree Expand / Collapse Toggles
  const toggleNodeExpansion = (pid: number, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedPids(prev => {
      const next = new Set(prev);
      if (next.has(pid)) {
        next.delete(pid);
      } else {
        next.add(pid);
      }
      return next;
    });
  };

  const handleExpandAll = () => {
    const parentPids = new Set<number>();
    processes.forEach(p => {
      if (processes.some(child => child.ppid === p.pid)) {
        parentPids.add(p.pid);
      }
    });
    setExpandedPids(parentPids);
  };

  const handleCollapseAll = () => {
    setExpandedPids(new Set());
  };

  // Export CSV
  const handleExportCsv = () => {
    try {
      const csv = exportProcessesCsv(treeSorted, activeServer?.name || 'server');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.setAttribute('download', `processes-${activeServer?.name || 'server'}-${Date.now()}.csv`);
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setActionNotice({ text: 'Process list exported as CSV.', isError: false });
    } catch (err: any) {
      setActionNotice({ text: `Failed to export CSV: ${err.message}`, isError: true });
    }
  };

  // Filtered processes (Flat)
  const flatSorted = useMemo(() => {
    const list = filterProcessRows(processes, search, filterCategory, currentUsername);
    return list.sort((a, b) => {
      let diff = 0;
      if (sortBy === 'cpu') diff = a.cpu - b.cpu;
      else if (sortBy === 'mem') diff = a.mem - b.mem;
      else if (sortBy === 'pid') diff = a.pid - b.pid;
      else if (sortBy === 'name') diff = a.name.localeCompare(b.name);
      else if (sortBy === 'user') diff = a.user.localeCompare(b.user);
      return sortAsc ? diff : -diff;
    });
  }, [processes, search, filterCategory, currentUsername, sortBy, sortAsc]);

  // Hierarchical Tree View calculation with expansion and search auto-expansion
  const treeSorted = useMemo(() => {
    if (viewLayout === 'flat') {
      return flatSorted;
    }
    return buildProcessHierarchy(processes, expandedPids, search, filterCategory, currentUsername);
  }, [viewLayout, flatSorted, processes, expandedPids, search, filterCategory, currentUsername]);

  const {
    visibleItems: windowedProcesses,
    hasMore: hasMoreProcesses,
    visibleCount: visibleProcessCount,
    totalCount: totalProcessCount,
    loadMore: loadMoreProcesses,
    showAll: showAllProcesses,
  } = useWindowedList(treeSorted, 300, 300, `${activeConnId}:${viewLayout}:${search}:${filterCategory}`);

  // Keyboard navigation & global shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const isInput = target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA');

      if (e.key === 'Escape') {
        setContextMenu(null);
        setShowQuitModal(null);
        setInspectProcess(null);
        return;
      }

      if (isInput) return;

      // Space: Toggle live sampling pause / resume
      if (e.code === 'Space') {
        e.preventDefault();
        togglePolling();
        return;
      }

      // Arrow Down: Next process
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (treeSorted.length === 0) return;
        const currIdx = treeSorted.findIndex(p => p.pid === selectedPid);
        const nextIdx = currIdx < treeSorted.length - 1 ? currIdx + 1 : 0;
        setSelectedPid(treeSorted[nextIdx].pid);
        return;
      }

      // Arrow Up: Previous process
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (treeSorted.length === 0) return;
        const currIdx = treeSorted.findIndex(p => p.pid === selectedPid);
        const prevIdx = currIdx > 0 ? currIdx - 1 : treeSorted.length - 1;
        setSelectedPid(treeSorted[prevIdx].pid);
        return;
      }

      // Enter: Inspect process
      if (e.key === 'Enter' && selectedProcess) {
        e.preventDefault();
        handleOpenInspector(selectedProcess);
        return;
      }

      // Delete / Backspace: Open Quit modal
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedProcess) {
        e.preventDefault();
        setShowQuitModal(selectedProcess);
        setQuitSignal('TERM');
        setCriticalConfirmed(false);
        return;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [treeSorted, selectedPid, selectedProcess, togglePolling]);

  // Aggregate Metrics for Gauges
  const totalCpuUsage = useMemo(() => {
    if (systemStats?.cpu_percent && Array.isArray(systemStats.cpu_percent) && systemStats.cpu_percent.length > 0) {
      return Math.min(100, Math.max(0, parseFloat((Number(systemStats.cpu_percent[0]) || 0).toFixed(1))));
    }
    const cores = systemStats?.cpu_cores || 4;
    const sumCpu = processes.reduce((acc, p) => acc + (p.cpu || 0), 0);
    return Math.min(100, Math.max(0, parseFloat((sumCpu / (cores * 10)).toFixed(1))));
  }, [systemStats, processes]);

  const totalMemUsage = useMemo(() => {
    if (systemStats?.ram_total && systemStats.ram_total > 0) {
      return Math.min(100, Math.max(0, parseFloat(((systemStats.ram_used / systemStats.ram_total) * 100).toFixed(1))));
    }
    return Math.min(100, parseFloat((processes.reduce((acc, p) => acc + p.mem, 0) / 4).toFixed(1)));
  }, [systemStats, processes]);

  const runningCount = useMemo(() => processes.filter(p => p.stat.includes('R')).length, [processes]);
  const sleepingCount = useMemo(() => processes.filter(p => p.stat.includes('S') || p.stat.includes('I')).length, [processes]);
  const zombieCount = useMemo(() => processes.filter(p => p.stat.includes('Z')).length, [processes]);

  const handleSort = (column: 'cpu' | 'mem' | 'pid' | 'name' | 'user') => {
    if (sortBy === column) {
      setSortAsc(!sortAsc);
    } else {
      setSortBy(column);
      setSortAsc(false);
    }
  };

  const isQuitCritical = showQuitModal ? isCriticalSystemProcess(showQuitModal.pid, showQuitModal.name) : false;

  return (
    <div className={`flex flex-col h-full bg-[#181825] text-[#cdd6f4] select-none min-h-0 overflow-hidden font-sans ${isSignaling ? 'cursor-wait' : ''}`}>
      {/* macOS Top Toolbar & Segmented View Bar */}
      <div className="bg-[#14141e]/90 backdrop-blur-2xl border-b border-white/[0.08] px-4 py-2.5 flex items-center justify-between shrink-0 space-x-3 overflow-x-auto scrollbar-thin">
        {/* Left: macOS Stop (Quit Process) & Inspect buttons */}
        <div className="flex items-center space-x-2 shrink-0">
          {/* Quit Process Button */}
          <button
            onClick={() => {
              if (selectedProcess) {
                setShowQuitModal(selectedProcess);
                setQuitSignal('TERM');
                setCriticalConfirmed(false);
              }
            }}
            disabled={!selectedProcess || isSignaling}
            className={`mac-btn mac-btn-danger mac-btn-sheen flex items-center space-x-1.5 ${
              !selectedProcess ? 'opacity-40 cursor-not-allowed' : ''
            }`}
            title="Quit or Signal Process (Delete)"
          >
            {isSignaling ? <Loader2 className="w-4 h-4 animate-spin" /> : <OctagonX className="w-4 h-4" />}
            <span>Quit Process</span>
          </button>

          {/* Inspect Process Button */}
          <button
            onClick={() => selectedProcess && handleOpenInspector(selectedProcess)}
            disabled={!selectedProcess}
            className={`mac-btn mac-btn-secondary mac-btn-sheen flex items-center space-x-1.5 ${
              !selectedProcess ? 'opacity-40 cursor-not-allowed' : ''
            }`}
            title="Inspect Process Details (Enter)"
          >
            <Info className="w-4 h-4 text-blue-400" />
            <span>Inspect</span>
          </button>

          {/* Export CSV Button */}
          <button
            onClick={handleExportCsv}
            disabled={processes.length === 0}
            className="mac-btn mac-btn-secondary mac-btn-sheen flex items-center space-x-1.5"
            title="Export Current Process View as CSV"
          >
            <Download className="w-3.5 h-3.5 text-emerald-400" />
            <span>Export CSV</span>
          </button>

          <div className="h-4 w-px bg-white/10 mx-1" />

          {/* Segmented View Mode Tabs: [ CPU | Memory | State & I/O ] */}
          <div className="mac-segmented-container">
            <button
              onClick={() => { setActiveTab('cpu'); setSortBy('cpu'); setSortAsc(false); }}
              className={`mac-segmented-item ${activeTab === 'cpu' ? 'active' : ''}`}
            >
              CPU
            </button>
            <button
              onClick={() => { setActiveTab('memory'); setSortBy('mem'); setSortAsc(false); }}
              className={`mac-segmented-item ${activeTab === 'memory' ? 'active' : ''}`}
            >
              Memory
            </button>
            <button
              onClick={() => setActiveTab('status')}
              className={`mac-segmented-item ${activeTab === 'status' ? 'active' : ''}`}
            >
              State & I/O
            </button>
          </div>

          {/* Flat List vs Hierarchical Tree View Toggle */}
          <div className="mac-segmented-container">
            <button
              onClick={() => setViewLayout('flat')}
              className={`mac-segmented-item ${viewLayout === 'flat' ? 'active' : ''}`}
              title="Flat Process List"
            >
              Flat
            </button>
            <button
              onClick={() => setViewLayout('tree')}
              className={`mac-segmented-item flex items-center space-x-1 ${viewLayout === 'tree' ? 'active' : ''}`}
              title="Hierarchical Process Tree (Parent/Child)"
            >
              <GitFork className="w-3 h-3" />
              <span>Tree</span>
            </button>
          </div>

          {/* Tree View Controls */}
          {viewLayout === 'tree' && (
            <div className="flex items-center space-x-1 text-[11px]">
              <button
                onClick={handleExpandAll}
                className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white border border-white/10 transition-colors"
                title="Expand All Process Subtrees"
              >
                Expand
              </button>
              <button
                onClick={handleCollapseAll}
                className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white border border-white/10 transition-colors"
                title="Collapse All Process Subtrees"
              >
                Collapse
              </button>
            </div>
          )}
        </div>

        {/* Right Controls: Filter Selector, Search Pill, Auto Refresh */}
        <div className="flex items-center space-x-2 shrink-0">
          {/* Filter Dropdown */}
          <select
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value as ProcessFilterCategory)}
            className="bg-[#101018] border border-white/10 rounded-xl px-2.5 py-1 text-xs text-gray-300 focus:outline-none focus:border-blue-400 font-sans cursor-pointer"
          >
            <option value="all">All Processes ({processes.length})</option>
            <option value="user">My Processes ({processes.filter(p => p.user === currentUsername).length})</option>
            <option value="system">System (root) Processes</option>
            <option value="active">Active Processes (&gt;0.1% CPU)</option>
            <option value="high-cpu">High CPU (&gt;5%)</option>
            <option value="high-mem">High Memory (&gt;5%)</option>
          </select>

          {/* Search Pill */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              placeholder="Search..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="bg-[#101018] border border-white/10 rounded-xl pl-8 pr-7 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-500 w-36 focus:w-48 transition-all shadow-inner"
            />
            {search && (
              <button onClick={() => setSearch('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white p-0.5">
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Quick Play / Pause Toggle Button */}
          <button
            onClick={togglePolling}
            className={`p-1.5 rounded-xl border transition-all flex items-center space-x-1.5 text-xs font-semibold ${
              refreshInterval === 0
                ? 'bg-amber-950/60 text-amber-300 border-amber-500/40 hover:bg-amber-900/60'
                : 'bg-emerald-950/60 text-emerald-300 border-emerald-500/40 hover:bg-emerald-900/60'
            }`}
            title="Toggle Live Sampling (Spacebar)"
          >
            {refreshInterval === 0 ? (
              <>
                <PauseCircle className="w-3.5 h-3.5 text-amber-400" />
                <span className="hidden sm:inline">Paused</span>
              </>
            ) : (
              <>
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                </span>
                <span className="hidden sm:inline">Live</span>
              </>
            )}
          </button>

          {/* Refresh Interval Selector */}
          <select
            value={refreshInterval}
            onChange={(e) => {
              const val = Number(e.target.value);
              setRefreshInterval(val);
              if (val > 0) lastIntervalRef.current = val;
            }}
            className="bg-[#101018] border border-white/10 rounded-xl px-2 py-1 text-xs text-gray-300 focus:outline-none font-mono cursor-pointer"
            title="Update Frequency"
          >
            <option value="1">1s</option>
            <option value="3">3s</option>
            <option value="5">5s</option>
            <option value="10">10s</option>
            <option value="0">Pause</option>
          </select>

          {/* Manual Refresh Button */}
          <button
            onClick={loadProcesses}
            disabled={isLoading}
            className="mac-btn-icon"
            title="Refresh Process List"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-blue-400' : ''}`} />
          </button>
        </div>
      </div>

      {/* Action Notification Toast */}
      {actionNotice && (
        <div className={`mx-4 mt-2 px-3 py-2 rounded-xl text-xs flex items-center justify-between animate-in fade-in slide-in-from-top-1 ${
          actionNotice.isError ? 'bg-red-500/20 text-red-300 border border-red-500/40' : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
        }`}>
          <div className="flex items-center space-x-2">
            {actionNotice.isError ? <AlertCircle className="w-4 h-4 text-rose-400" /> : <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
            <span className="font-medium font-mono">{actionNotice.text}</span>
          </div>
          <button onClick={() => setActionNotice(null)} className="text-gray-400 hover:text-white">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Process Table with macOS Highlighting & Indented Tree View */}
      <div className={`flex-1 min-h-0 bg-[#161622] flex flex-col overflow-hidden relative ${isLoading ? 'cursor-wait' : ''}`}>
        {isLoading && (
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-blue-500 via-indigo-400 to-blue-500 animate-pulse z-20 pointer-events-none" />
        )}
        <div className="flex-1 overflow-y-auto overflow-x-auto scrollbar-thin">
          <table className="w-full text-left text-xs font-mono border-collapse">
            <thead className="bg-[#11111a] text-gray-400 border-b border-white/[0.08] select-none sticky top-0 z-10 shadow-sm">
              <tr>
                <th
                  onClick={() => handleSort('name')}
                  className="py-2 px-3 cursor-pointer hover:text-white transition-colors"
                >
                  <div className="flex items-center space-x-1 font-sans">
                    <span>Process Name</span>
                    {viewLayout === 'tree' && <span className="text-[10px] text-sky-400 font-normal">(Tree)</span>}
                    {sortBy === 'name' && (sortAsc ? <ChevronUp className="w-3 h-3 text-blue-400" /> : <ChevronDown className="w-3 h-3 text-blue-400" />)}
                  </div>
                </th>
                <th
                  onClick={() => handleSort('pid')}
                  className="py-2 px-3 cursor-pointer hover:text-white transition-colors w-20 text-right"
                >
                  <div className="flex items-center justify-end space-x-1">
                    <span>PID</span>
                    {sortBy === 'pid' && (sortAsc ? <ChevronUp className="w-3 h-3 text-blue-400" /> : <ChevronDown className="w-3 h-3 text-blue-400" />)}
                  </div>
                </th>
                <th
                  onClick={() => handleSort('cpu')}
                  className="py-2 px-3 cursor-pointer hover:text-white transition-colors w-24 text-right"
                >
                  <div className="flex items-center justify-end space-x-1">
                    <span>% CPU</span>
                    {sortBy === 'cpu' && (sortAsc ? <ChevronUp className="w-3 h-3 text-blue-400" /> : <ChevronDown className="w-3 h-3 text-blue-400" />)}
                  </div>
                </th>
                <th
                  onClick={() => handleSort('mem')}
                  className="py-2 px-3 cursor-pointer hover:text-white transition-colors w-24 text-right"
                >
                  <div className="flex items-center justify-end space-x-1">
                    <span>% MEM</span>
                    {sortBy === 'mem' && (sortAsc ? <ChevronUp className="w-3 h-3 text-blue-400" /> : <ChevronDown className="w-3 h-3 text-blue-400" />)}
                  </div>
                </th>
                <th className="py-2 px-3 text-right w-24">Real Mem (RSS)</th>
                <th className="py-2 px-3 text-right w-24">Virtual (VSZ)</th>
                <th
                  onClick={() => handleSort('user')}
                  className="py-2 px-3 cursor-pointer hover:text-white transition-colors w-28"
                >
                  <div className="flex items-center space-x-1 font-sans">
                    <span>User</span>
                    {sortBy === 'user' && (sortAsc ? <ChevronUp className="w-3 h-3 text-blue-400" /> : <ChevronDown className="w-3 h-3 text-blue-400" />)}
                  </div>
                </th>
                <th className="py-2 px-3 w-16 text-center">State</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {treeSorted.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-16 text-center text-gray-500 font-sans text-xs">
                    {isLoading ? 'Scanning processes via ps aux...' : 'No matching processes found'}
                  </td>
                </tr>
              ) : (
                windowedProcesses.map((proc, index) => {
                  const isSelected = selectedPid === proc.pid;
                  const isZebra = index % 2 === 1;
                  const isHighCpu = proc.cpu > 15;
                  const depth = proc.depth || 0;
                  const hasChildren = proc.hasChildren || false;
                  const isExpanded = proc.isExpanded || false;

                  return (
                    <tr
                      key={proc.pid}
                      onClick={() => setSelectedPid(proc.pid)}
                      onDoubleClick={() => handleOpenInspector(proc)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setSelectedPid(proc.pid);
                        setContextMenu({ x: e.clientX, y: e.clientY, process: proc });
                      }}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-blue-600 text-white font-medium shadow-inner'
                          : isZebra
                          ? 'bg-white/[0.015] hover:bg-white/[0.04]'
                          : 'bg-transparent hover:bg-white/[0.04]'
                      }`}
                    >
                      <td className="py-1.5 px-3 truncate max-w-sm font-sans">
                        <div 
                          className="flex items-center space-x-1.5"
                          style={{ paddingLeft: `${depth * 18}px` }}
                        >
                          {viewLayout === 'tree' && (
                            hasChildren ? (
                              <button
                                onClick={(e) => toggleNodeExpansion(proc.pid, e)}
                                className="w-4 h-4 rounded hover:bg-white/10 flex items-center justify-center text-gray-400 hover:text-white shrink-0"
                              >
                                <ChevronRight className={`w-3 h-3 transition-transform ${isExpanded ? 'rotate-90 text-sky-400' : ''}`} />
                              </button>
                            ) : (
                              <span className="w-4 inline-block text-center text-gray-600 font-mono shrink-0">·</span>
                            )
                          )}
                          {isHighCpu && (
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-ping shrink-0" />
                          )}
                          <Activity className={`w-3.5 h-3.5 shrink-0 ${isSelected ? 'text-white' : 'text-blue-400'}`} />
                          <span className="truncate font-medium">{proc.name}</span>
                          {viewLayout === 'tree' && proc.children && proc.children.length > 0 && (
                            <span className={`text-[10px] px-1 rounded font-mono ${
                              isSelected ? 'bg-white/20 text-white' : 'bg-white/10 text-gray-400'
                            }`}>
                              {proc.children.length}
                            </span>
                          )}
                          <span className={`text-[10px] truncate max-w-xs ${isSelected ? 'text-blue-100' : 'text-gray-500'}`} title={proc.command}>
                            {proc.command}
                          </span>
                        </div>
                      </td>
                      <td className={`py-1.5 px-3 text-right font-mono ${isSelected ? 'text-white' : 'text-gray-400'}`}>
                        {proc.pid}
                      </td>
                      <td className={`py-1.5 px-3 text-right font-mono ${
                        isSelected 
                          ? 'text-white font-bold' 
                          : proc.cpu > 5 
                          ? 'text-amber-400 font-bold' 
                          : 'text-gray-300'
                      }`}>
                        {proc.cpu.toFixed(1)}%
                      </td>
                      <td className={`py-1.5 px-3 text-right font-mono ${isSelected ? 'text-white' : 'text-gray-300'}`}>
                        {proc.mem.toFixed(1)}%
                      </td>
                      <td className={`py-1.5 px-3 text-right font-mono ${isSelected ? 'text-blue-100' : 'text-gray-400'}`}>
                        {proc.rss}
                      </td>
                      <td className={`py-1.5 px-3 text-right font-mono ${isSelected ? 'text-blue-100' : 'text-gray-500'}`}>
                        {proc.vsz}
                      </td>
                      <td className={`py-1.5 px-3 truncate font-sans ${isSelected ? 'text-white' : 'text-purple-300'}`}>
                        {proc.user}
                      </td>
                      <td className="py-1.5 px-3 text-center">
                        <span className={`text-[10px] px-1.5 py-0.5 rounded font-mono ${
                          isSelected
                            ? 'bg-white/20 text-white'
                            : proc.stat.includes('R')
                            ? 'bg-emerald-500/20 text-emerald-400'
                            : proc.stat.includes('Z')
                            ? 'bg-rose-500/20 text-rose-400'
                            : 'bg-white/5 text-gray-400'
                        }`}>
                          {proc.stat}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
          {hasMoreProcesses && (
            <div className="px-4 py-2 bg-[#14141f] border-t border-white/10 flex items-center justify-between text-xs text-gray-300">
              <span>Showing {visibleProcessCount} of {totalProcessCount} processes</span>
              <div className="flex items-center space-x-2">
                <button
                  onClick={loadMoreProcesses}
                  className="px-3 py-1 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 font-semibold cursor-pointer"
                >
                  Load +300
                </button>
                <button
                  onClick={showAllProcesses}
                  className="px-3 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-gray-200 cursor-pointer"
                >
                  Show All
                </button>
              </div>
            </div>
          )}
        </div>

        {/* macOS Activity Monitor Live Bottom Dashboard with Gauges */}
        <div className="bg-[#11111a] border-t border-white/[0.08] px-5 py-3 flex items-center justify-between text-xs shrink-0 font-sans shadow-lg overflow-x-auto scrollbar-thin gap-4">
          <div className="flex items-center space-x-8">
            {/* CPU Load Gauge Bar */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-gray-400">
                <span className="flex items-center space-x-1.5">
                  <Cpu className="w-3.5 h-3.5 text-blue-400" />
                  <span>CPU Load</span>
                </span>
                <span className="font-mono font-bold text-white ml-2">{totalCpuUsage.toFixed(1)}%</span>
              </div>
              <div className="w-36 h-2 bg-gray-800 rounded-full overflow-hidden border border-white/10">
                <div 
                  className="h-full bg-gradient-to-r from-blue-500 to-indigo-500 rounded-full transition-all duration-300"
                  style={{ width: `${totalCpuUsage}%` }}
                />
              </div>
            </div>

            {/* Memory Pressure Gauge Bar */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-gray-400">
                <span className="flex items-center space-x-1.5">
                  <MemoryStick className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Memory Usage</span>
                </span>
                <span className="font-mono font-bold text-white ml-2">{totalMemUsage.toFixed(1)}%</span>
              </div>
              <div className="w-36 h-2 bg-gray-800 rounded-full overflow-hidden border border-white/10">
                <div 
                  className={`h-full rounded-full transition-all duration-300 ${
                    totalMemUsage > 80 ? 'bg-rose-500' : totalMemUsage > 50 ? 'bg-amber-500' : 'bg-emerald-500'
                  }`}
                  style={{ width: `${totalMemUsage}%` }}
                />
              </div>
            </div>

            {/* Process Count Badges */}
            <div className="flex items-center space-x-3 text-xs text-gray-400">
              <span className="flex items-center space-x-1.5">
                <Activity className="w-3.5 h-3.5 text-blue-400" />
                <span><b>{processes.length}</b> Processes</span>
              </span>
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 text-[10px] font-semibold border border-emerald-500/30">
                {runningCount} Running
              </span>
              <span className="px-2 py-0.5 rounded-full bg-white/5 text-gray-400 text-[10px]">
                {sleepingCount} Sleeping
              </span>
              {zombieCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 text-[10px] font-semibold">
                  {zombieCount} Zombie
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center space-x-3 text-[11px] text-gray-500">
            <span>Double click to Inspect</span>
            <span>·</span>
            <span>Right-click for Signals</span>
          </div>
        </div>
      </div>

      {/* macOS Quit Process Confirmation Sheet */}
      {showQuitModal && (
        <div 
          className="fixed inset-0 bg-black/60 backdrop-blur-md z-50 flex items-center justify-center p-6 animate-in fade-in duration-150"
          onClick={() => setShowQuitModal(null)}
        >
          <div 
            className="bg-[#1e1e2e]/95 border border-white/20 rounded-3xl w-full max-w-lg p-6 shadow-2xl space-y-4"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start space-x-3">
              <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 border ${
                isQuitCritical ? 'bg-rose-500/20 border-rose-500 text-rose-300' : 'bg-amber-500/20 border-amber-500/30 text-amber-400'
              }`}>
                {isQuitCritical ? <AlertTriangle className="w-6 h-6" /> : <OctagonX className="w-6 h-6" />}
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="font-bold text-base text-white">
                  Signal &ldquo;{showQuitModal.name}&rdquo;?
                </h3>
                <p className="text-xs text-gray-400 mt-1 leading-relaxed">
                  Target PID: <span className="font-mono text-white font-bold">{showQuitModal.pid}</span> (User: {showQuitModal.user})
                </p>
              </div>
            </div>

            {/* Critical Process Protection Banner */}
            {isQuitCritical && (
              <div className="p-3 rounded-xl bg-rose-950/80 border border-rose-500/50 text-rose-200 text-xs space-y-2">
                <div className="font-bold flex items-center space-x-1.5">
                  <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>CRITICAL SYSTEM PROCESS WARNING</span>
                </div>
                <p className="text-[11px] leading-relaxed">
                  PID {showQuitModal.pid} ({showQuitModal.name}) is a core system daemon or init process. Terminating this process may render the remote machine unbootable, crash the operating system, or sever your active SSH connection immediately.
                </p>
                <label className="flex items-center space-x-2 pt-1 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={criticalConfirmed}
                    onChange={e => setCriticalConfirmed(e.target.checked)}
                    className="accent-rose-500 rounded cursor-pointer"
                  />
                  <span className="font-semibold text-rose-300 text-[11px]">
                    I understand the risk and wish to proceed anyway
                  </span>
                </label>
              </div>
            )}

            {/* Signal Selector */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-gray-300 block">Select Signal:</label>
              <select
                value={quitSignal}
                onChange={e => setQuitSignal(e.target.value)}
                className="w-full bg-[#11111b] border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500 cursor-pointer font-sans"
              >
                <option value="TERM">SIGTERM (15) - Graceful Quit (Recommended)</option>
                <option value="KILL">SIGKILL (9) - Force Kill (Immediate)</option>
                <option value="HUP">SIGHUP (1) - Reload Configuration</option>
                <option value="STOP">SIGSTOP (19) - Pause / Freeze Execution</option>
                <option value="CONT">SIGCONT (18) - Resume / Unfreeze Execution</option>
                <option value="INT">SIGINT (2) - Interrupt (Ctrl+C)</option>
              </select>
            </div>

            <div className="p-3 bg-[#11111b] rounded-2xl border border-white/10 font-mono text-[11px] text-gray-300 truncate">
              {showQuitModal.command}
            </div>

            <div className="flex items-center justify-end space-x-2 pt-2 border-t border-white/10">
              <button
                onClick={() => setShowQuitModal(null)}
                className="px-4 py-2 rounded-xl text-xs text-gray-300 hover:text-white hover:bg-white/5 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => handleSignal(showQuitModal.pid, quitSignal, `SIG${quitSignal}`)}
                disabled={isSignaling || (isQuitCritical && !criticalConfirmed)}
                className={`px-5 py-2 rounded-xl text-xs font-semibold transition-all shadow-md active:scale-95 flex items-center space-x-1.5 text-white ${
                  quitSignal === 'KILL' 
                    ? 'bg-rose-600 hover:bg-rose-500 disabled:opacity-40' 
                    : 'bg-amber-600 hover:bg-amber-500 disabled:opacity-40'
                }`}
              >
                {isSignaling && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Send SIG{quitSignal}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* macOS Process Inspector Sheet (With Tabs: Stats, Open Files, Sample Stack) */}
      {inspectProcess && (
        <div 
          className="fixed inset-0 bg-black/60 backdrop-blur-md z-50 flex items-center justify-center p-6 animate-in fade-in duration-150"
          onClick={() => setInspectProcess(null)}
        >
          <div 
            className="bg-[#1c1d2e] border border-white/20 rounded-3xl w-full max-w-xl p-6 shadow-2xl space-y-4 font-sans max-h-[90vh] flex flex-col"
            onClick={e => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-white/10 shrink-0">
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 rounded-2xl bg-blue-600/20 border border-blue-500/40 flex items-center justify-center">
                  <Activity className="w-5 h-5 text-blue-400" />
                </div>
                <div>
                  <h3 className="font-bold text-base text-white">{inspectProcess.name}</h3>
                  <div className="text-xs text-gray-400 font-mono">
                    <span>PID: {inspectProcess.pid}</span>
                    <span className="mx-1">·</span>
                    <span>User: {inspectProcess.user}</span>
                    <span className="mx-1">·</span>
                    <span>PPID: {inspectProcess.ppid || '1'}</span>
                  </div>
                </div>
              </div>
              <button
                onClick={() => setInspectProcess(null)}
                className="p-1.5 hover:bg-white/10 rounded-xl text-gray-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Inspector Segmented Tabs */}
            <div className="flex items-center bg-white/[0.06] rounded-xl p-0.5 border border-white/10 shrink-0">
              <button
                onClick={() => setInspectorTab('stats')}
                className={`flex-1 py-1 rounded-lg text-xs font-semibold transition-all ${
                  inspectorTab === 'stats' ? 'bg-blue-600 text-white shadow-sm' : 'text-gray-400 hover:text-white'
                }`}
              >
                Metrics & Priority
              </button>
              <button
                onClick={() => setInspectorTab('files')}
                className={`flex-1 py-1 rounded-lg text-xs font-semibold transition-all ${
                  inspectorTab === 'files' ? 'bg-blue-600 text-white shadow-sm' : 'text-gray-400 hover:text-white'
                }`}
              >
                Open Files & Sockets
              </button>
              <button
                onClick={() => setInspectorTab('sample')}
                className={`flex-1 py-1 rounded-lg text-xs font-semibold transition-all ${
                  inspectorTab === 'sample' ? 'bg-blue-600 text-white shadow-sm' : 'text-gray-400 hover:text-white'
                }`}
              >
                Sample Process Stack
              </button>
            </div>

            {/* TAB 1: METRICS & PRIORITY */}
            {inspectorTab === 'stats' && (
              <div className="space-y-4 overflow-y-auto scrollbar-thin flex-1 pr-1">
                {/* Metrics Grid */}
                <div className="grid grid-cols-3 gap-3">
                  <div className="bg-[#12121e] border border-white/10 rounded-2xl p-3 text-center">
                    <div className="text-[10px] uppercase font-bold text-gray-500">CPU Usage</div>
                    <div className="text-lg font-bold font-mono text-white mt-1">{inspectProcess.cpu.toFixed(1)}%</div>
                  </div>
                  <div className="bg-[#12121e] border border-white/10 rounded-2xl p-3 text-center">
                    <div className="text-[10px] uppercase font-bold text-gray-500">Memory (RSS)</div>
                    <div className="text-lg font-bold font-mono text-emerald-400 mt-1">{inspectProcess.rss}</div>
                  </div>
                  <div className="bg-[#12121e] border border-white/10 rounded-2xl p-3 text-center">
                    <div className="text-[10px] uppercase font-bold text-gray-500">Threads</div>
                    <div className="text-lg font-bold font-mono text-purple-400 mt-1">{inspectProcess.threads || 1}</div>
                  </div>
                </div>

                {/* Priority (Renice) Slider */}
                <div className="bg-[#12121e] border border-white/10 rounded-2xl p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-xs font-medium">
                    <span className="text-gray-300">Process Nice Priority (-20 to +19)</span>
                    <span className="font-mono text-blue-400 font-bold">{reniceValue}</span>
                  </div>
                  <div className="flex items-center space-x-3">
                    <span className="text-[10px] text-gray-500">High (-20)</span>
                    <input
                      type="range"
                      min="-20"
                      max="19"
                      value={reniceValue}
                      onChange={e => setReniceValue(Number(e.target.value))}
                      className="flex-1 accent-blue-500 cursor-pointer"
                    />
                    <span className="text-[10px] text-gray-500">Low (+19)</span>
                    <button
                      onClick={() => handleApplyRenice(inspectProcess.pid, reniceValue)}
                      className="px-2.5 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-semibold"
                    >
                      Apply
                    </button>
                  </div>
                </div>

                {/* Details List */}
                <div className="space-y-2 text-xs">
                  <div className="flex justify-between py-1.5 border-b border-white/[0.06]">
                    <span className="text-gray-400">Parent PID (PPID):</span>
                    <span className="font-mono text-white">{inspectProcess.ppid || '1'}</span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-white/[0.06]">
                    <span className="text-gray-400">Virtual Memory Size (VSZ):</span>
                    <span className="font-mono text-white">{inspectProcess.vsz}</span>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-white/[0.06]">
                    <span className="text-gray-400">Execution Status:</span>
                    <span className="font-mono text-blue-300">{inspectProcess.stat}</span>
                  </div>

                  <div>
                    <span className="text-gray-400 block mb-1">Full Command Line:</span>
                    <div className="bg-[#101018] p-3 rounded-2xl border border-white/10 font-mono text-[11px] text-gray-200 break-all max-h-24 overflow-y-auto">
                      {inspectProcess.command}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: OPEN FILES & SOCKETS */}
            {inspectorTab === 'files' && (
              <div className="flex-1 overflow-y-auto scrollbar-thin bg-[#101018] rounded-2xl p-3 border border-white/10 font-mono text-[11px] text-gray-300 space-y-1">
                {loadingInspectorData ? (
                  <div className="py-8 text-center text-gray-500 font-sans">Loading open files and sockets...</div>
                ) : (
                  inspectProcess.openFiles?.map((file, i) => (
                    <div key={i} className="truncate hover:text-white py-0.5">
                      {file}
                    </div>
                  ))
                )}
              </div>
            )}

            {/* TAB 3: SAMPLE PROCESS STACK */}
            {inspectorTab === 'sample' && (
              <div className="flex-1 overflow-y-auto scrollbar-thin bg-[#101018] rounded-2xl p-3 border border-white/10 font-mono text-[11px] text-gray-300 whitespace-pre-wrap select-text leading-relaxed">
                {loadingInspectorData ? (
                  <div className="py-8 text-center text-gray-500 font-sans">Sampling kernel execution stack...</div>
                ) : (
                  inspectProcess.sampleStack
                )}
              </div>
            )}

            {/* Inspector Footer Actions */}
            <div className="flex items-center justify-between pt-3 border-t border-white/10 shrink-0">
              <button
                onClick={() => handleOpenTerminalInspect(inspectProcess)}
                className="px-3 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs flex items-center space-x-1.5 transition-colors"
              >
                <Terminal className="w-3.5 h-3.5 text-emerald-400" />
                <span>Open in Terminal</span>
              </button>

              <div className="flex items-center space-x-2">
                <button
                  onClick={() => handleSignal(inspectProcess.pid, 'TERM', 'Quit')}
                  className="px-3 py-1.5 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-semibold shadow-sm active:scale-95"
                >
                  Quit Process
                </button>
                <button
                  onClick={() => handleSignal(inspectProcess.pid, 'KILL', 'Force Quit')}
                  className="px-3 py-1.5 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-semibold shadow-sm active:scale-95"
                >
                  Force Kill
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Right-Click macOS Context Menu */}
      {contextMenu && (
        <PortalContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={() => setContextMenu(null)}
          className="w-64 bg-[#1e1e2e]/95 backdrop-blur-2xl border border-white/15 rounded-2xl shadow-2xl py-1.5 text-xs text-gray-200 font-sans"
        >
          <div className="px-3.5 py-1 text-[11px] font-bold text-gray-400 border-b border-white/10 mb-1 flex items-center justify-between">
            <span className="truncate">{contextMenu.process.name}</span>
            <span className="font-mono text-gray-500">PID {contextMenu.process.pid}</span>
          </div>

          <div
            onClick={() => { handleOpenInspector(contextMenu.process); setContextMenu(null); }}
            className="px-3.5 py-1.5 hover:bg-blue-600 hover:text-white flex items-center space-x-2 cursor-pointer font-medium"
          >
            <Info className="w-3.5 h-3.5 text-blue-400" />
            <span>Inspect Process Details...</span>
          </div>

          <div className="my-1 border-t border-white/10" />

          <div
            onClick={() => handleSignal(contextMenu.process.pid, 'TERM', 'Quit')}
            className="px-3.5 py-1.5 hover:bg-amber-600 hover:text-white flex items-center space-x-2 cursor-pointer font-medium text-amber-300"
          >
            <Square className="w-3.5 h-3.5" />
            <span>Quit Process (SIGTERM -15)</span>
          </div>

          <div
            onClick={() => handleSignal(contextMenu.process.pid, 'KILL', 'Force Quit')}
            className="px-3.5 py-1.5 hover:bg-rose-600 hover:text-white flex items-center space-x-2 cursor-pointer font-medium text-rose-400"
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>Force Kill (SIGKILL -9)</span>
          </div>

          <div
            onClick={() => handleSignal(contextMenu.process.pid, 'HUP', 'Reload')}
            className="px-3.5 py-1.5 hover:bg-blue-600 hover:text-white flex items-center space-x-2 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-cyan-400" />
            <span>Reload Configuration (SIGHUP -1)</span>
          </div>

          <div
            onClick={() => handleSignal(contextMenu.process.pid, 'STOP', 'Pause')}
            className="px-3.5 py-1.5 hover:bg-blue-600 hover:text-white flex items-center space-x-2 cursor-pointer"
          >
            <Pause className="w-3.5 h-3.5 text-amber-400" />
            <span>Pause Process (SIGSTOP -19)</span>
          </div>

          <div
            onClick={() => handleSignal(contextMenu.process.pid, 'CONT', 'Resume')}
            className="px-3.5 py-1.5 hover:bg-blue-600 hover:text-white flex items-center space-x-2 cursor-pointer"
          >
            <PlayCircle className="w-3.5 h-3.5 text-emerald-400" />
            <span>Resume Process (SIGCONT -18)</span>
          </div>

          <div className="my-1 border-t border-white/10" />

          <div
            onClick={() => handleOpenTerminalInspect(contextMenu.process)}
            className="px-3.5 py-1.5 hover:bg-blue-600 hover:text-white flex items-center space-x-2 cursor-pointer"
          >
            <Terminal className="w-3.5 h-3.5 text-emerald-400" />
            <span>Open in Terminal (ps / top)</span>
          </div>

          <div
            onClick={() => {
              navigator.clipboard.writeText(String(contextMenu.process.pid));
              setContextMenu(null);
            }}
            className="px-3.5 py-1.5 hover:bg-blue-600 hover:text-white flex items-center space-x-2 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>Copy PID ({contextMenu.process.pid})</span>
          </div>

          <div
            onClick={() => {
              navigator.clipboard.writeText(contextMenu.process.command);
              setContextMenu(null);
            }}
            className="px-3.5 py-1.5 hover:bg-blue-600 hover:text-white flex items-center space-x-2 cursor-pointer"
          >
            <CornerDownRight className="w-3.5 h-3.5" />
            <span>Copy Command Line</span>
          </div>
        </PortalContextMenu>
      )}
    </div>
  );
}
