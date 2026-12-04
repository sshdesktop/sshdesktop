import React, { useState, useMemo } from 'react';
import { 
  Server, Plus, Search, Key, Shield, AlertCircle, CheckCircle2, 
  X, SlidersHorizontal, RefreshCw, LayoutGrid, List, Tag, Eye, EyeOff, 
  Lock, Globe, HardDrive, Cpu, ArrowUpRight, Clock, Trash2, Edit2, 
  Play, Activity, Sparkles, Check, ChevronDown, FolderKey, ShieldCheck, Zap
} from 'lucide-react';
import type { SavedConnection } from '../../lib/types';

export interface ProbeStatus {
  status: 'idle' | 'testing' | 'online' | 'offline';
  latency?: number;
  message?: string;
}

interface HomeDashboardViewProps {
  connections: SavedConnection[];
  onConnect: (conn: SavedConnection, passwordOverride?: string) => Promise<void>;
  onOpenAddModal: () => void;
  onOpenEditModal: (conn: SavedConnection) => void;
  onDeleteConnection: (connId: string) => void;
  onOpenImportModal: () => void;
  onOpenKeyGenModal: () => void;
  onOpenProfileManager: () => void;
  onOpenAboutModal: () => void;
  onOpenOnboardingTour?: () => void;
  probeStatuses: Record<string, ProbeStatus>;
  onProbeHost: (conn: SavedConnection) => Promise<'online' | 'offline' | void>;
  onProbeAll: () => Promise<void>;
  isProbingAll: boolean;
  agentKeyCount: number;
  localKeyCount: number;
  connectError?: string | null;
  onClearConnectError?: () => void;
}

