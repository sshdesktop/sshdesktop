import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { 
  Cloud, Bell, LogOut, Settings, ShieldCheck, Terminal, Cpu, MemoryStick,
  Palette, Sun, Moon, Minimize2, Eye, EyeOff, Server, ChevronDown, Check, Plus, X, Lock,
  Trash2, Search, Key, Upload, FileCode, ArrowRight, Shield, Globe, RefreshCw,
  Folder, Activity, Container, Database, HardDrive, Flame, ScrollText, Package,
  Users, Clock, StickyNote, Variable, KeyRound, Compass, Send, LayoutGrid, Monitor, Workflow,
  Columns, SplitSquareVertical, Layers, HelpCircle, Rocket
} from 'lucide-react';
import { useConnectionStore, useSettingsStore, useWindowStore, useTelemetryStore, useNotificationStore } from '../lib/store';
import { useWindowManager } from '../lib/hooks/useWindowManager';
import { useUserPrivilege, triggerSudoAuthModal } from '../lib/permissions';
import { isTauri, pickKeyFile, sshConfigSaveHost } from '../lib/tauri-bridge';
import {
  detectSshKeyMetadata,
  getSupportedSshKeyFormatsLabel,
  readAndValidateUploadedSshKeyFile,
} from '../lib/ssh-key-utils';
import { SshDesktopLogo } from '../components/SshDesktopLogo';
import { MainWindowControls } from '../components/MainWindowControls';
import OnboardingGuideModal from '../components/OnboardingGuideModal';
import { notifyError } from '../components/alert-utils';
import { clampTelemetryMetric } from './dock-utils';
import { checkForUpdates, getCachedUpdateResult, UpdateCheckResult } from '../lib/update-checker';
import { ensureHostKeyVerified } from '../lib/host-key-verify';

const TASKBAR_ICONS: Record<string, React.ElementType> = {
  automation: Workflow,
  ssl: ShieldCheck,
  terminal: Terminal,
  files: Folder,
  editor: FileCode,
  ssh: KeyRound,
  browser: Compass,
  api: Send,
  monitor: Monitor,
  processes: Activity,
  services: Server,
  docker: Container,
  logs: ScrollText,
  env: Variable,
  database: Database,
  disks: HardDrive,
  network: Globe,
  firewall: Flame,
  packages: Package,
  users: Users,
  cron: Clock,
  security: Shield,
  notes: StickyNote,
  settings: Settings,
};

function getTaskbarIcon(appId: string): React.ElementType {
  return TASKBAR_ICONS[appId] || Terminal;
}

