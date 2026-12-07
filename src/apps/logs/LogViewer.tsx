import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { 
  ScrollText, Play, Pause, Trash2, Download, Search, Filter, ArrowDown, 
  RefreshCw, FileText, Server, AlertCircle, AlertTriangle, Shield, Check, 
  Copy, Terminal, Info, CheckCircle2, X, ChevronRight, FolderOpen, Zap, 
  Sliders, ArrowUpRight, Flame, Database, Globe, Layers, Eye, Code,
  Clock, Hash, FileSpreadsheet, FileJson, Bug, Activity
} from 'lucide-react';
import { logsJournal, logsFile, logsDmesg, sshExec } from '../../lib/tauri-bridge';
import { useConnectionStore } from '../../lib/store';
import { useUserPrivilege } from '../../lib/permissions';
import PermissionAlertBanner from '../../components/PermissionAlertBanner';
import { redactSensitiveLogText } from '../../lib/security-utils';
import {
  LogEntry,
  LogSeverity,
  parseLogLine,
  filterLogEntries,
  computeLogTelemetry,
  validateLogFilePath,
  exportLogsToJson,
  exportLogsToCsv,
  exportLogsToPlaintext,
  buildTailLogCommand
} from './logs-utils';

interface LogSourceItem {
  id: string;
  name: string;
  category: 'system' | 'services' | 'security' | 'web' | 'database';
  icon: React.ElementType;
  path?: string;
  unit?: string;
  desc: string;
}

const PRESET_SOURCES: LogSourceItem[] = [
  // System
  { id: 'journalctl', name: 'Unified Systemd', category: 'system', icon: Layers, desc: 'Real-time Linux systemd journal logs' },
  { id: 'dmesg', name: 'Kernel Ring Buffer', category: 'system', icon: Terminal, desc: 'Hardware & kernel level diagnostic events' },
  { id: 'boot', name: 'Current Boot (journalctl -b)', category: 'system', icon: Zap, desc: 'Boot sequence initialization logs' },
  { id: 'syslog', name: 'System Log (/var/log/syslog)', category: 'system', icon: FileText, path: '/var/log/syslog', desc: 'General system messages and daemon activities' },
  
  // Security
  { id: 'auth', name: 'SSH & Auth (/var/log/auth.log)', category: 'security', icon: Shield, path: '/var/log/auth.log', desc: 'User logins, sudo commands & SSH sessions' },
  { id: 'fail2ban', name: 'Fail2ban Jail Log', category: 'security', icon: Shield, path: '/var/log/fail2ban.log', desc: 'IP bans and brute-force mitigation' },
  { id: 'ufw', name: 'UFW Firewall Log', category: 'security', icon: Shield, path: '/var/log/ufw.log', desc: 'Blocked packet drops and firewall events' },
  
  // Web & Reverse Proxies
  { id: 'nginx_access', name: 'Nginx Access Log', category: 'web', icon: Globe, path: '/var/log/nginx/access.log', desc: 'HTTP request headers, client IPs & status' },
  { id: 'nginx_error', name: 'Nginx Error Log', category: 'web', icon: AlertTriangle, path: '/var/log/nginx/error.log', desc: 'Web server connection warnings & failures' },
  { id: 'apache_access', name: 'Apache Access Log', category: 'web', icon: Globe, path: '/var/log/apache2/access.log', desc: 'Apache HTTP request logs' },
  { id: 'apache_error', name: 'Apache Error Log', category: 'web', icon: AlertTriangle, path: '/var/log/apache2/error.log', desc: 'Apache runtime error messages' },

  // Daemons & Databases
  { id: 'docker', name: 'Docker Daemon Service', category: 'services', icon: Layers, unit: 'docker', desc: 'Container engine startup and execution logs' },
  { id: 'cron', name: 'Cron Scheduled Jobs', category: 'services', icon: ScrollText, unit: 'cron', desc: 'Automated crontab execution history' },
  { id: 'redis', name: 'Redis Key-Value Store', category: 'database', icon: Database, path: '/var/log/redis/redis-server.log', desc: 'Redis server snapshots and commands' },
  { id: 'postgresql', name: 'PostgreSQL Server', category: 'database', icon: Database, path: '/var/log/postgresql/postgresql.log', desc: 'Database engine queries and errors' },
  { id: 'mysql', name: 'MySQL / MariaDB', category: 'database', icon: Database, path: '/var/log/mysql/error.log', desc: 'Database crash recovery and warnings' }
];

const MAX_LOG_LINES = 5000;

