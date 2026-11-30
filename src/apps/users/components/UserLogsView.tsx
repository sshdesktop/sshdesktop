import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { 
  History, Search, RefreshCw, ShieldAlert, Terminal, 
  Download, Copy, Check, Filter, UserCheck, Clock, 
  Layers, AlertTriangle, Key, ExternalLink, X, FileText,
  ChevronLeft, ChevronRight, ShieldCheck, Lock, Unlock,
  Globe, Laptop, Zap, ArrowUpDown, Shield, AlertCircle
} from 'lucide-react';
import { 
  UserLogEntry, 
  UserLogMetrics,
  parseAllUserLogs, 
  calculateUserLogMetrics, 
  exportUserLogsToCsv,
  exportUserLogsToJson
} from '../user-log-utils';
import { userAuditLogs } from '../../../lib/tauri-bridge';
import { useUserPrivilege } from '../../../lib/permissions';
import { PortalModal } from '../../../components/PortalModal';
import { notifySuccess, notifyError } from '../../../components/alert-utils';

interface UserLogsViewProps {
  connId: string;
  initialSelectedUser?: string | null;
  onClearInitialUser?: () => void;
  availableUsers: string[];
}

export const UserLogsView: React.FC<UserLogsViewProps> = ({
  connId,
  initialSelectedUser,
  onClearInitialUser,
  availableUsers,
}) => {
  const [logs, setLogs] = useState<UserLogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastRefreshed, setLastRefreshed] = useState<Date | null>(null);
  const [isElevated, setIsElevated] = useState(false);

  // User privilege from hook
  const { isRoot, hasSudo, isSudoAuthenticated, requestSudoElevation } = useUserPrivilege(connId);

  // Filters
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'login' | 'failed_login' | 'sudo' | 'auth' | 'lastlog' | 'lockout'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'success' | 'failed' | 'warning' | 'info'>('all');
  const [timeFilter, setTimeFilter] = useState<'all' | 'today' | '24h' | '7d'>('all');
  const [userFilter, setUserFilter] = useState<string>(initialSelectedUser || 'all');
  const [searchQuery, setSearchQuery] = useState('');
  
  // Pagination
  const [pageSize, setPageSize] = useState<number>(50);
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Detail Modal & Copy State
  const [selectedEntry, setSelectedEntry] = useState<UserLogEntry | null>(null);
  const [copiedRaw, setCopiedRaw] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  // Sync initial user filter if opened from Users tab
  useEffect(() => {
    if (initialSelectedUser) {
      setUserFilter(initialSelectedUser);
      setCurrentPage(1);
    }
  }, [initialSelectedUser]);

  const fetchLogs = useCallback(async (forceElevated: boolean = true) => {
    if (!connId) return;
    setLoading(true);
    setError(null);

    try {
      const res = await userAuditLogs(connId, forceElevated);
      const parsed = parseAllUserLogs(res.raw_output || '', res.is_elevated);
      setLogs(parsed);
      setIsElevated(res.is_elevated);
      setLastRefreshed(new Date());
    } catch (err: any) {
      setError(err?.message || 'Failed to fetch user activity logs from remote server.');
    } finally {
      setLoading(false);
    }
  }, [connId]);

  useEffect(() => {
    fetchLogs(true);
  }, [fetchLogs]);

  const handleUnlockSudo = () => {
    requestSudoElevation(
      'Unlock Complete Linux System & Sudo Audit Trail',
      () => {
        fetchLogs(true);
        notifySuccess('Administrator privileges unlocked. Audit logs refreshed.', 'User Logs');
      },
      'User Logs'
    );
  };

  // Filtered log entries
  const filteredLogs = useMemo(() => {
    const now = Date.now();
    return logs.filter(item => {
      // Category filter
      if (categoryFilter !== 'all' && item.type !== categoryFilter) {
        return false;
      }
      // Status filter
      if (statusFilter !== 'all' && item.status !== statusFilter) {
        return false;
      }
      // Time filter
      if (timeFilter !== 'all') {
        const itemTime = item.timeMs;
        if (timeFilter === 'today') {
          const startOfToday = new Date().setHours(0, 0, 0, 0);
          if (itemTime < startOfToday) return false;
        } else if (timeFilter === '24h') {
          if (now - itemTime > 24 * 3600 * 1000) return false;
        } else if (timeFilter === '7d') {
          if (now - itemTime > 7 * 24 * 3600 * 1000) return false;
        }
      }
      // User filter
      if (userFilter !== 'all' && item.username.toLowerCase() !== userFilter.toLowerCase()) {
        return false;
      }
      // Text search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesUser = item.username.toLowerCase().includes(q);
        const matchesAction = item.action.toLowerCase().includes(q);
        const matchesIp = item.sourceIp.toLowerCase().includes(q);
        const matchesDetails = item.details.toLowerCase().includes(q);
        const matchesTerminal = item.terminal.toLowerCase().includes(q);
        const matchesCmd = (item.command || '').toLowerCase().includes(q);
        return matchesUser || matchesAction || matchesIp || matchesDetails || matchesTerminal || matchesCmd;
      }
      return true;
    });
  }, [logs, categoryFilter, statusFilter, timeFilter, userFilter, searchQuery]);

  // Reset page when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [categoryFilter, statusFilter, timeFilter, userFilter, searchQuery, pageSize]);

  // Pagination calculation
  const totalPages = Math.max(1, Math.ceil(filteredLogs.length / (pageSize === 0 ? filteredLogs.length || 1 : pageSize)));
  const paginatedLogs = useMemo(() => {
    if (pageSize === 0) return filteredLogs;
    const start = (currentPage - 1) * pageSize;
    return filteredLogs.slice(start, start + pageSize);
  }, [filteredLogs, currentPage, pageSize]);

  // Metrics summary
  const metrics = useMemo(() => calculateUserLogMetrics(logs), [logs]);

  // Export handlers
  const handleExportCsv = () => {
    const csvContent = exportUserLogsToCsv(filteredLogs);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `user_audit_logs_${connId}_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    notifySuccess(`Exported ${filteredLogs.length} audit records to CSV`, 'User Logs');
  };

  const handleExportJson = () => {
    const jsonContent = exportUserLogsToJson(filteredLogs, { connId, isElevated, totalLogs: logs.length });
    const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `user_audit_logs_${connId}_${Date.now()}.json`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    notifySuccess(`Exported ${filteredLogs.length} audit records to JSON`, 'User Logs');
  };

  const handleCopyTable = () => {
    const text = filteredLogs.map(l => `[${l.timestamp}] (${l.type.toUpperCase()}) ${l.username} - ${l.action} [${l.sourceIp}] - ${l.details}`).join('\n');
    navigator.clipboard.writeText(text);
    notifySuccess(`Copied ${filteredLogs.length} records to clipboard`, 'User Logs');
  };

  const copyToClipboard = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(label);
    setTimeout(() => setCopiedField(null), 2000);
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-[#161622] text-gray-200 overflow-hidden select-none">
      {/* Elevation Banner if running in standard user mode without elevation */}
      {!isElevated && (hasSudo || !isRoot) && (
        <div className="px-4 py-2 bg-gradient-to-r from-amber-500/15 via-amber-500/10 to-amber-500/5 border-b border-amber-500/25 flex items-center justify-between shrink-0">
          <div className="flex items-center space-x-2.5 text-xs text-amber-200">
            <Lock className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              <strong>Standard User Mode:</strong> Showing user-level wtmp & lastlog. Elevate with Sudo to inspect failed login intrusions (<code className="bg-amber-950/60 px-1 py-0.5 rounded text-[10px] text-amber-300">lastb</code>), <code className="bg-amber-950/60 px-1 py-0.5 rounded text-[10px] text-amber-300">auth.log</code>, and privileged sudo commands.
            </span>
          </div>
          <button
            onClick={handleUnlockSudo}
            className="px-3 py-1 bg-amber-500 hover:bg-amber-400 active:scale-95 text-gray-950 font-bold rounded-xl text-xs shadow-md transition-all flex items-center space-x-1.5 cursor-pointer shrink-0 ml-3"
          >
            <Zap className="w-3.5 h-3.5 fill-current" />
            <span>Unlock Sudo Audit Logs</span>
          </button>
        </div>
      )}

      {/* Top Threat Intelligence & Metric Cards */}
      <div className="p-3.5 grid grid-cols-2 sm:grid-cols-5 gap-3 bg-[#13141f] border-b border-white/[0.08] shrink-0">
        {/* Metric 1: Sessions */}
        <div className="p-3 bg-[#181a29] border border-white/10 rounded-2xl flex items-center space-x-3 shadow-sm">
          <div className="w-9 h-9 rounded-xl bg-blue-500/20 border border-blue-500/30 flex items-center justify-center text-blue-400 shrink-0">
            <UserCheck className="w-4 h-4" />
          </div>
          <div className="truncate">
            <span className="text-[10px] text-gray-400 font-medium uppercase tracking-wider block">Login Sessions</span>
            <span className="text-base font-bold text-white font-mono">{metrics.totalSessions}</span>
          </div>
        </div>

        {/* Metric 2: Failed Logins */}
        <div className="p-3 bg-[#181a29] border border-white/10 rounded-2xl flex items-center space-x-3 shadow-sm">
          <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
            metrics.failedAttempts > 0 
              ? 'bg-rose-500/20 border-rose-500/30 text-rose-400 animate-pulse' 
              : 'bg-emerald-500/20 border-emerald-500/30 text-emerald-400'
          }`}>
            <ShieldAlert className="w-4 h-4" />
          </div>
          <div className="truncate">
            <span className="text-[10px] text-gray-400 font-medium uppercase tracking-wider block">Failed Logins</span>
            <div className="flex items-center space-x-1.5">
              <span className={`text-base font-bold font-mono ${metrics.failedAttempts > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                {metrics.failedAttempts}
              </span>
              {metrics.failedAttempts > 0 && (
                <span className="text-[9px] px-1.5 py-0.2 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/30 font-bold uppercase">
                  Alert
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Metric 3: Sudo Commands */}
        <div className="p-3 bg-[#181a29] border border-white/10 rounded-2xl flex items-center space-x-3 shadow-sm">
          <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
            <Terminal className="w-4 h-4" />
          </div>
          <div className="truncate">
            <span className="text-[10px] text-gray-400 font-medium uppercase tracking-wider block">Sudo Executions</span>
            <span className="text-base font-bold text-amber-300 font-mono">{metrics.sudoExecutions}</span>
          </div>
        </div>

        {/* Metric 4: Top Attacker / Threats */}
        <div className="p-3 bg-[#181a29] border border-white/10 rounded-2xl flex items-center space-x-3 shadow-sm">
          <div className="w-9 h-9 rounded-xl bg-purple-500/20 border border-purple-500/30 flex items-center justify-center text-purple-400 shrink-0">
            <Globe className="w-4 h-4" />
          </div>
          <div className="truncate">
            <span className="text-[10px] text-gray-400 font-medium uppercase tracking-wider block">Top Attacker IP</span>
            <span className="text-xs font-bold text-purple-300 font-mono truncate block mt-0.5" title={metrics.topAttackingIps[0]?.ip || 'None detected'}>
              {metrics.topAttackingIps.length > 0 ? `${metrics.topAttackingIps[0].ip} (${metrics.topAttackingIps[0].count})` : 'Clean (No attacks)'}
            </span>
          </div>
        </div>

        {/* Metric 5: Active Accounts */}
        <div className="p-3 bg-[#181a29] border border-white/10 rounded-2xl flex items-center space-x-3 shadow-sm">
          <div className="w-9 h-9 rounded-xl bg-cyan-500/20 border border-cyan-500/30 flex items-center justify-center text-cyan-400 shrink-0">
            <History className="w-4 h-4" />
          </div>
          <div className="truncate">
            <span className="text-[10px] text-gray-400 font-medium uppercase tracking-wider block">Most Active User</span>
            <span className="text-xs font-bold text-cyan-300 truncate block mt-0.5" title={metrics.mostActiveUser}>
              {metrics.mostActiveUser}
            </span>
          </div>
        </div>
      </div>

      {/* Primary Filter & Action Bar */}
      <div className="px-4 py-2.5 bg-[#141521] border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        {/* Category Filter Pills */}
        <div className="flex items-center space-x-1 overflow-x-auto scrollbar-thin">
          {[
            { id: 'all', label: 'All Activity', count: logs.length },
            { id: 'login', label: 'Logins', count: logs.filter(l => l.type === 'login').length },
            { id: 'failed_login', label: 'Failed Logins', count: logs.filter(l => l.type === 'failed_login').length, highlight: metrics.failedAttempts > 0 },
            { id: 'sudo', label: 'Sudo Audit', count: logs.filter(l => l.type === 'sudo').length },
            { id: 'auth', label: 'SSH Auth', count: logs.filter(l => l.type === 'auth').length },
            { id: 'lastlog', label: 'Lastlog', count: logs.filter(l => l.type === 'lastlog').length },
            { id: 'lockout', label: 'Lockouts', count: logs.filter(l => l.type === 'lockout').length },
          ].map(c => {
            const isSelected = categoryFilter === c.id;
            return (
              <button
                key={c.id}
                onClick={() => setCategoryFilter(c.id as any)}
                className={`px-2.5 py-1 rounded-xl text-xs font-medium transition-all cursor-pointer flex items-center space-x-1.5 ${
                  isSelected
                    ? 'bg-blue-600 text-white shadow-sm'
                    : c.highlight
                      ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30 hover:bg-rose-500/25'
                      : 'bg-white/5 hover:bg-white/10 text-gray-400 hover:text-gray-200'
                }`}
              >
                <span>{c.label}</span>
                <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                  isSelected ? 'bg-black/30 text-white' : 'bg-black/20 text-gray-400'
                }`}>
                  {c.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Toolbar Controls */}
        <div className="flex items-center space-x-2">
          {/* User selector dropdown */}
          <div className="relative">
            <select
              value={userFilter}
              onChange={e => {
                setUserFilter(e.target.value);
                if (onClearInitialUser) onClearInitialUser();
              }}
              className="bg-[#101018] border border-white/15 rounded-xl px-2.5 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-500 cursor-pointer"
            >
              <option value="all">All Accounts ({availableUsers.length})</option>
              {availableUsers.map(u => (
                <option key={u} value={u}>User: {u}</option>
              ))}
            </select>
          </div>

          {/* Time Filter */}
          <select
            value={timeFilter}
            onChange={e => setTimeFilter(e.target.value as any)}
            className="bg-[#101018] border border-white/15 rounded-xl px-2.5 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-500 cursor-pointer"
            title="Filter by time range"
          >
            <option value="all">All Time</option>
            <option value="today">Today</option>
            <option value="24h">Past 24 Hours</option>
            <option value="7d">Past 7 Days</option>
          </select>

          {/* Severity Filter */}
          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value as any)}
            className="bg-[#101018] border border-white/15 rounded-xl px-2.5 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-500 cursor-pointer"
            title="Filter by severity status"
          >
            <option value="all">All Status</option>
            <option value="success">Success Only</option>
            <option value="failed">Failures / Alerts</option>
            <option value="warning">Sudo / Warnings</option>
            <option value="info">Info Only</option>
          </select>

          {/* Search box */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              placeholder="Search user logs, IPs, commands..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="bg-[#101018] border border-white/15 rounded-xl pl-8 pr-7 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-500 w-44 focus:w-64 transition-all shadow-inner"
            />
            {searchQuery && (
              <button onClick={() => setSearchQuery('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white">
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Export CSV */}
          <button
            onClick={handleExportCsv}
            disabled={filteredLogs.length === 0}
            className="p-1.5 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-gray-300 hover:text-white transition-all disabled:opacity-40 cursor-pointer"
            title="Export filtered records to CSV"
          >
            <Download className="w-3.5 h-3.5" />
          </button>

          {/* Export JSON */}
          <button
            onClick={handleExportJson}
            disabled={filteredLogs.length === 0}
            className="p-1.5 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-gray-300 hover:text-white transition-all disabled:opacity-40 cursor-pointer"
            title="Export filtered records to JSON report"
          >
            <FileText className="w-3.5 h-3.5" />
          </button>

          {/* Copy Table */}
          <button
            onClick={handleCopyTable}
            disabled={filteredLogs.length === 0}
            className="p-1.5 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-gray-300 hover:text-white transition-all disabled:opacity-40 cursor-pointer"
            title="Copy audit entries to clipboard"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>

          {/* Refresh */}
          <button
            onClick={() => fetchLogs(true)}
            disabled={loading}
            className="p-1.5 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-gray-300 hover:text-white transition-all disabled:opacity-40 cursor-pointer"
            title="Refresh logs from remote host"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-blue-400' : ''}`} />
          </button>
        </div>
      </div>

      {/* Error Banner */}
      {error && (
        <div className="mx-4 mt-2 p-3 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
          <button onClick={() => setError(null)} className="text-gray-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Table Content */}
      <div className="flex-1 overflow-auto scrollbar-thin">
        <table className="w-full text-left text-xs font-mono border-collapse">
          <thead className="bg-[#12131d] text-gray-400 border-b border-white/[0.08] select-none sticky top-0 z-10 shadow-sm">
            <tr>
              <th className="py-2.5 px-3">Type</th>
              <th className="py-2.5 px-3">User</th>
              <th className="py-2.5 px-3">Action / Command</th>
              <th className="py-2.5 px-3">TTY / Terminal</th>
              <th className="py-2.5 px-3">Source Host / IP</th>
              <th className="py-2.5 px-3">Timestamp</th>
              <th className="py-2.5 px-3 text-right">Status / Duration</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.04]">
            {loading && logs.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-16 text-center text-gray-400 font-sans text-xs">
                  <RefreshCw className="w-5 h-5 animate-spin mx-auto text-blue-400 mb-2" />
                  <span>Loading Linux authentication records, audit trails, and user history...</span>
                </td>
              </tr>
            ) : filteredLogs.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-16 text-center text-gray-500 font-sans text-xs">
                  No matching user log records found for current filters
                </td>
              </tr>
            ) : (
              paginatedLogs.map((entry) => {
                return (
                  <tr
                    key={entry.id}
                    onClick={() => setSelectedEntry(entry)}
                    className="hover:bg-white/[0.04] transition-colors cursor-pointer select-none group"
                  >
                    {/* Event Type Badge */}
                    <td className="py-2 px-3 whitespace-nowrap">
                      <span className={`inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-sans font-semibold border ${
                        entry.type === 'sudo'
                          ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                          : entry.type === 'failed_login' || entry.type === 'lockout'
                            ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                            : entry.type === 'auth'
                              ? 'bg-purple-500/15 text-purple-300 border-purple-500/30'
                              : entry.type === 'lastlog'
                                ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
                                : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                      }`}>
                        {entry.type === 'sudo' && <Terminal className="w-2.5 h-2.5" />}
                        {(entry.type === 'failed_login' || entry.type === 'lockout') && <ShieldAlert className="w-2.5 h-2.5" />}
                        {entry.type === 'auth' && <Key className="w-2.5 h-2.5" />}
                        {entry.type === 'login' && <UserCheck className="w-2.5 h-2.5" />}
                        {entry.type === 'lastlog' && <Clock className="w-2.5 h-2.5" />}
                        <span>
                          {entry.type === 'sudo' ? 'SUDO' : entry.type === 'failed_login' ? 'FAILED' : entry.type === 'auth' ? 'AUTH' : entry.type === 'lastlog' ? 'LASTLOG' : entry.type === 'lockout' ? 'LOCKOUT' : 'LOGIN'}
                        </span>
                      </span>
                    </td>

                    {/* Username */}
                    <td className="py-2 px-3 font-bold text-white whitespace-nowrap">
                      <span className="flex items-center space-x-1.5">
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          entry.status === 'failed' ? 'bg-rose-400' : entry.status === 'warning' ? 'bg-amber-400' : 'bg-emerald-400'
                        }`} />
                        <span className="font-mono text-gray-100">{entry.username}</span>
                      </span>
                    </td>

                    {/* Action / Command */}
                    <td className="py-2 px-3 text-gray-200 max-w-sm truncate" title={entry.action}>
                      <span className="font-mono text-[11px] truncate block group-hover:text-blue-300 transition-colors">
                        {entry.action}
                      </span>
                      {entry.details && (
                        <span className="text-[10px] text-gray-400 font-sans truncate block mt-0.5">
                          {entry.details}
                        </span>
                      )}
                    </td>

                    {/* Terminal / TTY */}
                    <td className="py-2 px-3 text-gray-400 whitespace-nowrap font-mono text-[11px]">
                      {entry.terminal || '-'}
                    </td>

                    {/* Source Host / IP */}
                    <td className="py-2 px-3 text-gray-300 whitespace-nowrap">
                      <span className="flex items-center space-x-1">
                        {entry.sourceIp.includes('local') || entry.sourceIp.includes('Display') ? (
                          <span className="inline-flex items-center space-x-1 text-gray-400 font-sans text-[11px]">
                            <Laptop className="w-3 h-3 text-gray-400" />
                            <span>{entry.sourceIp}</span>
                          </span>
                        ) : (
                          <span className="font-mono text-[11px] text-blue-300 bg-blue-500/10 px-1.5 py-0.5 rounded border border-blue-500/20">
                            {entry.sourceIp || '-'}
                          </span>
                        )}
                      </span>
                    </td>

                    {/* Timestamp */}
                    <td className="py-2 px-3 text-gray-400 whitespace-nowrap font-sans text-[11px]">
                      {entry.timestamp}
                    </td>

                    {/* Status / Duration */}
                    <td className="py-2 px-3 text-right whitespace-nowrap">
                      {entry.duration ? (
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-sans font-semibold border ${
                          entry.duration.includes('still') 
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' 
                            : 'bg-white/5 text-gray-300 border-white/10'
                        }`}>
                          {entry.duration}
                        </span>
                      ) : (
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-sans font-semibold border ${
                          entry.status === 'failed'
                            ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                            : entry.status === 'warning'
                              ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                              : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                        }`}>
                          {entry.status === 'failed' ? 'Failed' : entry.status === 'warning' ? 'Audited' : 'Success'}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Bottom Status & Pagination Footer */}
      <div className="px-4 py-2.5 bg-[#12131d] border-t border-white/[0.08] flex items-center justify-between text-xs text-gray-400 shrink-0 font-sans">
        <div className="flex items-center space-x-3">
          <span>
            Showing <strong className="text-white font-mono">{paginatedLogs.length}</strong> of <strong className="text-white font-mono">{filteredLogs.length}</strong> matching entries (Total: {logs.length})
          </span>
          {isElevated ? (
            <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-semibold">
              <ShieldCheck className="w-3 h-3 text-emerald-400" />
              <span>Full Elevated Audit</span>
            </span>
          ) : (
            <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/30 font-semibold">
              <Lock className="w-3 h-3 text-amber-400" />
              <span>Standard Mode</span>
            </span>
          )}
          {userFilter !== 'all' && (
            <span className="bg-blue-500/20 text-blue-300 border border-blue-500/30 px-2 py-0.2 rounded-full text-[10px] font-mono">
              Filtered: {userFilter}
            </span>
          )}
        </div>

        {/* Pagination controls & Page Size */}
        <div className="flex items-center space-x-3">
          {/* Rows per page selector */}
          <div className="flex items-center space-x-1.5 text-xs text-gray-400">
            <span>Show:</span>
            <select
              value={pageSize}
              onChange={e => setPageSize(Number(e.target.value))}
              className="bg-[#101018] border border-white/15 rounded-lg px-2 py-0.5 text-xs text-gray-200 focus:outline-none focus:border-blue-500 cursor-pointer"
            >
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
              <option value={200}>200</option>
              <option value={0}>All</option>
            </select>
          </div>

          {pageSize > 0 && totalPages > 1 && (
            <div className="flex items-center space-x-1">
              <button
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                className="p-1 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-30 border border-white/10 text-gray-300 cursor-pointer"
                title="Previous page"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="px-2 text-xs font-mono text-gray-300">
                {currentPage} / {totalPages}
              </span>
              <button
                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
                className="p-1 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-30 border border-white/10 text-gray-300 cursor-pointer"
                title="Next page"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="text-[11px] text-gray-500">
            {lastRefreshed ? `Synced ${lastRefreshed.toLocaleTimeString()}` : ''}
          </div>
        </div>
      </div>

      {/* Selected Log Entry Detail Modal */}
      {selectedEntry && (
        <PortalModal isOpen={Boolean(selectedEntry)} onClose={() => setSelectedEntry(null)}>
          <div className="bg-[#181a2c] border border-white/15 rounded-3xl w-full max-w-xl p-6 space-y-4 shadow-2xl text-gray-200">
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div className="flex items-center space-x-2.5">
                <div className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold text-sm ${
                  selectedEntry.status === 'failed' ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30' : 'bg-blue-500/20 text-blue-400 border border-blue-500/30'
                }`}>
                  <FileText className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-white">Security & Audit Event Details</h3>
                  <span className="text-[11px] text-gray-400 font-mono">Record ID: {selectedEntry.id}</span>
                </div>
              </div>
              <button onClick={() => setSelectedEntry(null)} className="p-1 hover:bg-white/10 rounded-lg text-gray-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Quick Action Badges */}
            <div className="flex items-center space-x-2">
              <button
                onClick={() => {
                  setUserFilter(selectedEntry.username);
                  setSelectedEntry(null);
                }}
                className="px-2.5 py-1 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-xs text-gray-300 hover:text-white flex items-center space-x-1 cursor-pointer"
              >
                <Filter className="w-3 h-3 text-blue-400" />
                <span>Filter by user "{selectedEntry.username}"</span>
              </button>

              {selectedEntry.sourceIp && !selectedEntry.sourceIp.includes('local') && selectedEntry.sourceIp !== '-' && (
                <button
                  onClick={() => {
                    setSearchQuery(selectedEntry.sourceIp);
                    setSelectedEntry(null);
                  }}
                  className="px-2.5 py-1 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-xs text-gray-300 hover:text-white flex items-center space-x-1 cursor-pointer"
                >
                  <Globe className="w-3 h-3 text-purple-400" />
                  <span>Filter by IP "{selectedEntry.sourceIp}"</span>
                </button>
              )}
            </div>

            {/* Structured Key-Value Fields */}
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] text-gray-400 uppercase font-bold">Account</span>
                  <button onClick={() => copyToClipboard(selectedEntry.username, 'user')} className="text-gray-400 hover:text-white">
                    {copiedField === 'user' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  </button>
                </div>
                <span className="font-bold text-white font-mono">{selectedEntry.username}</span>
              </div>

              <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                <span className="text-[10px] text-gray-400 uppercase font-bold block mb-1">Event Category</span>
                <span className="font-bold text-white uppercase font-mono">{selectedEntry.type}</span>
              </div>

              <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] text-gray-400 uppercase font-bold">Source Host / IP</span>
                  {selectedEntry.sourceIp && (
                    <button onClick={() => copyToClipboard(selectedEntry.sourceIp, 'ip')} className="text-gray-400 hover:text-white">
                      {copiedField === 'ip' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    </button>
                  )}
                </div>
                <span className="font-mono text-gray-200">{selectedEntry.sourceIp || 'Local'}</span>
              </div>

              <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                <span className="text-[10px] text-gray-400 uppercase font-bold block mb-1">Terminal / TTY</span>
                <span className="font-mono text-gray-200">{selectedEntry.terminal || '-'}</span>
              </div>

              <div className="col-span-2 p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                <span className="text-[10px] text-gray-400 uppercase font-bold block mb-1">Timestamp</span>
                <span className="font-sans text-gray-200">{selectedEntry.timestamp}</span>
              </div>

              <div className="col-span-2 p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                <span className="text-[10px] text-gray-400 uppercase font-bold block mb-1">Action Summary</span>
                <span className="font-mono text-white text-xs block font-semibold">{selectedEntry.action}</span>
                {selectedEntry.details && (
                  <span className="text-gray-400 text-[11px] block mt-1">{selectedEntry.details}</span>
                )}
              </div>

              {selectedEntry.command && (
                <div className="col-span-2 p-2.5 rounded-xl bg-black/40 border border-amber-500/20">
                  <span className="text-[10px] text-amber-400 uppercase font-bold block mb-1">Executed Sudo Command</span>
                  <div className="font-mono text-xs text-amber-200 break-all select-all">
                    {selectedEntry.command}
                  </div>
                </div>
              )}
            </div>

            {/* Raw System Log Entry */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[11px] text-gray-400 font-bold uppercase">Raw Syslog / Wtmp Record</span>
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(selectedEntry.rawLine);
                    setCopiedRaw(true);
                    setTimeout(() => setCopiedRaw(false), 2000);
                  }}
                  className="text-[10px] text-blue-400 hover:text-blue-300 flex items-center space-x-1 cursor-pointer"
                >
                  {copiedRaw ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedRaw ? 'Copied!' : 'Copy Line'}</span>
                </button>
              </div>
              <div className="p-3 rounded-2xl bg-black/60 border border-white/10 font-mono text-[11px] text-emerald-400 break-all leading-relaxed max-h-36 overflow-y-auto">
                {selectedEntry.rawLine}
              </div>
            </div>

            <div className="flex justify-end pt-2 border-t border-white/10">
              <button
                onClick={() => setSelectedEntry(null)}
                className="px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white shadow-md transition-all cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </PortalModal>
      )}
    </div>
  );
};

export default UserLogsView;