export default function Taskbar({ 
  onOpenWallpapers, 
  onLockScreen,
  onToggleLauncher,
}: { 
  onOpenWallpapers?: () => void;
  onLockScreen?: () => void;
  onToggleLauncher?: () => void;
}) {
  const { 
    activeConnectionId, 
    connections, 
    connectedServers,
    setActive, 
    disconnect, 
    connect, 
    addConnection, 
    updateConnection,
    removeConnection 
  } = useConnectionStore();
  const { theme, updateSettings } = useSettingsStore();
  const { minimizeAllWindows, windows, closeWindow, minimizeWindow, restoreWindow, focusWindow, bringToFront } = useWindowStore();
  const notifications = useNotificationStore(s => s.notifications);
  const unreadAlertsCount = notifications.filter(n => !n.read).length;
  const { openApp } = useWindowManager();
  const {
    isRoot,
    hasSudo,
    sudoType,
    isSudoAuthenticated,
    isDeactivated,
    deactivateSudo,
    activateSudo,
    username: loggedInUsername,
  } = useUserPrivilege();

  const [time, setTime] = useState('');
  const [showAppleMenu, setShowAppleMenu] = useState(false);
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [showLayoutMenu, setShowLayoutMenu] = useState(false);
  const layoutMenuRef = useRef<HTMLDivElement | null>(null);
  const [showAddServerModal, setShowAddServerModal] = useState(false);
  const [modalTab, setModalTab] = useState<'saved' | 'new'>('saved');
  const [isConnecting, setIsConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);

  // Search & Credential Prompt State
  const [serverSearchQuery, setServerSearchQuery] = useState('');
  const [promptConn, setPromptConn] = useState<any | null>(null);
  const [promptPassword, setPromptPassword] = useState('');
  const [showPromptPassword, setShowPromptPassword] = useState(false);
  const [promptKeyPath, setPromptKeyPath] = useState('');
  const [promptSaveCredentials, setPromptSaveCredentials] = useState(true);
  const [saveNewServerCredentials, setSaveNewServerCredentials] = useState(true);

  // New server form state
  const [authMethod, setAuthMethod] = useState<'password' | 'key'>('password');
  const [showPassword, setShowPassword] = useState(false);
  const [uploadedKeyFile, setUploadedKeyFile] = useState<{ name: string; size: string; content: string } | null>(null);
  const keyFileInputRef = useRef<HTMLInputElement | null>(null);

  const [newServerForm, setNewServerForm] = useState({
    name: '',
    host: '',
    port: 22,
    username: '',
    password: '',
    privateKeyPath: '',
    keepalive_interval_sec: 15,
    proxy_jump: '',
    group: 'Servers',
    tags: '',
    saveToSshConfig: true,
  });

  const cpuUsage = useTelemetryStore(s => s.cpu);
  const ramUsage = useTelemetryStore(s => s.ramPct);

  // Live Clock
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setTime(now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }));
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  // Software Release & Update Notification
  const [availableUpdate, setAvailableUpdate] = useState<UpdateCheckResult | null>(() => {
    const cached = getCachedUpdateResult();
    return cached && cached.hasUpdate && !cached.isSnoozed && !cached.isSkipped ? cached : null;
  });

  useEffect(() => {
    const handleUpdate = (e: any) => {
      if (e.detail?.hasUpdate) {
        setAvailableUpdate(e.detail);
      }
    };
    window.addEventListener('sshdesktop:update-available', handleUpdate);

    // Fallback check only if startup check has not cached a result yet
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (!getCachedUpdateResult()) {
      timer = setTimeout(() => {
        checkForUpdates(false).then(res => {
          if (res.hasUpdate && !res.isSnoozed && !res.isSkipped) {
            setAvailableUpdate(res);
          }
        }).catch(() => {});
      }, 3500);
    }

    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener('sshdesktop:update-available', handleUpdate);
    };
  }, []);

  // Close Layout Menu on outside click or Escape
  useEffect(() => {
    if (!showLayoutMenu) return;
    const handleDown = (e: MouseEvent) => {
      if (layoutMenuRef.current && !layoutMenuRef.current.contains(e.target as Node)) {
        setShowLayoutMenu(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowLayoutMenu(false);
    };
    document.addEventListener('mousedown', handleDown);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleDown);
      window.removeEventListener('keydown', handleKey);
    };
  }, [showLayoutMenu]);

  const handleSelectKeyFile = async () => {
    const selectedPath = await pickKeyFile();
    if (selectedPath) {
      const meta = detectSshKeyMetadata(selectedPath);
      setNewServerForm(f => ({ ...f, privateKeyPath: selectedPath }));
      setUploadedKeyFile({
        name: `${meta.fileName} [${meta.label}]`,
        size: meta.isContent ? `${selectedPath.length} bytes (In Memory)` : 'Local file',
        content: selectedPath,
      });
    }
  };

  const handleKeyFileUpload = async (file: File) => {
    const res = await readAndValidateUploadedSshKeyFile(file, {
      mode: isTauri() ? 'desktop' : 'web',
    });
    if (!res.valid) {
      notifyError(res.error, res.title, 'SSH');
      return;
    }
    setNewServerForm(f => ({ ...f, privateKeyPath: res.value }));
    setUploadedKeyFile({
      name: `${res.metadata.fileName} [${res.metadata.label}]`,
      size: res.sizeLabel,
      content: res.value,
    });
  };

  const handleConnectNewServer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newServerForm.host.trim() || !newServerForm.username.trim()) return;
    setIsConnecting(true);
    setConnectError(null);
    try {
      const cleanHost = newServerForm.host.trim();
      const cleanUser = newServerForm.username.trim();
      const cleanPort = Number(newServerForm.port) || 22;
      const cleanName = newServerForm.name.trim() || `${cleanUser}@${cleanHost}`;
      const cleanGroup = newServerForm.group.trim() || 'Servers';
      const parsedTags = newServerForm.tags
        .split(',')
        .map(t => t.trim())
        .filter(Boolean);
      const cleanTags = parsedTags.length > 0 ? parsedTags : ['Linux', 'SSH Desktop'];
      const cleanKeepalive = Number(newServerForm.keepalive_interval_sec) || 15;
      const cleanProxyJump = newServerForm.proxy_jump.trim() || undefined;
      const isFilePath = (str?: string) =>
        Boolean(str && !str.includes('\n') && (str.includes('/') || str.includes('\\') || str.endsWith('.pem')));
      const targetId = `server-${Date.now()}`;
      const effectiveKey = newServerForm.privateKeyPath || uploadedKeyFile?.content;
      const targetConfig: any = {
        id: targetId,
        name: cleanName,
        host: cleanHost,
        port: cleanPort,
        username: cleanUser,
        authMethod,
        password: newServerForm.password?.trim() || undefined,
        privateKeyPath: authMethod === 'key' ? effectiveKey : undefined,
        color: '#89b4fa',
        group: cleanGroup,
        tags: cleanTags,
        created_at: Date.now(),
        keepalive_interval_sec: cleanKeepalive,
        proxy_jump: cleanProxyJump,
      };
      const verified = await ensureHostKeyVerified(cleanHost, cleanPort, cleanName);
      if (!verified) {
        return;
      }

      const profileToSave = {
        ...targetConfig,
        password: saveNewServerCredentials ? (newServerForm.password?.trim() || undefined) : undefined,
        privateKeyPath: saveNewServerCredentials && authMethod === 'key' ? targetConfig.privateKeyPath : undefined,
      };
      addConnection(profileToSave);
      if (newServerForm.saveToSshConfig) {
        try {
          const alias = cleanName.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-|-$/g, '') || cleanHost;
          await sshConfigSaveHost({
            host: alias,
            hostname: cleanHost,
            user: cleanUser,
            port: cleanPort,
            identity_file:
              authMethod === 'key' && isFilePath(newServerForm.privateKeyPath)
                ? newServerForm.privateKeyPath.trim()
                : undefined,
            identities_only: false,
          });
        } catch (cfgErr) {
          console.warn('Could not sync host to ~/.ssh/config:', cfgErr);
        }
      }
      await connect(targetId, targetConfig);
      setShowAddServerModal(false);
      setNewServerForm({
        name: '',
        host: '',
        port: 22,
        username: '',
        password: '',
        privateKeyPath: '',
        keepalive_interval_sec: 15,
        proxy_jump: '',
        group: 'Servers',
        tags: '',
        saveToSshConfig: true,
      });
      setUploadedKeyFile(null);
    } catch (err: any) {
      const msg = typeof err === 'string' ? err : err?.message || 'Failed to connect to server';
      setConnectError(msg);
      notifyError(msg, 'Connection Failed', 'SSH');
    } finally {
      setIsConnecting(false);
    }
  };

  const handleQuickConnectSaved = async (connId: string) => {
    setConnectError(null);
    const target = connections.find(c => c.id === connId);
    if (!target) return;

    const isKeyAuth = target.authMethod === 'key' || (target as any).auth_method === 'key';
    const hasKey = target.privateKeyPath || (target as any).private_key_path;
    const hasPassword = Boolean(target.password);

    if (isKeyAuth && !hasKey) {
      setPromptConn(target);
      setPromptPassword('');
      setPromptKeyPath('');
      return;
    }

    if (!isKeyAuth && !hasPassword) {
      setPromptConn(target);
      setPromptPassword('');
      setPromptKeyPath('');
      return;
    }

    setIsConnecting(true);
    try {
      const verified = await ensureHostKeyVerified(
        target.host,
        Number(target.port) || 22,
        target.name || target.host,
      );
      if (!verified) {
        return;
      }
      await connect(connId, target);
      setShowAddServerModal(false);
    } catch (err: any) {
      const msg = typeof err === 'string' ? err : err?.message || 'Failed to connect to saved server';
      setConnectError(msg);
      notifyError(msg, `Server Unreachable (${target.name || target.host})`, 'SSH');
    } finally {
      setIsConnecting(false);
    }
  };

  const handlePromptConnect = async () => {
    if (!promptConn) return;
    setIsConnecting(true);
    setConnectError(null);
    try {
      const effectiveConfig = {
        ...promptConn,
        password: promptPassword || promptConn.password,
        privateKeyPath: promptKeyPath || promptConn.privateKeyPath,
      };
      const verified = await ensureHostKeyVerified(
        promptConn.host,
        Number(promptConn.port) || 22,
        promptConn.name || promptConn.host,
      );
      if (!verified) {
        return;
      }
      if (promptSaveCredentials) {
        const toSave = {
          ...effectiveConfig,
          privateKeyPath: effectiveConfig.privateKeyPath,
        };
        updateConnection(promptConn.id, toSave);
      }
      await connect(promptConn.id, effectiveConfig);
      setPromptConn(null);
      setShowAddServerModal(false);
    } catch (err: any) {
      const msg = typeof err === 'string' ? err : err?.message || 'Authentication failed';
      setConnectError(msg);
      notifyError(msg, `Connection Failed (${promptConn.name || promptConn.host})`, 'SSH');
    } finally {
      setIsConnecting(false);
    }
  };

  const handleDeleteProfile = (connId: string, profileName: string) => {
    setConfirmAction({
      isOpen: true,
      title: 'Delete Connection Profile',
      message: `Are you sure you want to delete profile "${profileName}"? Saved credentials will be removed.`,
      confirmLabel: 'Delete Profile',
      onConfirm: () => {
        removeConnection(connId);
        setConfirmAction(null);
      },
    });
  };

  const handleDisconnectServer = async (connId: string, connName: string) => {
    setConfirmAction({
      isOpen: true,
      title: 'Disconnect Server',
      message: `Are you sure you want to disconnect from server "${connName}"? Open windows for this server will be closed.`,
      confirmLabel: 'Disconnect Server',
      onConfirm: async () => {
        windows.filter(w => w.serverId === connId).forEach(w => closeWindow(w.id));
        await disconnect(connId);
        const remaining = Array.from(connectedServers.keys()).filter(id => id !== connId);
        if (remaining.length > 0) {
          setActive(remaining[0]);
        }
        setConfirmAction(null);
      },
    });
  };

  const isLight = theme === 'light';

  return (
    <div 
      data-tauri-drag-region
      className={`taskbar-bar fixed top-0 left-0 w-full h-8 backdrop-blur-xl border-b flex items-center justify-between px-2.5 z-[999999] text-xs window-drag select-none shadow-sm ${
      isLight ? 'bg-white/85 text-slate-800 border-black/10' : 'bg-[#14141e]/90 text-gray-300 border-white/[0.08]'
    }`}>
      {/* LEFT SECTION: Start Button & Brand Logo */}
      <div className="flex items-center space-x-2 window-no-drag shrink-0 pl-1 select-none">
        <button
          onClick={onToggleLauncher}
          className={`flex items-center space-x-1.5 px-2 py-1 rounded-md transition-all cursor-pointer group ${
            isLight
              ? 'hover:bg-black/10 active:bg-black/15 text-slate-800'
              : 'hover:bg-white/10 active:bg-white/15 text-white/95'
          }`}
          title="Start Menu / Applications Launchpad (Click to open all apps)"
        >
          <SshDesktopLogo className="w-4 h-4 text-blue-400 group-hover:scale-110 transition-transform" />
          <span className="font-bold text-xs tracking-tight font-sans">SSH Desktop</span>
          <span className="text-[10px] bg-blue-500/20 text-blue-300 px-1.5 py-0.2 rounded font-sans font-medium hidden sm:inline-block border border-blue-400/20">
            Start
          </span>
        </button>

        {/* Getting Started Guide & Tour Trigger */}
        <button
          onClick={() => setShowGuideModal(true)}
          className={`p-1 rounded-md transition-all cursor-pointer ${
            isLight ? 'hover:bg-black/10 text-slate-600' : 'hover:bg-white/10 text-blue-400 hover:text-blue-300'
          }`}
          title="Getting Started Guide & Interactive Tour (https://sshdesktop.com)"
        >
          <HelpCircle className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Center Draggable Spacer */}
      <div className="flex-1 h-full min-w-4 window-drag" />

      {/* Right System Tray */}
      <div className="flex items-center space-x-3 window-no-drag font-mono text-[11px] shrink-0">
        {/* Connected Servers Horizontal Tab Bar with + button */}
        <div className="flex items-center space-x-1 max-w-lg overflow-x-auto scrollbar-none py-0.5">
          {(() => {
            const connectedList = connections.filter(c => connectedServers?.has(c.id));
            const displayServers = connectedList.length > 0 
              ? connectedList 
              : (activeConnectionId ? connections.filter(c => c.id === activeConnectionId) : []);

            return displayServers.map(c => {
              const isActive = c.id === activeConnectionId;
              return (
                <div
                  key={c.id}
                  onClick={async () => {
                    if (c.id === activeConnectionId) return;
                    if (!connectedServers?.has(c.id)) {
                      try {
                        const verified = await ensureHostKeyVerified(
                          c.host,
                          Number(c.port) || 22,
                          c.name || c.host,
                        );
                        if (!verified) {
                          return;
                        }
                        await connect(c.id, c);
                      } catch (err: any) {
                        const msg = typeof err === 'string'
                          ? err
                          : err?.message || `Server '${c.name || c.host}' is inactive or unreachable.`;
                        notifyError(msg, `Cannot Connect (${c.name || c.host})`, 'SSH');
                        setConnectError(msg);
                        setModalTab('saved');
                        setShowAddServerModal(true);
                        return;
                      }
                    }
                    setActive(c.id);
                  }}
                  className={`flex items-center space-x-1.5 px-2.5 py-1 rounded-lg text-xs font-sans transition-all cursor-pointer select-none group shrink-0 ${
                    isActive
                      ? 'bg-blue-600 text-white font-semibold shadow-sm'
                      : isLight
                      ? 'bg-black/5 text-slate-700 hover:text-slate-900 hover:bg-black/10 border border-black/5'
                      : 'bg-white/5 text-gray-300 hover:text-white hover:bg-white/10 border border-white/5'
                  }`}
                  title={`Active Server: ${c.username}@${c.host}:${c.port}`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${isActive ? 'bg-emerald-300 animate-pulse' : 'bg-gray-400'}`} />
                  <span className="truncate max-w-[120px]">{c.name || c.host}</span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDisconnectServer(c.id, c.name || c.host);
                    }}
                    className="opacity-0 group-hover:opacity-100 hover:text-red-400 p-0.5 rounded transition-opacity"
                    title="Disconnect server tab"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                </div>
              );
            });
          })()}

          {/* Plus button to open centered Connect Server modal */}
          <button
            onClick={() => {
              setConnectError(null);
              setModalTab(connections.length > 0 ? 'saved' : 'new');
              setShowAddServerModal(true);
            }}
            className="flex items-center justify-center w-6 h-6 rounded-lg bg-blue-600/20 hover:bg-blue-600/50 text-blue-300 hover:text-white border border-blue-400/30 transition-all cursor-pointer shadow-sm active:scale-90 shrink-0"
            title="Connect another Linux server (+)"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Administrator / Sudo Privilege Status Badge */}
        {activeConnectionId && (
          <button
            onClick={() => {
              if (isRoot) return;
              if (isSudoAuthenticated) {
                deactivateSudo();
                return;
              }
              if (sudoType === 'passwordless' && isDeactivated) {
                activateSudo();
                return;
              }
              triggerSudoAuthModal({
                actionName: 'Activate Sudo Administrator Rights',
                appName: 'SSH Desktop Sudo Elevation',
                onSuccess: () => activateSudo(),
              });
            }}
            className={`flex items-center space-x-1 px-2 py-0.5 rounded-lg text-[10px] font-sans font-semibold transition-all cursor-pointer border shrink-0 ${
              isRoot
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                : isSudoAuthenticated
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/25'
                : hasSudo
                ? 'bg-rose-500/10 text-rose-300 border-rose-500/25 hover:bg-rose-500/20 shadow-sm'
                : 'bg-white/5 text-gray-400 border-white/10 hover:bg-white/10'
            }`}
            title={
              isRoot
                ? 'Logged in as Root Administrator'
                : isSudoAuthenticated
                ? 'Sudo: Active — Click to deactivate sudo for this server'
                : hasSudo
                ? 'Sudo: Deactive — Click to activate sudo for this server'
                : 'No Sudo (Standard User) — Click to check or unlock sudo'
            }
          >
            {isRoot ? (
              <>
                <ShieldCheck className="w-3 h-3 text-amber-400" />
                <span className="hidden sm:inline">Root</span>
              </>
            ) : isSudoAuthenticated ? (
              <>
                <ShieldCheck className="w-3 h-3 text-emerald-400" />
                <span className="hidden sm:inline">Sudo: Active</span>
              </>
            ) : hasSudo ? (
              <>
                <Key className="w-3 h-3 text-rose-400" />
                <span className="hidden sm:inline">Sudo: Deactive</span>
              </>
            ) : (
              <>
                <Key className="w-3 h-3 text-gray-400" />
                <span className="hidden sm:inline">No Sudo</span>
              </>
            )}
          </button>
        )}

        {/* Release Update Available Badge */}
        {availableUpdate && (
          <button
            onClick={() => {
              window.dispatchEvent(new CustomEvent('sshdesktop:open-update-modal', {
                detail: { manifest: availableUpdate.manifest }
              }));
            }}
            className="flex items-center space-x-1.5 px-2.5 py-0.5 rounded-lg text-[10px] font-sans font-bold bg-gradient-to-r from-blue-600/30 via-purple-600/30 to-blue-600/30 hover:from-blue-600/50 hover:to-purple-600/50 text-white border border-blue-400/40 shadow-sm animate-pulse cursor-pointer shrink-0 transition-all active:scale-95"
            title={`New Release Available: v${availableUpdate.latestVersion} (Click to inspect changelog & download)`}
          >
            <Rocket className="w-3 h-3 text-cyan-300" />
            <span className="hidden sm:inline">Update: v{availableUpdate.latestVersion}</span>
          </button>
        )}

        {/* Live Gauges */}
        <div className="flex items-center space-x-1 text-blue-400" title="Live CPU Utilization">
          <Cpu className="w-3 h-3" />
          <span>{clampTelemetryMetric(cpuUsage)}%</span>
        </div>
        <div className="flex items-center space-x-1 text-purple-400" title="Live Memory Utilization">
          <MemoryStick className="w-3 h-3" />
          <span>{clampTelemetryMetric(ramUsage)}%</span>
        </div>

        {/* Theme Quick Toggle */}
        <button
          onClick={() => updateSettings({ theme: theme === 'dark' ? 'light' : 'dark' })}
          className="p-1 rounded hover:bg-white/10 text-gray-300 hover:text-amber-300 transition-colors"
          title={`Switch to ${theme === 'dark' ? 'Light Mode' : 'Dark Mode'}`}
        >
          {theme === 'dark' ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-blue-400" />}
        </button>

        {/* Window Layouts Menu Button */}
        <div className="relative" ref={layoutMenuRef}>
          <button
            onClick={() => setShowLayoutMenu(!showLayoutMenu)}
            className={`p-1 rounded transition-colors flex items-center space-x-1 cursor-pointer ${
              showLayoutMenu ? 'bg-blue-600 text-white' : 'hover:bg-white/10 text-gray-300 hover:text-white'
            }`}
            title="Window Layouts & Workspace Arrangement"
          >
            <LayoutGrid className="w-3.5 h-3.5 text-emerald-400" />
            <span className="font-sans text-[10px] hidden sm:inline">Layout</span>
          </button>

          {showLayoutMenu && (
            <div className={`absolute right-0 top-8 w-60 rounded-2xl shadow-[0_20px_50px_rgba(0,0,0,0.8)] border p-2 z-[999999] backdrop-blur-2xl text-xs font-sans animate-in fade-in zoom-in-95 duration-100 ${
              isLight ? 'bg-white/95 border-black/15 text-slate-800' : 'bg-[#181825]/98 border-white/15 text-gray-200'
            }`}>
              <div className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider px-2 py-1">
                Window Arrangement
              </div>

              <button
                onClick={() => { useWindowStore.getState().cascadeWindows(); setShowLayoutMenu(false); }}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-blue-600 hover:text-white flex items-center space-x-2 text-left cursor-pointer transition-colors"
              >
                <SplitSquareVertical className="w-3.5 h-3.5 text-amber-400" />
                <span>Cascade Windows</span>
              </button>

              <button
                onClick={() => { useWindowStore.getState().tileWindowsGrid(); setShowLayoutMenu(false); }}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-blue-600 hover:text-white flex items-center space-x-2 text-left cursor-pointer transition-colors"
              >
                <LayoutGrid className="w-3.5 h-3.5 text-emerald-400" />
                <span>Tile 2x2 Grid Matrix</span>
              </button>

              <button
                onClick={() => { useWindowStore.getState().tileWindowsVertically(); setShowLayoutMenu(false); }}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-blue-600 hover:text-white flex items-center space-x-2 text-left cursor-pointer transition-colors"
              >
                <Columns className="w-3.5 h-3.5 text-blue-400" />
                <span>Tile Side-by-Side</span>
              </button>

              <button
                onClick={() => { useWindowStore.getState().tileWindowsHorizontally(); setShowLayoutMenu(false); }}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-blue-600 hover:text-white flex items-center space-x-2 text-left cursor-pointer transition-colors"
              >
                <Layers className="w-3.5 h-3.5 text-cyan-400" />
                <span>Tile Stacked Rows</span>
              </button>

              <button
                onClick={() => { useWindowStore.getState().rebalanceWindows(); setShowLayoutMenu(false); }}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-blue-600 hover:text-white flex items-center space-x-2 text-left cursor-pointer transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5 text-teal-400" />
                <span>Rebalance to Screen</span>
              </button>

              <div className="my-1.5 border-t border-white/10" />

              <div className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider px-2 py-1">
                Workspace Presets
              </div>

              <button
                onClick={() => { useWindowStore.getState().applyWorkspacePreset('devops'); setShowLayoutMenu(false); }}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-blue-600 hover:text-white flex items-center justify-between text-left cursor-pointer transition-colors"
              >
                <span className="font-medium">DevOps (Terminal + Editor)</span>
                <span className="text-[10px] text-gray-400">50/50</span>
              </button>

              <button
                onClick={() => { useWindowStore.getState().applyWorkspacePreset('sre'); setShowLayoutMenu(false); }}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-blue-600 hover:text-white flex items-center justify-between text-left cursor-pointer transition-colors"
              >
                <span className="font-medium">SRE Matrix (4 Apps)</span>
                <span className="text-[10px] text-gray-400">Quad</span>
              </button>

              <button
                onClick={() => { useWindowStore.getState().applyWorkspacePreset('data_api'); setShowLayoutMenu(false); }}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-blue-600 hover:text-white flex items-center justify-between text-left cursor-pointer transition-colors"
              >
                <span className="font-medium">Database & API Studio</span>
                <span className="text-[10px] text-gray-400">50/50</span>
              </button>

              <button
                onClick={() => { useWindowStore.getState().applyWorkspacePreset('secops'); setShowLayoutMenu(false); }}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-blue-600 hover:text-white flex items-center justify-between text-left cursor-pointer transition-colors"
              >
                <span className="font-medium">SecOps & Firewall</span>
                <span className="text-[10px] text-gray-400">50/50</span>
              </button>
            </div>
          )}
        </div>

        {/* Glance Desktop button */}
        <button
          onClick={() => minimizeAllWindows()}
          className="p-1 rounded hover:bg-white/10 text-gray-400 hover:text-white"
          title="Minimize All Windows"
        >
          <Minimize2 className="w-3.5 h-3.5" />
        </button>

        {/* Notification Center Trigger */}
        <button
          onClick={() => useNotificationStore.getState().toggleNotificationCenter()}
          className="relative p-1 rounded hover:bg-white/10 text-gray-300 hover:text-white transition-colors cursor-pointer"
          title="Notification Center & Alert History"
        >
          <Bell className="w-3.5 h-3.5 text-blue-400" />
          {unreadAlertsCount > 0 && (
            <span className="absolute -top-1 -right-1 min-w-3.5 h-3.5 px-0.5 rounded-full bg-rose-500 text-white text-[8px] font-bold flex items-center justify-center leading-none shadow-sm animate-pulse">
              {unreadAlertsCount > 9 ? '9+' : unreadAlertsCount}
            </span>
          )}
        </button>

        {/* Prominent Log Out Button */}
        <button
          onClick={() => {
            if (activeConnectionId) {
              const currentConn = connections.find(c => c.id === activeConnectionId);
              handleDisconnectServer(activeConnectionId, currentConn?.name || currentConn?.host || 'server');
            }
          }}
          className="flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 hover:text-white border border-rose-500/30 transition-all font-sans cursor-pointer"
          title="Log Out & Disconnect Server"
        >
          <LogOut className="w-3 h-3" />
          <span className="font-semibold text-[11px]">Log Out</span>
        </button>

        {/* Clock */}
        <span className="text-gray-200 font-sans pl-1">{time}</span>

        {/* Window Controls */}
        <div className={`h-4 w-px mx-1 shrink-0 ${isLight ? 'bg-black/10' : 'bg-white/10'}`} />
        <MainWindowControls variant={isLight ? 'light' : 'dark'} />
      </div>

      {/* Centered Connect Another Linux Server Modal */}
      {showAddServerModal && typeof document !== 'undefined' && createPortal(
        <div 
          className="fixed inset-0 bg-black/70 backdrop-blur-md z-[99999] flex items-center justify-center p-4 window-no-drag animate-in fade-in duration-150 select-none"
          onClick={() => setShowAddServerModal(false)}
        >
          <div 
            className="bg-[#1e1e2e]/98 border border-white/20 rounded-3xl w-full max-w-lg p-6 shadow-[0_30px_90px_rgba(0,0,0,0.8)] space-y-4 max-h-[90vh] flex flex-col overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center space-x-2">
                <Server className="w-5 h-5 text-blue-400" />
                <h3 className="font-bold text-base text-white">Server Connections</h3>
              </div>
              <button 
                onClick={() => setShowAddServerModal(false)} 
                className="w-7 h-7 rounded-full bg-white/5 hover:bg-white/15 text-gray-400 hover:text-white flex items-center justify-center transition-colors"
              >
                ✕
              </button>
            </div>

            {/* Segmented Tab Switcher */}
            <div className="flex bg-black/40 p-1 rounded-xl border border-white/10 text-xs">
              <button
                type="button"
                onClick={() => setModalTab('saved')}
                className={`flex-1 py-1.5 rounded-lg flex items-center justify-center space-x-2 transition-all font-medium ${
                  modalTab === 'saved'
                    ? 'bg-blue-600 text-white shadow-md'
                    : 'text-gray-400 hover:text-white'
                }`}
              >
                <Server className="w-3.5 h-3.5" />
                <span>Saved Profiles ({connections.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setModalTab('new')}
                className={`flex-1 py-1.5 rounded-lg flex items-center justify-center space-x-2 transition-all font-medium ${
                  modalTab === 'new'
                    ? 'bg-blue-600 text-white shadow-md'
                    : 'text-gray-400 hover:text-white'
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Connect New Server</span>
              </button>
            </div>

            {/* Error Message */}
            {connectError && (
              <div className="p-2.5 bg-rose-500/15 border border-rose-500/30 rounded-xl text-rose-300 text-xs flex items-center space-x-2">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-400 shrink-0" />
                <span className="flex-1">{connectError}</span>
              </div>
            )}

            {/* Tab 1: Saved Server Profiles */}
            {modalTab === 'saved' && (
              <div className="flex-1 overflow-y-auto space-y-3 pr-1 max-h-[400px]">
                {/* Search Bar */}
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    placeholder="Search saved servers by name, IP, user..."
                    value={serverSearchQuery}
                    onChange={(e) => setServerSearchQuery(e.target.value)}
                    className="w-full bg-[#11111b] border border-white/10 rounded-xl pl-9 pr-8 py-2 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
                  />
                  {serverSearchQuery && (
                    <button
                      onClick={() => setServerSearchQuery('')}
                      className="absolute right-2.5 top-2 text-gray-400 hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Inline Credential Prompt when credentials are missing */}
                {promptConn && (
                  <div className="p-3.5 rounded-2xl bg-blue-600/15 border border-blue-500/40 space-y-3 animate-in fade-in duration-150">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-2">
                        <Lock className="w-4 h-4 text-amber-400" />
                        <span className="font-semibold text-xs text-white">
                          Credentials Required: {promptConn.name || promptConn.host}
                        </span>
                      </div>
                      <button
                        onClick={() => setPromptConn(null)}
                        className="text-gray-400 hover:text-white"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {(promptConn.authMethod === 'key' || (promptConn as any).auth_method === 'key') ? (
                      <div className="space-y-1.5">
                        <label className="text-[11px] text-gray-300 block">Select SSH Private Key</label>
                        <div 
                          onClick={async () => {
                            const p = await pickKeyFile();
                            if (p) setPromptKeyPath(p);
                          }}
                          className="cursor-pointer bg-[#11111b] border border-dashed border-white/20 hover:border-blue-500/60 rounded-xl p-2.5 flex items-center justify-between text-xs"
                        >
                          <div className="flex items-center space-x-2 truncate">
                            <Key className="w-4 h-4 text-blue-400 shrink-0" />
                            <span className="text-gray-300 truncate font-mono text-[11px]">
                              {promptKeyPath
                                ? (detectSshKeyMetadata(promptKeyPath).isContent
                                    ? `Uploaded: ${detectSshKeyMetadata(promptKeyPath).label}`
                                    : promptKeyPath)
                                : 'Click to select key (id_ed25519, .pem, .key...)'}
                            </span>
                          </div>
                          <span className="text-[10px] text-blue-400 shrink-0 font-medium ml-2">Browse</span>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <label className="text-[11px] text-gray-300 block">Password</label>
                        <div className="relative flex items-center">
                          <input
                            type={showPromptPassword ? 'text' : 'password'}
                            autoFocus
                            placeholder="Enter SSH password..."
                            value={promptPassword}
                            onChange={e => setPromptPassword(e.target.value)}
                            onKeyDown={e => { if (e.key === 'Enter') handlePromptConnect(); }}
                            className="w-full bg-[#11111b] border border-white/10 rounded-xl px-3 py-2 pr-9 text-xs text-white focus:outline-none focus:border-blue-500 font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPromptPassword(!showPromptPassword)}
                            className="absolute right-2.5 text-gray-400 hover:text-white"
                          >
                            {showPromptPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between pt-1">
                      <label className="flex items-center space-x-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={promptSaveCredentials}
                          onChange={e => setPromptSaveCredentials(e.target.checked)}
                          className="w-3.5 h-3.5 rounded border-white/20 bg-white/10 text-blue-600 focus:ring-0 cursor-pointer"
                        />
                        <span className="text-[11px] text-gray-300">Save credentials to this profile</span>
                      </label>
                      <button
                        onClick={handlePromptConnect}
                        disabled={isConnecting}
                        className="px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-medium text-xs flex items-center space-x-1.5 transition-colors shadow-sm disabled:opacity-50"
                      >
                        {isConnecting && <RefreshCw className="w-3 h-3 animate-spin" />}
                        <span>Connect</span>
                      </button>
                    </div>
                  </div>
                )}

                {connections.length === 0 ? (
                  <div className="py-8 text-center space-y-3">
                    <Server className="w-10 h-10 text-gray-500 mx-auto" />
                    <p className="text-xs text-gray-400">No saved server profiles found.</p>
                    <button
                      onClick={() => setModalTab('new')}
                      className="px-4 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-medium"
                    >
                      Create First Connection
                    </button>
                  </div>
                ) : (
                  connections
                    .filter(c => {
                      if (!serverSearchQuery.trim()) return true;
                      const q = serverSearchQuery.trim().toLowerCase();
                      return (c.name || '').toLowerCase().includes(q) ||
                        (c.host || '').toLowerCase().includes(q) ||
                        (c.username || '').toLowerCase().includes(q);
                    })
                    .map(conn => {
                      const isCurrent = conn.id === activeConnectionId;

                      return (
                        <div
                          key={conn.id}
                          className={`p-3 rounded-2xl border transition-all flex items-center justify-between space-x-3 group ${
                            isCurrent
                              ? 'bg-blue-600/15 border-blue-500/40 shadow-sm'
                              : 'bg-white/5 border-white/10 hover:bg-white/10 hover:border-white/20'
                          }`}
                        >
                          {/* Profile Info */}
                          <div className="flex items-center space-x-3 min-w-0 flex-1">
                            <div 
                              className="w-10 h-10 rounded-xl flex items-center justify-center font-bold text-sm text-white shrink-0 shadow-md border border-white/20"
                              style={{ backgroundColor: conn.color || '#3b82f6' }}
                            >
                              {conn.name ? conn.name[0].toUpperCase() : 'S'}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center space-x-2">
                                <span className="font-semibold text-xs text-white truncate">
                                  {conn.name || conn.host}
                                </span>
                                {isCurrent && (
                                  <span className="px-1.5 py-0.2 rounded-full bg-emerald-500/20 text-emerald-400 text-[9px] font-semibold">
                                    Current
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-gray-400 font-mono truncate">
                                {conn.username}@{conn.host}:{conn.port || 22}
                              </div>
                            </div>
                          </div>

                          {/* Actions */}
                          <div className="flex items-center space-x-1.5 shrink-0">
                            {/* Quick Connect Button */}
                            <button
                              onClick={() => handleQuickConnectSaved(conn.id)}
                              disabled={isConnecting}
                              className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-medium text-xs flex items-center space-x-1 transition-colors shadow-sm disabled:opacity-50"
                            >
                              <ArrowRight className="w-3.5 h-3.5" />
                              <span>Connect</span>
                            </button>

                            {/* Delete Profile Button */}
                            <button
                              onClick={() => handleDeleteProfile(conn.id, conn.name || conn.host)}
                              className="p-1.5 rounded-xl hover:bg-rose-500/20 text-gray-400 hover:text-rose-400 transition-colors"
                              title="Delete Saved Profile"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                )}
              </div>
            )}

            {/* Tab 2: Connect New Server Form (aligned with Home page New Server Profile) */}
            {modalTab === 'new' && (
              <form onSubmit={handleConnectNewServer} className="space-y-3 text-xs overflow-y-auto max-h-[60vh] pr-1">
                <div>
                  <label className="text-gray-400 block mb-1 font-medium">Profile Name (optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. Production Web 01"
                    value={newServerForm.name}
                    onChange={e => setNewServerForm(f => ({ ...f, name: e.target.value }))}
                    className="w-full bg-[#11111b] border border-white/10 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-blue-500 font-sans"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-2">
                    <label className="text-gray-400 block mb-1 font-medium">IP Address / Domain</label>
                    <input
                      type="text"
                      required
                      placeholder="192.168.1.50 or api.example.com"
                      value={newServerForm.host}
                      onChange={e => setNewServerForm(f => ({ ...f, host: e.target.value }))}
                      className="w-full bg-[#11111b] border border-white/10 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-blue-500 font-mono"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-gray-400 font-medium">Port</label>
                      <button
                        type="button"
                        onClick={() => setNewServerForm(f => ({ ...f, port: 22 }))}
                        className={`px-1.5 py-0.5 rounded text-[10px] ${
                          newServerForm.port === 22
                            ? 'bg-blue-600 text-white'
                            : 'bg-white/10 text-gray-400 hover:text-white'
                        }`}
                      >
                        22 (SSH)
                      </button>
                    </div>
                    <input
                      type="number"
                      value={newServerForm.port || ''}
                      placeholder="22"
                      onChange={e =>
                        setNewServerForm(f => ({
                          ...f,
                          port: e.target.value === '' ? ('' as any) : parseInt(e.target.value, 10) || 0,
                        }))
                      }
                      onBlur={() => setNewServerForm(f => ({ ...f, port: Number(f.port) || 22 }))}
                      className="w-full bg-[#11111b] border border-white/10 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-blue-500 font-mono text-center"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-gray-400 block mb-1 font-medium">SSH Username</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. ubuntu, root, or deploy"
                    value={newServerForm.username}
                    onChange={e => setNewServerForm(f => ({ ...f, username: e.target.value }))}
                    className="w-full bg-[#11111b] border border-white/10 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-blue-500 font-mono"
                  />
                </div>

                {/* Authentication Method Selector: [ Password | SSH Key ] */}
                <div className="space-y-1.5 pt-1">
                  <label className="text-gray-400 block font-medium">Authentication Method</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setAuthMethod('password')}
                      className={`py-2 px-3 rounded-xl border flex items-center justify-center space-x-2 transition-all ${
                        authMethod === 'password'
                          ? 'bg-blue-600 text-white border-blue-500 shadow-sm'
                          : 'bg-white/5 text-gray-400 border-white/10 hover:text-white'
                      }`}
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>Password</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAuthMethod('key')}
                      className={`py-2 px-3 rounded-xl border flex items-center justify-center space-x-2 transition-all ${
                        authMethod === 'key'
                          ? 'bg-blue-600 text-white border-blue-500 shadow-sm'
                          : 'bg-white/5 text-gray-400 border-white/10 hover:text-white'
                      }`}
                    >
                      <Key className="w-3.5 h-3.5" />
                      <span>SSH Key</span>
                    </button>
                  </div>
                </div>

                {/* Password / Key File Fields */}
                {authMethod === 'password' ? (
                  <div>
                    <label className="text-gray-400 block mb-1 font-medium">Password</label>
                    <div className="relative flex items-center">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        placeholder="Enter SSH user password..."
                        value={newServerForm.password}
                        onChange={e => setNewServerForm(f => ({ ...f, password: e.target.value }))}
                        className="w-full bg-[#11111b] border border-white/10 rounded-xl px-3 py-2 pr-9 text-white focus:outline-none focus:border-blue-500 font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-2.5 text-gray-400 hover:text-white"
                      >
                        {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                ) : (
                  /* SSH Key Path + Browse / Drag & Drop */
                  <div className="space-y-2">
                    <input
                      type="file"
                      ref={keyFileInputRef}
                      onChange={e => {
                        if (e.target.files && e.target.files[0]) {
                          handleKeyFileUpload(e.target.files[0]);
                        }
                      }}
                      className="hidden"
                    />

                    <div>
                      <label className="text-gray-400 block mb-1 font-medium">Key File Path</label>
                      <div className="flex space-x-2">
                        <input
                          type="text"
                          placeholder="~/.ssh/id_ed25519 or ~/.ssh/id_rsa"
                          value={newServerForm.privateKeyPath}
                          onChange={e => setNewServerForm(f => ({ ...f, privateKeyPath: e.target.value }))}
                          className="w-full bg-[#11111b] border border-white/10 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-blue-500 font-mono text-xs"
                        />
                        <button
                          type="button"
                          onClick={handleSelectKeyFile}
                          className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-gray-200 font-medium shrink-0 transition-colors"
                        >
                          Browse
                        </button>
                      </div>
                    </div>

                    {uploadedKeyFile ? (
                      <div className="p-2.5 rounded-xl bg-blue-600/15 border border-blue-500/40 flex items-center justify-between">
                        <div className="flex items-center space-x-2.5 overflow-hidden">
                          <FileCode className="w-4 h-4 text-blue-400 shrink-0" />
                          <div className="min-w-0">
                            <div className="font-semibold text-white truncate text-xs">{uploadedKeyFile.name}</div>
                            <div className="text-[10px] text-gray-400">{uploadedKeyFile.size}</div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setUploadedKeyFile(null);
                            setNewServerForm(f => ({ ...f, privateKeyPath: '' }));
                          }}
                          className="p-1 hover:bg-white/10 rounded text-gray-400 hover:text-rose-400"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <div
                        onClick={handleSelectKeyFile}
                        onDragOver={e => e.preventDefault()}
                        onDrop={e => {
                          e.preventDefault();
                          if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                            handleKeyFileUpload(e.dataTransfer.files[0]);
                          }
                        }}
                        className="border-2 border-dashed border-white/20 hover:border-blue-500/60 rounded-xl p-3 flex flex-col items-center justify-center text-center cursor-pointer transition-colors bg-white/[0.02] hover:bg-blue-600/5 space-y-1"
                      >
                        <Upload className="w-4 h-4 text-gray-400" />
                        <span className="text-xs text-gray-300 font-medium">Click to browse or drop SSH key file</span>
                        <span className="text-[10px] text-gray-500">
                          Supports {getSupportedSshKeyFormatsLabel(isTauri() ? 'desktop' : 'web')}
                        </span>
                      </div>
                    )}

                    {/* Sudo Password (Optional - for admin/root commands) */}
                    <div>
                      <label className="text-gray-400 block mb-1 font-medium text-[11px] flex items-center space-x-1">
                        <Shield className="w-3.5 h-3.5 text-amber-400" />
                        <span>Sudo Password (Optional - for admin/root commands)</span>
                      </label>
                      <div className="relative flex items-center">
                        <input
                          type={showPassword ? 'text' : 'password'}
                          placeholder="Enter sudo password if user requires it..."
                          value={newServerForm.password}
                          onChange={e => setNewServerForm(f => ({ ...f, password: e.target.value }))}
                          className="w-full bg-[#11111b] border border-white/10 rounded-xl px-3 py-2 pr-9 text-white focus:outline-none focus:border-blue-500 font-mono text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute right-2.5 text-gray-400 hover:text-white"
                        >
                          {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-gray-400 block mb-1 font-medium">Group / Category</label>
                    <input
                      type="text"
                      placeholder="e.g. Production, AWS"
                      value={newServerForm.group}
                      onChange={e => setNewServerForm(f => ({ ...f, group: e.target.value }))}
                      className="w-full bg-[#11111b] border border-white/10 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-blue-500 font-sans"
                    />
                  </div>
                  <div>
                    <label className="text-gray-400 block mb-1 font-medium">Tags (comma-separated)</label>
                    <input
                      type="text"
                      placeholder="e.g. nginx, docker"
                      value={newServerForm.tags}
                      onChange={e => setNewServerForm(f => ({ ...f, tags: e.target.value }))}
                      className="w-full bg-[#11111b] border border-white/10 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-blue-500 font-sans"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-2">
                    <label className="text-gray-400 block mb-1 font-medium">ProxyJump Bastion (Optional)</label>
                    <input
                      type="text"
                      placeholder="e.g. bastion@10.0.0.1:22"
                      value={newServerForm.proxy_jump}
                      onChange={e => setNewServerForm(f => ({ ...f, proxy_jump: e.target.value }))}
                      className="w-full bg-[#11111b] border border-white/10 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-blue-500 font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-gray-400 block mb-1 font-medium">Keepalive (s)</label>
                    <input
                      type="number"
                      min={0}
                      max={300}
                      placeholder="15"
                      value={newServerForm.keepalive_interval_sec}
                      onChange={e =>
                        setNewServerForm(f => ({
                          ...f,
                          keepalive_interval_sec: Number(e.target.value) || 0,
                        }))
                      }
                      className="w-full bg-[#11111b] border border-white/10 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-blue-500 font-mono text-center"
                    />
                  </div>
                </div>

                <div className="space-y-2 pt-1 pb-1">
                  <label className="flex items-center space-x-2 text-[11px] text-gray-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={newServerForm.saveToSshConfig}
                      onChange={e => setNewServerForm(f => ({ ...f, saveToSshConfig: e.target.checked }))}
                      className="w-3.5 h-3.5 rounded border-white/20 bg-white/10 text-blue-600 focus:ring-0 cursor-pointer"
                    />
                    <span>Sync to OpenSSH ~/.ssh/config</span>
                  </label>

                  <label
                    htmlFor="save-new-server-creds"
                    className="flex items-center space-x-2 text-[11px] text-gray-300 cursor-pointer select-none"
                  >
                    <input
                      type="checkbox"
                      id="save-new-server-creds"
                      checked={saveNewServerCredentials}
                      onChange={e => setSaveNewServerCredentials(e.target.checked)}
                      className="w-3.5 h-3.5 rounded border-white/20 bg-white/10 text-blue-600 focus:ring-0 cursor-pointer"
                    />
                    <span>Save password / private key in server profile</span>
                  </label>
                </div>

                <div className="flex justify-end space-x-2 pt-3 border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => setShowAddServerModal(false)}
                    className="px-4 py-2 rounded-xl text-xs text-gray-400 hover:text-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isConnecting}
                    className="px-5 py-2 rounded-xl text-xs bg-blue-600 hover:bg-blue-500 text-white font-semibold shadow-md transition-colors disabled:opacity-50 flex items-center space-x-1.5"
                  >
                    {isConnecting && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                    <span>{isConnecting ? 'Connecting...' : 'Save & Connect'}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>,
        document.body
      )}

      {/* Non-Blocking Confirmation Modal */}
      {confirmAction?.isOpen && typeof document !== 'undefined' && createPortal(
        <div 
          className="fixed inset-0 bg-black/70 backdrop-blur-md z-[9999999] flex items-center justify-center p-4 window-no-drag animate-in fade-in duration-150 select-none"
          onClick={() => setConfirmAction(null)}
        >
          <div 
            className="bg-[#1e1e2e]/98 border border-white/20 rounded-2xl w-full max-w-sm p-5 shadow-2xl space-y-4"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center space-x-2.5 text-amber-400">
              <Shield className="w-5 h-5" />
              <h4 className="font-semibold text-sm text-white">{confirmAction.title}</h4>
            </div>
            <p className="text-xs text-gray-300 leading-relaxed">
              {confirmAction.message}
            </p>
            <div className="flex items-center justify-end space-x-2 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="px-3 py-1.5 rounded-lg text-xs text-gray-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmAction.onConfirm}
                className="px-4 py-1.5 rounded-lg text-xs bg-red-600 hover:bg-red-500 text-white font-medium shadow-md shadow-red-600/30 transition-all cursor-pointer"
              >
                {confirmAction.confirmLabel}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Getting Started Guide Tour Modal */}
      <OnboardingGuideModal
        isOpen={showGuideModal}
        onClose={() => setShowGuideModal(false)}
      />
    </div>
  );
}
