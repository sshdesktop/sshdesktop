import React, { useState, useEffect, useRef } from 'react';
import { 
  Bell, CheckCheck, Trash2, Download, Search, X, ShieldAlert,
  AlertTriangle, CheckCircle2, Info, Filter, ArrowRight
} from 'lucide-react';
import { useNotificationStore, useSettingsStore, useConnectionStore } from '../lib/store';
import { 
  filterNotifications, 
  calculateNotificationStats, 
  formatNotificationTimestamp,
  exportNotificationsAuditLog,
  AlertSeverity
} from '../components/alert-utils';

export default function NotificationCenterDrawer() {
  const { 
    notifications, 
    isCenterOpen, 
    toggleNotificationCenter, 
    markRead, 
    markAllRead, 
    removeNotification, 
    clearAll 
  } = useNotificationStore();
  const theme = useSettingsStore(s => s.theme);
  const activeConn = useConnectionStore(s => s.connections.find(c => c.id === s.activeConnectionId));
  const isLight = theme === 'light';

  const [severityFilter, setSeverityFilter] = useState<'all' | AlertSeverity>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const drawerRef = useRef<HTMLDivElement | null>(null);

  // Close on Escape key or outside click
  useEffect(() => {
    if (!isCenterOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') toggleNotificationCenter(false);
    };
    const handleDown = (e: MouseEvent) => {
      if (drawerRef.current && !drawerRef.current.contains(e.target as Node)) {
        toggleNotificationCenter(false);
      }
    };
    window.addEventListener('keydown', handleKey);
    document.addEventListener('mousedown', handleDown);
    return () => {
      window.removeEventListener('keydown', handleKey);
      document.removeEventListener('mousedown', handleDown);
    };
  }, [isCenterOpen, toggleNotificationCenter]);

  if (!isCenterOpen) return null;

  const filtered = filterNotifications(notifications, severityFilter, searchQuery);
  const stats = calculateNotificationStats(notifications);

  const handleExportAudit = () => {
    const jsonStr = exportNotificationsAuditLog(notifications, activeConn?.name || activeConn?.host || 'ssh-desktop');
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sshdesktop-alert-audit-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const getSeverityIcon = (type: AlertSeverity) => {
    switch (type) {
      case 'error': return <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />;
      case 'warning': return <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />;
      case 'success': return <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />;
      default: return <Info className="w-4 h-4 text-blue-400 shrink-0" />;
    }
  };

  return (
    <div 
      className="fixed inset-0 z-[9999998] bg-black/50 backdrop-blur-sm flex justify-end animate-in fade-in duration-150 select-none"
    >
      <div
        ref={drawerRef}
        className={`w-full max-w-md h-full shadow-2xl flex flex-col border-l backdrop-blur-3xl animate-in slide-in-from-right duration-200 ${
          isLight ? 'bg-white/95 border-black/15 text-slate-800' : 'bg-[#181825]/98 border-white/10 text-gray-200'
        }`}
      >
        {/* Header */}
        <div className={`p-4 border-b flex items-center justify-between shrink-0 ${isLight ? 'border-slate-200 bg-slate-50/80' : 'border-white/10 bg-black/20'}`}>
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-xl bg-blue-500/15 border border-blue-400/30 flex items-center justify-center text-blue-400">
              <Bell className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h3 className="font-bold text-sm tracking-tight">Notification Center</h3>
                {stats.unread > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-600 text-white">
                    {stats.unread} new
                  </span>
                )}
              </div>
              <span className="text-[11px] opacity-70">System alerts, audit logs & telemetry</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => toggleNotificationCenter(false)}
            className="p-1.5 rounded-lg hover:bg-white/10 text-gray-400 hover:text-white transition-colors cursor-pointer"
            title="Close Drawer (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Toolbar Controls */}
        <div className={`p-3 border-b space-y-2.5 shrink-0 ${isLight ? 'border-slate-200' : 'border-white/10'}`}>
          {/* Search Input */}
          <div className={`flex items-center px-2.5 py-1.5 rounded-xl border ${isLight ? 'bg-slate-100 border-black/10' : 'bg-black/30 border-white/10'}`}>
            <Search className="w-3.5 h-3.5 opacity-50 mr-2 shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Filter alerts by keyword..."
              className="w-full bg-transparent border-none outline-none text-xs placeholder:text-gray-500"
            />
            {searchQuery && (
              <button onClick={() => setSearchQuery('')} className="text-gray-400 hover:text-white">
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Severity Filters */}
          <div className="flex items-center space-x-1 text-[11px] overflow-x-auto pb-0.5">
            {(['all', 'error', 'warning', 'info', 'success'] as const).map(sev => (
              <button
                key={sev}
                onClick={() => setSeverityFilter(sev)}
                className={`px-2.5 py-1 rounded-lg font-medium capitalize transition-all cursor-pointer whitespace-nowrap ${
                  severityFilter === sev 
                    ? 'bg-blue-600 text-white font-bold shadow-sm'
                    : isLight 
                    ? 'hover:bg-slate-200 text-slate-600' 
                    : 'hover:bg-white/10 text-gray-400'
                }`}
              >
                {sev === 'all' ? `All (${stats.total})` :
                 sev === 'error' ? `Errors (${stats.errors})` :
                 sev === 'warning' ? `Warnings (${stats.warnings})` : sev}
              </button>
            ))}
          </div>

          {/* Batch Actions */}
          <div className="flex items-center justify-between text-xs pt-0.5">
            <button
              onClick={markAllRead}
              disabled={stats.unread === 0}
              className="flex items-center space-x-1.5 text-blue-400 hover:text-blue-300 disabled:opacity-40 cursor-pointer text-[11px]"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>Mark all read</span>
            </button>

            <div className="flex items-center space-x-2.5">
              <button
                onClick={handleExportAudit}
                disabled={notifications.length === 0}
                className="flex items-center space-x-1.5 text-emerald-400 hover:text-emerald-300 disabled:opacity-40 cursor-pointer text-[11px]"
                title="Export Notification History to JSON"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Audit</span>
              </button>

              <button
                onClick={clearAll}
                disabled={notifications.length === 0}
                className="flex items-center space-x-1.5 text-rose-400 hover:text-rose-300 disabled:opacity-40 cursor-pointer text-[11px]"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            </div>
          </div>
        </div>

        {/* Scrollable Notification List */}
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {filtered.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center p-6 text-center opacity-60 space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center text-gray-400">
                <Bell className="w-6 h-6" />
              </div>
              <p className="text-xs font-medium">No alerts matching filter</p>
              <span className="text-[11px] opacity-75">All background systems and SSH channels are operating normally.</span>
            </div>
          ) : (
            filtered.map(item => (
              <div
                key={item.id}
                onClick={() => markRead(item.id)}
                className={`p-3 rounded-2xl border transition-all cursor-pointer relative group ${
                  !item.read 
                    ? isLight ? 'bg-blue-50/80 border-blue-300 shadow-sm' : 'bg-blue-950/20 border-blue-500/30 shadow-md'
                    : isLight ? 'bg-slate-50 border-slate-200' : 'bg-white/[0.03] border-white/[0.08]'
                }`}
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    {getSeverityIcon(item.type)}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold truncate leading-tight">
                          {item.title}
                        </span>
                        <span className="text-[10px] opacity-60 font-mono ml-2 shrink-0">
                          {formatNotificationTimestamp(item.timestamp)}
                        </span>
                      </div>
                      <p className="text-[11.5px] opacity-85 leading-relaxed font-sans line-clamp-3 select-text">
                        {item.message}
                      </p>
                      {item.source && (
                        <div className="pt-0.5">
                          <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-white/10 border border-white/10 font-mono text-gray-400">
                            {item.source}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      removeNotification(item.id);
                    }}
                    className="opacity-0 group-hover:opacity-100 p-1 rounded-lg hover:bg-white/10 text-gray-400 hover:text-rose-400 transition-all shrink-0"
                    title="Delete event"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
