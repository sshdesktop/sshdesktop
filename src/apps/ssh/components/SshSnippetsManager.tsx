import React, { useState, useMemo } from 'react';
import Editor from '@monaco-editor/react';
import { 
  Terminal, Play, Copy, Check, Plus, Trash2, Edit2, 
  Sparkles, Layers, Radio, Globe, Container, Shield, Database,
  HardDrive, Cpu, X, AlertCircle, RefreshCw, CheckCircle2,
  ChevronDown, ChevronUp, Server, Clock, AlertTriangle
} from 'lucide-react';
import { SshSnippet } from '../types';
import { useSshStore } from '../sshStore';
import { useConnectionStore } from '../../../lib/store';
import { sshExec } from '../../../lib/tauri-bridge';

const CATEGORY_ICONS: Record<string, React.ElementType> = {
  system: Cpu,
  docker: Container,
  network: Globe,
  storage: HardDrive,
  security: Shield,
  database: Database,
};

function HighlightedCommand({ code }: { code: string }) {
  // Tokenize bash command line into colorful tokens
  const tokens = useMemo(() => {
    const regex = /("[^"]*"|'[^']*'|\$[{]?[A-Za-z0-9_]+[}]?|--?[a-zA-Z0-9_-]+|\|{1,2}|&&|>>|>|;|sudo|doas|\b[a-zA-Z0-9_\-\./:]+\b|\s+)/g;
    const parts = code.match(regex) || [code];
    let isStartOfCmd = true;

    return parts.map((part, i) => {
      if (/^\s+$/.test(part)) return <span key={i}>{part}</span>;

      // Sudo / Doas in bold rose
      if (part === 'sudo' || part === 'doas') {
        isStartOfCmd = true;
        return <span key={i} className="text-rose-400 font-bold">{part}</span>;
      }

      // Operators: |, &&, ||, ;, >, >> in purple
      if (/^(\|{1,2}|&&|>>|>|;)$/.test(part)) {
        isStartOfCmd = true;
        return <span key={i} className="text-purple-400 font-bold mx-0.5">{part}</span>;
      }

      // Strings in soft amber
      if (/^("[^"]*"|'[^']*')$/.test(part)) {
        return <span key={i} className="text-amber-200">{part}</span>;
      }

      // Variables in bright cyan
      if (/^\$[{]?[A-Za-z0-9_]+[}]?$/.test(part)) {
        return <span key={i} className="text-cyan-300 font-bold">{part}</span>;
      }

      // Flags in amber/gold
      if (/^--?[a-zA-Z0-9_-]+$/.test(part)) {
        return <span key={i} className="text-amber-400 font-semibold">{part}</span>;
      }

      // Main commands in bright neon emerald
      const KNOWN_CMDS = new Set([
        'systemctl', 'docker', 'curl', 'apt', 'apt-get', 'yum', 'git', 'ssh', 'scp',
        'rsync', 'find', 'grep', 'awk', 'sed', 'chmod', 'chown', 'kill', 'pkill',
        'nginx', 'certbot', 'ufw', 'iptables', 'journalctl', 'htop', 'df', 'free',
        'ip', 'netstat', 'ss', 'tar', 'gzip', 'cat', 'ls', 'mkdir', 'rm', 'echo',
        'ps', 'uname', 'uptime', 'head', 'tail', 'less', 'nano', 'vim', 'which', 'su'
      ]);

      if (isStartOfCmd || KNOWN_CMDS.has(part.toLowerCase())) {
        isStartOfCmd = false;
        return <span key={i} className="text-emerald-400 font-bold">{part}</span>;
      }

      // Subcommands in vivid sky blue
      const SUB_CMDS = new Set([
        'restart', 'status', 'start', 'stop', 'enable', 'disable', 'reload',
        'compose', 'build', 'run', 'up', 'down', 'exec', 'logs', 'ps', 'images',
        'install', 'update', 'upgrade', 'clone', 'pull', 'push', 'checkout', 'commit',
        'prune', 'clean', 'system'
      ]);

      if (SUB_CMDS.has(part.toLowerCase())) {
        return <span key={i} className="text-sky-300 font-semibold">{part}</span>;
      }

      // Paths in indigo
      if (part.includes('/') || part.includes('.')) {
        return <span key={i} className="text-indigo-300">{part}</span>;
      }

      return <span key={i} className="text-gray-200">{part}</span>;
    });
  }, [code]);

  return <code className="leading-relaxed whitespace-pre-wrap select-all font-mono text-xs">{tokens}</code>;
}