export default function HomeDashboardView({
  connections,
  onConnect,
  onOpenAddModal,
  onOpenEditModal,
  onDeleteConnection,
  onOpenImportModal,
  onOpenKeyGenModal,
  onOpenProfileManager,
  onOpenAboutModal,
  onOpenOnboardingTour,
  probeStatuses,
  onProbeHost,
  onProbeAll,
  isProbingAll,
  agentKeyCount,
  localKeyCount,
  connectError,
  onClearConnectError,
}: HomeDashboardViewProps) {
  // Search & Filtering
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGroup, setSelectedGroup] = useState<string>('all');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>(() => {
    return (localStorage.getItem('sshdesktop_dashboard_view_mode') as 'grid' | 'list') || 'grid';
  });

  // Quick Password Prompt Modal state (for password auth hosts without saved password)
  const [passwordModalConn, setPasswordModalConn] = useState<SavedConnection | null>(null);
  const [inputPassword, setInputPassword] = useState('');
  const [showInputPassword, setShowInputPassword] = useState(false);
  const [savePasswordCheckbox, setSavePasswordCheckbox] = useState(true);
  const [isSubmittingPassword, setIsSubmittingPassword] = useState(false);

  // Delete Server Confirmation Modal state
  const [serverToDelete, setServerToDelete] = useState<SavedConnection | null>(null);

  // Switch view mode and persist
  const handleSetViewMode = (mode: 'grid' | 'list') => {
    setViewMode(mode);
    localStorage.setItem('sshdesktop_dashboard_view_mode', mode);
  };

  // Group definitions
  const allGroups = useMemo(() => {
    const set = new Set<string>();
    connections.forEach(c => {
      if (c.group && c.group.trim()) {
        set.add(c.group.trim());
      }
    });
    return Array.from(set);
  }, [connections]);

  // Metric computations
  const totalServers = connections.length;
  const onlineCount = Object.values(probeStatuses).filter(p => p.status === 'online').length;
  const offlineCount = Object.values(probeStatuses).filter(p => p.status === 'offline').length;
  const bastionCount = connections.filter(c => Boolean(c.proxy_jump || (c as any).proxyJump)).length;
  const prodCount = connections.filter(c => {
    const g = (c.group || '').toLowerCase();
    const n = (c.name || '').toLowerCase();
    const tags = Array.isArray(c.tags) ? c.tags.join(' ').toLowerCase() : '';
    return g.includes('prod') || n.includes('prod') || tags.includes('prod');
  }).length;

  // Filtered & searched connections
  const filteredConnections = useMemo(() => {
    return connections.filter(c => {
      // Group filter
      if (selectedGroup !== 'all') {
        if (selectedGroup === '__prod') {
          const g = (c.group || '').toLowerCase();
          const n = (c.name || '').toLowerCase();
          const tags = Array.isArray(c.tags) ? c.tags.join(' ').toLowerCase() : '';
          if (!g.includes('prod') && !n.includes('prod') && !tags.includes('prod')) return false;
        } else if (selectedGroup === '__staging') {
          const g = (c.group || '').toLowerCase();
          const n = (c.name || '').toLowerCase();
          const tags = Array.isArray(c.tags) ? c.tags.join(' ').toLowerCase() : '';
          if (!g.includes('stag') && !n.includes('stag') && !tags.includes('stag')) return false;
        } else if (selectedGroup === '__dev') {
          const g = (c.group || '').toLowerCase();
          const n = (c.name || '').toLowerCase();
          const tags = Array.isArray(c.tags) ? c.tags.join(' ').toLowerCase() : '';
          if (!g.includes('dev') && !n.includes('dev') && !tags.includes('dev')) return false;
        } else {
          if ((c.group || 'Servers') !== selectedGroup) return false;
        }
      }

      // Search query
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      const matchName = (c.name || '').toLowerCase().includes(q);
      const matchHost = (c.host || '').toLowerCase().includes(q);
      const matchUser = (c.username || '').toLowerCase().includes(q);
      const matchGroup = (c.group || '').toLowerCase().includes(q);
      const matchTags = Array.isArray(c.tags) ? c.tags.some(t => t.toLowerCase().includes(q)) : false;
      return matchName || matchHost || matchUser || matchGroup || matchTags;
    });
  }, [connections, selectedGroup, searchQuery]);

  // Handle Connect click on card or row
  const handleInitiateConnect = (conn: SavedConnection) => {
    onClearConnectError?.();
    const isPasswordAuth = conn.authMethod === 'password';
    const hasPassword = Boolean(conn.password);

    if (isPasswordAuth && !hasPassword) {
      // Prompt password modal
      setPasswordModalConn(conn);
      setInputPassword('');
      setShowInputPassword(false);
      setSavePasswordCheckbox(true);
    } else {
      // Connect directly
      onConnect(conn);
    }
  };

  // Submit password modal
  const handlePasswordModalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordModalConn) return;
    setIsSubmittingPassword(true);
    onClearConnectError?.();
    try {
      await onConnect(passwordModalConn, inputPassword);
      setPasswordModalConn(null);
    } catch {
      // Handled by ConnectionScreen error banner & alert toast
    } finally {
      setIsSubmittingPassword(false);
    }
  };

  // Helper to determine environment badge
  const getEnvironmentBadge = (conn: SavedConnection) => {
    const combined = `${conn.group || ''} ${conn.name || ''} ${Array.isArray(conn.tags) ? conn.tags.join(' ') : ''}`.toLowerCase();
    if (combined.includes('prod')) {
      return { label: 'PRODUCTION', bg: 'bg-rose-500/20', text: 'text-rose-400', border: 'border-rose-500/30' };
    }
    if (combined.includes('stag')) {
      return { label: 'STAGING', bg: 'bg-amber-500/20', text: 'text-amber-400', border: 'border-amber-500/30' };
    }
    if (combined.includes('dev')) {
      return { label: 'DEVELOPMENT', bg: 'bg-emerald-500/20', text: 'text-emerald-400', border: 'border-emerald-500/30' };
    }
    if (combined.includes('db') || combined.includes('data')) {
      return { label: 'DATABASE', bg: 'bg-cyan-500/20', text: 'text-cyan-400', border: 'border-cyan-500/30' };
    }
    return { 
      label: (conn.group || 'SERVER').toUpperCase(), 
      bg: 'bg-indigo-500/20', 
      text: 'text-indigo-400', 
      border: 'border-indigo-500/30' 
    };
  };

  return (
    <div className="relative z-20 flex-1 flex flex-col w-full h-full overflow-hidden text-white font-sans">
      
      {/* Scrollable Container */}
      <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6 max-w-7xl w-full mx-auto scrollbar-thin scrollbar-thumb-white/10 hover:scrollbar-thumb-white/20">
        
        {/* Hero Section: Welcome & Telemetry KPI Metric Tiles */}
        <div className="flex flex-col space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center space-x-2">
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-blue-500/20 text-blue-400 border border-blue-500/30 tracking-wide uppercase">
                  Enterprise Operations Hub
                </span>
                <span className="text-xs text-white/50">•</span>
                <span className="text-xs text-white/60">SSH Workspace Infrastructure</span>
              </div>
              <h1 className="text-2xl lg:text-3xl font-extrabold tracking-tight text-white mt-1">
                Server Infrastructure Dashboard
              </h1>
            </div>

            {/* Quick Actions Header Toolbar */}
            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={onOpenAddModal}
                className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs flex items-center space-x-2 transition-all shadow-lg shadow-blue-600/30 active:scale-95 cursor-pointer"
                title="Create a new remote SSH server profile"
              >
                <Plus className="w-4 h-4" />
                <span>Add Server</span>
              </button>

              <button
                type="button"
                onClick={onOpenImportModal}
                className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white/90 hover:text-white font-medium text-xs flex items-center space-x-2 transition-all active:scale-95 cursor-pointer"
                title="Import servers from ~/.ssh/config"
              >
                <FolderKey className="w-3.5 h-3.5 text-purple-400" />
                <span className="hidden sm:inline">Import Config</span>
              </button>

              <button
                type="button"
                onClick={onOpenKeyGenModal}
                className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white/90 hover:text-white font-medium text-xs flex items-center space-x-2 transition-all active:scale-95 cursor-pointer"
                title="Manage SSH Keys & Generate Key Pairs"
              >
                <Key className="w-3.5 h-3.5 text-amber-400" />
                <span className="hidden sm:inline">Key Vault</span>
              </button>

              {onOpenOnboardingTour && (
                <button
                  type="button"
                  onClick={onOpenOnboardingTour}
                  className="px-3 py-2 rounded-xl bg-blue-600/15 hover:bg-blue-600/25 border border-blue-500/30 text-blue-300 hover:text-white font-medium text-xs flex items-center space-x-1.5 transition-all active:scale-95 cursor-pointer"
                  title="Getting Started Guide & How-To Tour"
                >
                  <Sparkles className="w-3.5 h-3.5 text-blue-400" />
                  <span className="hidden sm:inline">Tour & Guide</span>
                </button>
              )}

              <button
                type="button"
                onClick={onProbeAll}
                disabled={isProbingAll || connections.length === 0}
                className="p-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white/90 hover:text-white transition-all active:scale-95 disabled:opacity-40 cursor-pointer"
                title="Probe port-22 reachability for all configured servers"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-emerald-400 ${isProbingAll ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {/* Connection Failure / Deactive Server Alert Banner */}
          {connectError && (
            <div
              role="alert"
              className="bg-rose-500/15 border border-rose-500/40 rounded-2xl p-3.5 flex items-start justify-between gap-3 text-xs text-rose-200 shadow-lg animate-in fade-in duration-150"
            >
              <div className="flex items-start space-x-2.5 min-w-0">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5 min-w-0">
                  <div className="font-bold text-rose-300">Server Connection Failed</div>
                  <div className="text-rose-200/90 break-words font-mono text-[11px]">{connectError}</div>
                </div>
              </div>
              {onClearConnectError && (
                <button
                  type="button"
                  onClick={onClearConnectError}
                  className="p-1 rounded-lg hover:bg-white/10 text-rose-300 hover:text-white transition-colors shrink-0 cursor-pointer"
                  title="Dismiss alert"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          )}

          {/* Telemetry Metric Cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {/* Metric 1: Total Servers */}
            <div className="bg-[#141624]/85 backdrop-blur-xl border border-white/10 rounded-2xl p-3.5 flex items-center justify-between shadow-lg">
              <div className="space-y-0.5">
                <span className="text-[11px] font-medium text-white/60 uppercase tracking-wider">Total Servers</span>
                <div className="text-xl font-bold text-white flex items-baseline space-x-2">
                  <span>{totalServers}</span>
                  {prodCount > 0 && (
                    <span className="text-[11px] text-rose-400 font-normal">({prodCount} Prod)</span>
                  )}
                </div>
              </div>
              <div className="w-9 h-9 rounded-xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center text-blue-400">
                <Server className="w-5 h-5" />
              </div>
            </div>

            {/* Metric 2: Live Reachable */}
            <div className="bg-[#141624]/85 backdrop-blur-xl border border-white/10 rounded-2xl p-3.5 flex items-center justify-between shadow-lg">
              <div className="space-y-0.5">
                <span className="text-[11px] font-medium text-white/60 uppercase tracking-wider">Health Status</span>
                <div className={`text-xl font-bold flex items-baseline space-x-2 ${
                  onlineCount > 0 ? 'text-emerald-400' : offlineCount > 0 ? 'text-rose-400' : 'text-emerald-400'
                }`}>
                  <span>
                    {onlineCount > 0
                      ? `${onlineCount} Online`
                      : offlineCount > 0
                      ? `${offlineCount} Offline`
                      : 'Standby'}
                  </span>
                </div>
              </div>
              <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                <Activity className="w-5 h-5" />
              </div>
            </div>

            {/* Metric 3: Bastion Jump Proxies */}
            <div className="bg-[#141624]/85 backdrop-blur-xl border border-white/10 rounded-2xl p-3.5 flex items-center justify-between shadow-lg">
              <div className="space-y-0.5">
                <span className="text-[11px] font-medium text-white/60 uppercase tracking-wider">Bastion Hosts</span>
                <div className="text-xl font-bold text-purple-400">
                  {bastionCount}
                </div>
              </div>
              <div className="w-9 h-9 rounded-xl bg-purple-500/15 border border-purple-500/30 flex items-center justify-center text-purple-400">
                <ShieldCheck className="w-5 h-5" />
              </div>
            </div>

            {/* Metric 4: SSH Keys & Agent */}
            <div className="bg-[#141624]/85 backdrop-blur-xl border border-white/10 rounded-2xl p-3.5 flex items-center justify-between shadow-lg">
              <div className="space-y-0.5">
                <span className="text-[11px] font-medium text-white/60 uppercase tracking-wider">SSH Keys Loaded</span>
                <div className="text-xl font-bold text-amber-400 flex items-baseline space-x-1.5">
                  <span>{localKeyCount + agentKeyCount}</span>
                  <span className="text-[10px] text-white/50 font-normal">in vault</span>
                </div>
              </div>
              <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
                <Key className="w-5 h-5" />
              </div>
            </div>
          </div>
        </div>

        {/* Filters, Search & View Controls Bar */}
        <div className="bg-[#141624]/85 backdrop-blur-xl border border-white/10 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-3 shadow-lg">
          {/* Environment Tabs */}
          <div className="flex items-center space-x-1.5 overflow-x-auto scrollbar-none pb-1 md:pb-0">
            <button
              type="button"
              onClick={() => setSelectedGroup('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                selectedGroup === 'all'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'bg-white/5 text-white/70 hover:text-white hover:bg-white/10'
              }`}
            >
              All ({connections.length})
            </button>

            {prodCount > 0 && (
              <button
                type="button"
                onClick={() => setSelectedGroup('__prod')}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center space-x-1.5 cursor-pointer ${
                  selectedGroup === '__prod'
                    ? 'bg-rose-600 text-white shadow-sm'
                    : 'bg-white/5 text-rose-300/80 hover:text-rose-200 hover:bg-white/10'
                }`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
                <span>Production ({prodCount})</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setSelectedGroup('__staging')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center space-x-1.5 cursor-pointer ${
                selectedGroup === '__staging'
                  ? 'bg-amber-600 text-white shadow-sm'
                  : 'bg-white/5 text-amber-300/80 hover:text-amber-200 hover:bg-white/10'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
              <span>Staging</span>
            </button>

            <button
              type="button"
              onClick={() => setSelectedGroup('__dev')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center space-x-1.5 cursor-pointer ${
                selectedGroup === '__dev'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'bg-white/5 text-emerald-300/80 hover:text-emerald-200 hover:bg-white/10'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              <span>Development</span>
            </button>

            {allGroups.map(grp => (
              <button
                key={grp}
                type="button"
                onClick={() => setSelectedGroup(grp)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  selectedGroup === grp
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'bg-white/5 text-white/70 hover:text-white hover:bg-white/10'
                }`}
              >
                {grp}
              </button>
            ))}
          </div>

          {/* Search Input & Grid/List View Switcher */}
          <div className="flex items-center space-x-2 flex-1 md:flex-initial justify-end">
            <div className="relative w-full md:w-64">
              <Search className="w-3.5 h-3.5 text-white/40 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search server, IP, tag..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-7 py-1.5 bg-black/40 border border-white/10 rounded-xl text-xs text-white placeholder-white/40 focus:outline-none focus:border-blue-500 font-mono transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-2 text-white/40 hover:text-white text-xs cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Grid / List Switcher */}
            <div className="flex items-center bg-black/40 border border-white/10 rounded-xl p-0.5">
              <button
                type="button"
                onClick={() => handleSetViewMode('grid')}
                className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                  viewMode === 'grid' ? 'bg-white/20 text-white' : 'text-white/40 hover:text-white'
                }`}
                title="Grid Cards View"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleSetViewMode('list')}
                className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                  viewMode === 'list' ? 'bg-white/20 text-white' : 'text-white/40 hover:text-white'
                }`}
                title="Compact Table List View"
              >
                <List className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Main Content: Server Cards Grid OR List View */}
        {filteredConnections.length === 0 ? (
          /* Empty State */
          <div className="bg-[#141624]/70 backdrop-blur-xl border border-white/10 rounded-3xl p-10 flex flex-col items-center justify-center text-center space-y-4 shadow-xl">
            <div className="w-16 h-16 rounded-2xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400">
              <Server className="w-8 h-8" />
            </div>
            <div className="space-y-1 max-w-md">
              <h3 className="text-base font-bold text-white">
                {searchQuery || selectedGroup !== 'all' ? 'No servers match your filter' : 'No Remote Servers Configured'}
              </h3>
              <p className="text-xs text-white/60">
                {searchQuery || selectedGroup !== 'all'
                  ? 'Try adjusting your search query or switching the environment group tab.'
                  : 'Add your Linux servers, VPS instances, or import from ~/.ssh/config to begin managing your infrastructure.'}
              </p>
            </div>
            <div className="flex items-center space-x-3 pt-2">
              <button
                type="button"
                onClick={onOpenAddModal}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs flex items-center space-x-2 transition-all shadow-md active:scale-95 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add Server Profile</span>
              </button>
              <button
                type="button"
                onClick={onOpenImportModal}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-medium text-xs flex items-center space-x-2 transition-all active:scale-95 cursor-pointer"
              >
                <FolderKey className="w-4 h-4 text-purple-400" />
                <span>Import ~/.ssh/config</span>
              </button>
            </div>
          </div>
        ) : viewMode === 'grid' ? (
          /* GRID VIEW */
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-3 gap-4">
            {filteredConnections.map(conn => {
              const probe = probeStatuses[conn.id];
              const env = getEnvironmentBadge(conn);
              const keyPath = conn.privateKeyPath || (conn as any).private_key_path;
              const hasKey = conn.authMethod === 'key' || Boolean(keyPath);
              const bastion = conn.proxy_jump || (conn as any).proxyJump;

              return (
                <div
                  key={conn.id}
                  className="group bg-[#141624]/85 hover:bg-[#181a2e]/95 backdrop-blur-xl border border-white/10 hover:border-blue-500/40 rounded-2xl p-4 flex flex-col justify-between transition-all duration-200 shadow-lg hover:shadow-2xl hover:shadow-blue-500/10"
                >
                  {/* Card Header */}
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between">
                      {/* Avatar & Server Name */}
                      <div className="flex items-center space-x-3 truncate">
                        <div 
                          className="w-10 h-10 rounded-xl flex items-center justify-center font-bold text-sm text-white shrink-0 shadow-md border border-white/15"
                          style={{ backgroundColor: conn.color ? `${conn.color}25` : '#3b82f625' }}
                        >
                          <span className="uppercase">{conn.name ? conn.name[0] : (conn.username ? conn.username[0] : 'S')}</span>
                        </div>
                        <div className="truncate">
                          <h4 className="text-sm font-bold text-white truncate group-hover:text-blue-300 transition-colors" title={conn.name}>
                            {conn.name}
                          </h4>
                          <span className={`inline-block px-2 py-0.5 rounded-md text-[9px] font-bold tracking-wider uppercase border mt-0.5 ${env.bg} ${env.text} ${env.border}`}>
                            {env.label}
                          </span>
                        </div>
                      </div>

                      {/* Header Actions: Edit & Delete */}
                      <div className="flex items-center space-x-1 opacity-60 group-hover:opacity-100 transition-opacity">
                        <button
                          type="button"
                          onClick={() => onOpenEditModal(conn)}
                          className="p-1.5 rounded-lg hover:bg-white/10 text-white/70 hover:text-white transition-colors cursor-pointer"
                          title="Edit server profile"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setServerToDelete(conn);
                          }}
                          className="p-1.5 rounded-lg hover:bg-rose-500/20 text-white/70 hover:text-rose-400 transition-colors cursor-pointer"
                          title="Delete server profile"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Routing Details & Latency Probe */}
                    <div className="bg-black/40 rounded-xl p-2.5 space-y-1.5 border border-white/5 font-mono text-[11px]">
                      <div className="flex items-center justify-between text-white/80">
                        <span className="truncate text-white font-medium">
                          {conn.username ? `${conn.username}@` : ''}{conn.host}:{conn.port || 22}
                        </span>
                        
                        {/* Probe Status Badge */}
                        <button
                          type="button"
                          onClick={() => onProbeHost(conn)}
                          className="shrink-0 flex items-center space-x-1 px-1.5 py-0.5 rounded text-[10px] bg-white/5 hover:bg-white/10 transition-colors cursor-pointer"
                          title={probe?.message || 'Click to test port 22 reachability'}
                        >
                          {probe?.status === 'testing' ? (
                            <>
                              <RefreshCw className="w-2.5 h-2.5 text-blue-400 animate-spin" />
                              <span className="text-blue-400">Pinging...</span>
                            </>
                          ) : probe?.status === 'online' ? (
                            <>
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                              <span className="text-emerald-400 font-semibold">{probe.latency}ms</span>
                            </>
                          ) : probe?.status === 'offline' ? (
                            <>
                              <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
                              <span className="text-rose-400">Offline</span>
                            </>
                          ) : (
                            <>
                              <span className="w-1.5 h-1.5 rounded-full bg-white/30" />
                              <span className="text-white/40">Test</span>
                            </>
                          )}
                        </button>
                      </div>

                      {/* Bastion Proxy Indicator */}
                      {bastion && (
                        <div className="text-[10px] text-purple-300 flex items-center space-x-1 truncate">
                          <ShieldCheck className="w-3 h-3 text-purple-400 shrink-0" />
                          <span className="truncate">via {bastion}</span>
                        </div>
                      )}

                      {/* Authentication Method Badge */}
                      <div className="text-[10px] text-white/50 flex items-center space-x-1.5 pt-0.5">
                        {hasKey ? (
                          <>
                            <Key className="w-3 h-3 text-amber-400 shrink-0" />
                            <span className="truncate">
                              {keyPath ? keyPath.split(/[\\/]/).pop() : 'SSH Private Key'}
                            </span>
                          </>
                        ) : (
                          <>
                            <Lock className="w-3 h-3 text-blue-400 shrink-0" />
                            <span>{conn.password ? 'Password (Saved)' : 'Password (Required)'}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Card Footer: Action Buttons */}
                  <div className="pt-3 flex items-center space-x-2">
                    <button
                      type="button"
                      onClick={() => handleInitiateConnect(conn)}
                      className="flex-1 py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center justify-center space-x-1.5 transition-all shadow-md active:scale-95 cursor-pointer"
                    >
                      <Zap className="w-3.5 h-3.5 fill-current" />
                      <span>Connect</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenEditModal(conn)}
                      className="p-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-white/80 hover:text-white text-xs transition-all active:scale-95 cursor-pointer"
                      title="Configure Profile"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* TABLE / LIST VIEW */
          <div className="bg-[#141624]/85 backdrop-blur-xl border border-white/10 rounded-2xl overflow-hidden shadow-xl">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/10 bg-black/30 text-white/60 font-semibold text-[11px] uppercase tracking-wider">
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Server Name</th>
                    <th className="py-3 px-4">Address</th>
                    <th className="py-3 px-4">Environment</th>
                    <th className="py-3 px-4">Authentication</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {filteredConnections.map(conn => {
                    const probe = probeStatuses[conn.id];
                    const env = getEnvironmentBadge(conn);
                    const keyPath = conn.privateKeyPath || (conn as any).private_key_path;
                    const hasKey = conn.authMethod === 'key' || Boolean(keyPath);

                    return (
                      <tr 
                        key={conn.id}
                        className="hover:bg-white/5 transition-colors group"
                      >
                        {/* Status */}
                        <td className="py-3 px-4 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onProbeHost(conn)}
                            className="flex items-center space-x-1.5 cursor-pointer"
                            title={probe?.message || 'Click to test reachability'}
                          >
                            {probe?.status === 'testing' ? (
                              <RefreshCw className="w-3 h-3 text-blue-400 animate-spin" />
                            ) : probe?.status === 'online' ? (
                              <>
                                <span className="w-2 h-2 rounded-full bg-emerald-400" />
                                <span className="text-[10px] text-emerald-400 font-mono">{probe.latency}ms</span>
                              </>
                            ) : probe?.status === 'offline' ? (
                              <>
                                <span className="w-2 h-2 rounded-full bg-rose-400" />
                                <span className="text-[10px] text-rose-400">Offline</span>
                              </>
                            ) : (
                              <>
                                <span className="w-2 h-2 rounded-full bg-white/30" />
                                <span className="text-[10px] text-white/40">Probe</span>
                              </>
                            )}
                          </button>
                        </td>

                        {/* Server Name */}
                        <td className="py-3 px-4 font-bold text-white whitespace-nowrap">
                          <div className="flex items-center space-x-2">
                            <span 
                              className="w-2.5 h-2.5 rounded-full" 
                              style={{ backgroundColor: conn.color || '#3b82f6' }}
                            />
                            <span>{conn.name}</span>
                          </div>
                        </td>

                        {/* Host Address */}
                        <td className="py-3 px-4 font-mono text-white/80 whitespace-nowrap">
                          {conn.username ? `${conn.username}@` : ''}{conn.host}:{conn.port || 22}
                        </td>

                        {/* Environment */}
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span className={`px-2 py-0.5 rounded-md text-[9px] font-bold tracking-wider uppercase border ${env.bg} ${env.text} ${env.border}`}>
                            {env.label}
                          </span>
                        </td>

                        {/* Auth */}
                        <td className="py-3 px-4 text-white/60 text-[11px] whitespace-nowrap">
                          {hasKey ? (
                            <span className="flex items-center space-x-1 text-amber-300">
                              <Key className="w-3 h-3" />
                              <span>Key ({keyPath ? keyPath.split(/[\\/]/).pop() : 'Default'})</span>
                            </span>
                          ) : (
                            <span className="flex items-center space-x-1 text-blue-300">
                              <Lock className="w-3 h-3" />
                              <span>Password</span>
                            </span>
                          )}
                        </td>

                        {/* Actions */}
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end space-x-2">
                            <button
                              type="button"
                              onClick={() => handleInitiateConnect(conn)}
                              className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs flex items-center space-x-1 transition-all active:scale-95 cursor-pointer"
                            >
                              <Zap className="w-3 h-3 fill-current" />
                              <span>Connect</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenEditModal(conn)}
                              className="p-1.5 rounded-lg hover:bg-white/10 text-white/60 hover:text-white transition-colors cursor-pointer"
                              title="Edit profile"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setServerToDelete(conn);
                              }}
                              className="p-1.5 rounded-lg hover:bg-rose-500/20 text-white/60 hover:text-rose-400 transition-colors cursor-pointer"
                              title="Delete profile"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* QUICK CONNECT PASSWORD MODAL */}
      {passwordModalConn && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-md">
          <div className="bg-[#181a2e] border border-white/15 rounded-3xl p-6 max-w-sm w-full shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-bold text-white">Enter SSH Password</h3>
                <p className="text-xs text-white/60 mt-0.5">
                  {passwordModalConn.name} ({passwordModalConn.username ? `${passwordModalConn.username}@` : ''}{passwordModalConn.host})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPasswordModalConn(null)}
                className="text-white/40 hover:text-white p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {connectError && (
              <div className="p-2.5 bg-rose-500/15 border border-rose-500/40 rounded-xl text-xs text-rose-200 flex items-start space-x-2">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span className="break-words font-mono text-[11px]">{connectError}</span>
              </div>
            )}

            <form onSubmit={handlePasswordModalSubmit} className="space-y-3">
              <div className="relative">
                <input
                  type={showInputPassword ? 'text' : 'password'}
                  required
                  autoFocus
                  placeholder="SSH user password..."
                  value={inputPassword}
                  onChange={e => setInputPassword(e.target.value)}
                  className="w-full bg-black/50 border border-white/15 rounded-xl px-3 py-2 pr-10 text-xs text-white placeholder-white/40 font-mono focus:outline-none focus:border-blue-500"
                />
                <button
                  type="button"
                  onClick={() => setShowInputPassword(!showInputPassword)}
                  className="absolute right-3 top-2.5 text-white/40 hover:text-white"
                >
                  {showInputPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>

              <div className="flex items-center space-x-2">
                <input
                  type="checkbox"
                  id="save-conn-pwd"
                  checked={savePasswordCheckbox}
                  onChange={e => setSavePasswordCheckbox(e.target.checked)}
                  className="w-3.5 h-3.5 rounded border-white/20 bg-white/10 text-blue-600 focus:ring-0 cursor-pointer"
                />
                <label htmlFor="save-conn-pwd" className="text-[11px] text-white/70 cursor-pointer select-none">
                  Remember password in server profile
                </label>
              </div>

              <div className="flex items-center space-x-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPasswordModalConn(null)}
                  className="flex-1 py-2 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-white font-medium text-xs transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingPassword}
                  className="flex-1 py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs flex items-center justify-center space-x-1.5 transition-all shadow-md active:scale-95 cursor-pointer disabled:opacity-50"
                >
                  <Zap className="w-3.5 h-3.5 fill-current" />
                  <span>{isSubmittingPassword ? 'Connecting...' : 'Connect'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ENTERPRISE DELETE CONFIRMATION MODAL */}
      {serverToDelete && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-md animate-in fade-in duration-150 select-none"
          onClick={() => setServerToDelete(null)}
        >
          <div 
            className="bg-[#181a2e]/98 border border-white/20 rounded-3xl p-6 max-w-sm w-full shadow-2xl space-y-4 animate-in zoom-in-95 duration-150"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center space-x-3">
              <div className="w-10 h-10 rounded-2xl bg-rose-500/20 border border-rose-500/30 flex items-center justify-center text-rose-400 shrink-0 shadow-lg shadow-rose-500/10">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="truncate">
                <h3 className="text-base font-bold text-white">Delete Server Profile</h3>
                <p className="text-xs text-white/60 mt-0.5 truncate">
                  Are you sure you want to delete <span className="text-white font-semibold">{serverToDelete.name}</span>?
                </p>
              </div>
            </div>

            <div className="bg-black/40 rounded-xl p-3 border border-white/10 font-mono text-xs text-white/70 space-y-1.5">
              <div className="flex justify-between items-center">
                <span className="text-white/40">Host:</span>
                <span className="text-white font-medium">{serverToDelete.host}:{serverToDelete.port || 22}</span>
              </div>
              {serverToDelete.username && (
                <div className="flex justify-between items-center">
                  <span className="text-white/40">User:</span>
                  <span className="text-white font-medium">{serverToDelete.username}</span>
                </div>
              )}
              {serverToDelete.group && (
                <div className="flex justify-between items-center">
                  <span className="text-white/40">Group:</span>
                  <span className="text-blue-400">{serverToDelete.group}</span>
                </div>
              )}
            </div>

            <p className="text-[11px] text-rose-300/80 leading-relaxed">
              This action cannot be undone. Saved credentials and connection configurations will be permanently removed.
            </p>

            <div className="flex items-center space-x-2 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => setServerToDelete(null)}
                className="flex-1 py-2 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-white font-medium text-xs transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteConnection(serverToDelete.id);
                  setServerToDelete(null);
                }}
                className="flex-1 py-2 px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-semibold text-xs flex items-center justify-center space-x-1.5 transition-all shadow-md active:scale-95 cursor-pointer shadow-rose-600/30"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Server</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
