import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useConnectionStore, useSettingsStore, useNotificationStore } from '../lib/store';
import { 
  Cloud, Plus, Server, Key, Trash2, Check, 
  AlertCircle, Lock, Upload, FileCode, X,
  Eye, EyeOff, ArrowRight, RotateCcw, Power, Wifi,
  Palette, Terminal, CheckCircle2,
  Edit2, Laptop, Shield, Search, ChevronLeft, ChevronRight,
  ChevronDown, SlidersHorizontal, Copy, Download, LayoutGrid, List, Tag, Filter,
  ShieldAlert, Sparkles, Cpu, FolderKey, HelpCircle
} from 'lucide-react';
import { 
  isTauri, sshTestConnection, sshLaunchPutty, pickKeyFile, storeListConnections,
  sshConfigReadHosts, sshConfigSaveHost, sshConfigGetPath,
  sshVerifyHostKey, sshTrustHostKey,
  sshGenerateKeyPair, sshListLocalKeys, sshInstallPublicKey,
  sshAgentGetStatus, appExitClean,
  type SshConfigHost, type HostKeyVerification, type GeneratedKeyPair, type LocalKeyInfo, type SshAgentStatus
} from '../lib/tauri-bridge';
import { WALLPAPERS } from '../shell/Desktop';
import { SshDesktopLogo } from '../components/SshDesktopLogo';
import { MainWindowControls } from '../components/MainWindowControls';
import { notifyError, notifyInfo } from '../components/alert-utils';
import HomeDashboardView, { type ProbeStatus } from './components/HomeDashboardView';
import OnboardingGuideModal from '../components/OnboardingGuideModal';
import { AppleMenuIcon } from '../components/AppleMenuIcon';
import { CURRENT_VERSION } from '../lib/update-checker';
import type { SavedConnection } from '../lib/types';
import {
  detectSshKeyMetadata,
  getSupportedSshKeyFormatsLabel,
  isPpkContentOrPath,
  readAndValidateUploadedSshKeyFile,
} from '../lib/ssh-key-utils';

interface UploadedKeyInfo {
  name: string;
  size: string;
  type: string;
  content: string;
}

interface ProfileFormData {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  authMethod: 'password' | 'key';
  password: string;
  privateKeyPath: string;
  passphrase?: string;
  saveToSshConfig?: boolean;
  proxy_jump?: string;
  keepalive_interval_sec?: number;
  group?: string;
  tags?: string;
}

