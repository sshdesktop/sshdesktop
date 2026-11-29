import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { 
  History, Search, RefreshCw, ShieldAlert, Terminal, 
  Download, Copy, Check, Filter, UserCheck, Clock, 
  Layers, AlertTriangle, Key, ExternalLink, X, FileText
} from 'lucide-react';
import { 
  UserLogEntry, 
  parseAllUserLogs, 
  calculateUserLogMetrics, 
  exportUserLogsToCsv 
} from '../user-log-utils';
import { sshExec } from '../../../lib/tauri-bridge';
import { PortalModal } from '../../../components/PortalModal';
import { notifySuccess } from '../../../components/alert-utils';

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

  // Filters
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'login' | 'failed_login' | 'sudo' | 'auth' | 'lastlog'>('all');
  const [userFilter, setUserFilter] = useState<string>(initialSelectedUser || 'all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedEntry, setSelectedEntry] = useState<UserLogEntry | null>(null);
  const [copiedRaw, setCopiedRaw] = useState(false);

  // Sync initial user filter if opened from Users tab
  useEffect(() => {
    if (initialSelectedUser) {
      setUserFilter(initialSelectedUser);
    }
  }, [initialSelectedUser]);

  const fetchLogs = useCallback(async () => {
    if (!connId) return;
    setLoading(true);
    setError(null);

    // Optimized multi-section probe script executed in a single SSH roundtrip
    const probeScript = [
      'echo "===LAST==="; last -n 80 2>/dev/null || true;',
      'echo "===LASTB==="; (lastb -n 50 2>/dev/null || sudo -n lastb -n 50 2>/dev/null || true);',
      'echo "===SUDO==="; (journalctl _COMM=sudo -n 60 --no-pager 2>/dev/null || grep -E "sudo:.*COMMAND=" /var/log/auth.log 2>/dev/null | tail -n 60 || grep -E "sudo:.*COMMAND=" /var/log/secure 2>/dev/null | tail -n 60 || true);',
      'echo "===SSHD==="; (journalctl _COMM=sshd -n 60 --no-pager 2>/dev/null || grep -E "sshd\\[.*\\]: (Accepted|Failed|Invalid)" /var/log/auth.log 2>/dev/null | tail -n 60 || grep -E "sshd\\[.*\\]: (Accepted|Failed|Invalid)" /var/log/secure 2>/dev/null | tail -n 60 || true);',
      'echo "===LASTLOG==="; (lastlog 2>/dev/null | head -n 120 || true);'
    ].join(' ');

    try {
      const res = await sshExec(connId, probeScript);
      const parsed = parseAllUserLogs(res.stdout || '');
      setLogs(parsed);
      setLastRefreshed(new Date());
    } catch (err: any) {
      setError(err?.message || 'Failed to fetch user activity logs from remote server.');
    } finally {
      setLoading(false);
    }
  }, [connId]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  // Filtered log entries
  const filteredLogs = useMemo(() => {
    return logs.filter(item => {
      // Category filter
      if (categoryFilter !== 'all' && item.type !== categoryFilter) {
        return false;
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
        return matchesUser || matchesAction || matchesIp || matchesDetails || matchesTerminal;
      }
      return true;
    });
  }, [logs, categoryFilter, userFilter, searchQuery]);

  // Metrics summary
  const metrics = useMemo(() => calculateUserLogMetrics(logs), [logs]);

  // Export handlers
  const handleExportCsv = () => {
    const csvContent = exportUserLogsToCsv(filteredLogs);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `user_logs_${connId}_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    notifySuccess(`Exported ${filteredLogs.length} log rows to CSV`, 'User Logs');
  };

  const handleCopyTable = () => {
    const text = filteredLogs.map(l => `[${l.timestamp}] (${l.type.toUpperCase()}) ${l.username} - ${l.action} [${l.sourceIp}]`).join('\n');
    navigator.clipboard.writeText(text);
    notifySuccess('Copied log entries to clipboard', 'User Logs');
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-[#161622] text-gray-200 overflow-hidden select-none">
      {/* Top Metric Cards */}
      <div className="p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 bg-[#13141f] border-b border-white/[0.08] shrink-0">
        <div className="p-3 bg-[#181a29] border border-white/10 rounded-2xl flex items-center space-x-3 shadow-sm">
          <div className="w-9 h-9 rounded-xl bg-blue-500/20 border border-blue-500/30 flex items-center justify-center text-blue-400 shrink-0">
            <UserCheck className="w-4 h-4" />
          </div>
          <div className="truncate">
            <span className="text-[10px] text-gray-400 font-medium uppercase tracking-wider block">Login Sessions</span>
            <span className="text-base font-bold text-white font-mono">{metrics.totalSessions}</span>
          </div>
        </div>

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
            <span className={`text-base font-bold font-mono ${metrics.failedAttempts > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
              {metrics.failedAttempts}
            </span>
          </div>
        </div>

        <div className="p-3 bg-[#181a29] border border-white/10 rounded-2xl flex items-center space-x-3 shadow-sm">
          <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
            <Terminal className="w-4 h-4" />
          </div>
          <div className="truncate">
            <span className="text-[10px] text-gray-400 font-medium uppercase tracking-wider block">Sudo Executions</span>
            <span className="text-base font-bold text-amber-300 font-mono">{metrics.sudoExecutions}</span>
          </div>
        </div>

        <div className="p-3 bg-[#181a29] border border-white/10 rounded-2xl flex items-center space-x-3 shadow-sm">
          <div className="w-9 h-9 rounded-xl bg-purple-500/20 border border-purple-500/30 flex items-center justify-center text-purple-400 shrink-0">
            <History className="w-4 h-4" />
          </div>
          <div className="truncate">
            <span className="text-[10px] text-gray-400 font-medium uppercase tracking-wider block">Most Active User</span>
            <span className="text-xs font-bold text-purple-300 truncate block mt-0.5" title={metrics.mostActiveUser}>
              {metrics.mostActiveUser}
            </span>
          </div>
        </div>
      </div>

      {/* Filter & Toolbar Area */}
      <div className="px-4 py-2.5 bg-[#141521] border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        {/* Category Pills */}
        <div className="flex items-center space-x-1 overflow-x-auto scrollbar-thin">
          {[
            { id: 'all', label: 'All Activity' },
            { id: 'login', label: 'Logins' },
            { id: 'failed_login', label: 'Failed' },
            { id: 'sudo', label: 'Sudo Audit' },
            { id: 'auth', label: 'SSH Auth' },
            { id: 'lastlog', label: 'Lastlog' },
          ].map(c => {
            const isSelected = categoryFilter === c.id;
            return (
              <button
                key={c.id}
                onClick={() => setCategoryFilter(c.id as any)}
                className={`px-2.5 py-1 rounded-xl text-xs font-medium transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'bg-white/5 hover:bg-white/10 text-gray-400 hover:text-gray-200'
                }`}
              >
                {c.label}
              </button>
            );
          })}
        </div>

        {/* User filter, search, and action tools */}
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

          {/* Search box */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              placeholder="Search user logs..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="bg-[#101018] border border-white/15 rounded-xl pl-8 pr-7 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-500 w-36 focus:w-52 transition-all shadow-inner"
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
            className="p-1.5 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-gray-300 hover:text-white transition-all disabled:opacity-40"
            title="Export to CSV"
          >
            <Download className="w-3.5 h-3.5" />
          </button>

          {/* Copy Table */}
          <button
            onClick={handleCopyTable}
            disabled={filteredLogs.length === 0}
            className="p-1.5 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-gray-300 hover:text-white transition-all disabled:opacity-40"
            title="Copy as text"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>

          {/* Refresh */}
          <button
            onClick={fetchLogs}
            disabled={loading}
            className="p-1.5 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-gray-300 hover:text-white transition-all disabled:opacity-40"
            title="Refresh logs from server"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-blue-400' : ''}`} />
          </button>
        </div>
      </div>

      {/* Error Banner */}
      {error && (
        <div className="mx-4 mt-2 p-3 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs flex items-center justify-between">
          <span>{error}</span>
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
              <th className="py-2.5 px-3">Action / Event</th>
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
                  <span>Loading remote user logs and authentication audit records...</span>
                </td>
              </tr>
            ) : filteredLogs.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-16 text-center text-gray-500 font-sans text-xs">
                  No matching user log records found
                </td>
              </tr>
            ) : (
              filteredLogs.map((entry) => {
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
                          : entry.type === 'failed_login'
                            ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                            : entry.type === 'auth'
                              ? 'bg-purple-500/15 text-purple-300 border-purple-500/30'
                              : entry.type === 'lastlog'
                                ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
                                : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                      }`}>
                        {entry.type === 'sudo' && <Terminal className="w-2.5 h-2.5" />}
                        {entry.type === 'failed_login' && <ShieldAlert className="w-2.5 h-2.5" />}
                        {entry.type === 'auth' && <Key className="w-2.5 h-2.5" />}
                        {entry.type === 'login' && <UserCheck className="w-2.5 h-2.5" />}
                        {entry.type === 'lastlog' && <Clock className="w-2.5 h-2.5" />}
                        <span>
                          {entry.type === 'sudo' ? 'SUDO' : entry.type === 'failed_login' ? 'FAILED' : entry.type === 'auth' ? 'AUTH' : entry.type === 'lastlog' ? 'LASTLOG' : 'LOGIN'}
                        </span>
                      </span>
                    </td>

                    {/* Username */}
                    <td className="py-2 px-3 font-bold text-white whitespace-nowrap">
                      <span className="flex items-center space-x-1.5">
                        <span className={`w-1.5 h-1.5 rounded-full ${
                          entry.status === 'failed' ? 'bg-rose-400' : entry.status === 'warning' ? 'bg-amber-400' : 'bg-emerald-400'
                        }`} />
                        <span>{entry.username}</span>
                      </span>
                    </td>

                    {/* Action / Command */}
                    <td className="py-2 px-3 text-gray-200 max-w-xs truncate" title={entry.action}>
                      <span className="font-mono text-[11px] truncate block group-hover:text-blue-300 transition-colors">
                        {entry.action}
                      </span>
                      {entry.details && (
                        <span className="text-[10px] text-gray-500 font-sans truncate block">
                          {entry.details}
                        </span>
                      )}
                    </td>

                    {/* Terminal / TTY */}
                    <td className="py-2 px-3 text-gray-400 whitespace-nowrap">
                      {entry.terminal || '-'}
                    </td>

                    {/* Source Host / IP */}
                    <td className="py-2 px-3 text-gray-300 whitespace-nowrap">
                      {entry.sourceIp || '-'}
                    </td>

                    {/* Timestamp */}
                    <td className="py-2 px-3 text-gray-400 whitespace-nowrap font-sans text-[11px]">
                      {entry.timestamp}
                    </td>

                    {/* Status / Duration */}
                    <td className="py-2 px-3 text-right whitespace-nowrap">
                      {entry.duration ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-sans font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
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

      {/* Bottom Status Footer */}
      <div className="px-4 py-2 bg-[#12131d] border-t border-white/[0.08] flex items-center justify-between text-[11px] text-gray-400 shrink-0 font-sans">
        <div className="flex items-center space-x-2">
          <span>Showing <strong className="text-white font-mono">{filteredLogs.length}</strong> of <strong className="text-white font-mono">{logs.length}</strong> user log entries</span>
          {userFilter !== 'all' && (
            <span className="bg-blue-500/20 text-blue-300 border border-blue-500/30 px-2 py-0.2 rounded-full text-[10px] font-mono">
              User: {userFilter}
            </span>
          )}
        </div>
        <div>
          {lastRefreshed ? `Updated at ${lastRefreshed.toLocaleTimeString()}` : ''}
        </div>
      </div>

      {/* Selected Log Entry Detail Modal */}
      {selectedEntry && (
        <PortalModal isOpen={Boolean(selectedEntry)} onClose={() => setSelectedEntry(null)}>
          <div className="bg-[#181a2c] border border-white/15 rounded-3xl w-full max-w-lg p-6 space-y-4 shadow-2xl text-gray-200">
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div className="flex items-center space-x-2.5">
                <div className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold text-sm ${
                  selectedEntry.status === 'failed' ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30' : 'bg-blue-500/20 text-blue-400 border border-blue-500/30'
                }`}>
                  <FileText className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-white">User Activity Log Detail</h3>
                  <span className="text-[11px] text-gray-400 font-mono">ID: {selectedEntry.id}</span>
                </div>
              </div>
              <button onClick={() => setSelectedEntry(null)} className="p-1 hover:bg-white/10 rounded-lg text-gray-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Structured Key-Value Fields */}
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                <span className="text-[10px] text-gray-400 uppercase font-bold block mb-1">Account</span>
                <span className="font-bold text-white font-mono">{selectedEntry.username}</span>
              </div>
              <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                <span className="text-[10px] text-gray-400 uppercase font-bold block mb-1">Event Type</span>
                <span className="font-bold text-white uppercase font-mono">{selectedEntry.type}</span>
              </div>
              <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                <span className="text-[10px] text-gray-400 uppercase font-bold block mb-1">Source IP</span>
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
                <span className="font-mono text-white text-[11px] block">{selectedEntry.action}</span>
              </div>
            </div>

            {/* Raw System Log Entry */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[11px] text-gray-400 font-bold uppercase">Raw Syslog Record</span>
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(selectedEntry.rawLine);
                    setCopiedRaw(true);
                    setTimeout(() => setCopiedRaw(false), 2000);
                  }}
                  className="text-[10px] text-blue-400 hover:text-blue-300 flex items-center space-x-1"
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
                className="px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white shadow-md transition-all"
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