interface SshSnippetsManagerProps {
  onExecuteInActive?: (cmd: string) => void;
  onBroadcast?: (cmd: string) => void;
  isLight?: boolean;
}

export default function SshSnippetsManager({
  onExecuteInActive,
  onBroadcast,
  isLight = false,
}: SshSnippetsManagerProps) {
  const { snippets, addSnippet, removeSnippet, updateSnippet, addAuditLog } = useSshStore();
  const { activeConnectionId, connections, connectedServers } = useConnectionStore();
  const activeServer = connections.find(c => c.id === activeConnectionId);

  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // New / Edit modal
  const [editingSnippet, setEditingSnippet] = useState<SshSnippet | null>(null);
  const [isNew, setIsNew] = useState(false);

  // Execution Runner & Output Drawer State
  const [activeExecSnippet, setActiveExecSnippet] = useState<SshSnippet | null>(null);
  const [isExecuting, setIsExecuting] = useState(false);
  const [execResult, setExecResult] = useState<{
    stdout: string;
    stderr: string;
    exitCode: number;
    durationMs: number;
    targetServer: string;
  } | null>(null);
  const [broadcastResults, setBroadcastResults] = useState<Array<{
    serverId: string;
    serverName: string;
    exitCode: number;
    stdout: string;
    stderr: string;
  }> | null>(null);
  const [isBroadcasting, setIsBroadcasting] = useState(false);
  const [showDrawer, setShowDrawer] = useState(false);
  const [drawerMinimized, setDrawerMinimized] = useState(false);
  const [drawerCopied, setDrawerCopied] = useState(false);
  const [runnerError, setRunnerError] = useState<string | null>(null);

  const filteredSnippets = snippets.filter(s => {
    const matchesCategory = activeCategory === 'all' || s.category === activeCategory;
    const matchesSearch = s.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      s.command.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (s.description && s.description.toLowerCase().includes(searchQuery.toLowerCase()));
    return matchesCategory && matchesSearch;
  });

  const handleCopy = (s: SshSnippet) => {
    navigator.clipboard.writeText(s.command);
    setCopiedId(s.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleExecute = async (s: SshSnippet) => {
    if (onExecuteInActive) {
      onExecuteInActive(s.command);
    }

    if (!activeConnectionId) {
      setRunnerError('No remote server connected. Please connect to a server in Fleet to run snippets remotely.');
      setActiveExecSnippet(s);
      setShowDrawer(true);
      return;
    }

    setRunnerError(null);
    setActiveExecSnippet(s);
    setIsExecuting(true);
    setShowDrawer(true);
    setDrawerMinimized(false);
    setBroadcastResults(null);

    const startTime = performance.now();
    try {
      const res = await sshExec(activeConnectionId, s.command);
      const durationMs = Math.round(performance.now() - startTime);
      setExecResult({
        stdout: res.stdout || '',
        stderr: res.stderr || '',
        exitCode: res.exit_code,
        durationMs,
        targetServer: activeServer?.name || activeServer?.host || 'server',
      });

      addAuditLog({
        action: 'Executed Snippet',
        host: activeServer?.host || 'server',
        username: activeServer?.username || 'root',
        status: res.exit_code === 0 ? 'success' : 'failed',
        details: `Ran snippet "${s.title}" (exit ${res.exit_code}) in ${durationMs}ms`,
      });
    } catch (err: any) {
      const durationMs = Math.round(performance.now() - startTime);
      setExecResult({
        stdout: '',
        stderr: err?.message || String(err),
        exitCode: -1,
        durationMs,
        targetServer: activeServer?.name || activeServer?.host || 'server',
      });
    } finally {
      setIsExecuting(false);
    }
  };

  const handleBroadcast = async (s: SshSnippet) => {
    if (onBroadcast) {
      onBroadcast(s.command);
    }

    const targetList = connections.filter(c => connectedServers?.has(c.id));
    if (targetList.length === 0) {
      if (activeConnectionId && activeServer) {
        targetList.push(activeServer);
      } else {
        setRunnerError('No connected servers found to broadcast to. Please connect to a server first.');
        setActiveExecSnippet(s);
        setShowDrawer(true);
        return;
      }
    }

    setRunnerError(null);
    setActiveExecSnippet(s);
    setIsBroadcasting(true);
    setShowDrawer(true);
    setDrawerMinimized(false);
    setExecResult(null);

    const results: Array<{
      serverId: string;
      serverName: string;
      exitCode: number;
      stdout: string;
      stderr: string;
    }> = [];

    for (const server of targetList) {
      try {
        const res = await sshExec(server.id, s.command);
        results.push({
          serverId: server.id,
          serverName: server.name || server.host,
          exitCode: res.exit_code,
          stdout: res.stdout || '',
          stderr: res.stderr || '',
        });
      } catch (err: any) {
        results.push({
          serverId: server.id,
          serverName: server.name || server.host,
          exitCode: -1,
          stdout: '',
          stderr: err?.message || String(err),
        });
      }
    }

    setBroadcastResults(results);
    setIsBroadcasting(false);

    addAuditLog({
      action: 'Broadcasted Snippet',
      host: `${targetList.length} Servers`,
      username: 'broadcast',
      status: 'success',
      details: `Broadcasted command "${s.title}" across ${targetList.length} server(s)`,
    });
  };

  const handleSaveModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSnippet || !editingSnippet.title.trim() || !editingSnippet.command.trim()) return;

    if (isNew) {
      addSnippet(editingSnippet);
    } else {
      updateSnippet(editingSnippet.id, editingSnippet);
    }
    setEditingSnippet(null);
  };

  return (
    <div className="flex flex-col h-full w-full bg-[#1e1e2e]/90 text-gray-200 select-none overflow-hidden font-sans">
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 bg-[#181825] border-b border-white/[0.08]">
        <div>
          <h2 className="text-base font-semibold text-white flex items-center space-x-2">
            <Terminal className="w-5 h-5 text-emerald-400" />
            <span>DevOps Command Snippets & Broadcaster</span>
          </h2>
          <p className="text-xs text-gray-400 mt-0.5">
            1-click run common diagnostics or broadcast commands across open SSH sessions
          </p>
        </div>

        <div className="flex items-center space-x-2.5">
          <input
            type="text"
            placeholder="Search commands..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="px-3 py-1.5 rounded-xl bg-white/5 border border-white/10 text-xs text-white placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 w-44"
          />

          <button
            onClick={() => {
              setIsNew(true);
              setEditingSnippet({
                id: `snip-${Date.now()}`,
                title: '',
                command: '',
                category: 'system',
                description: '',
              });
            }}
            className="flex items-center space-x-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium shadow-md transition-all active:scale-95 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>New Snippet</span>
          </button>
        </div>
      </div>

      {/* Categories */}
      <div className="flex items-center space-x-1.5 px-6 py-2.5 bg-[#181825]/60 border-b border-white/[0.06] text-xs overflow-x-auto">
        <span className="text-gray-400 mr-1 font-medium">Category:</span>
        {['all', 'system', 'docker', 'network', 'storage', 'security', 'database'].map(cat => (
          <button
            key={cat}
            onClick={() => setActiveCategory(cat)}
            className={`px-3 py-1 rounded-lg font-medium transition-colors cursor-pointer capitalize shrink-0 ${
              activeCategory === cat
                ? 'bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 font-semibold'
                : 'text-gray-400 hover:text-white hover:bg-white/5'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Snippets Grid */}
      <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 md:grid-cols-2 gap-4">
        {filteredSnippets.length === 0 ? (
          <div className="col-span-full flex flex-col items-center justify-center h-64 text-center text-gray-400">
            <Terminal className="w-12 h-12 text-gray-600 mb-3" />
            <p className="text-sm font-medium text-gray-300">No snippets found</p>
          </div>
        ) : (
          filteredSnippets.map(s => {
            const Icon = CATEGORY_ICONS[s.category] || Terminal;
            return (
              <div
                key={s.id}
                className="p-4 rounded-2xl bg-[#181825] border border-white/[0.08] hover:border-white/[0.15] transition-all flex flex-col justify-between space-y-3 shadow-sm"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                      <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-400">
                        <Icon className="w-4 h-4" />
                      </div>
                      <h4 className="text-sm font-semibold text-white">{s.title}</h4>
                    </div>

                    <div className="flex items-center space-x-1">
                      <button
                        onClick={() => {
                          setIsNew(false);
                          setEditingSnippet({ ...s });
                        }}
                        className="p-1 rounded-lg hover:bg-white/10 text-gray-400 hover:text-white transition-colors cursor-pointer"
                        title="Edit snippet"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => removeSnippet(s.id)}
                        className="p-1 rounded-lg hover:bg-rose-500/20 text-gray-400 hover:text-rose-300 transition-colors cursor-pointer"
                        title="Delete snippet"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {s.description && (
                    <p className="text-xs text-gray-400 mt-1 line-clamp-2">{s.description}</p>
                  )}

                  <div className="mt-2.5 p-3 rounded-xl bg-[#0d0e17] border border-white/10 shadow-inner overflow-x-auto">
                    <HighlightedCommand code={s.command} />
                  </div>
                </div>

                {/* Bottom Action Buttons */}
                <div className="pt-2 border-t border-white/5 flex items-center justify-between">
                  <button
                    onClick={() => handleCopy(s)}
                    className="flex items-center space-x-1 text-xs text-gray-400 hover:text-white cursor-pointer"
                  >
                    {copiedId === s.id ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedId === s.id ? 'Copied' : 'Copy'}</span>
                  </button>

                  <div className="flex items-center space-x-2">
                    <button
                      onClick={() => handleBroadcast(s)}
                      disabled={isExecuting || isBroadcasting}
                      className="flex items-center space-x-1 px-2.5 py-1 rounded-xl bg-purple-600/20 hover:bg-purple-600/30 text-purple-300 border border-purple-500/30 text-xs transition-colors cursor-pointer disabled:opacity-50"
                      title="Broadcast command across connected servers"
                    >
                      {isBroadcasting && activeExecSnippet?.id === s.id ? (
                        <RefreshCw className="w-3 h-3 animate-spin" />
                      ) : (
                        <Radio className="w-3 h-3" />
                      )}
                      <span>Broadcast</span>
                    </button>

                    <button
                      onClick={() => handleExecute(s)}
                      disabled={isExecuting || isBroadcasting}
                      className="flex items-center space-x-1 px-3 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium transition-all shadow-sm cursor-pointer disabled:opacity-50"
                      title="Execute remotely on active server"
                    >
                      {isExecuting && activeExecSnippet?.id === s.id ? (
                        <RefreshCw className="w-3 h-3 animate-spin" />
                      ) : (
                        <Play className="w-3 h-3" />
                      )}
                      <span>Run</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Execution Console Drawer */}
      {showDrawer && (
        <div className={`border-t border-white/10 bg-[#14141e] shadow-2xl transition-all flex flex-col shrink-0 ${
          drawerMinimized ? 'h-10' : 'h-64'
        }`}>
          {/* Drawer Header Bar */}
          <div className="flex items-center justify-between px-4 py-2 bg-[#181825] border-b border-white/[0.08] text-xs">
            <div className="flex items-center space-x-2 min-w-0">
              <Terminal className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="font-semibold text-white truncate">
                {activeExecSnippet ? `Output: ${activeExecSnippet.title}` : 'Command Runner Console'}
              </span>
              {isExecuting && (
                <span className="flex items-center space-x-1 px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300 text-[10px]">
                  <RefreshCw className="w-3 h-3 animate-spin" />
                  <span>Executing...</span>
                </span>
              )}
              {isBroadcasting && (
                <span className="flex items-center space-x-1 px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-300 text-[10px]">
                  <RefreshCw className="w-3 h-3 animate-spin" />
                  <span>Broadcasting across servers...</span>
                </span>
              )}
              {execResult && !isExecuting && (
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold ${
                  execResult.exitCode === 0
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                    : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                }`}>
                  Exit: {execResult.exitCode} ({execResult.durationMs}ms)
                </span>
              )}
              {execResult && (
                <span className="text-[10px] text-gray-400 font-mono">
                  [{execResult.targetServer}]
                </span>
              )}
            </div>

            <div className="flex items-center space-x-1 shrink-0">
              {activeExecSnippet && (
                <button
                  onClick={() => handleExecute(activeExecSnippet)}
                  disabled={isExecuting || isBroadcasting}
                  className="px-2 py-1 rounded-lg bg-emerald-600/30 hover:bg-emerald-600/50 text-emerald-300 text-[11px] font-medium transition-colors flex items-center space-x-1 cursor-pointer disabled:opacity-50"
                  title="Re-run snippet"
                >
                  <RefreshCw className={`w-3 h-3 ${isExecuting ? 'animate-spin' : ''}`} />
                  <span>Re-run</span>
                </button>
              )}
              {(execResult?.stdout || execResult?.stderr) && (
                <button
                  onClick={() => {
                    const text = (execResult.stdout || '') + (execResult.stderr ? '\n' + execResult.stderr : '');
                    navigator.clipboard.writeText(text);
                    setDrawerCopied(true);
                    setTimeout(() => setDrawerCopied(false), 2000);
                  }}
                  className="p-1 rounded-lg hover:bg-white/10 text-gray-400 hover:text-white transition-colors cursor-pointer"
                  title="Copy console output"
                >
                  {drawerCopied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              )}
              <button
                onClick={() => setDrawerMinimized(!drawerMinimized)}
                className="p-1 rounded-lg hover:bg-white/10 text-gray-400 hover:text-white transition-colors cursor-pointer"
                title={drawerMinimized ? 'Expand drawer' : 'Minimize drawer'}
              >
                {drawerMinimized ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
              <button
                onClick={() => {
                  setShowDrawer(false);
                  setExecResult(null);
                  setBroadcastResults(null);
                  setRunnerError(null);
                }}
                className="p-1 rounded-lg hover:bg-white/10 text-gray-400 hover:text-white transition-colors cursor-pointer"
                title="Close console drawer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Drawer Body */}
          {!drawerMinimized && (
            <div className="flex-1 overflow-y-auto p-3 font-mono text-xs bg-[#0c0d14] text-gray-300 space-y-2 select-text">
              {runnerError && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-300 text-xs flex items-center space-x-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{runnerError}</span>
                </div>
              )}

              {isExecuting && (
                <div className="flex items-center space-x-2 text-gray-400 p-2">
                  <RefreshCw className="w-4 h-4 animate-spin text-emerald-400" />
                  <span>Running command on {activeServer?.name || activeServer?.host || 'server'}...</span>
                </div>
              )}

              {execResult && (
                <div className="space-y-2">
                  <div className="text-[11px] text-gray-500 pb-1 border-b border-white/5 flex items-center space-x-2">
                    <span className="text-emerald-400">$</span>
                    <span className="text-white">{activeExecSnippet?.command}</span>
                  </div>
                  {execResult.stdout && (
                    <pre className="text-emerald-300/90 whitespace-pre-wrap leading-relaxed">{execResult.stdout}</pre>
                  )}
                  {execResult.stderr && (
                    <pre className="text-rose-400/90 whitespace-pre-wrap leading-relaxed">{execResult.stderr}</pre>
                  )}
                  {!execResult.stdout && !execResult.stderr && (
                    <div className="text-gray-500 italic text-[11px]">(Command produced no output)</div>
                  )}
                </div>
              )}

              {broadcastResults && (
                <div className="space-y-3">
                  <div className="text-[11px] text-gray-400 font-semibold border-b border-white/5 pb-1">
                    Broadcast Results ({broadcastResults.length} servers):
                  </div>
                  {broadcastResults.map((r, i) => (
                    <div key={i} className="p-2.5 rounded-xl bg-black/40 border border-white/5 space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-white">{r.serverName}</span>
                        <span className={`px-1.5 py-0.2 rounded text-[10px] ${
                          r.exitCode === 0 ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                        }`}>
                          exit {r.exitCode}
                        </span>
                      </div>
                      {r.stdout && <pre className="text-emerald-300 text-[11px] whitespace-pre-wrap">{r.stdout}</pre>}
                      {r.stderr && <pre className="text-rose-400 text-[11px] whitespace-pre-wrap">{r.stderr}</pre>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Edit / Add Modal */}
      {editingSnippet && (
        <div 
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in"
          onClick={() => setEditingSnippet(null)}
        >
          <div 
            className="bg-[#181825] border border-white/20 rounded-3xl w-full max-w-lg p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h3 className="text-base font-semibold text-white flex items-center space-x-2">
                <Terminal className="w-5 h-5 text-emerald-400" />
                <span>{isNew ? 'Create New Snippet' : 'Edit Snippet'}</span>
              </h3>
              <button onClick={() => setEditingSnippet(null)} className="text-gray-400 hover:text-white cursor-pointer">✕</button>
            </div>

            <form onSubmit={handleSaveModal} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-gray-300 mb-1">Snippet Title</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Restart Docker Engine"
                  value={editingSnippet.title}
                  onChange={e => setEditingSnippet({ ...editingSnippet, title: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-300 mb-1">Category</label>
                <select
                  value={editingSnippet.category}
                  onChange={e => setEditingSnippet({ ...editingSnippet, category: e.target.value as any })}
                  className="w-full px-3 py-2 rounded-xl bg-[#11111b] border border-white/10 text-white text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="system">System (OS, Memory, CPU)</option>
                  <option value="docker">Docker Containers</option>
                  <option value="network">Network & Ports</option>
                  <option value="storage">Storage & Disks</option>
                  <option value="security">Security & Firewall</option>
                  <option value="database">Database Services</option>
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-gray-300">Command String</label>
                  <span className="text-[10px] text-emerald-400 font-mono">Bash / Shell Syntax</span>
                </div>
                <div className="h-28 rounded-xl border border-white/10 overflow-hidden bg-[#0d0e17] shadow-inner">
                  <Editor
                    height="100%"
                    language="shell"
                    theme="vs-dark"
                    value={editingSnippet.command}
                    onChange={val => setEditingSnippet({ ...editingSnippet, command: val || '' })}
                    options={{
                      fontSize: 12,
                      wordWrap: 'on',
                      minimap: { enabled: false },
                      scrollBeyondLastLine: false,
                      automaticLayout: true,
                      fontFamily: "'JetBrains Mono', 'Fira Code', 'Menlo', 'Monaco', 'Consolas', monospace",
                      lineNumbers: 'off',
                      renderWhitespace: 'selection',
                      padding: { top: 8, bottom: 8 },
                    }}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-300 mb-1">Description (Optional)</label>
                <input
                  type="text"
                  placeholder="What does this command do?"
                  value={editingSnippet.description || ''}
                  onChange={e => setEditingSnippet({ ...editingSnippet, description: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-white text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="flex items-center justify-end space-x-2 pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setEditingSnippet(null)}
                  className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-gray-300 text-xs font-medium transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium shadow-md transition-all cursor-pointer"
                >
                  Save Snippet
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