export default function ConnectionScreen() {
  const { connections, addConnection, updateConnection, removeConnection, connect } = useConnectionStore();
  const { wallpaper, updateSettings } = useSettingsStore();

  const [selectedId, setSelectedId] = useState<string | null>(connections[0]?.id || null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [connectingStep, setConnectingStep] = useState<string>('Initializing SSH Handshake...');
  const [connectingProgress, setConnectingProgress] = useState<number>(10);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [shake, setShake] = useState(false);
  const [capsLockActive, setCapsLockActive] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  // Modals & Panels
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<'add' | 'edit'>('add');
  const [modalForm, setModalForm] = useState<ProfileFormData>({
    id: '',
    name: '',
    host: '',
    port: 22,
    username: '',
    authMethod: 'password',
    password: '',
    privateKeyPath: '',
    passphrase: '',
    proxy_jump: '',
    keepalive_interval_sec: 15,
    group: 'Servers',
    tags: '',
  });
  const [isDraggingModalKey, setIsDraggingModalKey] = useState(false);

  const [showImportModal, setShowImportModal] = useState(false);
  const [showAppleMenu, setShowAppleMenu] = useState(false);
  const [showWallpaperMenu, setShowWallpaperMenu] = useState(false);
  const [showAboutModal, setShowAboutModal] = useState(false);
  const [showOnboardingTour, setShowOnboardingTour] = useState<boolean>(() => {
    return localStorage.getItem('sshdesktop_onboarding_completed') !== 'true';
  });

  // Server Profile Manager & Switcher State
  const [showProfileManagerModal, setShowProfileManagerModal] = useState(false);
  const [profileSearch, setProfileSearch] = useState('');
  const [selectedGroupFilter, setSelectedGroupFilter] = useState('all');
  const [managerViewMode, setManagerViewMode] = useState<'grid' | 'table'>('grid');
  const importJsonInputRef = useRef<HTMLInputElement | null>(null);

  // Enterprise Delete Profile Confirmation State
  const [profileToDelete, setProfileToDelete] = useState<{ id: string; name: string; host: string; port?: number; username?: string } | null>(null);

  // Infrastructure Hub Probe State
  const [probeStatuses, setProbeStatuses] = useState<Record<string, ProbeStatus>>({});
  const [isProbingAll, setIsProbingAll] = useState(false);
  const probedSignaturesRef = useRef<Map<string, string>>(new Map());

  const getConnectionProbeSignature = (conn: SavedConnection): string => {
    const cleanHost = (conn.host || '').trim();
    const targetPort = Number(conn.port) || 22;
    const bastion = (conn.proxy_jump || (conn as any).proxyJump || '').trim();
    return `${cleanHost}:${targetPort}:${bastion}`;
  };

  const handleDeleteConnection = (connId: string) => {
    probedSignaturesRef.current.delete(connId);
    setProbeStatuses(prev => {
      if (!(connId in prev)) return prev;
      const next = { ...prev };
      delete next[connId];
      return next;
    });
    removeConnection(connId);
    if (selectedId === connId) {
      const remaining = connections.filter(c => c.id !== connId);
      setSelectedId(remaining[0]?.id || null);
    }
  };

  const handleConfirmDeleteProfile = () => {
    if (!profileToDelete) return;
    const targetId = profileToDelete.id;
    handleDeleteConnection(targetId);
    setProfileToDelete(null);
    if (modalForm.id === targetId) {
      setProfileModalOpen(false);
    }
  };

  // Pre-flight connection probe state
  const [isTestingProbe, setIsTestingProbe] = useState(false);
  const [probeResult, setProbeResult] = useState<{ status: 'idle' | 'success' | 'failed'; latency?: number; message?: string }>({ status: 'idle' });

  // Probe single host for dashboard (port-22 TCP reachability without requiring auth creds)
  const handleProbeSingleHost = async (conn: SavedConnection): Promise<'online' | 'offline'> => {
    const cleanHost = (conn.host || '').trim();
    const targetPort = Number(conn.port) || 22;
    probedSignaturesRef.current.set(conn.id, getConnectionProbeSignature(conn));
    if (!cleanHost) {
      setProbeStatuses(prev => ({
        ...prev,
        [conn.id]: { status: 'offline', message: 'Missing host address' }
      }));
      return 'offline';
    }
    setProbeStatuses(prev => ({
      ...prev,
      [conn.id]: { status: 'testing' }
    }));
    const startTime = performance.now();
    try {
      const ok = await sshTestConnection({
        id: conn.id,
        name: conn.name || cleanHost,
        host: cleanHost,
        port: targetPort,
        username: (conn.username || '').trim() || 'root',
        proxy_jump: conn.proxy_jump || (conn as any).proxyJump || undefined,
        tags: conn.tags || [],
        tcp_only: true,
      });
      const latency = Math.round(performance.now() - startTime);
      setProbeStatuses(prev => ({
        ...prev,
        [conn.id]: {
          status: ok ? 'online' : 'offline',
          latency,
          message: ok ? `Online — Port ${targetPort} reachable (${latency}ms)` : `Port ${targetPort} unreachable`
        }
      }));
      return ok ? 'online' : 'offline';
    } catch (err: any) {
      const latency = Math.round(performance.now() - startTime);
      setProbeStatuses(prev => ({
        ...prev,
        [conn.id]: { status: 'offline', latency, message: err?.message || 'Connection timed out' }
      }));
      return 'offline';
    }
  };

  // Auto-probe all servers on application open and whenever a server is added, imported, or edited
  useEffect(() => {
    const activeIds = new Set(connections.map(c => c.id));
    for (const key of Array.from(probedSignaturesRef.current.keys())) {
      if (!activeIds.has(key)) {
        probedSignaturesRef.current.delete(key);
      }
    }

    const toProbe = connections.filter((conn) => {
      const sig = getConnectionProbeSignature(conn);
      return probedSignaturesRef.current.get(conn.id) !== sig;
    });
    if (toProbe.length === 0) return;

    toProbe.forEach((conn) => {
      probedSignaturesRef.current.set(conn.id, getConnectionProbeSignature(conn));
    });

    let cancelled = false;
    (async () => {
      for (let i = 0; i < toProbe.length; i += 4) {
        if (cancelled) break;
        const batch = toProbe.slice(i, i + 4);
        await Promise.all(batch.map(c => handleProbeSingleHost(c)));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [connections]);

  // Probe all hosts in small concurrent batches
  const handleProbeAllHosts = async () => {
    if (isProbingAll || connections.length === 0) return;
    setIsProbingAll(true);
    let online = 0;
    let offline = 0;
    try {
      for (let i = 0; i < connections.length; i += 4) {
        const batch = connections.slice(i, i + 4);
        const results = await Promise.all(batch.map(c => handleProbeSingleHost(c)));
        for (const r of results) {
          if (r === 'online') online += 1;
          else offline += 1;
        }
      }
      if (offline > 0 && online === 0) {
        notifyError(
          `All ${offline} configured server(s) did not respond on their SSH port.`,
          'Health Probe: All Offline',
          'SSH'
        );
      } else {
        notifyInfo(
          `Reachability check complete: ${online} online, ${offline} offline.`,
          'Server Health Probe',
          'SSH'
        );
      }
    } finally {
      setIsProbingAll(false);
    }
  };

  // Live Apple Clock & Date
  const [liveTime, setLiveTime] = useState('');
  const [liveDate, setLiveDate] = useState('');

  // SSH Config paste import state
  const [sshConfigInput, setSshConfigInput] = useState('');
  const [sshConfigImportCount, setSshConfigImportCount] = useState<number | null>(null);

  // Active server form states for login
  const [host, setHost] = useState('');
  const [port, setPort] = useState(22);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [serverName, setServerName] = useState('');
  const [authMethod, setAuthMethod] = useState<'password' | 'key'>('password');
  const [privateKeyPath, setPrivateKeyPath] = useState('');
  const [keyPassphrase, setKeyPassphrase] = useState('');
  const [uploadedKey, setUploadedKey] = useState<UploadedKeyInfo | null>(null);
  const [isDraggingKey, setIsDraggingKey] = useState(false);
  const [saveCredentials, setSaveCredentials] = useState(true);
  const keyFileInputRef = useRef<HTMLInputElement | null>(null);

  // OpenSSH Standard Authentication & Config State
  const [sshConfigPath, setSshConfigPath] = useState('');
  const [agentStatus, setAgentStatus] = useState<SshAgentStatus | null>(null);
  const [localKeys, setLocalKeys] = useState<LocalKeyInfo[]>([]);
  const [pendingHostVerification, setPendingHostVerification] = useState<{
    verification: HostKeyVerification;
    targetHost: string;
    targetPort: number;
    connId?: string;
    overrideConn?: any;
  } | null>(null);
  const [showKeyGenModal, setShowKeyGenModal] = useState(false);
  const [keyGenName, setKeyGenName] = useState('id_ed25519');
  const [keyGenComment, setKeyGenComment] = useState('sshdesktop');
  const [keyGenPassphrase, setKeyGenPassphrase] = useState('');
  const [isGeneratingKey, setIsGeneratingKey] = useState(false);
  const [generatedResult, setGeneratedResult] = useState<GeneratedKeyPair | null>(null);
  const [keyGenCopied, setKeyGenCopied] = useState(false);
  const [keyInstallStatus, setKeyInstallStatus] = useState<string | null>(null);

  const selectedConn = connections.find(c => c.id === selectedId);

  // Live Clock
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setLiveTime(now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }));
      setLiveDate(now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }));
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  const connectionsRef = useRef(connections);
  connectionsRef.current = connections;

  // Sync saved server profiles from disk storage ~/.sshdesktop/connections.json
  useEffect(() => {
    let mounted = true;
    storeListConnections().then((saved) => {
      if (!mounted) return;
      if (saved && Array.isArray(saved) && saved.length > 0) {
        saved.forEach((s: any) => {
          const formatted = {
            ...s,
            authMethod: s.auth_method || s.authMethod || (s.private_key_path ? 'key' : 'password'),
            privateKeyPath: s.private_key_path || s.privateKeyPath,
            created_at: s.created_at || Date.now(),
          };
          addConnection(formatted);
        });
      }
    }).catch(() => {});

    // Discover OpenSSH standard configuration, local SSH keys & SSH Agent
    sshConfigGetPath().then((p) => mounted && setSshConfigPath(p)).catch(() => {});
    sshAgentGetStatus().then((st) => mounted && setAgentStatus(st)).catch(() => {});
    sshListLocalKeys().then((lk) => mounted && setLocalKeys(lk)).catch(() => {});

    sshConfigReadHosts().then((sshHosts) => {
      if (!mounted) return;
      if (sshHosts && Array.isArray(sshHosts) && sshHosts.length > 0) {
        sshHosts.forEach((sh) => {
          const targetHost = sh.hostname || sh.host;
          if (!targetHost || targetHost === '*') return;
          const exists = connectionsRef.current.some(c => c.host === targetHost || c.name === sh.host);
          if (!exists) {
            const newConn: any = {
              id: `ssh-config-${sh.host.toLowerCase().replace(/[^a-z0-9_-]/g, '-')}`,
              name: sh.host,
              host: targetHost,
              port: sh.port || 22,
              username: sh.user || 'root',
              authMethod: sh.identity_file ? 'key' : 'password',
              privateKeyPath: sh.identity_file || '',
              private_key_path: sh.identity_file || '',
              fromSshConfig: true,
              tags: ['~/.ssh/config', 'OpenSSH'],
              group: 'SSH Config',
              color: '#a6e3a1',
              created_at: Date.now(),
            };
            addConnection(newConn);
          }
        });
      }
    }).catch(() => {});
    return () => { mounted = false; };
  }, [addConnection]);

  // Caps Lock detection
  useEffect(() => {
    const handleKeyChange = (e: KeyboardEvent) => {
      setCapsLockActive(e.getModifierState('CapsLock'));
    };
    window.addEventListener('keydown', handleKeyChange);
    window.addEventListener('keyup', handleKeyChange);
    return () => {
      window.removeEventListener('keydown', handleKeyChange);
      window.removeEventListener('keyup', handleKeyChange);
    };
  }, []);

  // Unique server groups
  const profileGroups = useMemo(() => {
    const set = new Set<string>();
    connections.forEach(c => {
      if (c.group && c.group.trim()) set.add(c.group.trim());
    });
    return ['all', ...Array.from(set)];
  }, [connections]);

  // Filtered connections based on search & group
  const filteredConnections = useMemo(() => {
    const q = profileSearch.trim().toLowerCase();
    return connections.filter(conn => {
      const matchesGroup = selectedGroupFilter === 'all' || conn.group === selectedGroupFilter;
      if (!matchesGroup) return false;
      if (!q) return true;
      const nameMatch = (conn.name || '').toLowerCase().includes(q);
      const hostMatch = (conn.host || '').toLowerCase().includes(q);
      const userMatch = (conn.username || '').toLowerCase().includes(q);
      const tagMatch = Array.isArray(conn.tags) && conn.tags.some(t => t.toLowerCase().includes(q));
      const groupMatch = (conn.group || '').toLowerCase().includes(q);
      return nameMatch || hostMatch || userMatch || tagMatch || groupMatch;
    });
  }, [connections, profileSearch, selectedGroupFilter]);

  // Duplicate Profile
  const handleDuplicateProfile = (conn: any) => {
    const newId = `server-${Date.now()}`;
    const duplicate: any = {
      ...conn,
      id: newId,
      name: `${conn.name || 'Server'} (Copy)`,
      created_at: Date.now(),
    };
    addConnection(duplicate);
    setSelectedId(newId);
  };

  // Export Profiles to JSON Backup
  const handleExportProfilesJson = () => {
    try {
      const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(connections, null, 2));
      const downloadAnchor = document.createElement('a');
      downloadAnchor.setAttribute('href', dataStr);
      downloadAnchor.setAttribute('download', `sshdesktop_servers_${new Date().toISOString().slice(0, 10)}.json`);
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
    } catch (e: any) {
      setErrorMsg(`Export error: ${e?.message || e}`);
    }
  };

  // Import Profiles from JSON Backup
  const handleImportProfilesJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const text = event.target?.result as string;
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed)) {
          let count = 0;
          parsed.forEach(item => {
            if (item.host) {
              const port = Number(item.port) || 22;
              const keyPath = (item as any).privateKeyPath || (item as any).private_key_path;
              const auth = (item as any).authMethod || (item as any).auth_method || (keyPath ? 'key' : 'password');
              const newConn = {
                ...item,
                id: item.id || `server-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
                port,
                authMethod: auth,
                auth_method: auth,
                privateKeyPath: keyPath,
                private_key_path: keyPath,
                proxy_jump: (item as any).proxy_jump || (item as any).proxyJump,
                keepalive_interval_sec: (item as any).keepalive_interval_sec ?? (item as any).keepaliveIntervalSec ?? 15,
                group: item.group || 'Servers',
                tags: Array.isArray(item.tags) ? item.tags : (item.tags ? [String(item.tags)] : ['Linux', 'SSH Desktop']),
                created_at: item.created_at || Date.now(),
              };
              addConnection(newConn);
              count++;
            }
          });
          setErrorMsg(null);
          if (parsed.length > 0) setSelectedId(parsed[0].id);
        } else {
          setErrorMsg('Invalid backup file format: Expected JSON array of server profiles.');
        }
      } catch (err: any) {
        setErrorMsg(`Failed to parse JSON file: ${err?.message || err}`);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // Sync initial server credentials
  useEffect(() => {
    if (connections.length > 0) {
      if (!selectedId || !connections.some(c => c.id === selectedId)) {
        setSelectedId(connections[0].id);
      }
    } else {
      setSelectedId(null);
    }
  }, [connections, selectedId]);

  const toUploadedKeyInfo = (keyValue: string, sizeLabel?: string, fileName?: string): UploadedKeyInfo => {
    const meta = detectSshKeyMetadata(keyValue, fileName);
    return {
      name: meta.fileName,
      size: sizeLabel || (meta.isContent ? `${keyValue.length} bytes (In Memory)` : 'Local Key File'),
      type: meta.label,
      content: keyValue,
    };
  };

  // Update form fields and AUTO-SELECT authentication method when active server selection changes
  useEffect(() => {
    if (selectedId && connections.length > 0) {
      const conn = connections.find(c => c.id === selectedId);
      if (conn) {
        setHost(conn.host || '');
        setPort(conn.port || 22);
        setUsername(conn.username || '');
        setPassword(conn.password || '');
        setServerName(conn.name || '');
        setKeyPassphrase('');
        setProbeResult({ status: 'idle' });

        const connKeyPath = (conn as any).privateKeyPath || (conn as any).private_key_path;
        const connAuthMethod = (conn as any).authMethod || (conn as any).auth_method;

        // Auto-select SSH Key if privateKeyPath is present or authMethod is key
        if (connAuthMethod === 'key' || (connKeyPath && !conn.password)) {
          setAuthMethod('key');
          setPrivateKeyPath(connKeyPath || '');
          setUploadedKey(connKeyPath ? toUploadedKeyInfo(connKeyPath, 'Saved Key') : null);
        } else {
          // Auto-select Password if password is saved or authMethod is password
          setAuthMethod('password');
          setPrivateKeyPath(connKeyPath || '');
          setUploadedKey(connKeyPath ? toUploadedKeyInfo(connKeyPath, 'Saved Key') : null);
        }
      }
    }
  }, [selectedId, connections]);

  // Native file selection - points directly to existing file on disk (zero disk writes)
  const handleSelectKeyFile = async () => {
    const selectedPath = await pickKeyFile();
    if (selectedPath) {
      setPrivateKeyPath(selectedPath);
      setUploadedKey(toUploadedKeyInfo(selectedPath));
    }
  };

  // Modal key picker for add/edit modal
  const handleSelectModalKeyFile = async () => {
    const selectedPath = await pickKeyFile();
    if (selectedPath) {
      setModalForm(f => ({ ...f, privateKeyPath: selectedPath }));
    }
  };

  // Shared validated upload helper for drag & drop (active form or Add/Edit Server modal)
  const processUploadedKeyFile = async (file: File, target: 'main' | 'modal') => {
    const res = await readAndValidateUploadedSshKeyFile(file, {
      mode: isTauri() ? 'desktop' : 'web',
    });
    if (!res.valid) {
      useNotificationStore.getState().addNotification({
        title: res.title,
        message: res.error,
        type: 'warning',
      });
      return;
    }

    if (target === 'modal') {
      setModalForm(f => ({ ...f, privateKeyPath: res.value }));
      return;
    }

    setPrivateKeyPath(res.value);
    setUploadedKey({
      name: res.metadata.fileName,
      size: res.sizeLabel,
      type: res.metadata.encrypted ? `${res.metadata.label} (Encrypted)` : res.metadata.label,
      content: res.value,
    });
  };

  const handleKeyFileUpload = (file: File) => {
    void processUploadedKeyFile(file, 'main');
  };

  const handleKeyDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingKey(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleKeyFileUpload(e.dataTransfer.files[0]);
    }
  };

  const handleModalKeyDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingModalKey(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void processUploadedKeyFile(e.dataTransfer.files[0], 'modal');
    }
  };

  // Pre-flight connection test probe
  const handleTestProbe = async () => {
    const targetHost = host.trim() || selectedConn?.host;
    if (!targetHost) {
      setErrorMsg('Please enter a host IP or domain to test.');
      return;
    }
    setIsTestingProbe(true);
    setProbeResult({ status: 'idle' });
    const startTime = performance.now();
    try {
      const ok = await sshTestConnection({
        name: selectedConn?.name || targetHost,
        host: targetHost,
        port: Number(port) || 22,
        username: username.trim() || 'root',
        tags: [],
        tcp_only: true,
      });
      const latency = Math.round(performance.now() - startTime);
      if (ok) {
        setProbeResult({ status: 'success', latency, message: `Port ${port || 22} reachable (${latency}ms)` });
      } else {
        const failMsg = `Host ${targetHost} unreachable on port ${port || 22}`;
        setProbeResult({ status: 'failed', latency, message: failMsg });
        notifyError(failMsg, 'Port 22 Probe Failed', 'SSH');
      }
    } catch (err: any) {
      const latency = Math.round(performance.now() - startTime);
      const failMsg = err?.message || 'Connection timed out';
      setProbeResult({ status: 'failed', latency, message: failMsg });
      notifyError(failMsg, 'Port 22 Probe Failed', 'SSH');
    } finally {
      setIsTestingProbe(false);
    }
  };

  // Helper to sanitize key file paths or key strings
  const sanitizeKeyPath = (str?: string) => {
    if (!str) return undefined;
    const trimmed = str.trim();
    if (!trimmed) {
      return undefined;
    }
    return trimmed;
  };

  // Unified Connection Error Alert helper (shows banner on Home + floating Alert Toast + updates probe badge)
  const reportConnectionError = (message: string, serverLabel?: string, serverId?: string) => {
    setErrorMsg(message);
    notifyError(message, serverLabel ? `Connection Failed: ${serverLabel}` : 'Connection Failed', 'SSH');
    if (
      serverId &&
      /(unreachable|timed out|timeout|refused|down|no route|failed|could not be probed|offline|closed|network)/i.test(message)
    ) {
      setProbeStatuses(prev => ({
        ...prev,
        [serverId]: { status: 'offline', message },
      }));
    }
  };

  // Launch / Connect Handler with Apple-style progress
  const handleLaunch = async (connId?: string, overrideConn?: any, skipHostCheck: boolean = false) => {
    setIsConnecting(true);
    setErrorMsg(null);
    setConnectingStep('Resolving host address & routing network path...');
    setConnectingProgress(20);
    const stepTimers: ReturnType<typeof setTimeout>[] = [];
    const clearStepTimers = () => {
      stepTimers.forEach(t => clearTimeout(t));
      stepTimers.length = 0;
    };

    try {
      const conn = overrideConn || (connId ? connections.find(c => c.id === connId) : null);
      const targetHost = (overrideConn?.host || conn?.host || host.trim() || '').trim();
      const targetPort = Number(overrideConn?.port || conn?.port || port) || 22;
      const targetUsername = (overrideConn?.username || conn?.username || username.trim() || 'root').trim();
      const targetLabel = overrideConn?.name || conn?.name || targetHost;
      const effectiveAuthMethod = overrideConn?.authMethod || (overrideConn as any)?.auth_method || conn?.authMethod || (conn as any)?.auth_method || authMethod;
      const effectivePassword = overrideConn?.password || conn?.password || password;
      const effectiveKey = overrideConn?.privateKeyPath || (overrideConn as any)?.private_key_path || conn?.privateKeyPath || (conn as any)?.private_key_path || privateKeyPath || uploadedKey?.content;

      if (!targetHost) {
        reportConnectionError('Please provide a remote Linux server host IP or domain.');
        setShake(true);
        setTimeout(() => setShake(false), 500);
        setIsConnecting(false);
        return;
      }

      // Standard OpenSSH host authentication (known_hosts)
      if (!skipHostCheck) {
        setConnectingStep('Verifying server host identity in ~/.ssh/known_hosts...');
        setConnectingProgress(25);
        try {
          const verification = await sshVerifyHostKey(targetHost, targetPort);
          if (verification.status === 'failed' || verification.status === 'error') {
            reportConnectionError(
              `Server '${targetLabel}' (${targetHost}:${targetPort}) is inactive or unreachable: ${verification.message || 'Remote server host key could not be probed or verified.'}`,
              targetLabel,
              connId
            );
            setShake(true);
            setTimeout(() => setShake(false), 500);
            setIsConnecting(false);
            return;
          }
          if (verification.status === 'not_found' || verification.status === 'changed') {
            setPendingHostVerification({
              verification,
              targetHost,
              targetPort,
              connId,
              overrideConn,
            });
            setIsConnecting(false);
            return;
          }
        } catch (verifyErr: any) {
          reportConnectionError(
            `Server '${targetLabel}' (${targetHost}:${targetPort}) verification failed: ${verifyErr?.message || verifyErr}`,
            targetLabel,
            connId
          );
          setShake(true);
          setTimeout(() => setShake(false), 500);
          setIsConnecting(false);
          return;
        }
      }

      if (effectiveAuthMethod === 'password' && !effectivePassword) {
        reportConnectionError('Please enter your SSH user password.', targetLabel);
        setShake(true);
        setTimeout(() => setShake(false), 500);
        setIsConnecting(false);
        return;
      }

      if (effectiveAuthMethod === 'key' && !effectiveKey) {
        reportConnectionError('Please select or specify your SSH private key file.', targetLabel);
        setShake(true);
        setTimeout(() => setShake(false), 500);
        setIsConnecting(false);
        return;
      }

      stepTimers.push(setTimeout(() => {
        setConnectingStep('Negotiating SSH2 cryptographic handshake (Curve25519-SHA256)...');
        setConnectingProgress(45);
      }, 400));

      stepTimers.push(setTimeout(() => {
        setConnectingStep(`Authenticating as ${targetUsername} (${effectiveAuthMethod === 'key' ? 'Public Key' : 'Password'})...`);
        setConnectingProgress(70);
      }, 800));

      stepTimers.push(setTimeout(() => {
        setConnectingStep('Allocating remote pseudo-terminal & SFTP filesystem channels...');
        setConnectingProgress(90);
      }, 1200));

      const targetId = connId || `server-${Date.now()}`;
      const targetConfig: any = {
        id: targetId,
        name: overrideConn?.name || conn?.name || serverName.trim() || `${targetUsername}@${targetHost}`,
        host: targetHost,
        port: targetPort,
        username: targetUsername,
        authMethod: effectiveAuthMethod,
        password: effectivePassword || undefined,
        privateKeyPath: effectiveAuthMethod === 'key' ? effectiveKey : undefined,
        passphrase: effectiveAuthMethod === 'key' ? (overrideConn?.passphrase || conn?.passphrase || keyPassphrase || undefined) : undefined,
        color: overrideConn?.color || conn?.color || '#89b4fa',
        group: overrideConn?.group || conn?.group || 'Servers',
        tags: overrideConn?.tags || conn?.tags || ['Linux', 'SSH2 direct'],
        proxy_jump: overrideConn?.proxy_jump || (overrideConn as any)?.proxyJump || conn?.proxy_jump || (conn as any)?.proxyJump,
        keepalive_interval_sec: overrideConn?.keepalive_interval_sec ?? (overrideConn as any)?.keepaliveIntervalSec ?? conn?.keepalive_interval_sec ?? (conn as any)?.keepaliveIntervalSec,
        created_at: conn?.created_at || Date.now()
      };

      if (saveCredentials) {
        if (!connId) {
          const profileToSave = {
            ...targetConfig,
            password: effectivePassword || undefined,
            privateKeyPath: sanitizeKeyPath(targetConfig.privateKeyPath),
            private_key_path: sanitizeKeyPath(targetConfig.privateKeyPath),
            proxy_jump: targetConfig.proxy_jump,
            keepalive_interval_sec: targetConfig.keepalive_interval_sec,
          };
          addConnection(profileToSave);
        } else if (conn) {
          const updatedProfile = {
            ...conn,
            name: overrideConn?.name || serverName.trim() || conn.name,
            host: targetHost,
            port: targetPort,
            username: targetUsername,
            authMethod: effectiveAuthMethod,
            auth_method: effectiveAuthMethod,
            password: effectivePassword || undefined,
            privateKeyPath: effectiveAuthMethod === 'key' ? sanitizeKeyPath(effectiveKey) : undefined,
            private_key_path: effectiveAuthMethod === 'key' ? sanitizeKeyPath(effectiveKey) : undefined,
            proxy_jump: overrideConn?.proxy_jump || (overrideConn as any)?.proxyJump || conn?.proxy_jump || (conn as any)?.proxyJump,
            keepalive_interval_sec: overrideConn?.keepalive_interval_sec ?? (overrideConn as any)?.keepaliveIntervalSec ?? conn?.keepalive_interval_sec ?? (conn as any)?.keepaliveIntervalSec,
          };
          updateConnection(connId, updatedProfile);
        }
      } else {
        if (!connId) {
          const profileToSave = {
            ...targetConfig,
            password: undefined,
            privateKeyPath: undefined,
            private_key_path: undefined,
          };
          addConnection(profileToSave);
        }
      }

      await connect(targetId, targetConfig);
      clearStepTimers();
      setConnectingProgress(100);
      setConnectingStep('Welcome to SSH Desktop. Launching desktop...');
    } catch (err: any) {
      clearStepTimers();
      const rawMsg = typeof err === 'string' ? err : err?.message || (typeof err === 'object' ? JSON.stringify(err) : String(err));
      const conn = overrideConn || (connId ? connections.find(c => c.id === connId) : null);
      const label = conn?.name || conn?.host || host.trim() || 'Server';
      reportConnectionError(
        rawMsg || 'Connection failed: Please verify the server is active and check host address, port, and credentials.',
        label,
        connId
      );
      setShake(true);
      setTimeout(() => setShake(false), 500);
      setIsConnecting(false);
      setConnectingProgress(10);
    }
  };

  // OpenSSH Host Verification Confirmation Handler
  const handleTrustHostAndConnect = async () => {
    if (!pendingHostVerification) return;
    try {
      await sshTrustHostKey(
        pendingHostVerification.targetHost,
        pendingHostVerification.targetPort,
        pendingHostVerification.verification.key_type || 'ssh-ed25519',
        pendingHostVerification.verification.raw_public_key_b64 || ''
      );
      const { connId, overrideConn } = pendingHostVerification;
      setPendingHostVerification(null);
      await handleLaunch(connId, overrideConn, true);
    } catch (err: any) {
      setErrorMsg(`Failed to trust host key: ${err?.message || err}`);
      setPendingHostVerification(null);
    }
  };

  // OpenSSH Key Pair Generator Handler
  const handleGenerateKeyPairAction = async () => {
    setIsGeneratingKey(true);
    try {
      const res = await sshGenerateKeyPair(
        keyGenName.trim() || 'id_ed25519',
        keyGenComment.trim() || 'sshdesktop',
        keyGenPassphrase.trim() || undefined
      );
      setGeneratedResult(res);
      const refreshedKeys = await sshListLocalKeys();
      setLocalKeys(refreshedKeys);
    } catch (err: any) {
      useNotificationStore.getState().addNotification({
        title: 'Key Generation Failed',
        message: err?.message || String(err),
        type: 'error'
      });
    } finally {
      setIsGeneratingKey(false);
    }
  };

  // Select generated key pair
  const handleUseGeneratedKeyAction = (res: GeneratedKeyPair) => {
    setPrivateKeyPath(res.private_key_path);
    setUploadedKey({
      name: res.private_key_path.split(/[\\/]/).pop() || 'id_ed25519',
      size: 'Local Key File',
      type: 'OpenSSH Ed25519 Key',
      content: res.private_key_path,
    });
    setAuthMethod('key');
    if (keyGenPassphrase) {
      setKeyPassphrase(keyGenPassphrase);
    }
    setShowKeyGenModal(false);
  };

  // Install public key to remote server ~/.ssh/authorized_keys
  const handleInstallPublicKeyAction = async (pubKey: string) => {
    if (!selectedId) {
      useNotificationStore.getState().addNotification({
        title: 'No Server Selected',
        message: 'Please select or connect to a server profile first.',
        type: 'warning'
      });
      return;
    }
    setKeyInstallStatus('Installing public key to remote ~/.ssh/authorized_keys...');
    try {
      const res = await sshInstallPublicKey(selectedId, pubKey);
      setKeyInstallStatus(res || 'Public key successfully registered in authorized_keys (0600)!');
    } catch (err: any) {
      setKeyInstallStatus(`Installation failed: ${err?.message || err}`);
    }
  };

  // Open Edit Profile Modal
  const handleOpenEditModal = (targetConn?: any) => {
    // Ensure targetConn is an actual connection object, not a React SyntheticEvent
    const connToEdit = (targetConn && typeof targetConn === 'object' && ('host' in targetConn || 'id' in targetConn))
      ? targetConn
      : selectedConn;

    if (!connToEdit) return;

    const keyP = (connToEdit as any).privateKeyPath || (connToEdit as any).private_key_path || '';
    const isKey = (connToEdit as any).authMethod === 'key' || (connToEdit as any).auth_method === 'key' || (Boolean(keyP) && !connToEdit.password);

    setModalMode('edit');
    setModalForm({
      id: connToEdit.id,
      name: connToEdit.name || '',
      host: connToEdit.host || '',
      port: connToEdit.port || 22,
      username: connToEdit.username || '',
      authMethod: isKey ? 'key' : 'password',
      password: connToEdit.password || '',
      privateKeyPath: keyP,
      passphrase: (connToEdit as any).passphrase || '',
      saveToSshConfig: Boolean(connToEdit.fromSshConfig),
      proxy_jump: (connToEdit as any).proxy_jump || (connToEdit as any).proxyJump || '',
      keepalive_interval_sec: (connToEdit as any).keepalive_interval_sec ?? (connToEdit as any).keepaliveIntervalSec ?? 15,
      group: connToEdit.group || 'Servers',
      tags: Array.isArray(connToEdit.tags) ? connToEdit.tags.join(', ') : (connToEdit.tags || ''),
    });
    setProfileModalOpen(true);
  };

  // Open Add Profile Modal
  const handleOpenAddModal = () => {
    setModalMode('add');
    setModalForm({
      id: '',
      name: '',
      host: '',
      port: 22,
      username: '',
      authMethod: 'password',
      password: '',
      privateKeyPath: '',
      passphrase: '',
      saveToSshConfig: true,
      proxy_jump: '',
      keepalive_interval_sec: 15,
      group: 'Servers',
      tags: '',
    });
    setProfileModalOpen(true);
  };

  // Save Add/Edit Profile Modal
  const handleSaveProfileModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalForm.host.trim()) return;

    const cleanUser = modalForm.username.trim();
    const cleanHost = modalForm.host.trim();
    const cleanPort = Number(modalForm.port) || 22;
    const cleanName = modalForm.name.trim() || (cleanUser ? `${cleanUser}@${cleanHost}` : cleanHost);
    const keyPath = modalForm.authMethod === 'key' ? sanitizeKeyPath(modalForm.privateKeyPath) : undefined;
    const keyPass = modalForm.authMethod === 'key' ? (modalForm.passphrase?.trim() || undefined) : undefined;
    if (keyPath && !isTauri() && isPpkContentOrPath(keyPath)) {
      notifyError(
        'PuTTY (.ppk) keys are not supported in Web Mode. Export the key as OpenSSH/PEM (puttygen key.ppk -O private-openssh -o key.pem) or switch to Desktop Mode.',
        'PuTTY .ppk Format Not Supported in Web Mode',
        'SSH'
      );
      return;
    }
    const pass = modalForm.password?.trim() || undefined;
    const cleanTags = modalForm.tags
      ? modalForm.tags.split(',').map(t => t.trim()).filter(Boolean)
      : ['Linux', 'SSH Desktop'];
    const cleanGroup = modalForm.group?.trim() || 'Servers';
    const cleanProxyJump = modalForm.proxy_jump?.trim() || undefined;
    const cleanKeepalive = Number(modalForm.keepalive_interval_sec) || 15;

    // OpenSSH Config sync (only write filesystem paths as IdentityFile, never raw inline key material)
    if (modalForm.saveToSshConfig) {
      const identityPath =
        keyPath && !/PRIVATE KEY|PuTTY-User-Key-File|[\r\n]/.test(keyPath)
          ? keyPath
          : undefined;
      sshConfigSaveHost({
        host: cleanName.toLowerCase().replace(/\s+/g, '-'),
        hostname: cleanHost,
        user: cleanUser,
        port: cleanPort,
        identity_file: identityPath,
        identities_only: Boolean(identityPath),
      }).catch(e => console.warn('Sync to ~/.ssh/config error:', e));
    }

    const syncActiveProfileFields = (profilePassphrase?: string) => {
      setHost(cleanHost);
      setPort(cleanPort);
      setUsername(cleanUser);
      setServerName(cleanName);
      setPassword(pass || '');
      setPrivateKeyPath(keyPath || '');
      setKeyPassphrase(profilePassphrase || '');
      setAuthMethod(modalForm.authMethod);
      setUploadedKey(keyPath ? toUploadedKeyInfo(keyPath, 'Saved Key') : null);
      setProfileModalOpen(false);
    };

    if (modalMode === 'edit') {
      const existing = connections.find(c => c.id === modalForm.id);
      const updatedConn: any = {
        ...existing,
        id: modalForm.id,
        name: cleanName,
        host: cleanHost,
        port: cleanPort,
        username: cleanUser,
        authMethod: modalForm.authMethod,
        auth_method: modalForm.authMethod,
        password: pass,
        privateKeyPath: keyPath,
        private_key_path: keyPath,
        passphrase: keyPass,
        proxy_jump: cleanProxyJump,
        keepalive_interval_sec: cleanKeepalive,
        color: existing?.color || '#89b4fa',
        group: cleanGroup,
        tags: cleanTags,
        created_at: existing?.created_at || Date.now(),
      };
      updateConnection(modalForm.id, updatedConn);
      setSelectedId(modalForm.id);
      syncActiveProfileFields(keyPass);
      void handleProbeSingleHost(updatedConn);
    } else {
      const newId = `server-${Date.now()}`;
      const newConn: any = {
        id: newId,
        name: cleanName,
        host: cleanHost,
        port: cleanPort,
        username: cleanUser,
        authMethod: modalForm.authMethod,
        auth_method: modalForm.authMethod,
        password: pass,
        privateKeyPath: keyPath,
        private_key_path: keyPath,
        passphrase: keyPass,
        proxy_jump: cleanProxyJump,
        keepalive_interval_sec: cleanKeepalive,
        color: '#89b4fa',
        group: cleanGroup,
        tags: cleanTags,
        created_at: Date.now()
      };
      addConnection(newConn);
      setSelectedId(newId);
      syncActiveProfileFields(keyPass);
      void handleProbeSingleHost(newConn);
    }
  };

  // ~/.ssh/config Parser
  const handleImportSshConfig = (e: React.FormEvent) => {
    e.preventDefault();
    if (!sshConfigInput.trim()) return;

    const lines = sshConfigInput.split(/\r?\n/);
    const parsedServers: any[] = [];
    let currentHost: any = null;

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;

      const [key, ...rest] = line.split(/\s+/);
      const val = rest.join(' ');
      const lowerKey = key.toLowerCase();

      if (lowerKey === 'host') {
        if (currentHost && currentHost.host) {
          parsedServers.push(currentHost);
        }
        currentHost = {
          id: `ssh-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
          name: val,
          host: '',
          port: 22,
          username: '',
          authMethod: 'password',
          color: '#cba6f7',
          group: 'SSH Config',
          tags: ['Imported', 'SSH Config']
        };
      } else if (currentHost) {
        if (lowerKey === 'hostname') {
          currentHost.host = val;
        } else if (lowerKey === 'user') {
          currentHost.username = val;
        } else if (lowerKey === 'port') {
          currentHost.port = parseInt(val) || 22;
        } else if (lowerKey === 'identityfile') {
          currentHost.authMethod = 'key';
          currentHost.privateKeyPath = val;
        }
      }
    }

    if (currentHost && currentHost.host) {
      parsedServers.push(currentHost);
    }

    parsedServers.forEach(s => addConnection(s));
    setSshConfigImportCount(parsedServers.length);
    setTimeout(() => {
      if (parsedServers.length > 0) {
        setSelectedId(parsedServers[0].id);
      }
      setShowImportModal(false);
      setSshConfigImportCount(null);
      setSshConfigInput('');
    }, 1200);
  };

  // Active Wallpaper
  const isCustom = wallpaper?.startsWith('data:') || wallpaper?.startsWith('http') || wallpaper?.startsWith('blob:');
  const activeWallpaperItem = WALLPAPERS.find(w => w.id === wallpaper) || WALLPAPERS[0];
  const activeWallpaperUrl = isCustom ? wallpaper : activeWallpaperItem.url;

  return (
    <div 
      className="relative w-screen h-screen overflow-hidden select-none bg-[#0c0d14] text-white flex flex-col font-sans"
      style={{
        backgroundImage: `url("${activeWallpaperUrl}")`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat',
      }}
    >
      {/* Deep Frosted Acrylic Glass Layer */}
      <div className="absolute inset-0 bg-black/50 backdrop-blur-3xl" />
      <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-transparent to-black/60 pointer-events-none" />

      {/* Top macOS Menu Bar */}
      <div 
        data-tauri-drag-region
        className="relative z-30 shrink-0 w-full h-8 bg-black/40 backdrop-blur-2xl border-b border-white/10 px-4 flex items-center justify-between text-xs text-white/90 window-drag"
      >
        {/* Left Apple Menu & App Identity */}
        <div className="flex items-center space-x-4">
          <div className="relative">
            <button
              onClick={() => setShowAppleMenu(!showAppleMenu)}
              className="p-1.5 hover:bg-white/10 rounded-md flex items-center justify-center transition-colors cursor-pointer"
              title="Apple Menu"
            >
              <AppleMenuIcon className="w-3.5 h-3.5 text-white" />
            </button>

            {/* Apple Dropdown */}
            {showAppleMenu && (
              <div 
                className="absolute top-7 left-0 w-52 bg-[#181825]/95 backdrop-blur-2xl border border-white/15 rounded-xl shadow-2xl py-1 text-xs text-gray-200 z-50 animate-in fade-in duration-100"
                onClick={() => setShowAppleMenu(false)}
              >
                <div 
                  onClick={() => setShowAboutModal(true)}
                  className="px-3.5 py-1.5 hover:bg-blue-600 hover:text-white rounded-md mx-1 cursor-pointer font-medium"
                >
                  About SSH Desktop
                </div>
                <div 
                  onClick={() => setShowOnboardingTour(true)}
                  className="px-3.5 py-1.5 hover:bg-blue-600 hover:text-white rounded-md mx-1 cursor-pointer flex items-center justify-between font-medium text-blue-300 hover:text-white"
                >
                  <span>Getting Started Tour...</span>
                  <span className="text-[10px] bg-blue-500/20 px-1.5 py-0.5 rounded-full border border-blue-400/30">Tour</span>
                </div>
                <div 
                  onClick={() => window.open('https://sshdesktop.com', '_blank', 'noopener,noreferrer')}
                  className="px-3.5 py-1.5 hover:bg-blue-600 hover:text-white rounded-md mx-1 cursor-pointer flex items-center justify-between"
                >
                  <span>Visit sshdesktop.com</span>
                  <span className="text-[10px] text-white/50">↗</span>
                </div>
                <div className="my-1 border-t border-white/10 mx-2" />
                <div 
                  onClick={() => setShowProfileManagerModal(true)}
                  className="px-3.5 py-1.5 hover:bg-blue-600 hover:text-white rounded-md mx-1 cursor-pointer flex items-center justify-between"
                >
                  <span>Server Profile Manager...</span>
                  <span className="text-[10px] bg-white/10 px-1.5 py-0.5 rounded-full">{connections.length}</span>
                </div>
                <div 
                  onClick={handleOpenAddModal}
                  className="px-3.5 py-1.5 hover:bg-blue-600 hover:text-white rounded-md mx-1 cursor-pointer"
                >
                  Add Server Profile...
                </div>
                <div 
                  onClick={() => setShowImportModal(true)}
                  className="px-3.5 py-1.5 hover:bg-blue-600 hover:text-white rounded-md mx-1 cursor-pointer"
                >
                  Import ~/.ssh/config...
                </div>
                <div className="my-1 border-t border-white/10 mx-2" />
                <div 
                  onClick={() => {
                    if (!isTauri()) {
                      useNotificationStore.getState().addNotification({
                        title: 'Native PuTTY Launch Unavailable',
                        message: 'Native PuTTY launch requires the SSH Desktop Windows desktop app. Use the built-in browser SSH terminal here.',
                        type: 'info'
                      });
                      return;
                    }
                    const hostToLaunch = host || selectedConn?.host;
                    if (hostToLaunch) sshLaunchPutty(selectedConn?.id || 'default');
                  }}
                  className="px-3.5 py-1.5 hover:bg-blue-600 hover:text-white rounded-md mx-1 cursor-pointer flex items-center space-x-2"
                >
                  <Terminal className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Launch PuTTY Terminal</span>
                </div>
                <div className="my-1 border-t border-white/10 mx-2" />
                <div 
                  onClick={() => window.location.reload()}
                  className="px-3.5 py-1.5 hover:bg-blue-600 hover:text-white rounded-md mx-1 cursor-pointer"
                >
                  Restart Session
                </div>
              </div>
            )}
          </div>

          <span className="font-bold tracking-tight text-white flex items-center space-x-2">
            <SshDesktopLogo className="w-4 h-4" />
            <span>SSH Desktop</span>
          </span>

          <span className="text-white/40 hidden sm:inline">|</span>
          <span className="text-white/70 text-[11px] hidden sm:inline">Linux Remote Desktop</span>
        </div>

        {/* Right Status Controls */}
        <div className="flex items-center space-x-3.5 text-[11px] font-medium">
          {/* Probe Latency Badge */}
          {probeResult.status === 'success' && (
            <div className="hidden md:flex items-center space-x-1 text-emerald-400 font-mono bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <span>{probeResult.latency}ms</span>
            </div>
          )}

          {/* Test Probe Action */}
          <button
            onClick={handleTestProbe}
            disabled={isTestingProbe}
            className="hidden sm:flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 text-white/80 hover:text-white transition-colors"
            title="Probe host connectivity on port 22"
          >
            <Wifi className={`w-3 h-3 ${isTestingProbe ? 'animate-spin text-blue-400' : 'text-emerald-400'}`} />
            <span>{isTestingProbe ? 'Probing...' : 'Test Port 22'}</span>
          </button>

          {/* Getting Started Guide / Tour Button */}
          <button
            onClick={() => setShowOnboardingTour(true)}
            className="p-1 hover:bg-white/10 rounded-md text-white/70 hover:text-white transition-colors"
            title="Getting Started Guide & Interactive Tour"
          >
            <HelpCircle className="w-3.5 h-3.5 text-blue-400" />
          </button>

          {/* Wallpaper Quick Switcher Button */}
          <div className="relative">
            <button
              onClick={() => setShowWallpaperMenu(!showWallpaperMenu)}
              className="p-1 hover:bg-white/10 rounded-md text-white/70 hover:text-white transition-colors"
              title="Change 4K Wallpaper"
            >
              <Palette className="w-3.5 h-3.5" />
            </button>

            {showWallpaperMenu && (
              <div 
                className="absolute top-7 right-0 w-64 bg-[#181825]/95 backdrop-blur-2xl border border-white/15 rounded-2xl shadow-2xl p-2 z-50 animate-in fade-in duration-100"
                onClick={() => setShowWallpaperMenu(false)}
              >
                <div className="text-[10px] font-bold text-gray-400 uppercase tracking-wider px-2 py-1 mb-1">
                  macOS 4K Wallpapers
                </div>
                <div className="grid grid-cols-2 gap-1.5 max-h-56 overflow-y-auto pr-1">
                  {WALLPAPERS.map(w => (
                    <button
                      key={w.id}
                      onClick={() => updateSettings({ wallpaper: w.id })}
                      className={`relative rounded-xl overflow-hidden p-1 text-left border transition-all ${
                        wallpaper === w.id ? 'border-blue-400 ring-2 ring-blue-500/40 bg-blue-500/10' : 'border-white/10 hover:border-white/20'
                      }`}
                    >
                      <img src={w.thumbnail} alt={w.name} className="w-full h-12 object-cover rounded-lg mb-1" />
                      <div className="text-[10px] font-semibold text-white truncate px-0.5">{w.name}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Clock */}
          <div className="flex items-center space-x-1.5 pl-1">
            <span className="text-white/80">{liveDate}</span>
            <span className="font-bold text-white font-mono">{liveTime || '12:00'}</span>
          </div>

          {/* Window Controls */}
          <div className="h-4 w-px bg-white/10 mx-1 shrink-0" />
          <MainWindowControls variant="dark" />
        </div>
      </div>

      {/* Main Center Canvas: Enterprise Infrastructure Hub */}
      <HomeDashboardView
        connections={connections}
        onConnect={async (conn, pwdOverride) => {
          setSelectedId(conn.id);
          if (pwdOverride) {
            await handleLaunch(conn.id, { ...conn, password: pwdOverride });
          } else {
            await handleLaunch(conn.id, conn);
          }
        }}
        onOpenAddModal={handleOpenAddModal}
        onOpenEditModal={handleOpenEditModal}
        onDeleteConnection={handleDeleteConnection}
        onOpenImportModal={() => setShowImportModal(true)}
        onOpenKeyGenModal={() => setShowKeyGenModal(true)}
        onOpenProfileManager={() => setShowProfileManagerModal(true)}
        onOpenAboutModal={() => setShowAboutModal(true)}
        onOpenOnboardingTour={() => setShowOnboardingTour(true)}
        probeStatuses={probeStatuses}
        onProbeHost={handleProbeSingleHost}
        onProbeAll={handleProbeAllHosts}
        isProbingAll={isProbingAll}
        agentKeyCount={agentStatus?.keys?.length || 0}
        localKeyCount={localKeys.length}
        connectError={errorMsg}
        onClearConnectError={() => setErrorMsg(null)}
      />

      {/* Bottom Session Controls Bar */}
      <div className="relative z-30 shrink-0 w-full px-6 py-2 bg-black/30 backdrop-blur-xl border-t border-white/10 flex items-center justify-between text-[11px] text-white/70">
        <div className="flex items-center space-x-2">
          <Shield className="w-3.5 h-3.5 text-emerald-400" />
          <span>Direct SSH2 Transport · Agentless</span>
        </div>

        <div className="flex items-center space-x-5">
          <button
            onClick={() => {
              if (!isTauri()) {
                useNotificationStore.getState().addNotification({
                  title: 'Native PuTTY Launch Unavailable',
                  message: 'Native PuTTY launch requires the SSH Desktop Windows desktop app. Use the built-in browser SSH terminal here.',
                  type: 'info'
                });
                return;
              }
              if (selectedConn?.host) {
                sshLaunchPutty(selectedConn.id);
              }
            }}
            className="flex items-center space-x-1 hover:text-white transition-colors"
            title={isTauri() ? 'Open native PuTTY terminal' : 'Native PuTTY terminal (Desktop app only)'}
          >
            <Terminal className="w-3 h-3 text-emerald-400" />
            <span>PuTTY Terminal</span>
          </button>

          <button
            onClick={() => window.location.reload()}
            className="flex items-center space-x-1 hover:text-white transition-colors"
          >
            <RotateCcw className="w-3 h-3 text-amber-400" />
            <span>Restart</span>
          </button>

          <button
            onClick={async () => {
              useConnectionStore.getState().setShuttingDown(true);
              await appExitClean();
            }}
            className="flex items-center space-x-1 hover:text-rose-400 transition-colors"
          >
            <Power className="w-3 h-3 text-rose-400" />
            <span>Quit</span>
          </button>
        </div>
      </div>

      {/* Fullscreen Boot / Connecting Overlay */}
      {isConnecting && (
        <div className="fixed inset-0 z-50 bg-[#0f111a]/95 backdrop-blur-3xl flex flex-col items-center justify-center p-8 text-center animate-in fade-in duration-200">
          <div className="w-full max-w-sm flex flex-col items-center space-y-5">
            <div className="w-20 h-20 rounded-3xl bg-gradient-to-tr from-blue-600 via-indigo-600 to-purple-600 flex items-center justify-center shadow-[0_10px_40px_rgba(59,130,246,0.5)] border border-white/30 animate-pulse p-2">
              <SshDesktopLogo className="w-full h-full" />
            </div>

            <div className="w-64 h-1.5 bg-white/10 rounded-full overflow-hidden shadow-inner">
              <div 
                className="h-full bg-white rounded-full transition-all duration-500 ease-out shadow-[0_0_12px_rgba(255,255,255,0.8)]"
                style={{ width: `${connectingProgress}%` }}
              />
            </div>

            <div className="space-y-1">
              <div className="text-sm font-semibold text-white tracking-wide">
                Connecting to {serverName || host}...
              </div>
              <div className="text-[11px] text-gray-400 font-mono">
                {connectingStep}
              </div>
            </div>

            <button
              onClick={() => {
                setIsConnecting(false);
                setErrorMsg('Connection cancelled by user.');
              }}
              className="px-4 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white/80 hover:text-white text-xs font-medium border border-white/15 transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Unified Add / Edit Server Profile Modal */}
      {profileModalOpen && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-md z-[60] flex items-center justify-center p-4 sm:p-6 animate-in fade-in duration-150">
          <form onSubmit={handleSaveProfileModal} className="bg-[#181a2c]/95 backdrop-blur-2xl border border-white/20 rounded-3xl w-full max-w-md p-6 space-y-3.5 shadow-2xl text-xs text-gray-200 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center space-x-2">
                <Server className="w-4 h-4 text-blue-400" />
                <span className="font-bold text-sm text-white">
                  {modalMode === 'edit' ? 'Edit Server Profile' : 'New Server Profile'}
                </span>
              </div>
              <button 
                type="button" 
                onClick={() => setProfileModalOpen(false)}
                className="w-6 h-6 rounded-full hover:bg-white/10 text-white/60 hover:text-white flex items-center justify-center transition-colors"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-gray-300 block mb-1 font-medium">Profile Name (optional)</label>
                <input
                  type="text"
                  placeholder="e.g. Production Cluster, Database Node"
                  value={modalForm.name}
                  onChange={e => setModalForm(f => ({ ...f, name: e.target.value }))}
                  className="w-full bg-[#10121d] border border-white/10 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="text-gray-300 block mb-1 font-medium">IP Address / Domain</label>
                  <input
                    type="text"
                    required
                    placeholder="192.168.1.100"
                    value={modalForm.host}
                    onChange={e => setModalForm(f => ({ ...f, host: e.target.value }))}
                    className="w-full bg-[#10121d] border border-white/10 rounded-xl px-3 py-2 text-white font-mono focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-gray-300 font-medium">Port</label>
                    <div className="flex items-center space-x-1">
                      <button type="button" onClick={() => setModalForm(f => ({ ...f, port: 22 }))} className={`px-1.5 py-0.5 rounded text-[10px] ${modalForm.port === 22 ? 'bg-blue-600 text-white' : 'bg-white/10 text-gray-400 hover:text-white'}`}>22 (SSH)</button>
                    </div>
                  </div>
                  <input
                    type="number"
                    value={modalForm.port || ''}
                    placeholder="22"
                    onChange={e => setModalForm(f => ({ ...f, port: e.target.value === '' ? ('' as any) : (parseInt(e.target.value) || 0) }))}
                    onBlur={() => setModalForm(f => ({ ...f, port: Number(f.port) || 22 }))}
                    className="w-full bg-[#10121d] border border-white/10 rounded-xl px-3 py-2 text-white font-mono focus:outline-none focus:border-blue-500 text-center"
                  />
                </div>
              </div>

              <div>
                <label className="text-gray-300 block mb-1 font-medium">SSH Username</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. root, ubuntu, or admin"
                  value={modalForm.username}
                  onChange={e => setModalForm(f => ({ ...f, username: e.target.value }))}
                  className="w-full bg-[#10121d] border border-white/10 rounded-xl px-3 py-2 text-white font-mono focus:outline-none focus:border-blue-500 placeholder:text-gray-500"
                />
              </div>

              {/* Authentication Method Selector in Modal */}
              <div className="space-y-1 pt-1">
                <label className="text-gray-300 block font-medium">Authentication Method</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setModalForm(f => ({ ...f, authMethod: 'password' }))}
                    className={`py-1.5 px-3 rounded-xl border flex items-center justify-center space-x-1.5 transition-all ${
                      modalForm.authMethod === 'password'
                        ? 'bg-blue-600 text-white border-blue-500 shadow-sm'
                        : 'bg-white/5 text-gray-400 border-white/10 hover:text-white'
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>Password</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setModalForm(f => ({ ...f, authMethod: 'key' }))}
                    className={`py-1.5 px-3 rounded-xl border flex items-center justify-center space-x-1.5 transition-all ${
                      modalForm.authMethod === 'key'
                        ? 'bg-blue-600 text-white border-blue-500 shadow-sm'
                        : 'bg-white/5 text-gray-400 border-white/10 hover:text-white'
                    }`}
                  >
                    <Key className="w-3.5 h-3.5" />
                    <span>SSH Key</span>
                  </button>
                </div>
              </div>

              {modalForm.authMethod === 'password' ? (
                <div>
                  <label className="text-gray-300 block mb-1 font-medium">Password</label>
                  <input
                    type="password"
                    value={modalForm.password}
                    onChange={e => setModalForm(f => ({ ...f, password: e.target.value }))}
                    placeholder="Saved password..."
                    className="w-full bg-[#10121d] border border-white/10 rounded-xl px-3 py-2 text-white font-mono focus:outline-none focus:border-blue-500"
                  />
                </div>
              ) : (() => {
                const modalKeyMeta = modalForm.privateKeyPath.trim()
                  ? detectSshKeyMetadata(modalForm.privateKeyPath)
                  : null;
                const runtimeMode: 'desktop' | 'web' = isTauri() ? 'desktop' : 'web';
                return (
                <div className="space-y-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-gray-300 font-medium">Private Key File</label>
                      <span className="text-[10px] text-gray-500">
                        {getSupportedSshKeyFormatsLabel(runtimeMode)}
                      </span>
                    </div>

                    {modalKeyMeta?.isContent ? (
                      <div className="p-2.5 rounded-xl bg-blue-600/15 border border-blue-500/40 flex items-center justify-between gap-2">
                        <div className="flex items-center space-x-2.5 min-w-0">
                          <FileCode className="w-4 h-4 text-blue-400 shrink-0" />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-white truncate flex items-center gap-1.5">
                              <span>{modalKeyMeta.label}</span>
                              {modalKeyMeta.encrypted && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[9px] font-medium">
                                  Passphrase Protected
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-gray-400 font-mono">
                              {modalForm.privateKeyPath.trim().length} bytes (Loaded in memory)
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center space-x-1 shrink-0">
                          <button
                            type="button"
                            onClick={handleSelectModalKeyFile}
                            className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] font-medium transition-colors"
                          >
                            Replace
                          </button>
                          <button
                            type="button"
                            onClick={() => setModalForm(f => ({ ...f, privateKeyPath: '' }))}
                            className="p-1 hover:bg-white/10 rounded text-gray-400 hover:text-rose-400"
                            title="Clear key"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="flex items-center space-x-2">
                          <input
                            type="text"
                            value={modalForm.privateKeyPath}
                            onChange={e => setModalForm(f => ({ ...f, privateKeyPath: e.target.value }))}
                            placeholder="e.g. ~/.ssh/id_ed25519, ~/.ssh/key.pem, or ~/.ssh/key.key"
                            className="flex-1 bg-[#10121d] border border-white/10 rounded-xl px-3 py-2 text-white font-mono text-xs focus:outline-none focus:border-blue-500"
                          />
                          <button
                            type="button"
                            onClick={handleSelectModalKeyFile}
                            className="px-3 py-2 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-medium transition-colors shrink-0 flex items-center space-x-1"
                          >
                            <Key className="w-3.5 h-3.5 text-blue-400" />
                            <span>Browse</span>
                          </button>
                        </div>
                        <div
                          onClick={handleSelectModalKeyFile}
                          onDragOver={e => { e.preventDefault(); setIsDraggingModalKey(true); }}
                          onDragLeave={() => setIsDraggingModalKey(false)}
                          onDrop={handleModalKeyDrop}
                          className={`border border-dashed rounded-xl px-3 py-2 flex items-center justify-center space-x-2 text-center cursor-pointer transition-colors ${
                            isDraggingModalKey
                              ? 'border-blue-400 bg-blue-500/10 text-blue-200'
                              : 'border-white/15 hover:border-blue-500/50 bg-white/[0.02] text-gray-400 hover:text-gray-200'
                          }`}
                        >
                          <Upload className="w-3.5 h-3.5 shrink-0" />
                          <span className="text-[11px]">
                            Drop SSH key file here or click to browse ({runtimeMode === 'desktop' ? '.pem, .key, .openssh, .ppk, id_ed25519' : '.pem, .key, .openssh, id_ed25519'})
                          </span>
                        </div>
                        {modalKeyMeta && (
                          <div className="text-[10px] text-gray-400 flex items-center gap-1.5 font-mono">
                            <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                            <span>Detected: {modalKeyMeta.label}</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="text-gray-400 block mb-1 font-medium text-xs flex items-center space-x-1">
                      <Key className="w-3.5 h-3.5 text-blue-400" />
                      <span>Key Passphrase (Optional - if private key is encrypted)</span>
                    </label>
                    <input
                      type="password"
                      value={modalForm.passphrase || ''}
                      onChange={e => setModalForm(f => ({ ...f, passphrase: e.target.value }))}
                      placeholder="Optional key passphrase..."
                      className="w-full bg-[#10121d] border border-white/10 rounded-xl px-3 py-2 text-white font-mono text-xs focus:outline-none focus:border-blue-500"
                    />
                  </div>

                  <div>
                    <label className="text-gray-400 block mb-1 font-medium text-xs flex items-center space-x-1">
                      <Shield className="w-3.5 h-3.5 text-amber-400" />
                      <span>Sudo Password (Optional - for admin/root commands)</span>
                    </label>
                    <input
                      type="password"
                      value={modalForm.password}
                      onChange={e => setModalForm(f => ({ ...f, password: e.target.value }))}
                      placeholder="Optional sudo password for commands..."
                      className="w-full bg-[#10121d] border border-white/10 rounded-xl px-3 py-2 text-white font-mono text-xs focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>
                );
              })()}
              {/* Group & Tags */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-gray-300 block mb-1 font-medium">Group / Category</label>
                  <input
                    type="text"
                    value={modalForm.group || ''}
                    onChange={e => setModalForm(f => ({ ...f, group: e.target.value }))}
                    placeholder="e.g. Servers, Production, DB"
                    className="w-full bg-[#10121d] border border-white/10 rounded-xl px-3 py-2 text-white text-xs focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="text-gray-300 block mb-1 font-medium">Tags (comma-separated)</label>
                  <input
                    type="text"
                    value={modalForm.tags || ''}
                    onChange={e => setModalForm(f => ({ ...f, tags: e.target.value }))}
                    placeholder="e.g. aws, eu-central, primary"
                    className="w-full bg-[#10121d] border border-white/10 rounded-xl px-3 py-2 text-white text-xs focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              {/* Enterprise Bastion ProxyJump & Keepalive */}
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="text-gray-300 block mb-1 font-medium">ProxyJump Bastion (Optional)</label>
                  <input
                    type="text"
                    value={modalForm.proxy_jump || ''}
                    onChange={e => setModalForm(f => ({ ...f, proxy_jump: e.target.value }))}
                    placeholder="e.g. jumpuser@bastion.example.com:22"
                    className="w-full bg-[#10121d] border border-white/10 rounded-xl px-3 py-2 text-white font-mono text-xs focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="text-gray-300 block mb-1 font-medium">Keepalive (s)</label>
                  <input
                    type="number"
                    min="0"
                    max="300"
                    value={modalForm.keepalive_interval_sec ?? 15}
                    onChange={e => setModalForm(f => ({ ...f, keepalive_interval_sec: Number(e.target.value) || 0 }))}
                    className="w-full bg-[#10121d] border border-white/10 rounded-xl px-3 py-2 text-white font-mono text-xs focus:outline-none focus:border-blue-500 text-center"
                  />
                </div>
              </div>

              {/* Sync with ~/.ssh/config */}
              <div className="pt-1 border-t border-white/5">
                <label className="flex items-center space-x-2 text-xs text-gray-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={modalForm.saveToSshConfig ?? true}
                    onChange={e => setModalForm(f => ({ ...f, saveToSshConfig: e.target.checked }))}
                    className="w-3.5 h-3.5 rounded border-white/20 bg-white/10 text-blue-600 focus:ring-0 cursor-pointer"
                  />
                  <span>Sync to OpenSSH <span className="font-mono text-emerald-400">~/.ssh/config</span></span>
                </label>
                <div className="text-[10px] text-gray-500 pl-5.5">
                  Maintains non-destructive <span className="font-mono text-gray-400">Host</span> blocks in your system OpenSSH configuration
                </div>
              </div>
            </div>

            <div className="flex justify-between items-center pt-3 border-t border-white/10">
              {modalMode === 'edit' ? (
                <button
                  type="button"
                  onClick={() => {
                    setProfileToDelete({
                      id: modalForm.id,
                      name: modalForm.name || modalForm.host,
                      host: modalForm.host,
                      port: modalForm.port,
                      username: modalForm.username,
                    });
                  }}
                  className="px-3 py-1.5 rounded-xl text-xs text-rose-400 hover:bg-rose-500/20 transition-colors flex items-center space-x-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              ) : <div />}

              <div className="flex space-x-2">
                <button
                  type="button"
                  onClick={() => setProfileModalOpen(false)}
                  className="px-3.5 py-1.5 rounded-xl text-xs text-gray-400 hover:text-white hover:bg-white/5 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-xl text-xs bg-blue-600 hover:bg-blue-500 text-white font-semibold shadow-md transition-all active:scale-95"
                >
                  {modalMode === 'edit' ? 'Save Changes' : 'Create Profile'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Import from ~/.ssh/config Modal */}
      {showImportModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-md z-50 flex items-center justify-center p-4 sm:p-6 animate-in fade-in duration-150">
          <form onSubmit={handleImportSshConfig} className="bg-[#181a2c]/95 backdrop-blur-2xl border border-white/20 rounded-3xl w-full max-w-lg p-6 space-y-3.5 shadow-2xl text-xs text-gray-200">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center space-x-2">
                <FileCode className="w-4 h-4 text-purple-400" />
                <h3 className="font-bold text-sm text-white">Import from ~/.ssh/config</h3>
              </div>
              <button 
                type="button" 
                onClick={() => setShowImportModal(false)}
                className="w-6 h-6 rounded-full hover:bg-white/10 text-white/60 hover:text-white flex items-center justify-center transition-colors"
              >
                ✕
              </button>
            </div>

            <p className="text-gray-400 text-xs">
              Paste contents of your OpenSSH configuration file. SSH Desktop will automatically extract and save host profiles:
            </p>

            <textarea
              rows={7}
              value={sshConfigInput}
              onChange={e => setSshConfigInput(e.target.value)}
              placeholder={`Host web-prod\n    HostName 192.168.1.50\n    User root\n    Port 22\n\nHost db-primary\n    HostName 10.0.0.8\n    User postgres\n    Port 5432`}
              className="w-full bg-[#10121d] border border-white/15 rounded-2xl p-3 text-white font-mono text-[11px] focus:outline-none focus:border-blue-400"
            />

            {sshConfigImportCount !== null && (
              <div className="p-2.5 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs flex items-center space-x-2">
                <CheckCircle2 className="w-4 h-4" />
                <span>Successfully imported {sshConfigImportCount} server profiles!</span>
              </div>
            )}

            <div className="flex justify-end space-x-2 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="px-3.5 py-1.5 rounded-xl text-xs text-gray-400 hover:text-white hover:bg-white/5 transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-xl text-xs bg-purple-600 hover:bg-purple-500 text-white font-semibold shadow-md transition-all active:scale-95"
              >
                Parse & Import Profiles
              </button>
            </div>
          </form>
        </div>
      )}

      {/* "About SSH Desktop" Modal */}
      {showAboutModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-md z-50 flex items-center justify-center p-6 animate-in fade-in duration-150">
          <div className="bg-[#181a2c]/95 backdrop-blur-2xl border border-white/20 rounded-3xl w-full max-w-sm p-6 text-center space-y-4 shadow-2xl text-xs text-gray-200">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-blue-600 via-indigo-600 to-purple-600 flex items-center justify-center shadow-2xl mx-auto border border-white/30 p-2">
              <SshDesktopLogo className="w-full h-full" />
            </div>

            <div>
              <h2 className="text-base font-bold text-white tracking-wide">SSH Desktop</h2>
              <p className="text-[11px] text-gray-400 mt-0.5">Version {CURRENT_VERSION}</p>
            </div>

            <div className="bg-white/5 border border-white/10 rounded-2xl p-3 text-left space-y-2 text-[11px]">
              <div className="flex justify-between">
                <span className="text-gray-400">Architecture:</span>
                <span className="text-white font-mono">Tauri 2.0 + Rust Core</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-400">Transport:</span>
                <span className="text-white font-mono">Pure SSH2 (russh/OpenSSH)</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-400">Memory Footprint:</span>
                <span className="text-emerald-400 font-mono font-bold">&lt; 30 MB RAM</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-400">Remote Daemon:</span>
                <span className="text-emerald-400 font-medium">Zero (Agentless)</span>
              </div>
            </div>

            <button
              onClick={() => setShowAboutModal(false)}
              className="w-full py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-semibold shadow-md transition-colors"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Interactive Onboarding Guide & How-To Tour Modal */}
      <OnboardingGuideModal
        isOpen={showOnboardingTour}
        onClose={() => setShowOnboardingTour(false)}
        onOpenAddServer={handleOpenAddModal}
        onOpenImportConfig={() => setShowImportModal(true)}
      />

      {/* ================= SERVER PROFILE MANAGER MODAL ================= */}
      {showProfileManagerModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-md z-50 flex items-center justify-center p-4 sm:p-6 animate-in fade-in duration-150">
          <div className="bg-[#181a2c]/95 backdrop-blur-2xl border border-white/20 rounded-3xl w-full max-w-4xl shadow-2xl flex flex-col max-h-[85vh] overflow-hidden text-xs text-gray-200">
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between shrink-0 bg-[#141524]">
              <div className="flex items-center space-x-3">
                <div className="w-9 h-9 rounded-2xl bg-blue-500/20 border border-blue-500/30 flex items-center justify-center shadow">
                  <SlidersHorizontal className="w-4 h-4 text-blue-400" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">Server Profile Manager</h3>
                  <p className="text-[11px] text-gray-400">
                    Manage, search, organize, and back up all {connections.length} remote servers
                  </p>
                </div>
              </div>

              <div className="flex items-center space-x-2">
                {/* View Mode Toggle */}
                <div className="flex items-center p-0.5 rounded-xl bg-black/40 border border-white/10">
                  <button
                    type="button"
                    onClick={() => setManagerViewMode('grid')}
                    className={`p-1.5 rounded-lg transition-colors ${managerViewMode === 'grid' ? 'bg-blue-600 text-white shadow' : 'text-gray-400 hover:text-white'}`}
                    title="Grid Cards View"
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setManagerViewMode('table')}
                    className={`p-1.5 rounded-lg transition-colors ${managerViewMode === 'table' ? 'bg-blue-600 text-white shadow' : 'text-gray-400 hover:text-white'}`}
                    title="Table List View"
                  >
                    <List className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Export / Backup JSON */}
                <button
                  type="button"
                  onClick={handleExportProfilesJson}
                  className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white transition-all flex items-center space-x-1"
                  title="Export all server profiles to a JSON backup file"
                >
                  <Download className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-[11px]">Export JSON</span>
                </button>

                {/* Import Backup JSON */}
                <input
                  type="file"
                  ref={importJsonInputRef}
                  accept=".json"
                  onChange={handleImportProfilesJson}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => importJsonInputRef.current?.click()}
                  className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white transition-all flex items-center space-x-1"
                  title="Import server profiles from a JSON backup file"
                >
                  <Upload className="w-3.5 h-3.5 text-cyan-400" />
                  <span className="text-[11px]">Import JSON</span>
                </button>

                {/* Add New Profile */}
                <button
                  type="button"
                  onClick={() => {
                    handleOpenAddModal();
                  }}
                  className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold transition-all flex items-center space-x-1 shadow"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span className="text-[11px]">New Server</span>
                </button>

                {/* Close */}
                <button
                  type="button"
                  onClick={() => setShowProfileManagerModal(false)}
                  className="w-7 h-7 rounded-full hover:bg-white/10 text-gray-400 hover:text-white flex items-center justify-center transition-colors ml-2"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Filter & Search Bar */}
            <div className="p-4 border-b border-white/10 bg-[#131422] flex items-center justify-between gap-4 flex-wrap shrink-0">
              {/* Search Bar */}
              <div className="relative flex-1 min-w-[240px]">
                <Search className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Search servers by name, IP, port, username, group or tags..."
                  value={profileSearch}
                  onChange={(e) => setProfileSearch(e.target.value)}
                  className="w-full pl-9 pr-8 py-2 bg-black/40 border border-white/10 rounded-xl text-xs text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 font-sans"
                />
                {profileSearch && (
                  <button
                    onClick={() => setProfileSearch('')}
                    className="absolute right-3 top-2 text-gray-400 hover:text-white text-xs"
                  >
                    ✕
                  </button>
                )}
              </div>

              {/* Group Filter Pills */}
              <div className="flex items-center space-x-1.5 overflow-x-auto scrollbar-none">
                <span className="text-[10px] text-gray-500 font-semibold uppercase tracking-wider shrink-0">Groups:</span>
                {profileGroups.map(grp => (
                  <button
                    key={grp}
                    type="button"
                    onClick={() => setSelectedGroupFilter(grp)}
                    className={`px-2.5 py-1 rounded-xl text-[11px] font-medium transition-all capitalize shrink-0 ${
                      selectedGroupFilter === grp
                        ? 'bg-blue-600 text-white shadow'
                        : 'bg-white/5 text-gray-400 hover:text-white hover:bg-white/10'
                    }`}
                  >
                    {grp} {grp === 'all' ? `(${connections.length})` : ''}
                  </button>
                ))}
              </div>
            </div>

            {/* Profiles Container */}
            <div className="flex-1 overflow-y-auto p-5">
              {filteredConnections.length === 0 ? (
                <div className="py-16 text-center space-y-3">
                  <Server className="w-12 h-12 text-gray-600 mx-auto" />
                  <div className="text-gray-400 font-medium">No server profiles match your filter.</div>
                  <button
                    onClick={() => { setProfileSearch(''); setSelectedGroupFilter('all'); }}
                    className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs transition-colors"
                  >
                    Reset Filters
                  </button>
                </div>
              ) : managerViewMode === 'grid' ? (
                /* 1. GRID CARDS VIEW */
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {filteredConnections.map(conn => {
                    const isSelected = selectedId === conn.id;
                    return (
                      <div
                        key={conn.id}
                        className={`p-4 rounded-2xl border transition-all flex flex-col justify-between space-y-3 ${
                          isSelected
                            ? 'bg-blue-600/15 border-blue-500/50 shadow-lg'
                            : 'bg-black/30 border-white/10 hover:border-white/20 hover:bg-black/40'
                        }`}
                      >
                        <div className="space-y-2">
                          {/* Card Header: Avatar, Name, Group Badge */}
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center space-x-3 min-w-0">
                              <div
                                className="w-10 h-10 rounded-2xl flex items-center justify-center text-sm font-bold shadow-md shrink-0 border border-white/15"
                                style={{ backgroundColor: conn.color ? `${conn.color}30` : '#89b4fa30', color: conn.color || '#89b4fa' }}
                              >
                                {conn.name ? conn.name[0].toUpperCase() : (conn.username ? conn.username[0].toUpperCase() : 'S')}
                              </div>
                              <div className="min-w-0">
                                <h4 className="text-xs font-bold text-white truncate" title={conn.name}>
                                  {conn.name}
                                </h4>
                                <div className="text-[10px] text-gray-400 font-mono truncate">
                                  {conn.username ? `${conn.username}@` : ''}{conn.host}:{conn.port || 22}
                                </div>
                              </div>
                            </div>

                            {conn.group && (
                              <span className="px-2 py-0.5 rounded-full bg-white/10 text-[9px] font-semibold text-gray-300 shrink-0">
                                {conn.group}
                              </span>
                            )}
                          </div>

                          {/* Details Row: Auth Method, Tags */}
                          <div className="flex items-center space-x-2 text-[10px] text-gray-400 pt-1">
                            <span className="flex items-center space-x-1 bg-white/5 px-2 py-0.5 rounded-md">
                              {conn.authMethod === 'key' || conn.privateKeyPath ? <Key className="w-3 h-3 text-blue-400" /> : <Lock className="w-3 h-3 text-amber-400" />}
                              <span>{conn.authMethod === 'key' || conn.privateKeyPath ? 'SSH Key' : 'Password'}</span>
                            </span>
                            {conn.tags && conn.tags.length > 0 && (
                              <span className="truncate text-gray-500">
                                #{conn.tags.join(' #')}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Card Actions: Select, Connect, Duplicate, Edit, Delete */}
                        <div className="pt-2 border-t border-white/10 flex items-center justify-between">
                          <div className="flex items-center space-x-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedId(conn.id);
                                setShowProfileManagerModal(false);
                              }}
                              className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center space-x-1 transition-all ${
                                isSelected
                                  ? 'bg-blue-600 text-white shadow-blue-500/30'
                                  : 'bg-white/10 hover:bg-white/20 text-gray-200'
                              }`}
                              title="Select this profile for the login screen"
                            >
                              <Check className="w-3 h-3" />
                              <span>{isSelected ? 'Active' : 'Select'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedId(conn.id);
                                setShowProfileManagerModal(false);
                                handleLaunch(conn.id, conn);
                              }}
                              className="px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center space-x-1 transition-all bg-emerald-600/30 hover:bg-emerald-600/40 text-emerald-300 border border-emerald-500/30 shadow-sm"
                              title="Connect to this server now"
                            >
                              <Server className="w-3 h-3" />
                              <span>Connect</span>
                            </button>
                          </div>

                          <div className="flex items-center space-x-1">
                            <button
                              type="button"
                              onClick={() => handleDuplicateProfile(conn)}
                              className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition-colors"
                              title="Duplicate Profile"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                handleOpenEditModal(conn);
                              }}
                              className="p-1.5 rounded-lg text-gray-400 hover:text-blue-400 hover:bg-white/10 transition-colors"
                              title="Edit Profile"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setProfileToDelete({
                                  id: conn.id,
                                  name: conn.name || conn.host,
                                  host: conn.host,
                                  port: conn.port,
                                  username: conn.username,
                                });
                              }}
                              className="p-1.5 rounded-lg text-gray-400 hover:text-rose-400 hover:bg-white/10 transition-colors cursor-pointer"
                              title="Delete Profile"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                /* 2. TABLE LIST VIEW */
                <div className="rounded-2xl border border-white/10 overflow-hidden bg-black/30">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-[#12131f] text-gray-400 border-b border-white/10 font-mono text-[10px] uppercase tracking-wider">
                      <tr>
                        <th className="py-3 px-4">Profile Name</th>
                        <th className="py-3 px-4">Host IP</th>
                        <th className="py-3 px-4 w-20">Port</th>
                        <th className="py-3 px-4">Username</th>
                        <th className="py-3 px-4">Auth Method</th>
                        <th className="py-3 px-4">Group</th>
                        <th className="py-3 px-4 text-right pr-6 w-44">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {filteredConnections.map(conn => {
                        const isSelected = selectedId === conn.id;
                        return (
                          <tr
                            key={conn.id}
                            className={`transition-colors ${
                              isSelected ? 'bg-blue-600/15' : 'hover:bg-white/[0.03]'
                            }`}
                          >
                            <td className="py-3 px-4 font-semibold text-white flex items-center space-x-2.5">
                              <div
                                className="w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0"
                                style={{ backgroundColor: conn.color ? `${conn.color}30` : '#89b4fa30', color: conn.color || '#89b4fa' }}
                              >
                                {conn.name ? conn.name[0].toUpperCase() : (conn.username ? conn.username[0].toUpperCase() : 'S')}
                              </div>
                              <span className="truncate max-w-xs">{conn.name}</span>
                            </td>
                            <td className="py-3 px-4 font-mono text-gray-300">{conn.host}</td>
                            <td className="py-3 px-4 font-mono text-gray-400">{conn.port || 22}</td>
                            <td className="py-3 px-4 font-mono text-gray-300">{conn.username || <span className="text-gray-500 italic">none</span>}</td>
                            <td className="py-3 px-4">
                              <span className="px-2 py-0.5 rounded bg-white/5 text-[10px] text-gray-300 inline-flex items-center space-x-1">
                                {conn.authMethod === 'key' || conn.privateKeyPath ? <Key className="w-3 h-3 text-blue-400" /> : <Lock className="w-3 h-3 text-amber-400" />}
                                <span>{conn.authMethod === 'key' || conn.privateKeyPath ? 'Key' : 'Password'}</span>
                              </span>
                            </td>
                            <td className="py-3 px-4 text-gray-400">{conn.group || '—'}</td>
                            <td className="py-3 px-4 text-right pr-6">
                              <div className="flex items-center justify-end space-x-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedId(conn.id);
                                    setShowProfileManagerModal(false);
                                  }}
                                  className={`px-2 py-1 rounded-lg text-[11px] font-medium transition-all ${
                                    isSelected
                                      ? 'bg-blue-600 text-white'
                                      : 'bg-white/10 hover:bg-white/20 text-gray-300'
                                  }`}
                                  title="Select this profile"
                                >
                                  {isSelected ? 'Active' : 'Select'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedId(conn.id);
                                    setShowProfileManagerModal(false);
                                    handleLaunch(conn.id, conn);
                                  }}
                                  className="px-2 py-1 rounded-lg text-[11px] font-medium transition-all bg-emerald-600/30 hover:bg-emerald-600/40 text-emerald-300 border border-emerald-500/30"
                                  title="Connect immediately"
                                >
                                  Connect
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDuplicateProfile(conn)}
                                  className="p-1 rounded text-gray-400 hover:text-white hover:bg-white/10"
                                  title="Duplicate"
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    handleOpenEditModal(conn);
                                  }}
                                  className="p-1 rounded text-gray-400 hover:text-blue-400 hover:bg-white/10"
                                  title="Edit"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setProfileToDelete({
                                      id: conn.id,
                                      name: conn.name || conn.host,
                                      host: conn.host,
                                      port: conn.port,
                                      username: conn.username,
                                    });
                                  }}
                                  className="p-1 rounded text-gray-400 hover:text-rose-400 hover:bg-white/10 cursor-pointer"
                                  title="Delete"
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
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-3 border-t border-white/10 bg-[#141524] flex items-center justify-between shrink-0">
              <span className="text-[11px] text-gray-400">
                Showing {filteredConnections.length} of {connections.length} saved profiles
              </span>
              <button
                type="button"
                onClick={() => setShowProfileManagerModal(false)}
                className="px-4 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* OpenSSH Host Key Verification Dialog (known_hosts) */}
      {pendingHostVerification && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-[70] flex items-center justify-center p-4 sm:p-6 animate-in fade-in duration-150">
          <div className="bg-[#181a2c]/95 backdrop-blur-2xl border border-white/20 rounded-3xl w-full max-w-md p-6 shadow-2xl text-xs text-gray-200 space-y-4">
            <div className="flex items-center space-x-3">
              <div className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                pendingHostVerification.verification.status === 'changed'
                  ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                  : 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
              }`}>
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white">
                  {pendingHostVerification.verification.status === 'changed'
                    ? 'SECURITY WARNING: Host Key Changed!'
                    : 'Verify Remote Host Identity'}
                </h3>
                <p className="text-[11px] text-gray-400 font-mono">
                  {pendingHostVerification.targetHost}:{pendingHostVerification.targetPort}
                </p>
              </div>
            </div>

            {pendingHostVerification.verification.status === 'changed' ? (
              <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs space-y-2">
                <p className="font-semibold text-rose-300">
                  POTENTIAL MAN-IN-THE-MIDDLE ATTACK DETECTED!
                </p>
                <p className="text-[11px] leading-relaxed text-rose-200/90">
                  The host key received from this server does not match the key registered in your <span className="font-mono underline">~/.ssh/known_hosts</span> file. Someone could be intercepting your connection.
                </p>
                {pendingHostVerification.verification.known_fingerprint_sha256 && (
                  <div className="text-[10px] font-mono bg-black/40 p-2 rounded-lg break-all">
                    <span className="text-gray-400">Known: </span>{pendingHostVerification.verification.known_fingerprint_sha256}
                  </div>
                )}
                {pendingHostVerification.verification.fingerprint_sha256 && (
                  <div className="text-[10px] font-mono bg-black/40 p-2 rounded-lg break-all">
                    <span className="text-gray-400">Offered: </span>{pendingHostVerification.verification.fingerprint_sha256}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-gray-300 text-xs leading-relaxed">
                  The authenticity of host <span className="font-mono text-blue-300 font-semibold">{pendingHostVerification.targetHost}</span> cannot be established automatically because it is not yet registered in your OpenSSH <span className="font-mono text-emerald-400">known_hosts</span> file.
                </p>
                
                <div className="bg-black/50 p-3 rounded-2xl border border-white/10 space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-gray-400">Key Algorithm:</span>
                    <span className="text-white font-mono font-medium">{pendingHostVerification.verification.key_type || 'ssh-ed25519'}</span>
                  </div>
                  <div className="space-y-1">
                    <span className="text-gray-400 text-[10px] block">SHA256 Fingerprint:</span>
                    <div className="p-2 bg-black/60 rounded-xl font-mono text-[11px] text-amber-300 break-all select-all border border-amber-500/20">
                      {pendingHostVerification.verification.fingerprint_sha256 || 'SHA256: Unknown'}
                    </div>
                  </div>
                </div>

                <p className="text-[11px] text-gray-400">
                  Are you sure you want to continue connecting? Trusted host keys will be permanently added to <span className="font-mono text-gray-300">~/.ssh/known_hosts</span>.
                </p>
              </div>
            )}

            <div className="flex items-center justify-end space-x-2 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => setPendingHostVerification(null)}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-gray-300 hover:text-white font-medium transition-colors text-xs"
              >
                Cancel
              </button>
              {pendingHostVerification.verification.status === 'changed' ? (
                <div className="text-[10px] text-rose-300 max-w-[190px] text-right">
                  Key replacement is blocked. Verify the fingerprint independently, remove the old entry with ssh-keygen -R, then reconnect.
                </div>
              ) : pendingHostVerification.verification.status === 'failed' ? (
                <div className="text-[10px] text-amber-300 max-w-[190px] text-right">
                  Host key could not be verified. Check the address and network, then retry.
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleTrustHostAndConnect}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-medium transition-all text-xs flex items-center space-x-1.5 shadow-lg shadow-blue-600/30"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Trust & Connect</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* OpenSSH Ed25519 Key Pair Generator Modal */}
      {showKeyGenModal && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-[70] flex items-center justify-center p-4 sm:p-6 animate-in fade-in duration-150">
          <div className="bg-[#181a2c]/95 backdrop-blur-2xl border border-white/20 rounded-3xl w-full max-w-lg p-6 shadow-2xl text-xs text-gray-200 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center space-x-2.5">
                <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-600 flex items-center justify-center text-white">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">Generate OpenSSH Key Pair</h3>
                  <p className="text-[10px] text-gray-400">Ed25519 Edwards-curve standard cryptographic keys</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowKeyGenModal(false)}
                className="w-6 h-6 rounded-full hover:bg-white/10 text-white/60 hover:text-white flex items-center justify-center transition-colors"
              >
                ✕
              </button>
            </div>

            {!generatedResult ? (
              <div className="space-y-3">
                <div className="p-3 rounded-2xl bg-blue-500/10 border border-blue-500/20 text-blue-200 text-xs">
                  Ed25519 is the modern OpenSSH standard key type: faster, smaller, and mathematically more secure than legacy RSA keys.
                </div>

                <div>
                  <label className="text-gray-300 block mb-1 font-medium">Key Filename</label>
                  <input
                    type="text"
                    value={keyGenName}
                    onChange={e => setKeyGenName(e.target.value)}
                    placeholder="id_ed25519"
                    className="w-full bg-[#10121d] border border-white/10 rounded-xl px-3 py-2 text-white font-mono focus:outline-none focus:border-blue-500"
                  />
                  <div className="text-[10px] text-gray-500 mt-1">Saved automatically in ~/.ssh/{keyGenName || 'id_ed25519'}</div>
                </div>

                <div>
                  <label className="text-gray-300 block mb-1 font-medium">Key Comment</label>
                  <input
                    type="text"
                    value={keyGenComment}
                    onChange={e => setKeyGenComment(e.target.value)}
                    placeholder="sshdesktop"
                    className="w-full bg-[#10121d] border border-white/10 rounded-xl px-3 py-2 text-white font-mono focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="text-gray-300 block mb-1 font-medium">Passphrase (Optional)</label>
                  <input
                    type="password"
                    value={keyGenPassphrase}
                    onChange={e => setKeyGenPassphrase(e.target.value)}
                    placeholder="Leave empty for passwordless key..."
                    className="w-full bg-[#10121d] border border-white/10 rounded-xl px-3 py-2 text-white font-mono focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div className="pt-2 flex justify-end space-x-2">
                  <button
                    type="button"
                    onClick={() => setShowKeyGenModal(false)}
                    className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-gray-300 hover:text-white transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleGenerateKeyPairAction}
                    disabled={isGeneratingKey}
                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-medium flex items-center space-x-1.5 transition-all shadow-md shadow-blue-600/30"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{isGeneratingKey ? 'Generating...' : 'Generate Ed25519 Key Pair'}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3 animate-in fade-in duration-200">
                <div className="p-3 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center space-x-2 text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="font-semibold text-xs">Ed25519 Key Pair Generated & Saved to Disk!</span>
                </div>

                <div className="space-y-1.5 bg-black/40 p-3 rounded-2xl border border-white/10 text-[11px] font-mono">
                  <div><span className="text-gray-400">Private: </span><span className="text-white break-all">{generatedResult.private_key_path}</span></div>
                  <div><span className="text-gray-400">Public: </span><span className="text-white break-all">{generatedResult.public_key_path}</span></div>
                  <div><span className="text-gray-400">Fingerprint: </span><span className="text-amber-300 break-all">{generatedResult.fingerprint_sha256}</span></div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-gray-300 font-medium text-xs">Public Key Content</label>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(generatedResult.public_key_content);
                        setKeyGenCopied(true);
                        setTimeout(() => setKeyGenCopied(false), 2000);
                      }}
                      className="text-blue-400 hover:text-blue-300 text-[11px] flex items-center space-x-1"
                    >
                      {keyGenCopied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                      <span>{keyGenCopied ? 'Copied to Clipboard!' : 'Copy Public Key'}</span>
                    </button>
                  </div>
                  <textarea
                    readOnly
                    rows={3}
                    value={generatedResult.public_key_content}
                    className="w-full bg-[#10121d] border border-white/10 rounded-xl p-2.5 text-white font-mono text-[10px] select-all focus:outline-none"
                  />
                </div>

                {/* Server Installation Helper */}
                <div className="p-3 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2">
                  <div className="text-[11px] font-semibold text-white flex items-center space-x-1.5">
                    <Laptop className="w-3.5 h-3.5 text-blue-400" />
                    <span>Install Key on Remote Linux Server</span>
                  </div>
                  <div className="text-[10px] text-gray-400">
                    Use OpenSSH standard command to authorize this key on your remote server:
                  </div>
                  <div className="bg-black/60 p-2 rounded-xl font-mono text-[10px] text-emerald-300 select-all border border-emerald-500/20">
                    ssh-copy-id -i {generatedResult.public_key_path} {username}@{host || 'SERVER_IP'}
                  </div>

                  {keyInstallStatus && (
                    <div className="text-[10px] text-blue-300 font-mono bg-blue-500/10 p-2 rounded-lg border border-blue-500/20">
                      {keyInstallStatus}
                    </div>
                  )}

                  {selectedId && (
                    <button
                      type="button"
                      onClick={() => handleInstallPublicKeyAction(generatedResult.public_key_content)}
                      className="w-full py-1.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 text-[11px] font-medium transition-colors flex items-center justify-center space-x-1"
                    >
                      <Upload className="w-3 h-3" />
                      <span>Install Key Directly to Active Server (~/.ssh/authorized_keys)</span>
                    </button>
                  )}
                </div>

                <div className="pt-2 flex justify-between items-center border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => setGeneratedResult(null)}
                    className="px-3 py-1.5 text-xs text-gray-400 hover:text-white"
                  >
                    Generate Another
                  </button>
                  <div className="flex space-x-2">
                    <button
                      type="button"
                      onClick={() => setShowKeyGenModal(false)}
                      className="px-4 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-gray-300 hover:text-white text-xs"
                    >
                      Done
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUseGeneratedKeyAction(generatedResult)}
                      className="px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-md shadow-blue-600/30"
                    >
                      Use Key for Current Profile
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ENTERPRISE DELETE PROFILE CONFIRMATION MODAL */}
      {profileToDelete && (
        <div 
          className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-black/70 backdrop-blur-md animate-in fade-in duration-150 select-none"
          onClick={() => setProfileToDelete(null)}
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
                  Are you sure you want to delete <span className="text-white font-semibold">{profileToDelete.name}</span>?
                </p>
              </div>
            </div>

            <div className="bg-black/40 rounded-xl p-3 border border-white/10 font-mono text-xs text-white/70 space-y-1.5">
              <div className="flex justify-between items-center">
                <span className="text-white/40">Host:</span>
                <span className="text-white font-medium">{profileToDelete.host}:{profileToDelete.port || 22}</span>
              </div>
              {profileToDelete.username && (
                <div className="flex justify-between items-center">
                  <span className="text-white/40">User:</span>
                  <span className="text-white font-medium">{profileToDelete.username}</span>
                </div>
              )}
            </div>

            <p className="text-[11px] text-rose-300/80 leading-relaxed">
              This action cannot be undone. Saved credentials and connection configurations will be permanently removed.
            </p>

            <div className="flex items-center space-x-2 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => setProfileToDelete(null)}
                className="flex-1 py-2 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-white font-medium text-xs transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteProfile}
                className="flex-1 py-2 px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-semibold text-xs flex items-center justify-center space-x-1.5 transition-all shadow-md active:scale-95 cursor-pointer shadow-rose-600/30"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Server</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Global CSS for Shake Animation */}
      <style>{`
        @keyframes lockShake {
          0%, 100% { transform: translateX(0); }
          20%, 60% { transform: translateX(-8px); }
          40%, 80% { transform: translateX(8px); }
        }
        .animate-lock-shake {
          animation: lockShake 0.4s ease-in-out;
        }
      `}</style>
    </div>
  );
}