export default function LogViewer() {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [selectedLog, setSelectedLog] = useState<LogEntry | null>(null);
  const [isStreaming, setIsStreaming] = useState(true);
  const [filterLevel, setFilterLevel] = useState<'all' | LogSeverity>('all');
  const [activeSourceId, setActiveSourceId] = useState<string>('journalctl');
  const [customPath, setCustomPath] = useState('');
  const [showCustomModal, setShowCustomModal] = useState(false);
  const [customPathError, setCustomPathError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [isRegex, setIsRegex] = useState(false);
  const [selectedSubsystem, setSelectedSubsystem] = useState<string>('all');
  const [excludePattern, setExcludePattern] = useState('');
  const [autoScroll, setAutoScroll] = useState(true);
  const [tailLines, setTailLines] = useState<number>(200);
  const [journalSince, setJournalSince] = useState<string>('all');
  const [redactSecrets, setRedactSecrets] = useState<boolean>(true);
  const [loading, setLoading] = useState(false);
  const [copiedNotification, setCopiedNotification] = useState<string | null>(null);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [refreshIntervalSec, setRefreshIntervalSec] = useState<number>(5);

  const scrollRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const isFetchingRef = useRef(false);
  const activeConnId = useConnectionStore(s => s.activeConnectionId) || 'default';
  const { username } = useUserPrivilege();

  // Test regex validity
  const regexError = useMemo(() => {
    if (!search || !isRegex) return null;
    try {
      new RegExp(search);
      return null;
    } catch (e: any) {
      return e.message || 'Invalid Regular Expression';
    }
  }, [search, isRegex]);

  // Fetch Logs from Server
  const fetchLogs = useCallback(async () => {
    if (isFetchingRef.current || (typeof document !== 'undefined' && document.hidden)) return;
    isFetchingRef.current = true;
    const selectedSource = PRESET_SOURCES.find(s => s.id === activeSourceId);
    try {
      let raw = '';

      if (activeSourceId === 'journalctl') {
        const sinceVal = journalSince === '15m' ? '15 minutes ago'
          : journalSince === '1h' ? '1 hour ago'
          : journalSince === '24h' ? '24 hours ago'
          : undefined;
        raw = await logsJournal(activeConnId, undefined, tailLines, undefined, sinceVal);
      } else if (activeSourceId === 'dmesg') {
        raw = await logsDmesg(activeConnId, tailLines);
      } else if (activeSourceId === 'boot') {
        raw = await logsJournal(activeConnId, undefined, tailLines, undefined, undefined, true);
      } else if (selectedSource?.unit) {
        raw = await logsJournal(activeConnId, selectedSource.unit, tailLines);
      } else if (selectedSource?.path) {
        raw = await logsFile(activeConnId, selectedSource.path, tailLines);
      } else if (customPath) {
        const v = validateLogFilePath(customPath);
        if (!v.valid) {
          throw new Error(v.error);
        }
        raw = await logsFile(activeConnId, customPath.trim(), tailLines);
      }

      if (raw && raw.trim().length > 0) {
        const lines = raw.trim().split('\n').filter(Boolean);
        const cap = Math.min(tailLines, MAX_LOG_LINES);
        const parsed = lines.slice(-cap).map((l, i) => parseLogLine(l, i));
        setLogs(parsed);

        // Keep selectedLog synchronized if it exists in the new payload
        setSelectedLog(prevSelected => {
          if (!prevSelected) return null;
          const match = parsed.find(p => p.id === prevSelected.id);
          return match || prevSelected;
        });
      } else if (!raw) {
        setLogs([]);
      }
    } catch (err: any) {
      console.warn('Failed to fetch logs:', err);
      const errStr = String(err?.message || err);
      if (errStr.toLowerCase().includes('permission denied')) {
        setLogs([{
          id: 'perm-err',
          timestamp: new Date().toLocaleTimeString(),
          level: 'warn',
          subsystem: 'security',
          message: `Permission Denied: User '${username}' cannot read '${selectedSource?.path || customPath}'. Elevated root privileges or membership in the 'adm' or 'systemd-journal' group is required.`,
          raw: errStr
        }]);
      }
    } finally {
      isFetchingRef.current = false;
    }
  }, [activeConnId, activeSourceId, customPath, tailLines, journalSince, username]);

  // Initial load
  useEffect(() => {
    setLoading(true);
    fetchLogs().finally(() => setLoading(false));
  }, [fetchLogs]);

  // Live polling when streaming is active
  useEffect(() => {
    if (!isStreaming || refreshIntervalSec <= 0) return;
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchLogs();
    }, refreshIntervalSec * 1000);
    return () => clearInterval(interval);
  }, [isStreaming, refreshIntervalSec, fetchLogs]);

  // Auto-scroll to bottom
  useEffect(() => {
    if (autoScroll && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [logs, autoScroll]);

  // Keyboard Shortcuts: Ctrl+R (refresh), Ctrl+F (search), Ctrl+L (clear), Space (stream toggle), Escape (clear selection)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Skip if typing in an input
      const target = e.target as HTMLElement;
      const isInput = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r') {
        e.preventDefault();
        setLoading(true);
        fetchLogs().finally(() => setLoading(false));
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        setLogs([]);
        setSelectedLog(null);
      } else if (e.key === 'Escape') {
        if (showCustomModal) {
          setShowCustomModal(false);
        } else if (selectedLog) {
          setSelectedLog(null);
        } else if (search) {
          setSearch('');
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [fetchLogs, showCustomModal, selectedLog, search]);

  // Available unique subsystems for filtering
  const availableSubsystems = useMemo(() => {
    const subs = new Set<string>();
    for (const log of logs) {
      if (log.subsystem && log.subsystem !== 'system') {
        subs.add(log.subsystem);
      }
    }
    return Array.from(subs).sort();
  }, [logs]);

  // Filtered Logs
  const filtered = useMemo(() => {
    return filterLogEntries(logs, {
      level: filterLevel,
      search,
      isRegex,
      subsystem: selectedSubsystem,
      exclude: excludePattern
    });
  }, [logs, filterLevel, search, isRegex, selectedSubsystem, excludePattern]);

  // Real-time Telemetry & Anomaly Analytics
  const telemetry = useMemo(() => computeLogTelemetry(logs), [logs]);

  // Export handlers
  const handleExportJson = () => {
    const jsonStr = exportLogsToJson(activeConnId, filtered, redactSecrets);
    downloadFile(jsonStr, `logs-${activeSourceId}-${Date.now()}.json`, 'application/json');
    setShowExportMenu(false);
  };

  const handleExportCsv = () => {
    const csvStr = exportLogsToCsv(filtered, redactSecrets);
    downloadFile(csvStr, `logs-${activeSourceId}-${Date.now()}.csv`, 'text/csv');
    setShowExportMenu(false);
  };

  const handleExportLogFile = () => {
    const logStr = exportLogsToPlaintext(filtered, redactSecrets);
    downloadFile(logStr, `server-console-${activeSourceId}-${Date.now()}.log`, 'text/plain');
    setShowExportMenu(false);
  };

  const downloadFile = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: `${mime};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showCopyToast(`Exported ${filename}`);
  };

  const showCopyToast = (msg: string) => {
    setCopiedNotification(msg);
    setTimeout(() => setCopiedNotification(null), 2200);
  };

  // Copy Selected Log
  const handleCopyLog = (text: string, label: string = 'Copied to clipboard') => {
    navigator.clipboard.writeText(redactSecrets ? redactSensitiveLogText(text) : text);
    showCopyToast(label);
  };

  return (
    <div className={`flex flex-col h-full bg-[#181825] text-[#cdd6f4] select-none overflow-hidden font-sans relative ${loading ? 'cursor-mac-wait' : ''}`}>
      {loading && (
        <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-blue-500 via-indigo-400 to-blue-500 animate-top-progress z-30 pointer-events-none" />
      )}
      
      {/* Toast Notification */}
      {copiedNotification && (
        <div className="fixed top-12 right-6 z-50 animate-in fade-in slide-in-from-top-4 duration-300">
          <div className="px-4 py-2 rounded-2xl shadow-2xl backdrop-blur-xl border border-emerald-500/40 bg-emerald-950/85 text-emerald-200 text-xs font-medium flex items-center space-x-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            <span>{copiedNotification}</span>
          </div>
        </div>
      )}

      {/* 1. macOS Top Header Toolbar */}
      <header className="px-5 py-3 bg-[#14141e]/90 backdrop-blur-xl border-b border-white/[0.08] flex items-center justify-between shrink-0 overflow-x-auto no-scrollbar gap-3">
        
        {/* Left: App Identity */}
        <div className="flex items-center space-x-3.5 shrink-0">
          <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-amber-500 to-orange-600 flex items-center justify-center shadow-lg shadow-orange-500/25 border border-white/20">
            <ScrollText className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="flex items-center space-x-2">
              <span className="text-sm font-semibold tracking-tight text-white">Console Log Studio</span>
              <span className="flex items-center space-x-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[10px] text-emerald-400 font-medium">
                <span className={`w-1.5 h-1.5 rounded-full ${isStreaming ? 'bg-emerald-400 animate-pulse' : 'bg-gray-400'}`} />
                <span>{isStreaming ? 'Live Feed' : 'Paused'}</span>
              </span>
            </div>
            <p className="text-[11px] text-gray-400 leading-none mt-0.5">Enterprise Systemd Journal & Daemon Telemetry</p>
          </div>
        </div>

        {/* Center: Severity Filter Control Pills */}
        <div className="flex items-center bg-[#1e1e2e]/90 p-1 rounded-2xl border border-white/10 shadow-inner shrink-0">
          <button
            onClick={() => setFilterLevel('all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-all ${
              filterLevel === 'all'
                ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30 font-semibold'
                : 'text-gray-400 hover:text-white hover:bg-white/5'
            }`}
          >
            All ({telemetry.total})
          </button>

          <button
            onClick={() => setFilterLevel('error')}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-all flex items-center space-x-1.5 ${
              filterLevel === 'error'
                ? 'bg-rose-600 text-white shadow-md shadow-rose-600/30 font-semibold'
                : 'text-gray-400 hover:text-rose-400 hover:bg-white/5'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-rose-500" />
            <span>Errors</span>
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] ${filterLevel === 'error' ? 'bg-white/20' : 'bg-rose-500/20 text-rose-300'}`}>
              {telemetry.errorCount}
            </span>
          </button>

          <button
            onClick={() => setFilterLevel('warn')}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-all flex items-center space-x-1.5 ${
              filterLevel === 'warn'
                ? 'bg-amber-600 text-white shadow-md shadow-amber-600/30 font-semibold'
                : 'text-gray-400 hover:text-amber-400 hover:bg-white/5'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-amber-500" />
            <span>Warnings</span>
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] ${filterLevel === 'warn' ? 'bg-white/20' : 'bg-amber-500/20 text-amber-300'}`}>
              {telemetry.warnCount}
            </span>
          </button>

          <button
            onClick={() => setFilterLevel('info')}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-all flex items-center space-x-1.5 ${
              filterLevel === 'info'
                ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30 font-semibold'
                : 'text-gray-400 hover:text-sky-400 hover:bg-white/5'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-sky-400" />
            <span>Info ({telemetry.infoCount})</span>
          </button>

          <button
            onClick={() => setFilterLevel('debug')}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-all flex items-center space-x-1.5 ${
              filterLevel === 'debug'
                ? 'bg-purple-600 text-white shadow-md shadow-purple-600/30 font-semibold'
                : 'text-gray-400 hover:text-purple-400 hover:bg-white/5'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-purple-400" />
            <span>Debug ({telemetry.debugCount})</span>
          </button>
        </div>

        {/* Right: Actions (Stream toggle, Tail lines, Export, Refresh) */}
        <div className="flex items-center space-x-2 shrink-0">
          {/* Stream / Pause Button */}
          <button
            onClick={() => setIsStreaming(!isStreaming)}
            className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all border active:scale-95 ${
              isStreaming
                ? 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border-amber-500/40 shadow-sm'
                : 'bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border-emerald-500/40 shadow-sm'
            }`}
            title="Toggle live log streaming (Space)"
          >
            {isStreaming ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
            <span>{isStreaming ? 'Pause' : 'Stream'}</span>
          </button>

          {/* Timeframe selector (for systemd journal) */}
          {activeSourceId === 'journalctl' && (
            <select
              value={journalSince}
              onChange={e => {
                setJournalSince(e.target.value);
                setTimeout(() => fetchLogs(), 50);
              }}
              className="bg-[#1e1e2e] border border-white/10 rounded-xl px-2.5 py-1.5 text-xs text-gray-300 focus:outline-none cursor-pointer"
              title="Filter journalctl by timeframe (--since)"
            >
              <option value="all">All Recent</option>
              <option value="15m">Last 15 min</option>
              <option value="1h">Last 1 hour</option>
              <option value="24h">Last 24 hours</option>
            </select>
          )}

          {/* Lines Tail Selector */}
          <select
            value={tailLines}
            onChange={e => {
              setTailLines(Number(e.target.value));
              setTimeout(() => fetchLogs(), 50);
            }}
            className="bg-[#1e1e2e] border border-white/10 rounded-xl px-2.5 py-1.5 text-xs text-gray-300 focus:outline-none cursor-pointer"
            title="Max log lines to fetch (-n)"
          >
            <option value={100}>100 lines</option>
            <option value={200}>200 lines</option>
            <option value={500}>500 lines</option>
            <option value={1000}>1000 lines</option>
            <option value={2000}>2000 lines</option>
          </select>

          {/* Refresh Interval Selector */}
          <select
            value={refreshIntervalSec}
            onChange={e => setRefreshIntervalSec(Number(e.target.value))}
            className="bg-[#1e1e2e] border border-white/10 rounded-xl px-2.5 py-1.5 text-xs text-gray-300 focus:outline-none cursor-pointer"
            title="Polling Refresh Frequency"
          >
            <option value={2}>Every 2s</option>
            <option value={5}>Every 5s</option>
            <option value={10}>Every 10s</option>
            <option value={30}>Every 30s</option>
          </select>

          {/* Secret Redaction Toggle */}
          <button
            onClick={() => setRedactSecrets(prev => !prev)}
            className={`flex items-center space-x-1 px-2.5 py-1.5 rounded-xl text-xs font-medium border transition-all cursor-pointer ${
              redactSecrets
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                : 'bg-white/5 text-gray-400 border-white/10'
            }`}
            title="Mask bearer tokens, passwords, AWS keys, and private keys in log display and exports"
          >
            <Shield className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{redactSecrets ? 'Redacted' : 'Raw'}</span>
          </button>

          {/* Export Dropdown Menu */}
          <div className="relative">
            <button
              onClick={() => setShowExportMenu(!showExportMenu)}
              className="p-2 bg-white/5 hover:bg-white/10 active:scale-95 text-gray-300 hover:text-white rounded-xl transition-all border border-white/10 flex items-center space-x-1"
              title="Export Log Records"
            >
              <Download className="w-3.5 h-3.5" />
            </button>

            {showExportMenu && (
              <div className="absolute right-0 mt-2 w-48 bg-[#1e1e2e] border border-white/15 rounded-2xl shadow-2xl p-1.5 z-40 animate-in fade-in zoom-in-95 duration-150">
                <button
                  onClick={handleExportJson}
                  className="w-full text-left px-3 py-2 rounded-xl text-xs hover:bg-white/10 flex items-center space-x-2.5 text-gray-200"
                >
                  <FileJson className="w-4 h-4 text-amber-400" />
                  <span>Export as JSON</span>
                </button>
                <button
                  onClick={handleExportCsv}
                  className="w-full text-left px-3 py-2 rounded-xl text-xs hover:bg-white/10 flex items-center space-x-2.5 text-gray-200"
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                  <span>Export as CSV</span>
                </button>
                <button
                  onClick={handleExportLogFile}
                  className="w-full text-left px-3 py-2 rounded-xl text-xs hover:bg-white/10 flex items-center space-x-2.5 text-gray-200"
                >
                  <FileText className="w-4 h-4 text-blue-400" />
                  <span>Export as .log File</span>
                </button>
              </div>
            )}
          </div>

          {/* Clear Buffer */}
          <button
            onClick={() => {
              setLogs([]);
              setSelectedLog(null);
            }}
            className="p-2 bg-white/5 hover:bg-white/10 active:scale-95 text-gray-300 hover:text-rose-400 rounded-xl transition-all border border-white/10"
            title="Clear Current View Buffer (Ctrl+L)"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          {/* Manual Refresh */}
          <button
            onClick={() => {
              setLoading(true);
              fetchLogs().finally(() => setLoading(false));
            }}
            disabled={loading}
            className="p-2 bg-white/5 hover:bg-white/10 active:scale-95 text-gray-300 hover:text-white rounded-xl transition-all border border-white/10"
            title="Refresh Logs Now (Ctrl+R)"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-blue-400' : ''}`} />
          </button>
        </div>
      </header>

      {/* 2. Main Master-Detail Work Area */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        
        {/* Left Sidebar: Log Sources & Channels */}
        <aside className="w-64 bg-[#14141e]/70 border-r border-white/[0.08] flex flex-col shrink-0">
          <div className="p-3 border-b border-white/[0.06] flex items-center justify-between">
            <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider font-mono">
              Channels
            </span>
            <button
              onClick={() => {
                setCustomPathError(null);
                setShowCustomModal(true);
              }}
              className="text-[11px] text-blue-400 hover:text-blue-300 flex items-center space-x-1"
            >
              <FolderOpen className="w-3 h-3" />
              <span>Custom</span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {PRESET_SOURCES.map(source => {
              const Icon = source.icon;
              const isActive = activeSourceId === source.id;
              return (
                <button
                  key={source.id}
                  onClick={() => {
                    setActiveSourceId(source.id);
                    setCustomPath('');
                  }}
                  className={`w-full text-left p-2.5 rounded-xl text-xs transition-all flex items-start space-x-2.5 ${
                    isActive 
                      ? 'bg-blue-600 text-white shadow-md shadow-blue-600/25 font-semibold' 
                      : 'text-gray-400 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${isActive ? 'text-white' : 'text-gray-400'}`} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate">{source.name}</div>
                    <div className={`text-[10px] truncate mt-0.5 ${isActive ? 'text-blue-100' : 'text-gray-500'}`}>
                      {source.desc}
                    </div>
                  </div>
                </button>
              );
            })}

            {customPath && (
              <button
                onClick={() => setActiveSourceId('custom')}
                className={`w-full text-left p-2.5 rounded-xl text-xs transition-all flex items-start space-x-2.5 ${
                  activeSourceId === 'custom' 
                    ? 'bg-blue-600 text-white shadow-md font-semibold' 
                    : 'text-gray-400 hover:text-white hover:bg-white/5'
                }`}
              >
                <FileText className="w-4 h-4 mt-0.5 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-mono">Custom File</div>
                  <div className="text-[10px] truncate text-gray-500">{customPath}</div>
                </div>
              </button>
            )}
          </div>
        </aside>

        {/* Center / Right: Logs Canvas & Table */}
        <main className="flex-1 flex flex-col min-w-0 bg-[#161622]">
          
          {/* Subheader: Search, RegEx, Subsystem Filter, and Live Stats */}
          <div className="px-4 py-2 bg-[#12121c] border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3 shrink-0">
            {/* Search Input with RegEx Toggle */}
            <div className="flex items-center space-x-2 flex-1 max-w-lg">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  ref={searchInputRef}
                  type="text"
                  placeholder={isRegex ? 'Regex filter (e.g. status=(?:500|502)|failed)...' : 'Filter message, subsystem, or PID (Ctrl+F)...'}
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  className={`w-full bg-[#1e1e2e] border rounded-xl pl-8 pr-8 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none font-mono ${
                    regexError ? 'border-rose-500 focus:border-rose-500' : 'border-white/10 focus:border-blue-500'
                  }`}
                />
                {search && (
                  <button
                    onClick={() => setSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* RegEx Toggle */}
              <button
                onClick={() => setIsRegex(!isRegex)}
                className={`px-2.5 py-1.5 rounded-xl text-xs font-mono font-bold border transition-all ${
                  isRegex
                    ? 'bg-indigo-600 text-white border-indigo-500 shadow-sm'
                    : 'bg-white/5 text-gray-400 border-white/10 hover:text-white'
                }`}
                title="Toggle Regular Expression Mode"
              >
                .*
              </button>

              {/* Subsystem quick-filter */}
              {availableSubsystems.length > 0 && (
                <select
                  value={selectedSubsystem}
                  onChange={e => setSelectedSubsystem(e.target.value)}
                  className="bg-[#1e1e2e] border border-white/10 rounded-xl px-2.5 py-1.5 text-xs text-gray-300 focus:outline-none cursor-pointer max-w-[130px] truncate"
                  title="Filter by Subsystem / Daemon"
                >
                  <option value="all">All Daemons</option>
                  {availableSubsystems.map(sub => (
                    <option key={sub} value={sub}>{sub}</option>
                  ))}
                </select>
              )}
            </div>

            {/* Quick Metrics & Auto-Scroll */}
            <div className="flex items-center space-x-3 text-xs font-mono">
              <span className="text-gray-400">
                Displaying <span className="text-white font-bold">{filtered.length}</span> of {logs.length}
              </span>
              <span className="text-gray-600">|</span>
              <button
                onClick={() => setAutoScroll(!autoScroll)}
                className={`flex items-center space-x-1.5 px-2.5 py-1 rounded-lg text-[11px] font-sans border transition-all ${
                  autoScroll 
                    ? 'bg-blue-600/20 text-blue-300 border-blue-500/30' 
                    : 'bg-white/5 text-gray-400 border-white/5 hover:text-white'
                }`}
              >
                <ArrowDown className={`w-3 h-3 ${autoScroll ? 'animate-bounce text-blue-400' : ''}`} />
                <span>Auto-Scroll {autoScroll ? 'ON' : 'OFF'}</span>
              </button>
            </div>
          </div>

          {/* Regex Error Badge */}
          {regexError && (
            <div className="px-4 py-1.5 bg-rose-950/60 border-b border-rose-500/30 text-rose-300 text-xs flex items-center space-x-2">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 text-rose-400" />
              <span>Regex Error: {regexError}</span>
            </div>
          )}

          {/* Telemetry Insight & Breakdown Bar */}
          {logs.length > 0 && (
            <div className="px-4 py-2 bg-[#101018] border-b border-white/[0.06] flex items-center justify-between gap-4 text-xs">
              {/* Visual severity distribution bar */}
              <div className="flex items-center space-x-2 flex-1 max-w-sm">
                <span className="text-[10px] uppercase font-bold text-gray-500 font-mono">Health</span>
                <div className="h-2 flex-1 rounded-full bg-white/10 overflow-hidden flex">
                  {telemetry.errorPercentage > 0 && (
                    <div style={{ width: `${telemetry.errorPercentage}%` }} className="bg-rose-500 h-full" title={`Errors: ${telemetry.errorPercentage}%`} />
                  )}
                  {telemetry.warnPercentage > 0 && (
                    <div style={{ width: `${telemetry.warnPercentage}%` }} className="bg-amber-400 h-full" title={`Warnings: ${telemetry.warnPercentage}%`} />
                  )}
                  <div className="bg-sky-500 h-full flex-1" title="Info / Debug" />
                </div>
                <span className="text-[10px] font-mono text-gray-400">{telemetry.errorPercentage}% err</span>
              </div>

              {/* Top Error Subsystems */}
              {telemetry.topErrorSubsystems.length > 0 && (
                <div className="hidden md:flex items-center space-x-1.5 text-[11px]">
                  <span className="text-gray-500 font-mono text-[10px]">Top Failures:</span>
                  {telemetry.topErrorSubsystems.slice(0, 3).map(item => (
                    <button
                      key={item.subsystem}
                      onClick={() => setSelectedSubsystem(item.subsystem)}
                      className="px-2 py-0.5 rounded-md bg-rose-950/50 hover:bg-rose-900/60 text-rose-300 border border-rose-500/30 text-[10px] font-mono flex items-center space-x-1"
                      title={`Filter logs for ${item.subsystem}`}
                    >
                      <span>{item.subsystem}</span>
                      <span className="font-bold">({item.count})</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Sudden Error Spike Anomaly Badge */}
              {telemetry.isSpike && (
                <div className="px-2.5 py-0.5 rounded-full bg-rose-600/20 border border-rose-500/40 text-rose-300 text-[10px] font-semibold flex items-center space-x-1.5 animate-pulse">
                  <Flame className="w-3 h-3 text-rose-400" />
                  <span>Degraded Health: Error Density Spike</span>
                </div>
              )}
            </div>
          )}

          <div className="px-4 pt-2 shrink-0">
            <PermissionAlertBanner appName="System Log Viewer" />
          </div>

          {/* Master Table of Logs */}
          <div className="flex-1 min-h-0 overflow-y-auto select-text font-mono text-xs" ref={scrollRef}>
            <table className="w-full text-left border-collapse">
              <thead className="bg-[#11111a] text-gray-400 border-b border-white/10 sticky top-0 z-10 text-[10px] uppercase tracking-wider font-mono">
                <tr>
                  <th className="py-2 px-3 w-10 text-center">Type</th>
                  <th className="py-2 px-3 w-36">Timestamp</th>
                  <th className="py-2 px-3 w-40">Subsystem</th>
                  <th className="py-2 px-3">Log Message</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04]">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-20 text-center text-gray-500 font-sans">
                      {loading ? 'Streaming logs from remote Linux host...' : 'No matching log entries found'}
                    </td>
                  </tr>
                ) : (
                  filtered.map((log, idx) => {
                    const isSelected = selectedLog?.id === log.id;
                    return (
                      <tr
                        key={log.id}
                        onClick={() => setSelectedLog(log)}
                        className={`cursor-pointer transition-colors ${
                          isSelected 
                            ? 'bg-blue-600 text-white font-medium' 
                            : idx % 2 === 0 ? 'bg-transparent hover:bg-white/[0.03]' : 'bg-white/[0.015] hover:bg-white/[0.03]'
                        }`}
                      >
                        {/* Level Dot Indicator */}
                        <td className="py-1.5 px-3 text-center">
                          <span className={`inline-block w-2 h-2 rounded-full ${
                            log.level === 'error'
                              ? 'bg-rose-500 shadow-sm shadow-rose-500/50'
                              : log.level === 'warn'
                              ? 'bg-amber-400 shadow-sm shadow-amber-400/50'
                              : log.level === 'debug'
                              ? 'bg-purple-400'
                              : 'bg-sky-400'
                          }`} />
                        </td>

                        {/* Timestamp */}
                        <td className={`py-1.5 px-3 whitespace-nowrap text-[11px] ${isSelected ? 'text-blue-100' : 'text-gray-500'}`}>
                          {log.timestamp}
                        </td>

                        {/* Subsystem & PID */}
                        <td className={`py-1.5 px-3 truncate max-w-[150px] text-[11px] font-semibold ${
                          isSelected ? 'text-white' : 'text-purple-400'
                        }`}>
                          {log.subsystem}{log.pid ? `[${log.pid}]` : ''}
                        </td>

                        {/* Message */}
                        <td className={`py-1.5 px-3 break-all leading-relaxed ${
                          isSelected 
                            ? 'text-white' 
                            : log.level === 'error' 
                            ? 'text-rose-300 font-medium' 
                            : log.level === 'warn' 
                            ? 'text-amber-200' 
                            : 'text-gray-300'
                        }`}>
                          {redactSecrets ? redactSensitiveLogText(log.message) : log.message}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* 3. Detail Inspector Bottom Drawer (macOS Console Inspector) */}
          {selectedLog && (
            <div className="h-48 bg-[#12121a] border-t border-white/10 p-3.5 flex flex-col shrink-0 animate-in slide-in-from-bottom-2 duration-200">
              <div className="flex items-center justify-between pb-2 border-b border-white/10 mb-2">
                <div className="flex items-center space-x-2">
                  <span className={`px-2 py-0.5 rounded text-[10px] uppercase font-bold tracking-wider ${
                    selectedLog.level === 'error'
                      ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                      : selectedLog.level === 'warn'
                      ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                      : selectedLog.level === 'debug'
                      ? 'bg-purple-500/20 text-purple-400 border border-purple-500/30'
                      : 'bg-blue-500/20 text-blue-400 border border-blue-500/30'
                  }`}>
                    {selectedLog.level}
                  </span>
                  <span className="font-mono text-xs text-white font-bold">{selectedLog.subsystem}</span>
                  {selectedLog.pid && <span className="font-mono text-xs text-gray-400">PID: {selectedLog.pid}</span>}
                  {selectedLog.httpStatus && (
                    <span className={`font-mono text-xs px-1.5 py-0.2 rounded font-bold ${
                      selectedLog.httpStatus >= 500 ? 'bg-rose-500/20 text-rose-300' : 'bg-emerald-500/20 text-emerald-300'
                    }`}>
                      HTTP {selectedLog.httpStatus}
                    </span>
                  )}
                  <span className="font-mono text-[11px] text-gray-500">· {selectedLog.timestamp}</span>
                </div>

                <div className="flex items-center space-x-2">
                  <button
                    onClick={() => setSelectedSubsystem(selectedLog.subsystem)}
                    className="px-2 py-1 bg-white/5 hover:bg-white/10 rounded-lg text-xs text-gray-300 hover:text-white border border-white/10"
                    title="Filter table to only show this subsystem"
                  >
                    Filter Subsystem
                  </button>
                  <button
                    onClick={() => handleCopyLog(selectedLog.raw, 'Raw log line copied')}
                    className="flex items-center space-x-1 px-2.5 py-1 bg-white/5 hover:bg-white/10 rounded-lg text-xs text-gray-300 hover:text-white border border-white/10"
                  >
                    <Copy className="w-3 h-3" />
                    <span>Copy Raw</span>
                  </button>
                  <button
                    onClick={() => setSelectedLog(null)}
                    className="w-6 h-6 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-gray-400 hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Raw Log Detail Payload */}
              <div className="flex-1 bg-[#0a0a0f] p-3 rounded-xl border border-white/5 font-mono text-xs text-gray-300 overflow-y-auto whitespace-pre-wrap select-text leading-relaxed">
                {redactSecrets ? redactSensitiveLogText(selectedLog.raw) : selectedLog.raw}
              </div>
            </div>
          )}

        </main>
      </div>

      {/* ================= MODAL: CUSTOM LOG FILE PATH ================= */}
      {showCustomModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-md z-50 flex items-center justify-center p-6 animate-in fade-in duration-200">
          <div className="bg-[#1c1d2e] border border-white/20 rounded-3xl w-full max-w-md shadow-2xl p-6 flex flex-col space-y-4">
            <div className="flex items-center space-x-3">
              <div className="w-9 h-9 rounded-2xl bg-blue-600/30 border border-blue-400/30 flex items-center justify-center text-blue-400">
                <FolderOpen className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white">Open Custom Log File</h3>
                <p className="text-[11px] text-gray-400">Specify an absolute path on your Linux server</p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Server File Path</label>
              <input
                type="text"
                placeholder="e.g. /var/log/redis/redis-server.log"
                value={customPath}
                onChange={e => {
                  setCustomPath(e.target.value);
                  setCustomPathError(null);
                }}
                className={`w-full bg-[#13131c] border rounded-xl px-3.5 py-2 text-xs text-white placeholder-gray-500 font-mono focus:outline-none ${
                  customPathError ? 'border-rose-500' : 'border-white/10 focus:border-blue-500'
                }`}
              />
              {customPathError && (
                <p className="text-[11px] text-rose-400 mt-1">{customPathError}</p>
              )}
            </div>

            {/* Quick Presets */}
            <div>
              <span className="text-[10px] font-mono uppercase text-gray-400 block mb-1.5">Common Log Presets</span>
              <div className="flex flex-wrap gap-1.5">
                {[
                  '/var/log/mail.log',
                  '/var/log/secure',
                  '/var/log/messages',
                  '/var/log/kern.log',
                  '/var/log/dpkg.log'
                ].map(preset => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setCustomPath(preset);
                      setCustomPathError(null);
                    }}
                    className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white text-[11px] font-mono border border-white/5"
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-2 flex items-center justify-end space-x-2.5">
              <button
                onClick={() => setShowCustomModal(false)}
                className="px-4 py-2 bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white rounded-xl text-xs font-medium"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  const v = validateLogFilePath(customPath);
                  if (!v.valid) {
                    setCustomPathError(v.error || 'Invalid file path');
                    return;
                  }
                  setActiveSourceId('custom');
                  setShowCustomModal(false);
                  fetchLogs();
                }}
                disabled={!customPath.trim()}
                className="px-5 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white rounded-xl text-xs font-semibold shadow-md active:scale-95 transition-all"
              >
                Stream Log
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

export { LogViewer };
