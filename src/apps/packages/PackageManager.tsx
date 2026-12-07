import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { 
  Package, Search, Download, Trash2, ArrowUpCircle, CheckCircle, 
  RefreshCw, Plus, X, AlertCircle, ShieldCheck, Terminal, Layers, 
  Sparkles, Server, Database, Globe, Cpu, 
  FileCode, Play, Eye, RotateCw, HardDrive, Shield,
  Cloud, TerminalSquare, Copy, CheckCircle2, AlertTriangle,
  Box, Key, Zap, Loader2, Lock, FileDown,
  Wrench, ShieldAlert, CheckSquare, ArrowUp, ArrowDown, ArrowUpDown,
  Pin, PinOff, FileSpreadsheet, Ban, Check
} from 'lucide-react';
import { 
  packageList, packageUpgradable, packageInstall, packageRemove, packagePreview,
  packageUpdate, packageSearch, packageDetectManager, sshExec 
} from '../../lib/tauri-bridge';
import { useConnectionStore, useEditorStore } from '../../lib/store';
import { useWindowManager } from '../../lib/hooks/useWindowManager';
import { useCancellableSshRequest } from '../../lib/hooks/useCancellableSshRequest';
import { useWindowedList } from '../../lib/hooks/useWindowedList';
import { useUserPrivilege } from '../../lib/permissions';
import PermissionAlertBanner from '../../components/PermissionAlertBanner';
import PermissionAlertModal from '../../components/PermissionAlertModal';
import { PortalContextMenu } from '../../components/PortalContextMenu';
import {
  validatePackageName,
  validateBatchPackages,
  buildCheckLockScript,
  parseLockStatus,
  generateCleanCommand,
  isSecurityRelatedUpdate,
  sortPackages,
  calculatePackageInventoryStats,
  buildInstallCommand,
  buildUpgradeCommand,
  buildUninstallCommand,
  buildHoldCommand,
  buildUnholdCommand,
  buildListHeldCommand,
  resolveCuratedPackageForDistro,
  exportPackagesToJson,
  exportPackagesToCsv,
  exportPackagesToMarkdown,
  exportPackagesToText,
  exportPackagesToScript,
  SupportedPackageManager,
  PackageSortField,
  SortDirection,
  LockStatusResult,
  PackageItemLike
} from './package-utils';
import { notifySuccess, notifyError } from '../../components/alert-utils';

export interface PackageItem extends PackageItemLike {
  name: string;
  version: string;
  arch: string;
  size: string;
  description: string;
  upgradable?: boolean;
  newVersion?: string;
  section?: string;
  held?: boolean;
}

export interface CuratedApp {
  name: string;
  aptPackage: string;
  dnfPackage: string;
  category: 'CLI Tools' | 'Cloud & DevOps' | 'DB Clients' | 'Database' | 'Web & Proxy' | 'Development' | 'Containers' | 'Security' | 'Monitoring';
  description: string;
  icon: any;
  iconBg: string;
}

export const CURATED_CATEGORIES = [
  'All',
  'CLI Tools',
  'Cloud & DevOps',
  'DB Clients',
  'Database',
  'Web & Proxy',
  'Development',
  'Containers',
  'Security',
  'Monitoring',
] as const;

export type CuratedCategory = typeof CURATED_CATEGORIES[number];

export const CURATED_APPS: CuratedApp[] = [
  // ⚡ 1. Modern CLI Power Tools
  { name: 'fzf', aptPackage: 'fzf', dnfPackage: 'fzf', category: 'CLI Tools', description: 'General-purpose command-line fuzzy finder for files & history', icon: Search, iconBg: 'from-blue-600 to-indigo-800' },
  { name: 'ripgrep (rg)', aptPackage: 'ripgrep', dnfPackage: 'ripgrep', category: 'CLI Tools', description: 'Ultra-fast line-oriented search tool replacing grep', icon: Zap, iconBg: 'from-amber-600 to-orange-700' },
  { name: 'jq', aptPackage: 'jq', dnfPackage: 'jq', category: 'CLI Tools', description: 'Lightweight and flexible command-line JSON processor', icon: FileCode, iconBg: 'from-purple-600 to-pink-700' },
  { name: 'bat', aptPackage: 'bat', dnfPackage: 'bat', category: 'CLI Tools', description: 'Cat clone with syntax highlighting and Git integration', icon: Layers, iconBg: 'from-rose-500 to-red-700' },
  { name: 'eza / exa', aptPackage: 'eza', dnfPackage: 'eza', category: 'CLI Tools', description: 'Modern, colorful replacement for ls with tree view & git status', icon: Sparkles, iconBg: 'from-cyan-600 to-blue-700' },
  { name: 'zsh', aptPackage: 'zsh', dnfPackage: 'zsh', category: 'CLI Tools', description: 'Advanced programmable command interpreter & interactive shell', icon: Terminal, iconBg: 'from-slate-600 to-zinc-800' },
  { name: 'tree', aptPackage: 'tree', dnfPackage: 'tree', category: 'CLI Tools', description: 'Recursive directory listing producing a depth-indented file tree', icon: Layers, iconBg: 'from-emerald-600 to-teal-800' },
  { name: 'tldr', aptPackage: 'tldr', dnfPackage: 'tldr', category: 'CLI Tools', description: 'Simplified, community-driven man pages with real-world examples', icon: TerminalSquare, iconBg: 'from-indigo-600 to-purple-800' },
  { name: 'duf', aptPackage: 'duf', dnfPackage: 'duf', category: 'CLI Tools', description: 'Modern, colorful Disk Usage and Free space monitor', icon: HardDrive, iconBg: 'from-sky-500 to-blue-700' },
  { name: 'dust', aptPackage: 'dust', dnfPackage: 'dust', category: 'CLI Tools', description: 'Intuitive graphical-like terminal representation of disk usage', icon: HardDrive, iconBg: 'from-amber-500 to-yellow-700' },
  { name: 'ranger', aptPackage: 'ranger', dnfPackage: 'ranger', category: 'CLI Tools', description: 'Console file manager with vi keybindings and preview panels', icon: Package, iconBg: 'from-orange-600 to-red-800' },
  { name: 'Midnight Commander', aptPackage: 'mc', dnfPackage: 'mc', category: 'CLI Tools', description: 'Visual file manager with dual-panel layout and file viewer', icon: Layers, iconBg: 'from-blue-700 to-indigo-900' },

  // ☁️ 2. Cloud & DevOps Tools
  { name: 'kubectl', aptPackage: 'kubectl', dnfPackage: 'kubectl', category: 'Cloud & DevOps', description: 'Official Kubernetes command-line tool for controlling clusters', icon: Cloud, iconBg: 'from-blue-500 to-cyan-700' },
  { name: 'k9s', aptPackage: 'k9s', dnfPackage: 'k9s', category: 'Cloud & DevOps', description: 'Fast terminal-based UI to interact with Kubernetes clusters', icon: Terminal, iconBg: 'from-emerald-600 to-green-800' },
  { name: 'Helm', aptPackage: 'helm', dnfPackage: 'helm', category: 'Cloud & DevOps', description: 'Package manager for deploying Kubernetes applications and charts', icon: Box, iconBg: 'from-sky-600 to-indigo-700' },
  { name: 'Terraform', aptPackage: 'terraform', dnfPackage: 'terraform', category: 'Cloud & DevOps', description: 'Infrastructure as Code tool to build, change, and version resources', icon: Server, iconBg: 'from-purple-600 to-indigo-800' },
  { name: 'GitHub CLI (gh)', aptPackage: 'gh', dnfPackage: 'gh', category: 'Cloud & DevOps', description: 'GitHub on the command line (pull requests, issues, actions)', icon: Globe, iconBg: 'from-slate-700 to-zinc-900' },
  { name: 'AWS CLI', aptPackage: 'awscli', dnfPackage: 'awscli', category: 'Cloud & DevOps', description: 'Unified command-line tool to manage Amazon Web Services', icon: Cloud, iconBg: 'from-amber-600 to-orange-800' },
  { name: 'Ansible', aptPackage: 'ansible', dnfPackage: 'ansible', category: 'Cloud & DevOps', description: 'Radically simple IT automation, provisioning, and deployment', icon: Zap, iconBg: 'from-red-600 to-rose-800' },

  // 🔍 3. Database Clients & Tools
  { name: 'pgcli', aptPackage: 'pgcli', dnfPackage: 'pgcli', category: 'DB Clients', description: 'Smart PostgreSQL terminal client with auto-completion & syntax highlight', icon: Database, iconBg: 'from-blue-600 to-cyan-800' },
  { name: 'mycli', aptPackage: 'mycli', dnfPackage: 'mycli', category: 'DB Clients', description: 'Smart MySQL/MariaDB terminal client with auto-completion', icon: Database, iconBg: 'from-teal-600 to-emerald-800' },
  { name: 'redis-tools', aptPackage: 'redis-tools', dnfPackage: 'redis', category: 'DB Clients', description: 'CLI tools including redis-cli and benchmark utilities', icon: Database, iconBg: 'from-red-600 to-rose-700' },
  { name: 'sqlite3', aptPackage: 'sqlite3', dnfPackage: 'sqlite', category: 'DB Clients', description: 'Interactive command-line client for SQLite databases', icon: Database, iconBg: 'from-sky-600 to-blue-800' },
  { name: 'Adminer', aptPackage: 'adminer', dnfPackage: 'adminer', category: 'DB Clients', description: 'Full-featured database management tool in a single PHP file', icon: Globe, iconBg: 'from-indigo-600 to-purple-800' },

  // 🗄️ 4. Database Servers
  { name: 'PostgreSQL', aptPackage: 'postgresql', dnfPackage: 'postgresql-server', category: 'Database', description: 'Advanced open-source object-relational database server', icon: Database, iconBg: 'from-blue-600 to-indigo-800' },
  { name: 'MySQL Server', aptPackage: 'mysql-server', dnfPackage: 'mysql-server', category: 'Database', description: 'World standard relational database management system', icon: Database, iconBg: 'from-orange-600 to-amber-800' },
  { name: 'MariaDB Server', aptPackage: 'mariadb-server', dnfPackage: 'mariadb-server', category: 'Database', description: 'Fast, community-developed drop-in replacement for MySQL', icon: Database, iconBg: 'from-amber-600 to-yellow-800' },
  { name: 'Redis Server', aptPackage: 'redis-server', dnfPackage: 'redis', category: 'Database', description: 'In-memory data structure store for caching & message queues', icon: Database, iconBg: 'from-red-500 to-rose-700' },
  { name: 'MongoDB', aptPackage: 'mongodb-org', dnfPackage: 'mongodb-org', category: 'Database', description: 'Document-oriented NoSQL database for modern high-load apps', icon: Database, iconBg: 'from-emerald-600 to-green-800' },
  { name: 'Memcached', aptPackage: 'memcached', dnfPackage: 'memcached', category: 'Database', description: 'High-performance distributed memory object caching system', icon: Cpu, iconBg: 'from-cyan-600 to-teal-800' },

  // 🌐 5. Web Servers & Proxies
  { name: 'Nginx', aptPackage: 'nginx', dnfPackage: 'nginx', category: 'Web & Proxy', description: 'High-performance HTTP server, reverse proxy, and load balancer', icon: Globe, iconBg: 'from-emerald-500 to-green-700' },
  { name: 'Apache2 / httpd', aptPackage: 'apache2', dnfPackage: 'httpd', category: 'Web & Proxy', description: 'Reliable and extensible modular open-source HTTP server', icon: Globe, iconBg: 'from-red-600 to-amber-700' },
  { name: 'Caddy', aptPackage: 'caddy', dnfPackage: 'caddy', category: 'Web & Proxy', description: 'Modern web server with automatic HTTPS via Let\'s Encrypt', icon: Globe, iconBg: 'from-cyan-500 to-blue-700' },
  { name: 'HAProxy', aptPackage: 'haproxy', dnfPackage: 'haproxy', category: 'Web & Proxy', description: 'High-availability TCP/HTTP load balancer and proxy server', icon: Server, iconBg: 'from-blue-600 to-indigo-800' },
  { name: 'Traefik', aptPackage: 'traefik', dnfPackage: 'traefik', category: 'Web & Proxy', description: 'Cloud-native application proxy and ingress controller', icon: Cloud, iconBg: 'from-sky-500 to-blue-700' },

  // 💻 6. Languages & Runtimes
  { name: 'Node.js & NPM', aptPackage: 'nodejs', dnfPackage: 'nodejs', category: 'Development', description: 'JavaScript runtime built on Chrome\'s V8 engine with npm', icon: FileCode, iconBg: 'from-green-600 to-emerald-800' },
  { name: 'Python 3 & PIP', aptPackage: 'python3', dnfPackage: 'python3', category: 'Development', description: 'Interpreted high-level language for scripts, AI, and APIs', icon: FileCode, iconBg: 'from-blue-500 to-amber-600' },
  { name: 'Go (Golang)', aptPackage: 'golang', dnfPackage: 'golang', category: 'Development', description: 'Fast, statically typed compiled language designed by Google', icon: Zap, iconBg: 'from-cyan-600 to-blue-800' },
  { name: 'Rust & Cargo', aptPackage: 'rustc', dnfPackage: 'rust', category: 'Development', description: 'Memory-safe systems programming language and build system', icon: Cpu, iconBg: 'from-orange-600 to-amber-800' },
  { name: 'OpenJDK Java', aptPackage: 'default-jdk', dnfPackage: 'java-17-openjdk-devel', category: 'Development', description: 'Standard Java Development Kit and execution runtime', icon: FileCode, iconBg: 'from-red-600 to-rose-800' },
  { name: 'PHP & PHP-FPM', aptPackage: 'php', dnfPackage: 'php', category: 'Development', description: 'Server-side scripting language for dynamic web applications', icon: Globe, iconBg: 'from-indigo-600 to-purple-800' },
  { name: 'Git', aptPackage: 'git', dnfPackage: 'git', category: 'Development', description: 'Fast, scalable, distributed revision control system', icon: Layers, iconBg: 'from-orange-500 to-amber-700' },
  { name: 'Neovim', aptPackage: 'neovim', dnfPackage: 'neovim', category: 'Development', description: 'Hyperextensible Vim-based text editor for developers', icon: FileCode, iconBg: 'from-teal-500 to-emerald-700' },

  // 🐳 7. Containers & Virtualization
  { name: 'Docker Engine', aptPackage: 'docker.io', dnfPackage: 'docker', category: 'Containers', description: 'Industry standard containerization platform for apps', icon: Server, iconBg: 'from-blue-500 to-cyan-600' },
  { name: 'Docker Compose', aptPackage: 'docker-compose-plugin', dnfPackage: 'docker-compose-plugin', category: 'Containers', description: 'Multi-container Docker orchestration tool', icon: Layers, iconBg: 'from-blue-600 to-indigo-700' },
  { name: 'Podman', aptPackage: 'podman', dnfPackage: 'podman', category: 'Containers', description: 'Daemonless, rootless container engine for OCI containers', icon: Box, iconBg: 'from-purple-600 to-pink-700' },
  { name: 'QEMU / KVM', aptPackage: 'qemu-kvm', dnfPackage: 'qemu-kvm', category: 'Containers', description: 'Hardware virtualization and machine emulator', icon: Cpu, iconBg: 'from-rose-600 to-red-800' },

  // 🛡️ 8. Security & Firewalls
  { name: 'UFW / Firewalld', aptPackage: 'ufw', dnfPackage: 'firewalld', category: 'Security', description: 'Host-based firewall configuration tool for Linux iptables', icon: Shield, iconBg: 'from-amber-500 to-orange-700' },
  { name: 'Fail2ban', aptPackage: 'fail2ban', dnfPackage: 'fail2ban', category: 'Security', description: 'Monitors logs and automatically bans brute-force IP attackers', icon: ShieldCheck, iconBg: 'from-rose-500 to-pink-700' },
  { name: 'Certbot (SSL)', aptPackage: 'certbot', dnfPackage: 'certbot', category: 'Security', description: 'Automated Let\'s Encrypt SSL/TLS certificates tool', icon: Key, iconBg: 'from-emerald-500 to-teal-700' },
  { name: 'WireGuard', aptPackage: 'wireguard', dnfPackage: 'wireguard-tools', category: 'Security', description: 'Extremely fast, modern, and secure VPN tunnel', icon: Shield, iconBg: 'from-blue-600 to-indigo-800' },
  { name: 'Lynis', aptPackage: 'lynis', dnfPackage: 'lynis', category: 'Security', description: 'Security auditing, vulnerability scan, and system hardening', icon: ShieldCheck, iconBg: 'from-indigo-600 to-violet-800' },
  { name: 'ClamAV', aptPackage: 'clamav', dnfPackage: 'clamav', category: 'Security', description: 'Open-source antivirus engine for servers and mail gateways', icon: Shield, iconBg: 'from-teal-600 to-cyan-800' },

  // 📊 9. Monitoring & Diagnostics
  { name: 'htop', aptPackage: 'htop', dnfPackage: 'htop', category: 'Monitoring', description: 'Interactive, real-time process viewer and system monitor', icon: Cpu, iconBg: 'from-cyan-500 to-teal-700' },
  { name: 'btop', aptPackage: 'btop', dnfPackage: 'btop', category: 'Monitoring', description: 'Modern resource monitor showing CPU, memory, disks, and network', icon: Cpu, iconBg: 'from-purple-500 to-pink-700' },
  { name: 'Glances', aptPackage: 'glances', dnfPackage: 'glances', category: 'Monitoring', description: 'Curses-based system monitoring tool with optional web interface', icon: Eye, iconBg: 'from-blue-500 to-sky-700' },
  { name: 'Netdata', aptPackage: 'netdata', dnfPackage: 'netdata', category: 'Monitoring', description: 'Real-time performance and health monitoring dashboards', icon: Cpu, iconBg: 'from-emerald-500 to-green-700' },
  { name: 'Tmux', aptPackage: 'tmux', dnfPackage: 'tmux', category: 'Monitoring', description: 'Terminal multiplexer to keep background sessions alive', icon: Terminal, iconBg: 'from-purple-500 to-indigo-700' },
  { name: 'Ncdu', aptPackage: 'ncdu', dnfPackage: 'ncdu', category: 'Monitoring', description: 'Disk usage analyzer with an interactive ncurses interface', icon: HardDrive, iconBg: 'from-yellow-600 to-amber-800' },
  { name: 'Iperf3', aptPackage: 'iperf3', dnfPackage: 'iperf3', category: 'Monitoring', description: 'Active measurement tool for maximum achievable IP network bandwidth', icon: Globe, iconBg: 'from-indigo-500 to-blue-700' },
  { name: 'Speedtest CLI', aptPackage: 'speedtest-cli', dnfPackage: 'speedtest-cli', category: 'Monitoring', description: 'Command-line internet download/upload speed test utility', icon: Zap, iconBg: 'from-orange-500 to-amber-700' },
];

interface ExecutionModalState {
  isOpen: boolean;
  packageName: string;
  operationType: 'install' | 'remove' | 'update' | 'upgrade-all' | 'clean' | 'batch' | 'hold' | 'unhold';
  status: 'running' | 'success' | 'failed';
  title: string;
  command: string;
  output: string;
  exitCode?: number;
  errorMessage?: string;
}

export default function PackageManager() {
  const [packages, setPackages] = useState<PackageItem[]>([]);
  const [tab, setTab] = useState<'curated' | 'installed' | 'upgrades' | 'search'>('curated');
  const [curatedCategory, setCuratedCategory] = useState<CuratedCategory>('All');
  const [curatedSearch, setCuratedSearch] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [selectedPkgName, setSelectedPkgName] = useState<string | null>(null);
  const [pkgManager, setPkgManager] = useState<string>('apt');

  // Sorting
  const [sortField, setSortField] = useState<PackageSortField>('name');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');

  // Search Online Repo
  const [onlineQuery, setOnlineQuery] = useState('');
  const [onlineResults, setOnlineResults] = useState<PackageItem[]>([]);
  const [searchingOnline, setSearchingOnline] = useState(false);

  // Button loading states
  const [actionInProgress, setActionInProgress] = useState<string | null>(null);

  // Execution Modal state
  const [execModal, setExecModal] = useState<ExecutionModalState | null>(null);
  const batchAbortRef = useRef<boolean>(false);

  // Notice Toast
  const [actionNotice, setActionNoticeRaw] = useState<{ text: string; isError: boolean } | null>(null);
  const setActionNotice = useCallback((val: { text: string; isError: boolean } | null) => {
    setActionNoticeRaw(val);
    if (val) {
      if (val.isError) {
        notifyError(val.text, 'Package Error', 'Packages');
      } else {
        notifySuccess(val.text, 'Packages', 'Packages');
      }
    }
  }, []);

  // Custom Package Install Modal
  const [showInstallModal, setShowInstallModal] = useState(false);
  const [manualPkgInput, setManualPkgInput] = useState('');
  const [inputValidationErr, setInputValidationErr] = useState<string | null>(null);

  // Inspect Modal
  const [inspectPkg, setInspectPkg] = useState<PackageItem | null>(null);
  const [restrictedAction, setRestrictedAction] = useState<string | null>(null);
  const [depPreview, setDepPreview] = useState<{ pkg: string; action: 'install' | 'remove'; output: string; loading: boolean } | null>(null);

  // Non-blocking confirmation modals (replaces window.confirm)
  const [uninstallConfirmPkg, setUninstallConfirmPkg] = useState<string | null>(null);
  const [showCloseRunningConfirm, setShowCloseRunningConfirm] = useState(false);

  // Multi-Selection Batch Actions
  const [selectedPackages, setSelectedPackages] = useState<Set<string>>(new Set());
  const [batchUninstallModal, setBatchUninstallModal] = useState(false);

  // Lock detection
  const [lockStatus, setLockStatus] = useState<LockStatusResult | null>(null);
  const [checkingLocks, setCheckingLocks] = useState(false);

  // Security updates filter in Upgrades tab
  const [securityOnly, setSecurityOnly] = useState(false);

  // Export dropdown
  const [showExportDropdown, setShowExportDropdown] = useState(false);

  // Row Right-Click Context Menu State
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; pkg: PackageItem } | null>(null);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);
  const terminalLogRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const exportDropdownRef = useRef<HTMLDivElement | null>(null);

  const activeConnId = useConnectionStore(s => s.activeConnectionId) || 'default';
  const { hasSudo, isRoot, username, isSudoAuthenticated, requestSudoElevation } = useUserPrivilege();
  const { openApp } = useWindowManager();
  const { runTerminalCommand } = useEditorStore();
  const { runCancellable } = useCancellableSshRequest(activeConnId);

  const pkgManagerRef = useRef(pkgManager);
  pkgManagerRef.current = pkgManager;

  // Detect Linux package manager on connection change
  useEffect(() => {
    packageDetectManager(activeConnId).then(pm => {
      if (pm && pm !== 'unknown') {
        const normalized = pm.toLowerCase();
        pkgManagerRef.current = normalized;
        setPkgManager(normalized);
      }
    }).catch(() => {});
  }, [activeConnId]);

  // Load packages
  const loadPackages = useCallback(async () => {
    setLoading(true);
    try {
      const batch = await runCancellable(async ({ signal }) => {
        const [allPkgs, upPkgs] = await Promise.all([
          packageList(activeConnId, { signal }),
          packageUpgradable(activeConnId, { signal })
        ]);
        return { allPkgs, upPkgs };
      });
      if (!batch) return;
      const { allPkgs, upPkgs } = batch;

      // Query held packages in background non-destructively
      const heldCmd = buildListHeldCommand(pkgManagerRef.current as SupportedPackageManager);
      const heldSet = new Set<string>();
      try {
        const heldRes = await sshExec(activeConnId, heldCmd);
        if (heldRes?.stdout) {
          heldRes.stdout.split('\n').forEach((l: string) => {
            const trimmed = l.trim();
            if (trimmed && !trimmed.startsWith('#') && !trimmed.startsWith('==')) {
              heldSet.add(trimmed.toLowerCase());
            }
          });
        }
      } catch {
        // Safe to ignore if unsupported
      }

      const upMap = new Map<string, string>();
      if (upPkgs && Array.isArray(upPkgs)) {
        upPkgs.forEach((p: any) => upMap.set(p.name, p.version));
      }

      if (allPkgs && Array.isArray(allPkgs)) {
        setPackages(allPkgs.map((p: any) => ({
          name: p.name,
          version: p.version,
          arch: p.arch || 'amd64',
          size: typeof p.size === 'number' ? `${(p.size / 1024).toFixed(0)} KB` : (p.size || '—'),
          description: p.description || '',
          upgradable: upMap.has(p.name),
          newVersion: upMap.get(p.name),
          held: heldSet.has(p.name.toLowerCase())
        })));
      } else {
        setPackages([]);
      }
    } catch (err) {
      console.warn('Failed to load packages:', err);
    } finally {
      setLoading(false);
    }
  }, [activeConnId, runCancellable]);

  useEffect(() => {
    loadPackages();
  }, [loadPackages]);

  // Global Keyboard Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r') {
        e.preventDefault();
        loadPackages();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setShowInstallModal(true);
      } else if (e.key === 'Escape') {
        setContextMenu(null);
        setInspectPkg(null);
        setShowInstallModal(false);
        setUninstallConfirmPkg(null);
        setShowCloseRunningConfirm(false);
        setShowExportDropdown(false);
        setBatchUninstallModal(false);
      }
    };

    const handleOutsideClick = (e: MouseEvent) => {
      if (contextMenuRef.current && !contextMenuRef.current.contains(e.target as Node)) {
        setContextMenu(null);
      }
      if (exportDropdownRef.current && !exportDropdownRef.current.contains(e.target as Node)) {
        setShowExportDropdown(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('mousedown', handleOutsideClick);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('mousedown', handleOutsideClick);
    };
  }, [loadPackages]);

  // Auto-scroll terminal log in execution modal
  useEffect(() => {
    if (terminalLogRef.current) {
      terminalLogRef.current.scrollTop = terminalLogRef.current.scrollHeight;
    }
  }, [execModal?.output]);

  // Check Package Locks
  const handleCheckLocks = async () => {
    setCheckingLocks(true);
    try {
      const script = buildCheckLockScript(pkgManager as SupportedPackageManager);
      const res = await sshExec(activeConnId, script);
      const parsed = parseLockStatus(res.stdout || '');
      setLockStatus(parsed);
      if (parsed.isLocked) {
        setActionNotice({ text: 'Warning: Package manager lock is active on server.', isError: true });
      } else {
        setActionNotice({ text: 'No active package manager locks detected. Safe to install.', isError: false });
      }
    } catch (err: any) {
      setActionNotice({ text: `Failed to check locks: ${err?.message || err}`, isError: true });
    } finally {
      setCheckingLocks(false);
    }
  };

  const upgrades = useMemo(() => packages.filter(p => p.upgradable), [packages]);

  const securityUpgrades = useMemo(() => {
    return upgrades.filter(p => isSecurityRelatedUpdate(p));
  }, [upgrades]);

  const stats = useMemo(() => calculatePackageInventoryStats(packages), [packages]);

  const installedMap = useMemo(() => {
    const set = new Set<string>();
    packages.forEach(p => {
      set.add(p.name.toLowerCase());
      const baseName = p.name.split(':')[0].toLowerCase();
      set.add(baseName);
      const dotName = baseName.split('.')[0];
      if (dotName) set.add(dotName);
    });
    return set;
  }, [packages]);

  // Helper: Resolve effective package name based on detected Linux package manager
  const getPackageName = useCallback((app: CuratedApp): string => {
    return resolveCuratedPackageForDistro(
      app.name,
      pkgManager as SupportedPackageManager,
      app.aptPackage,
      app.dnfPackage
    );
  }, [pkgManager]);

  // Check if a curated app is installed across Linux distributions
  const isAppInstalled = useCallback((app: CuratedApp): boolean => {
    const apt = app.aptPackage.toLowerCase();
    const dnf = app.dnfPackage.toLowerCase();
    const cleanName = app.name.toLowerCase();

    if (installedMap.has(apt) || installedMap.has(dnf) || installedMap.has(cleanName)) {
      return true;
    }

    switch (app.name) {
      case 'MySQL Server':
      case 'MariaDB Server':
        return Array.from(installedMap).some(pkg =>
          pkg === 'mysql-server' ||
          pkg === 'mariadb-server' ||
          pkg === 'default-mysql-server' ||
          pkg === 'mysql-community-server' ||
          pkg === 'mariadb' ||
          pkg.startsWith('mariadb-server') ||
          pkg.startsWith('mysql-server') ||
          (pkg.startsWith('mariadb') && (pkg.includes('server') || pkg.includes('105') || pkg.includes('106') || pkg.includes('1011')))
        );

      case 'AWS CLI':
        return installedMap.has('awscli') || installedMap.has('aws-cli');

      case 'Docker Engine':
        return (
          installedMap.has('docker') ||
          installedMap.has('docker-ce') ||
          installedMap.has('docker.io') ||
          installedMap.has('podman-docker')
        );

      case 'Docker Compose':
        return (
          installedMap.has('docker-compose') ||
          installedMap.has('docker-compose-plugin') ||
          installedMap.has('docker-cli-compose')
        );

      case 'PostgreSQL':
        return Array.from(installedMap).some(pkg =>
          pkg === 'postgresql' ||
          pkg.startsWith('postgresql-server') ||
          pkg.startsWith('postgresql1') ||
          pkg.startsWith('postgresql9')
        );

      case 'Apache2 / httpd':
        return installedMap.has('apache2') || installedMap.has('httpd') || installedMap.has('apache');

      case 'Redis Server':
        return installedMap.has('redis') || installedMap.has('redis-server');

      case 'redis-tools':
        return installedMap.has('redis-tools') || installedMap.has('redis');

      case 'sqlite3':
        return installedMap.has('sqlite3') || installedMap.has('sqlite');

      case 'OpenJDK Java':
        return Array.from(installedMap).some(pkg =>
          pkg.startsWith('java-') ||
          pkg.startsWith('openjdk') ||
          pkg === 'default-jdk' ||
          pkg === 'default-jre' ||
          pkg === 'jdk-openjdk'
        );

      case 'Node.js & NPM':
        return installedMap.has('nodejs') || installedMap.has('node');

      case 'Python 3 & PIP':
        return installedMap.has('python3') || installedMap.has('python');

      case 'Go (Golang)':
        return installedMap.has('golang') || installedMap.has('golang-go') || installedMap.has('go');

      case 'Rust & Cargo':
        return installedMap.has('rust') || installedMap.has('rustc');

      case 'PHP & PHP-FPM':
        return Array.from(installedMap).some(pkg => pkg === 'php' || pkg.startsWith('php8') || pkg.startsWith('php7'));

      case 'UFW / Firewalld':
        return installedMap.has('ufw') || installedMap.has('firewalld');

      case 'WireGuard':
        return installedMap.has('wireguard') || installedMap.has('wireguard-tools');

      case 'Certbot (SSL)':
        return installedMap.has('certbot') || installedMap.has('python3-certbot');

      case 'QEMU / KVM':
        return installedMap.has('qemu-kvm') || installedMap.has('qemu-base') || installedMap.has('qemu-full') || installedMap.has('qemu');

      case 'bat':
        return installedMap.has('bat') || installedMap.has('batcat');

      case 'eza / exa':
        return installedMap.has('eza') || installedMap.has('exa');

      default:
        return false;
    }
  }, [installedMap]);

  // Curated category installed statistics
  const categoryStats = useMemo(() => {
    const map: Record<string, { total: number; installed: number }> = {};
    CURATED_CATEGORIES.forEach(cat => {
      const apps = cat === 'All' ? CURATED_APPS : CURATED_APPS.filter(a => a.category === cat);
      const installed = apps.filter(a => isAppInstalled(a)).length;
      map[cat] = { total: apps.length, installed };
    });
    return map;
  }, [isAppInstalled]);

  // Dependency preview
  const handlePreviewDependencies = async (pkgName: string, action: 'install' | 'remove') => {
    const clean = pkgName.trim();
    if (!clean) return;
    const val = validatePackageName(clean);
    if (!val.valid) {
      setDepPreview({ pkg: clean, action, output: `Validation Error: ${val.error}`, loading: false });
      return;
    }

    setDepPreview({ pkg: clean, action, output: '', loading: true });
    try {
      const out = await packagePreview(activeConnId, clean, action);
      setDepPreview({ pkg: clean, action, output: out, loading: false });
    } catch (err: any) {
      setDepPreview({ pkg: clean, action, output: `Preview failed: ${err?.message || err}`, loading: false });
    }
  };

  // ────────────────────────────────────────────────────────────────────────────
  // EXECUTION ACTIONS
  // ────────────────────────────────────────────────────────────────────────────

  // 1. Upgrade ALL packages
  const handleUpgradeAll = async () => {
    if (!hasSudo && !isRoot) {
      setRestrictedAction('Upgrade All System Packages');
      return;
    }
    setActionInProgress('all');
    const cmdStr = buildUpgradeCommand(pkgManager as SupportedPackageManager, 'all');

    setExecModal({
      isOpen: true,
      packageName: 'all',
      operationType: 'upgrade-all',
      status: 'running',
      title: 'Full System Upgrade',
      command: cmdStr,
      output: `[SSH Desktop Package Manager]\r\nInitiating full system upgrade via ${pkgManager.toUpperCase()}...\r\nRunning: ${cmdStr}\r\nPlease wait while packages are being downloaded and configured...\r\n\r\n`
    });

    try {
      const res = await packageUpdate(activeConnId);
      setExecModal(prev => prev ? {
        ...prev,
        status: 'success',
        exitCode: 0,
        output: prev.output + (res || 'All system packages upgraded successfully.\r\n') + '\r\n[Process completed successfully with exit code 0]'
      } : null);
      setActionNotice({ text: 'All packages successfully updated to latest versions!', isError: false });
      await loadPackages();
    } catch (err: any) {
      const errMsg = err?.message || String(err);
      if (errMsg.toLowerCase().includes('lock') || errMsg.toLowerCase().includes('temporarily unavailable')) {
        handleCheckLocks();
      }
      setExecModal(prev => prev ? {
        ...prev,
        status: 'failed',
        exitCode: 1,
        errorMessage: errMsg,
        output: prev.output + `\r\n[ERROR] Upgrade operation failed:\r\n${errMsg}\r\n[Process terminated with error]`
      } : null);
      setActionNotice({ text: `Upgrade error: ${errMsg}`, isError: true });
    } finally {
      setActionInProgress(null);
    }
  };

  // 2. Upgrade SINGLE package
  const handleUpgradeSingle = async (name: string) => {
    if (!hasSudo && !isRoot) {
      setRestrictedAction(`Upgrade Package '${name}'`);
      return;
    }
    if (!isRoot && !isSudoAuthenticated) {
      requestSudoElevation(`Upgrade Package '${name}'`, () => {
        handleUpgradeSingle(name);
      }, 'Package Manager');
      return;
    }
    const val = validatePackageName(name);
    if (!val.valid) {
      setActionNotice({ text: `Invalid package name: ${val.error}`, isError: true });
      return;
    }

    setActionInProgress(name);
    const cmdStr = buildUpgradeCommand(pkgManager as SupportedPackageManager, name);
    setExecModal({
      isOpen: true,
      packageName: name,
      operationType: 'update',
      status: 'running',
      title: `Upgrading Package '${name}'`,
      command: cmdStr,
      output: `[SSH Desktop Package Manager]\r\nUpgrading '${name}' to latest repository version...\r\nRunning: ${cmdStr}\r\nPlease wait...\r\n\r\n`
    });

    try {
      const res = await packageInstall(activeConnId, name);
      setExecModal(prev => prev ? {
        ...prev,
        status: 'success',
        exitCode: 0,
        output: prev.output + (res || `Package '${name}' upgraded successfully.\r\n`) + '\r\n[Process completed successfully with exit code 0]'
      } : null);
      setActionNotice({ text: `Package '${name}' upgraded successfully!`, isError: false });
      setSelectedPackages(prev => {
        const next = new Set(prev);
        next.delete(name);
        return next;
      });
      await loadPackages();
    } catch (err: any) {
      const errMsg = err?.message || String(err);
      if (errMsg.toLowerCase().includes('lock') || errMsg.toLowerCase().includes('temporarily unavailable')) {
        handleCheckLocks();
      }
      setExecModal(prev => prev ? {
        ...prev,
        status: 'failed',
        exitCode: 1,
        errorMessage: errMsg,
        output: prev.output + `\r\n[ERROR] Upgrade failed for '${name}':\r\n${errMsg}\r\n[Process terminated with error]`
      } : null);
      setActionNotice({ text: `Error updating ${name}: ${errMsg}`, isError: true });
    } finally {
      setActionInProgress(null);
    }
  };

  // 3. Install package
  const handleInstallPackage = async (name: string) => {
    if (!hasSudo && !isRoot) {
      setRestrictedAction(`Install Package '${name}'`);
      return;
    }
    if (!isRoot && !isSudoAuthenticated) {
      setShowInstallModal(false);
      setContextMenu(null);
      requestSudoElevation(`Install Package '${name}'`, () => {
        handleInstallPackage(name);
      }, 'Package Manager');
      return;
    }
    const val = validatePackageName(name);
    if (!val.valid) {
      setActionNotice({ text: `Cannot install: ${val.error}`, isError: true });
      return;
    }

    setActionInProgress(name);
    setShowInstallModal(false);
    setContextMenu(null);
    const cmdStr = buildInstallCommand(pkgManager as SupportedPackageManager, name);

    setExecModal({
      isOpen: true,
      packageName: name,
      operationType: 'install',
      status: 'running',
      title: `Installing Package '${name}'`,
      command: cmdStr,
      output: `[SSH Desktop Package Manager]\r\nTarget OS Manager: ${pkgManager.toUpperCase()}\r\nRunning: ${cmdStr}\r\nResolving dependencies and downloading packages from distribution mirrors...\r\n\r\n`
    });

    try {
      const res = await packageInstall(activeConnId, name);
      setExecModal(prev => prev ? {
        ...prev,
        status: 'success',
        exitCode: 0,
        output: prev.output + (res || `Package '${name}' installed successfully.\r\n`) + '\r\n=========================================\r\n[✓ SUCCESS] Package installed successfully!\r\n========================================='
      } : null);
      setActionNotice({ text: `Package '${name}' installed successfully!`, isError: false });
      await loadPackages();
    } catch (err: any) {
      const errMsg = err?.message || String(err);
      if (errMsg.toLowerCase().includes('lock') || errMsg.toLowerCase().includes('temporarily unavailable')) {
        handleCheckLocks();
      }
      setExecModal(prev => prev ? {
        ...prev,
        status: 'failed',
        exitCode: 1,
        errorMessage: errMsg,
        output: prev.output + `\r\n=========================================\r\n[✕ FAILED] Install encountered an error:\r\n${errMsg}\r\n=========================================`
      } : null);
      setActionNotice({ text: `Failed to install ${name}: ${errMsg}`, isError: true });
    } finally {
      setActionInProgress(null);
    }
  };

  // 4. Uninstall package (non-blocking modal trigger)
  const handleRequestUninstall = (name: string) => {
    setContextMenu(null);
    if (!hasSudo && !isRoot) {
      setRestrictedAction(`Uninstall Package '${name}'`);
      return;
    }
    setUninstallConfirmPkg(name);
  };

  const handleExecuteUninstall = async (name: string) => {
    setUninstallConfirmPkg(null);
    const val = validatePackageName(name);
    if (!val.valid) {
      setActionNotice({ text: `Cannot uninstall: ${val.error}`, isError: true });
      return;
    }

    setActionInProgress(name);
    const cmdStr = buildUninstallCommand(pkgManager as SupportedPackageManager, name);
    setExecModal({
      isOpen: true,
      packageName: name,
      operationType: 'remove',
      status: 'running',
      title: `Uninstalling Package '${name}'`,
      command: cmdStr,
      output: `[SSH Desktop Package Manager]\r\nUninstalling '${name}' via ${pkgManager.toUpperCase()}...\r\nRunning: ${cmdStr}\r\nRemoving package binaries and updating system package database...\r\n\r\n`
    });

    try {
      const res = await packageRemove(activeConnId, name);
      setExecModal(prev => prev ? {
        ...prev,
        status: 'success',
        exitCode: 0,
        output: prev.output + (res || `Package '${name}' uninstalled.\r\n`) + '\r\n=========================================\r\n[✓ SUCCESS] Package uninstalled successfully!\r\n========================================='
      } : null);
      setPackages(prev => prev.filter(p => p.name !== name));
      setSelectedPackages(prev => {
        const next = new Set(prev);
        next.delete(name);
        return next;
      });
      setActionNotice({ text: `Package '${name}' uninstalled.`, isError: false });
      if (inspectPkg?.name === name) setInspectPkg(null);
      await loadPackages();
    } catch (err: any) {
      const errMsg = err?.message || String(err);
      if (errMsg.toLowerCase().includes('lock') || errMsg.toLowerCase().includes('temporarily unavailable')) {
        handleCheckLocks();
      }
      setExecModal(prev => prev ? {
        ...prev,
        status: 'failed',
        exitCode: 1,
        errorMessage: errMsg,
        output: prev.output + `\r\n=========================================\r\n[✕ FAILED] Removal failed for '${name}':\r\n${errMsg}\r\n=========================================`
      } : null);
      setActionNotice({ text: `Failed to remove ${name}: ${errMsg}`, isError: true });
    } finally {
      setActionInProgress(null);
    }
  };

  // 5. Hold / Version Pinning
  const handleHoldPackage = async (name: string) => {
    if (!hasSudo && !isRoot) {
      setRestrictedAction(`Hold Package '${name}'`);
      return;
    }
    const val = validatePackageName(name);
    if (!val.valid) {
      setActionNotice({ text: `Cannot hold package: ${val.error}`, isError: true });
      return;
    }

    const cmdStr = buildHoldCommand(pkgManager as SupportedPackageManager, name);
    try {
      const res = await sshExec(activeConnId, cmdStr);
      if (res.exit_code === 0) {
        setActionNotice({ text: `Package '${name}' locked at current version (held).`, isError: false });
        await loadPackages();
      } else {
        setActionNotice({ text: `Failed to hold package '${name}': ${res.stderr || res.stdout}`, isError: true });
      }
    } catch (err: any) {
      setActionNotice({ text: `Error holding package '${name}': ${err?.message || err}`, isError: true });
    }
  };

  const handleUnholdPackage = async (name: string) => {
    if (!hasSudo && !isRoot) {
      setRestrictedAction(`Unhold Package '${name}'`);
      return;
    }
    const val = validatePackageName(name);
    if (!val.valid) {
      setActionNotice({ text: `Cannot unhold package: ${val.error}`, isError: true });
      return;
    }

    const cmdStr = buildUnholdCommand(pkgManager as SupportedPackageManager, name);
    try {
      const res = await sshExec(activeConnId, cmdStr);
      if (res.exit_code === 0) {
        setActionNotice({ text: `Package '${name}' unheld successfully.`, isError: false });
        await loadPackages();
      } else {
        setActionNotice({ text: `Failed to unhold package '${name}': ${res.stderr || res.stdout}`, isError: true });
      }
    } catch (err: any) {
      setActionNotice({ text: `Error unholding package '${name}': ${err?.message || err}`, isError: true });
    }
  };

  // 6. System Cleanup & Autoremove
  const handleCleanCaches = async () => {
    if (!hasSudo && !isRoot) {
      setRestrictedAction('Clean Package Caches & Autoremove');
      return;
    }
    setActionInProgress('cleanup');
    const cmdStr = generateCleanCommand(pkgManager as SupportedPackageManager);
    setExecModal({
      isOpen: true,
      packageName: 'system',
      operationType: 'clean',
      status: 'running',
      title: 'Purging Package Caches & Autoremoving Orphans',
      command: cmdStr,
      output: `[SSH Desktop Package Manager]\r\nExecuting system package maintenance and cache purge...\r\nTarget Backend: ${pkgManager.toUpperCase()}\r\nRunning: ${cmdStr}\r\n\r\n`
    });

    try {
      const res = await sshExec(activeConnId, cmdStr);
      setExecModal(prev => prev ? {
        ...prev,
        status: res.exit_code === 0 ? 'success' : 'failed',
        exitCode: res.exit_code,
        output: prev.output + (res.stdout || '') + (res.stderr ? `\r\n[stderr]\r\n${res.stderr}` : '') + '\r\n[Cleanup completed]'
      } : null);
      setActionNotice({ text: 'Package caches purged and obsolete dependencies cleaned.', isError: false });
      await loadPackages();
    } catch (err: any) {
      const errMsg = err?.message || String(err);
      setExecModal(prev => prev ? {
        ...prev,
        status: 'failed',
        exitCode: 1,
        errorMessage: errMsg,
        output: prev.output + `\r\n[ERROR] Cleanup failed:\r\n${errMsg}`
      } : null);
      setActionNotice({ text: `Cleanup error: ${errMsg}`, isError: true });
    } finally {
      setActionInProgress(null);
    }
  };

  // 7. Batch Operations with Stop Queue support
  const handleBatchUpgrade = async () => {
    if (!hasSudo && !isRoot) {
      setRestrictedAction(`Batch Upgrade ${selectedPackages.size} Packages`);
      return;
    }
    const rawList = Array.from(selectedPackages);
    if (rawList.length === 0) return;

    const validation = validateBatchPackages(rawList);
    if (!validation.valid) {
      setActionNotice({
        text: `Batch contains invalid package names: ${validation.invalidPackages.map(p => p.name).join(', ')}`,
        isError: true
      });
      return;
    }

    const list = validation.validPackages;
    batchAbortRef.current = false;
    setActionInProgress('batch-upgrade');
    setExecModal({
      isOpen: true,
      packageName: `${list.length} packages`,
      operationType: 'batch',
      status: 'running',
      title: `Batch Upgrading ${list.length} Packages`,
      command: `Sequential upgrade of ${list.length} packages`,
      output: `[SSH Desktop Package Manager]\r\nInitiating sequential upgrade of ${list.length} packages...\r\nPackages: ${list.join(', ')}\r\n\r\n`
    });

    let successCount = 0;
    let failedCount = 0;

    for (let i = 0; i < list.length; i++) {
      if (batchAbortRef.current) {
        setExecModal(prev => prev ? {
          ...prev,
          output: prev.output + `\r\n[STOPPED] Batch upgrade aborted by operator after ${i} packages.\r\n`
        } : null);
        break;
      }

      const pkg = list[i];
      setExecModal(prev => prev ? {
        ...prev,
        output: prev.output + `--> [${i + 1}/${list.length}] Upgrading ${pkg}...\r\n`
      } : null);

      try {
        await packageInstall(activeConnId, pkg);
        successCount++;
        setExecModal(prev => prev ? {
          ...prev,
          output: prev.output + `    ✓ ${pkg} upgraded successfully.\r\n`
        } : null);
      } catch (err: any) {
        failedCount++;
        setExecModal(prev => prev ? {
          ...prev,
          output: prev.output + `    ✕ ${pkg} failed: ${err?.message || err}\r\n`
        } : null);
      }
    }

    setExecModal(prev => prev ? {
      ...prev,
      status: failedCount === 0 ? 'success' : 'failed',
      exitCode: failedCount === 0 ? 0 : 1,
      output: prev.output + `\r\n=========================================\r\nBatch Upgrade Finished: ${successCount} succeeded, ${failedCount} failed.\r\n=========================================`
    } : null);

    setSelectedPackages(new Set());
    setActionInProgress(null);
    await loadPackages();
  };

  const handleExecuteBatchUninstall = async () => {
    setBatchUninstallModal(false);
    if (!hasSudo && !isRoot) {
      setRestrictedAction(`Batch Uninstall ${selectedPackages.size} Packages`);
      return;
    }
    const rawList = Array.from(selectedPackages);
    if (rawList.length === 0) return;

    const validation = validateBatchPackages(rawList);
    if (!validation.valid) {
      setActionNotice({
        text: `Batch contains invalid package names: ${validation.invalidPackages.map(p => p.name).join(', ')}`,
        isError: true
      });
      return;
    }

    const list = validation.validPackages;
    batchAbortRef.current = false;
    setActionInProgress('batch-remove');
    setExecModal({
      isOpen: true,
      packageName: `${list.length} packages`,
      operationType: 'batch',
      status: 'running',
      title: `Batch Uninstalling ${list.length} Packages`,
      command: `Sequential removal of ${list.length} packages`,
      output: `[SSH Desktop Package Manager]\r\nInitiating sequential removal of ${list.length} packages...\r\nPackages: ${list.join(', ')}\r\n\r\n`
    });

    let successCount = 0;
    let failedCount = 0;

    for (let i = 0; i < list.length; i++) {
      if (batchAbortRef.current) {
        setExecModal(prev => prev ? {
          ...prev,
          output: prev.output + `\r\n[STOPPED] Batch removal aborted by operator after ${i} packages.\r\n`
        } : null);
        break;
      }

      const pkg = list[i];
      setExecModal(prev => prev ? {
        ...prev,
        output: prev.output + `--> [${i + 1}/${list.length}] Removing ${pkg}...\r\n`
      } : null);

      try {
        await packageRemove(activeConnId, pkg);
        successCount++;
        setExecModal(prev => prev ? {
          ...prev,
          output: prev.output + `    ✓ ${pkg} removed.\r\n`
        } : null);
      } catch (err: any) {
        failedCount++;
        setExecModal(prev => prev ? {
          ...prev,
          output: prev.output + `    ✕ ${pkg} failed: ${err?.message || err}\r\n`
        } : null);
      }
    }

    setExecModal(prev => prev ? {
      ...prev,
      status: failedCount === 0 ? 'success' : 'failed',
      exitCode: failedCount === 0 ? 0 : 1,
      output: prev.output + `\r\n=========================================\r\nBatch Removal Finished: ${successCount} uninstalled, ${failedCount} failed.\r\n=========================================`
    } : null);

    setSelectedPackages(new Set());
    setActionInProgress(null);
    await loadPackages();
  };

  // 8. Export Helpers
  const triggerDownload = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    setActionNotice({ text: `Exported ${filename} successfully!`, isError: false });
  };

  const handleExportJson = () => {
    const jsonStr = exportPackagesToJson(packages, activeConnId, pkgManager);
    triggerDownload(jsonStr, `packages-${activeConnId}-${Date.now()}.json`, 'application/json');
  };

  const handleExportCsv = () => {
    const csvStr = exportPackagesToCsv(packages, activeConnId);
    triggerDownload(csvStr, `packages-${activeConnId}-${Date.now()}.csv`, 'text/csv');
  };

  const handleExportMarkdown = () => {
    const mdStr = exportPackagesToMarkdown(packages, activeConnId, pkgManager);
    triggerDownload(mdStr, `packages-audit-${activeConnId}-${Date.now()}.md`, 'text/markdown');
  };

  const handleExportText = () => {
    const txtStr = exportPackagesToText(packages);
    triggerDownload(txtStr, `packages-${activeConnId}-${Date.now()}.txt`, 'text/plain');
  };

  const handleExportScript = () => {
    const scriptStr = exportPackagesToScript(packages, pkgManager as SupportedPackageManager);
    triggerDownload(scriptStr, `restore-packages-${activeConnId}.sh`, 'application/x-sh');
  };

  // Online Package Search
  const handleOnlineSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onlineQuery.trim()) return;
    setSearchingOnline(true);
    try {
      const res = await packageSearch(activeConnId, onlineQuery.trim());
      if (res && Array.isArray(res)) {
        setOnlineResults(res.map((p: any) => ({
          name: p.name,
          version: p.version || 'latest',
          arch: p.arch || 'all',
          size: p.size ? `${(p.size / 1024).toFixed(0)} KB` : '—',
          description: p.description || 'Package from remote distribution repository'
        })));
      } else {
        setOnlineResults([]);
      }
    } catch (err: any) {
      console.warn('Search error:', err);
    } finally {
      setSearchingOnline(false);
    }
  };

  // Filtered and Sorted packages for Installed / Upgrades tab
  const filteredInstalled = useMemo(() => {
    const list = packages.filter(p => {
      if (tab === 'upgrades') {
        if (!p.upgradable) return false;
        if (securityOnly && !isSecurityRelatedUpdate(p)) return false;
        return true;
      }
      return p.name.toLowerCase().includes(search.toLowerCase()) || 
             p.description.toLowerCase().includes(search.toLowerCase());
    });

    return sortPackages(list, sortField, sortDirection);
  }, [packages, tab, search, securityOnly, sortField, sortDirection]);

  const {
    visibleItems: windowedInstalled,
    hasMore: hasMorePackages,
    visibleCount: visiblePkgCount,
    totalCount: totalPkgCount,
    loadMore: loadMorePackages,
    showAll: showAllPackages,
  } = useWindowedList(filteredInstalled, 200, 200, `${activeConnId}:${tab}:${search}:${securityOnly}:${sortField}:${sortDirection}`);

  // Table Column Sort Click Handler
  const handleSort = (field: PackageSortField) => {
    if (sortField === field) {
      setSortDirection(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
  };

  // Filtered Curated App Store
  const filteredCuratedApps = useMemo(() => {
    return CURATED_APPS.filter(app => {
      const matchesCategory = curatedCategory === 'All' || app.category === curatedCategory;
      const effectivePkg = getPackageName(app);
      const matchesSearch = !curatedSearch.trim() || 
        app.name.toLowerCase().includes(curatedSearch.toLowerCase()) ||
        effectivePkg.toLowerCase().includes(curatedSearch.toLowerCase()) ||
        app.description.toLowerCase().includes(curatedSearch.toLowerCase());
      return matchesCategory && matchesSearch;
    });
  }, [curatedCategory, curatedSearch, getPackageName]);

  // Selection handlers
  const handleToggleSelectAll = () => {
    if (selectedPackages.size === filteredInstalled.length) {
      setSelectedPackages(new Set());
    } else {
      setSelectedPackages(new Set(filteredInstalled.map(p => p.name)));
    }
  };

  const handleToggleSelect = (name: string) => {
    setSelectedPackages(prev => {
      const next = new Set(prev);
      if (next.has(name)) {
        next.delete(name);
      } else {
        next.add(name);
      }
      return next;
    });
  };

  // Safe Close for Execution Modal
  const handleCloseExecModal = () => {
    if (execModal?.status === 'running') {
      setShowCloseRunningConfirm(true);
      return;
    }
    setExecModal(null);
  };

  const isGlobalBusy = loading || searchingOnline || !!actionInProgress || checkingLocks;

  return (
    <div className={`flex flex-col h-full bg-[#181825] text-[#cdd6f4] select-none font-sans overflow-hidden relative ${isGlobalBusy ? 'cursor-wait' : ''}`}>
      {/* Top Active Progress Bar */}
      {isGlobalBusy && (
        <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-blue-500 via-indigo-400 to-blue-500 animate-pulse z-40 pointer-events-none" />
      )}

      {/* macOS Top Navigation Toolbar */}
      <div className="bg-[#14141e]/90 backdrop-blur-2xl border-b border-white/[0.08] px-4 py-2.5 flex items-center justify-between shrink-0 space-x-3 overflow-x-auto scrollbar-thin">
        {/* Segmented Tab Controls */}
        <div className="flex items-center space-x-2 shrink-0">
          <div className="mac-segmented-container">
            <button
              onClick={() => { setTab('curated'); setSelectedPackages(new Set()); }}
              className={`mac-segmented-item flex items-center space-x-1.5 ${tab === 'curated' ? 'active' : ''}`}
            >
              <Sparkles className="w-3.5 h-3.5 text-blue-400" />
              <span>App Store</span>
            </button>
            <button
              onClick={() => { setTab('installed'); setSelectedPackages(new Set()); }}
              className={`mac-segmented-item flex items-center space-x-1.5 ${tab === 'installed' ? 'active' : ''}`}
            >
              <Package className="w-3.5 h-3.5" />
              <span>Installed ({packages.length})</span>
            </button>
            <button
              onClick={() => { setTab('upgrades'); setSelectedPackages(new Set()); }}
              className={`mac-segmented-item flex items-center space-x-1.5 ${tab === 'upgrades' ? 'active' : ''}`}
            >
              <ArrowUpCircle className="w-3.5 h-3.5 text-amber-400" />
              <span>Updates</span>
              {upgrades.length > 0 && (
                <span className="w-4 h-4 rounded-full bg-amber-500 text-black text-[10px] font-bold flex items-center justify-center ml-1">
                  {upgrades.length}
                </span>
              )}
            </button>
            <button
              onClick={() => { setTab('search'); setSelectedPackages(new Set()); }}
              className={`mac-segmented-item flex items-center space-x-1.5 ${tab === 'search' ? 'active' : ''}`}
            >
              <Search className="w-3.5 h-3.5" />
              <span>Search Repo</span>
            </button>
          </div>

          {/* OS Package Manager Badge */}
          <span className="px-2 py-0.5 rounded-lg bg-white/5 border border-white/10 text-[11px] font-mono text-gray-400 hidden sm:inline-block" title="Detected Server Package Manager">
            backend: <strong className="text-blue-400 uppercase">{pkgManager}</strong>
          </span>
        </div>

        {/* Right Tools: Check Locks, Clean, Export, Install Custom, Filter, Refresh */}
        <div className="flex items-center space-x-2 shrink-0">
          {/* Check Package Locks */}
          <button
            onClick={handleCheckLocks}
            disabled={checkingLocks}
            className={`mac-btn flex items-center space-x-1.5 active:scale-95 text-xs ${
              lockStatus?.isLocked ? 'bg-rose-600/30 border-rose-500/50 text-rose-200' : 'mac-btn-secondary'
            }`}
            title="Inspect if dpkg, rpm, pacman, or apk locks are held on the server"
          >
            <Lock className={`w-3.5 h-3.5 ${checkingLocks ? 'animate-spin text-amber-400' : lockStatus?.isLocked ? 'text-rose-400' : 'text-gray-400'}`} />
            <span className="hidden md:inline">{checkingLocks ? 'Checking...' : lockStatus?.isLocked ? 'Lock Active' : 'Locks'}</span>
          </button>

          {/* Clean Caches & Autoremove */}
          <button
            onClick={handleCleanCaches}
            disabled={!!actionInProgress}
            className="mac-btn mac-btn-secondary flex items-center space-x-1.5 active:scale-95 text-xs"
            title="Autoremove orphan dependencies and clean local package caches"
          >
            <Wrench className="w-3.5 h-3.5 text-indigo-400" />
            <span className="hidden md:inline">Clean</span>
          </button>

          {/* Multi-Format Export Dropdown */}
          <div className="relative" ref={exportDropdownRef}>
            <button
              onClick={() => setShowExportDropdown(!showExportDropdown)}
              className="mac-btn mac-btn-secondary flex items-center space-x-1.5 active:scale-95 text-xs"
              title="Export installed packages list"
            >
              <FileDown className="w-3.5 h-3.5 text-blue-400" />
              <span>Export</span>
            </button>
            {showExportDropdown && (
              <div className="absolute right-0 mt-1 w-56 bg-[#1e2030] border border-white/15 rounded-2xl shadow-2xl py-1.5 z-40 text-xs font-sans">
                <button
                  onClick={() => { handleExportJson(); setShowExportDropdown(false); }}
                  className="w-full text-left px-3 py-2 hover:bg-blue-600/20 text-gray-200 hover:text-white flex items-center space-x-2"
                >
                  <FileCode className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Export JSON Inventory (.json)</span>
                </button>
                <button
                  onClick={() => { handleExportCsv(); setShowExportDropdown(false); }}
                  className="w-full text-left px-3 py-2 hover:bg-blue-600/20 text-gray-200 hover:text-white flex items-center space-x-2"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-teal-400" />
                  <span>Export CSV Inventory (.csv)</span>
                </button>
                <button
                  onClick={() => { handleExportMarkdown(); setShowExportDropdown(false); }}
                  className="w-full text-left px-3 py-2 hover:bg-blue-600/20 text-gray-200 hover:text-white flex items-center space-x-2"
                >
                  <Sparkles className="w-3.5 h-3.5 text-purple-400" />
                  <span>Export Markdown Audit (.md)</span>
                </button>
                <button
                  onClick={() => { handleExportText(); setShowExportDropdown(false); }}
                  className="w-full text-left px-3 py-2 hover:bg-blue-600/20 text-gray-200 hover:text-white flex items-center space-x-2"
                >
                  <TerminalSquare className="w-3.5 h-3.5 text-blue-400" />
                  <span>Export Package Names (.txt)</span>
                </button>
                <button
                  onClick={() => { handleExportScript(); setShowExportDropdown(false); }}
                  className="w-full text-left px-3 py-2 hover:bg-blue-600/20 text-gray-200 hover:text-white flex items-center space-x-2"
                >
                  <Terminal className="w-3.5 h-3.5 text-amber-400" />
                  <span>Export Restore Script (.sh)</span>
                </button>
              </div>
            )}
          </div>

          {tab === 'upgrades' && upgrades.length > 0 && (
            <button
              onClick={handleUpgradeAll}
              disabled={actionInProgress === 'all'}
              className="mac-btn mac-btn-success mac-btn-sheen flex items-center space-x-1.5 active:scale-95 disabled:opacity-50 text-xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${actionInProgress === 'all' ? 'animate-spin' : ''}`} />
              <span>Upgrade All ({upgrades.length})</span>
            </button>
          )}

          <button
            onClick={() => { setManualPkgInput(''); setInputValidationErr(null); setDepPreview(null); setShowInstallModal(true); }}
            className="mac-btn mac-btn-primary mac-btn-sheen flex items-center space-x-1.5 active:scale-95 text-xs"
            title="Install custom Linux package (Ctrl+N)"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Install Custom</span>
          </button>

          {['installed', 'upgrades'].includes(tab) && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                ref={searchInputRef}
                type="text"
                placeholder="Filter packages (Ctrl+F)..."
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
          )}

          <button
            onClick={loadPackages}
            disabled={loading}
            className="mac-btn-icon active:scale-95"
            title="Refresh Packages (Ctrl+R)"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-blue-400' : ''}`} />
          </button>
        </div>
      </div>

      {/* Notice Toast */}
      {actionNotice && (
        <div className={`mx-4 mt-2 px-3 py-2 rounded-xl text-xs flex items-center justify-between animate-in fade-in slide-in-from-top-1 ${
          actionNotice.isError ? 'bg-red-500/20 text-red-300 border border-red-500/40' : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
        }`}>
          <span className="font-mono">{actionNotice.text}</span>
          <button onClick={() => setActionNotice(null)} className="text-gray-400 hover:text-white">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Lock Status Active Alert Banner */}
      {lockStatus?.isLocked && (
        <div className="mx-4 mt-2 px-3 py-2.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-200 text-xs flex items-center justify-between shadow-lg">
          <div className="flex items-center space-x-2">
            <Lock className="w-4 h-4 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <span className="font-bold text-amber-300">Package Manager Locked: </span>
              <span className="font-mono text-[11px] text-amber-100">{lockStatus.summary}</span>
            </div>
          </div>
          <div className="flex items-center space-x-2 shrink-0 ml-2">
            <button
              onClick={handleCheckLocks}
              disabled={checkingLocks}
              className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 font-semibold text-[11px] cursor-pointer"
            >
              Re-check
            </button>
            <button onClick={() => setLockStatus(null)} className="p-1 text-gray-400 hover:text-white">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-h-0 bg-[#161622] flex flex-col overflow-hidden relative">
        <div className="px-4 pt-3 shrink-0">
          <PermissionAlertBanner appName="Package Manager" />
        </div>

        {/* ──────────────────────────────────────────────────────────────────────────── */}
        {/* 1. CURATED APP STORE TAB                                                     */}
        {/* ──────────────────────────────────────────────────────────────────────────── */}
        {tab === 'curated' && (
          <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
            {/* Category Filter Pills & App Store Search */}
            <div className="bg-[#141420]/80 backdrop-blur-md px-5 py-2.5 border-b border-white/[0.06] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
              <div className="flex items-center space-x-1.5 overflow-x-auto scrollbar-none py-0.5 max-w-full">
                {CURATED_CATEGORIES.map(cat => {
                  const isActive = curatedCategory === cat;
                  const cStat = categoryStats[cat];
                  return (
                    <button
                      key={cat}
                      onClick={() => setCuratedCategory(cat)}
                      className={`px-3 py-1 rounded-xl text-xs font-medium transition-all shrink-0 cursor-pointer active:scale-95 flex items-center space-x-1.5 ${
                        isActive 
                          ? 'bg-blue-600 text-white font-semibold shadow-md shadow-blue-500/20 border border-blue-400/40' 
                          : 'bg-white/5 text-gray-400 hover:text-white hover:bg-white/10 border border-white/5'
                      }`}
                    >
                      <span>{cat}</span>
                      {cStat && (
                        <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                          isActive ? 'bg-white/20 text-white' : 'bg-black/30 text-gray-400'
                        }`}>
                          {cStat.installed}/{cStat.total}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="relative shrink-0">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  placeholder="Filter store apps..."
                  value={curatedSearch}
                  onChange={e => setCuratedSearch(e.target.value)}
                  className="bg-[#101018] border border-white/10 rounded-xl pl-8 pr-7 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-500 w-44 focus:w-56 transition-all"
                />
                {curatedSearch && (
                  <button onClick={() => setCuratedSearch('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white p-0.5">
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            {/* App Store Grid */}
            <div className="flex-1 overflow-y-auto p-5 scrollbar-thin">
              <div className="max-w-6xl mx-auto space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-white tracking-tight flex items-center space-x-2">
                      <Sparkles className="w-4 h-4 text-blue-400" />
                      <span>Popular Linux Applications & Tools</span>
                    </h3>
                    <p className="text-xs text-gray-400 mt-0.5">
                      Curated server software, CLI power tools, cloud utilities, and databases with automatic <strong>{pkgManager.toUpperCase()}</strong> resolution.
                    </p>
                  </div>
                  <span className="text-xs text-gray-500 font-mono">
                    Showing {filteredCuratedApps.length} apps
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 pb-6">
                  {filteredCuratedApps.map(app => {
                    const effectivePkg = getPackageName(app);
                    const isInstalled = isAppInstalled(app);
                    const isBusy = actionInProgress === effectivePkg;
                    const Icon = app.icon;

                    return (
                      <div 
                        key={app.name}
                        className={`bg-[#1a1d2e] border rounded-2xl p-4 flex flex-col justify-between space-y-3 transition-all hover:bg-[#20243a] shadow-sm ${
                          isInstalled ? 'border-emerald-500/25 bg-[#17202a]/60' : 'border-white/[0.08] hover:border-white/20'
                        }`}
                      >
                        <div className="flex items-start space-x-3">
                          <div className={`w-11 h-11 rounded-2xl bg-gradient-to-br ${app.iconBg} flex items-center justify-center text-white shrink-0 shadow-md border border-white/20`}>
                            <Icon className="w-6 h-6 drop-shadow" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between">
                              <h4 className="font-bold text-sm text-white truncate" title={app.name}>{app.name}</h4>
                              <span className="text-[10px] text-gray-400 px-2 py-0.5 rounded-full bg-white/5 border border-white/10 font-medium shrink-0 ml-1">
                                {app.category}
                              </span>
                            </div>
                            <p className="text-xs text-gray-400 mt-1 line-clamp-2 leading-relaxed font-sans" title={app.description}>
                              {app.description}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center justify-between pt-2 border-t border-white/[0.06] text-xs">
                          <span className="font-mono text-[11px] text-gray-400 truncate max-w-[130px]" title={`Package: ${effectivePkg}`}>
                            {effectivePkg}
                          </span>

                          <div className="flex items-center space-x-1.5 shrink-0">
                            {isInstalled ? (
                              <>
                                <span className="px-2 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-[11px] font-semibold flex items-center space-x-1">
                                  <Check className="w-3 h-3" />
                                  <span>Installed</span>
                                </span>
                                <button
                                  onClick={() => handleInstallPackage(effectivePkg)}
                                  disabled={isBusy}
                                  className="p-1 rounded-lg bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white transition-all active:scale-95 cursor-pointer"
                                  title="Reinstall / Reconfigure"
                                >
                                  {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400" /> : <RotateCw className="w-3.5 h-3.5" />}
                                </button>
                                <button
                                  onClick={() => handleRequestUninstall(effectivePkg)}
                                  disabled={isBusy}
                                  className="p-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 hover:text-rose-300 transition-all active:scale-95 cursor-pointer"
                                  title="Uninstall"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            ) : (
                              <button
                                onClick={() => handleInstallPackage(effectivePkg)}
                                disabled={isBusy}
                                className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-semibold shadow-md transition-all active:scale-95 disabled:opacity-50 flex items-center space-x-1 cursor-pointer"
                              >
                                {isBusy ? (
                                  <>
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    <span>Installing...</span>
                                  </>
                                ) : (
                                  <>
                                    <Download className="w-3.5 h-3.5" />
                                    <span>Get</span>
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ──────────────────────────────────────────────────────────────────────────── */}
        {/* 2. INSTALLED & UPGRADES TAB                                                  */}
        {/* ──────────────────────────────────────────────────────────────────────────── */}
        {['installed', 'upgrades'].includes(tab) && (
          <div className="flex-1 flex flex-col min-h-0 overflow-hidden relative">
            {/* Quick Inventory Stats Banner */}
            <div className="bg-[#12121c] border-b border-white/[0.06] px-4 py-1.5 flex items-center justify-between text-xs shrink-0 font-sans">
              <div className="flex items-center space-x-4 text-gray-400">
                <span className="flex items-center space-x-1.5">
                  <Package className="w-3.5 h-3.5 text-blue-400" />
                  <span>Packages: <strong className="text-white font-mono">{stats.totalPackages}</strong></span>
                </span>
                <span className="flex items-center space-x-1.5">
                  <HardDrive className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Total Footprint: <strong className="text-white font-mono">{stats.formattedTotalSize}</strong></span>
                </span>
                <span className="flex items-center space-x-1.5">
                  <ArrowUpCircle className="w-3.5 h-3.5 text-amber-400" />
                  <span>Upgrades: <strong className="text-amber-300 font-mono">{stats.upgradableCount}</strong></span>
                </span>
                {stats.securityCount > 0 && (
                  <span className="flex items-center space-x-1.5 text-rose-300">
                    <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
                    <span>Security Advisories: <strong className="text-rose-200 font-mono">{stats.securityCount}</strong></span>
                  </span>
                )}
              </div>

              {tab === 'upgrades' && (
                <div className="flex items-center space-x-2">
                  <span className="text-gray-400 text-xs">Filter:</span>
                  <button
                    onClick={() => setSecurityOnly(false)}
                    className={`px-2.5 py-0.5 rounded-lg font-medium text-xs transition-all cursor-pointer ${
                      !securityOnly ? 'bg-blue-600 text-white shadow-sm' : 'bg-white/5 text-gray-400 hover:text-white'
                    }`}
                  >
                    All Updates ({upgrades.length})
                  </button>
                  <button
                    onClick={() => setSecurityOnly(true)}
                    className={`px-2.5 py-0.5 rounded-lg font-medium text-xs flex items-center space-x-1 transition-all cursor-pointer ${
                      securityOnly ? 'bg-amber-600 text-white shadow-sm' : 'bg-white/5 text-gray-400 hover:text-white'
                    }`}
                  >
                    <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
                    <span>Security Patches ({securityUpgrades.length})</span>
                  </button>
                </div>
              )}
            </div>

            {/* Table Container */}
            <div className="flex-1 overflow-y-auto overflow-x-auto scrollbar-thin">
              <table className="w-full text-left text-xs font-mono border-collapse">
                <thead className="bg-[#11111a] text-gray-400 border-b border-white/[0.08] select-none sticky top-0 z-10 shadow-sm">
                  <tr>
                    <th className="py-2.5 px-3 w-10 text-center">
                      <input
                        type="checkbox"
                        checked={filteredInstalled.length > 0 && selectedPackages.size === filteredInstalled.length}
                        onChange={handleToggleSelectAll}
                        className="rounded bg-black/40 border-white/20 text-blue-500 focus:ring-0 cursor-pointer"
                        title="Select All"
                      />
                    </th>
                    <th 
                      className="py-2.5 px-3 cursor-pointer hover:text-white transition-colors"
                      onClick={() => handleSort('name')}
                    >
                      <div className="flex items-center space-x-1">
                        <span>Package Name</span>
                        {sortField === 'name' ? (
                          sortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-blue-400" /> : <ArrowDown className="w-3 h-3 text-blue-400" />
                        ) : (
                          <ArrowUpDown className="w-3 h-3 opacity-30" />
                        )}
                      </div>
                    </th>
                    <th 
                      className="py-2.5 px-3 w-48 cursor-pointer hover:text-white transition-colors"
                      onClick={() => handleSort('version')}
                    >
                      <div className="flex items-center space-x-1">
                        <span>Installed Version</span>
                        {sortField === 'version' ? (
                          sortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-blue-400" /> : <ArrowDown className="w-3 h-3 text-blue-400" />
                        ) : (
                          <ArrowUpDown className="w-3 h-3 opacity-30" />
                        )}
                      </div>
                    </th>
                    <th 
                      className="py-2.5 px-3 w-24 cursor-pointer hover:text-white transition-colors"
                      onClick={() => handleSort('arch')}
                    >
                      <div className="flex items-center space-x-1">
                        <span>Arch</span>
                        {sortField === 'arch' ? (
                          sortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-blue-400" /> : <ArrowDown className="w-3 h-3 text-blue-400" />
                        ) : (
                          <ArrowUpDown className="w-3 h-3 opacity-30" />
                        )}
                      </div>
                    </th>
                    <th 
                      className="py-2.5 px-3 w-28 cursor-pointer hover:text-white transition-colors"
                      onClick={() => handleSort('size')}
                    >
                      <div className="flex items-center space-x-1">
                        <span>Size</span>
                        {sortField === 'size' ? (
                          sortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-blue-400" /> : <ArrowDown className="w-3 h-3 text-blue-400" />
                        ) : (
                          <ArrowUpDown className="w-3 h-3 opacity-30" />
                        )}
                      </div>
                    </th>
                    <th className="py-2.5 px-3">Description</th>
                    <th className="py-2.5 px-3 text-right w-36">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {filteredInstalled.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-16 text-center text-gray-500 font-sans text-xs">
                        {loading 
                          ? 'Querying package database...' 
                          : tab === 'upgrades' 
                          ? securityOnly ? 'No security-critical updates pending.' : 'All packages are up to date!' 
                          : 'No matching packages found'}
                      </td>
                    </tr>
                  ) : (
                    windowedInstalled.map((pkg, idx) => {
                      const isSelected = selectedPkgName === pkg.name;
                      const isChecked = selectedPackages.has(pkg.name);
                      const isUpgradable = pkg.upgradable;
                      const isSecurity = isSecurityRelatedUpdate(pkg);
                      const isBusy = actionInProgress === pkg.name;

                      return (
                        <tr
                          key={pkg.name}
                          onClick={() => setSelectedPkgName(pkg.name)}
                          onDoubleClick={() => setInspectPkg(pkg)}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            setContextMenu({
                              x: Math.max(12, Math.min(e.clientX, window.innerWidth - 260)),
                              y: Math.max(12, Math.min(e.clientY, window.innerHeight - 340)),
                              pkg
                            });
                          }}
                          className={`cursor-pointer transition-colors ${
                            isChecked
                              ? 'bg-blue-600/15 border-l-2 border-l-blue-400'
                              : isSelected
                              ? 'bg-blue-600/25 border-l-2 border-l-blue-500 text-white font-medium'
                              : idx % 2 === 1
                              ? 'bg-white/[0.015] hover:bg-white/[0.04]'
                              : 'bg-transparent hover:bg-white/[0.04]'
                          }`}
                        >
                          <td className="py-2 px-3 text-center" onClick={e => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => handleToggleSelect(pkg.name)}
                              className="rounded bg-black/40 border-white/20 text-blue-500 focus:ring-0 cursor-pointer"
                            />
                          </td>
                          <td className="py-2 px-3 font-mono font-bold text-white flex items-center space-x-2">
                            <Package className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                            <span className="truncate max-w-xs">{pkg.name}</span>
                            {pkg.held && (
                              <span className="px-1.5 py-0.2 rounded text-[9px] bg-purple-500/20 text-purple-300 font-sans font-bold border border-purple-500/30 flex items-center space-x-0.5">
                                <Pin className="w-2.5 h-2.5 inline" />
                                <span>HELD</span>
                              </span>
                            )}
                            {isSecurity && (
                              <span className="px-1.5 py-0.2 rounded text-[9px] bg-amber-500/20 text-amber-300 font-sans font-bold border border-amber-500/30">
                                SECURITY
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3">
                            <div className="flex items-center space-x-1.5">
                              <span className="text-gray-300">{pkg.version}</span>
                              {isUpgradable && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30">
                                  ➜ {pkg.newVersion}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2 px-3 text-gray-400">{pkg.arch}</td>
                          <td className="py-2 px-3 text-gray-400">{pkg.size}</td>
                          <td className="py-2 px-3 text-gray-400 truncate max-w-sm font-sans" title={pkg.description}>
                            {pkg.description || '—'}
                          </td>
                          <td className="py-2 px-3 text-right space-x-1.5">
                            {isUpgradable && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleUpgradeSingle(pkg.name);
                                }}
                                disabled={isBusy}
                                className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-[11px] font-semibold transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
                                title="Update this package specifically"
                              >
                                {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Update'}
                              </button>
                            )}
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleRequestUninstall(pkg.name);
                              }}
                              disabled={isBusy}
                              className="p-1 rounded-lg hover:bg-rose-500/20 text-gray-400 hover:text-rose-400 transition-colors disabled:opacity-50 cursor-pointer"
                              title="Uninstall Package"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
              {hasMorePackages && (
                <div className="px-4 py-2.5 bg-[#14141f] border-t border-white/10 flex items-center justify-between text-xs text-gray-300">
                  <span>Showing {visiblePkgCount} of {totalPkgCount} packages</span>
                  <div className="flex items-center space-x-2">
                    <button
                      onClick={loadMorePackages}
                      className="px-3 py-1 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 font-semibold cursor-pointer"
                    >
                      Load +200
                    </button>
                    <button
                      onClick={showAllPackages}
                      className="px-3 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-gray-200 cursor-pointer"
                    >
                      Show All
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Floating Batch Actions Bar */}
            {selectedPackages.size > 0 && (
              <div className="bg-[#121422]/95 backdrop-blur-xl border-t border-blue-500/30 px-5 py-2.5 flex items-center justify-between shadow-2xl z-20 shrink-0">
                <div className="flex items-center space-x-2">
                  <CheckSquare className="w-4 h-4 text-blue-400" />
                  <span className="text-xs text-white font-bold">{selectedPackages.size} packages selected</span>
                </div>

                <div className="flex items-center space-x-2">
                  {tab === 'upgrades' && (
                    <button
                      onClick={handleBatchUpgrade}
                      disabled={!!actionInProgress}
                      className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-semibold text-xs transition-all active:scale-95 disabled:opacity-50 flex items-center space-x-1 cursor-pointer"
                    >
                      <ArrowUpCircle className="w-3.5 h-3.5" />
                      <span>Upgrade Selected ({selectedPackages.size})</span>
                    </button>
                  )}

                  <button
                    onClick={() => setBatchUninstallModal(true)}
                    disabled={!!actionInProgress}
                    className="px-3 py-1.5 rounded-xl bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border border-rose-500/30 font-semibold text-xs transition-all active:scale-95 disabled:opacity-50 flex items-center space-x-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Uninstall Selected ({selectedPackages.size})</span>
                  </button>

                  <button
                    onClick={() => setSelectedPackages(new Set())}
                    className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white text-xs transition-colors cursor-pointer"
                  >
                    Deselect All
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ──────────────────────────────────────────────────────────────────────────── */}
        {/* 3. REPOSITORY SEARCH TAB                                                     */}
        {/* ──────────────────────────────────────────────────────────────────────────── */}
        {tab === 'search' && (
          <div className="flex-1 p-5 flex flex-col space-y-4 overflow-y-auto scrollbar-thin">
            <div className="bg-[#1a1d2e] border border-white/[0.08] p-4 rounded-2xl max-w-2xl shadow-sm">
              <h3 className="font-bold text-sm text-white mb-1">Search Linux Remote Repositories</h3>
              <p className="text-xs text-gray-400 mb-3">
                Query packages available from your remote distribution mirrors ({pkgManager === 'dnf' ? 'dnf search' : pkgManager === 'pacman' ? 'pacman -Ss' : pkgManager === 'apk' ? 'apk search' : 'apt-cache search'}).
              </p>

              <form onSubmit={handleOnlineSearch} className="flex items-center space-x-2">
                <input
                  type="text"
                  value={onlineQuery}
                  onChange={e => setOnlineQuery(e.target.value)}
                  placeholder="e.g. htop, ffmpeg, redis, golang, ruby"
                  className="bg-[#101018] border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-blue-500 flex-1 font-mono"
                />
                <button
                  type="submit"
                  disabled={searchingOnline || !onlineQuery.trim()}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white rounded-xl text-xs font-semibold transition-all active:scale-95 flex items-center space-x-1.5 cursor-pointer"
                >
                  {searchingOnline ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                  <span>{searchingOnline ? 'Searching...' : 'Search'}</span>
                </button>
              </form>
            </div>

            {/* Results Grid */}
            <div className="flex-1 max-w-2xl space-y-2">
              {searchingOnline ? (
                <div className="text-center py-12 text-gray-400 text-xs flex flex-col items-center justify-center space-y-2">
                  <Loader2 className="w-6 h-6 animate-spin text-blue-400" />
                  <span>Querying remote distribution repositories...</span>
                </div>
              ) : onlineResults.length === 0 ? (
                <div className="text-center py-12 text-gray-500 text-xs">
                  {onlineQuery ? 'No matching packages found in remote repositories.' : 'Type a package query above to search online package index.'}
                </div>
              ) : (
                onlineResults.map(p => {
                  const isInstalled = installedMap.has(p.name.toLowerCase());
                  const isBusy = actionInProgress === p.name;

                  return (
                    <div 
                      key={p.name}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setContextMenu({
                          x: Math.max(12, Math.min(e.clientX, window.innerWidth - 260)),
                          y: Math.max(12, Math.min(e.clientY, window.innerHeight - 340)),
                          pkg: p
                        });
                      }}
                      className="bg-[#1a1d2e] border border-white/[0.06] rounded-xl p-3 flex items-center justify-between hover:border-white/20 transition-all"
                    >
                      <div className="min-w-0 pr-3">
                        <div className="flex items-center space-x-2">
                          <span className="font-mono font-bold text-xs text-white">{p.name}</span>
                          <span className="text-[10px] text-gray-400 bg-white/5 px-2 py-0.5 rounded-full">{p.version}</span>
                        </div>
                        <p className="text-xs text-gray-400 mt-1 truncate max-w-lg">{p.description}</p>
                      </div>

                      <div className="shrink-0">
                        {isInstalled ? (
                          <div className="flex items-center space-x-2">
                            <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-[11px] font-semibold flex items-center space-x-1">
                              <Check className="w-3 h-3" />
                              <span>Installed</span>
                            </span>
                            <button
                              onClick={() => handleRequestUninstall(p.name)}
                              disabled={isBusy}
                              className="text-gray-500 hover:text-rose-400 p-1 cursor-pointer"
                              title="Uninstall"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => handleInstallPackage(p.name)}
                            disabled={isBusy}
                            className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white rounded-xl text-xs font-semibold shadow-md transition-all active:scale-95 flex items-center space-x-1 cursor-pointer"
                          >
                            {isBusy ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                <span>Installing...</span>
                              </>
                            ) : (
                              <>
                                <Download className="w-3.5 h-3.5" />
                                <span>Install</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>

      {/* ──────────────────────────────────────────────────────────────────────────── */}
      {/* 4. ROW RIGHT-CLICK CONTEXT MENU                                              */}
      {/* ──────────────────────────────────────────────────────────────────────────── */}
      {contextMenu && (
        <PortalContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={() => setContextMenu(null)}
          className="bg-[#1e2030]/95 backdrop-blur-xl border border-white/15 rounded-2xl shadow-2xl p-1.5 min-w-[210px] text-xs font-sans text-gray-200"
        >
          <div className="px-2.5 py-1.5 border-b border-white/10 mb-1">
            <span className="font-mono font-bold text-white block truncate">{contextMenu.pkg.name}</span>
            <span className="text-[10px] text-gray-400 font-sans block truncate">{contextMenu.pkg.version || 'Package Option'}</span>
          </div>

          <button
            onClick={() => {
              setInspectPkg(contextMenu.pkg);
              setContextMenu(null);
            }}
            className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-blue-600/30 text-gray-200 hover:text-white flex items-center space-x-2 transition-colors cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5 text-blue-400" />
            <span>View Package Details</span>
          </button>

          <button
            onClick={() => {
              navigator.clipboard.writeText(contextMenu.pkg.name);
              setActionNotice({ text: `Copied '${contextMenu.pkg.name}' to clipboard`, isError: false });
              setContextMenu(null);
            }}
            className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-blue-600/30 text-gray-200 hover:text-white flex items-center space-x-2 transition-colors cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5 text-gray-400" />
            <span>Copy Package Name</span>
          </button>

          <button
            onClick={() => {
              const cmd = pkgManager === 'dnf' 
                ? `dnf info '${contextMenu.pkg.name}'` 
                : pkgManager === 'pacman'
                ? `pacman -Qi '${contextMenu.pkg.name}'`
                : pkgManager === 'apk'
                ? `apk info -a '${contextMenu.pkg.name}'`
                : `dpkg -s '${contextMenu.pkg.name}'`;
              runTerminalCommand(cmd);
              openApp('terminal', 'Terminal');
              setContextMenu(null);
            }}
            className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-blue-600/30 text-gray-200 hover:text-white flex items-center space-x-2 transition-colors cursor-pointer"
          >
            <Terminal className="w-3.5 h-3.5 text-emerald-400" />
            <span>Inspect in Terminal</span>
          </button>

          {/* Hold / Unhold Version Lock */}
          {contextMenu.pkg.held ? (
            <button
              onClick={() => {
                handleUnholdPackage(contextMenu.pkg.name);
                setContextMenu(null);
              }}
              className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-purple-600/30 text-purple-300 hover:text-purple-200 flex items-center space-x-2 transition-colors cursor-pointer"
            >
              <PinOff className="w-3.5 h-3.5 text-purple-400" />
              <span>Release Hold (Allow Upgrades)</span>
            </button>
          ) : (
            <button
              onClick={() => {
                handleHoldPackage(contextMenu.pkg.name);
                setContextMenu(null);
              }}
              className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-purple-600/30 text-purple-300 hover:text-purple-200 flex items-center space-x-2 transition-colors cursor-pointer"
            >
              <Pin className="w-3.5 h-3.5 text-purple-400" />
              <span>Hold Package (Lock Version)</span>
            </button>
          )}

          <div className="my-1 border-t border-white/10" />

          {contextMenu.pkg.upgradable ? (
            <button
              onClick={() => {
                handleUpgradeSingle(contextMenu.pkg.name);
                setContextMenu(null);
              }}
              className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-amber-600/30 text-amber-300 hover:text-amber-200 flex items-center space-x-2 transition-colors cursor-pointer"
            >
              <ArrowUpCircle className="w-3.5 h-3.5 text-amber-400" />
              <span>Upgrade Package</span>
            </button>
          ) : (
            <button
              onClick={() => {
                handleInstallPackage(contextMenu.pkg.name);
                setContextMenu(null);
              }}
              className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-blue-600/30 text-gray-200 hover:text-white flex items-center space-x-2 transition-colors cursor-pointer"
            >
              <RotateCw className="w-3.5 h-3.5 text-blue-400" />
              <span>Reinstall Package</span>
            </button>
          )}

          <button
            onClick={() => {
              handleRequestUninstall(contextMenu.pkg.name);
              setContextMenu(null);
            }}
            className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-rose-600/30 text-rose-300 hover:text-rose-200 flex items-center space-x-2 transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5 text-rose-400" />
            <span>Uninstall Package</span>
          </button>
        </PortalContextMenu>
      )}

      {/* ──────────────────────────────────────────────────────────────────────────── */}
      {/* 5. PACKAGE DETAILS INSPECT MODAL                                             */}
      {/* ──────────────────────────────────────────────────────────────────────────── */}
      {inspectPkg && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-md z-50 flex items-center justify-center p-6 animate-in fade-in duration-150">
          <div className="bg-[#181a2c] border border-white/15 rounded-3xl w-full max-w-lg p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 rounded-2xl bg-blue-600/20 border border-blue-400/30 flex items-center justify-center text-blue-400">
                  <Package className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center space-x-2">
                    <h3 className="font-bold text-base text-white">{inspectPkg.name}</h3>
                    {inspectPkg.held && (
                      <span className="px-1.5 py-0.2 rounded text-[9px] bg-purple-500/20 text-purple-300 font-sans font-bold border border-purple-500/30">
                        HELD
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-gray-400 font-mono">v{inspectPkg.version} ({inspectPkg.arch})</span>
                </div>
              </div>
              <button onClick={() => { setInspectPkg(null); setDepPreview(null); }} className="p-1 hover:bg-white/10 rounded-lg text-gray-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="text-gray-400 block font-medium mb-1">Description</label>
                <div className="bg-[#101018] border border-white/10 rounded-xl p-3 text-gray-200 leading-relaxed font-sans max-h-36 overflow-y-auto">
                  {inspectPkg.description || 'No detailed description available for this package.'}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 font-mono">
                <div className="bg-[#101018] p-2.5 rounded-xl border border-white/5">
                  <span className="text-gray-500 block text-[10px]">INSTALLED SIZE</span>
                  <span className="text-gray-200 font-semibold">{inspectPkg.size || '—'}</span>
                </div>
                <div className="bg-[#101018] p-2.5 rounded-xl border border-white/5">
                  <span className="text-gray-500 block text-[10px]">ARCHITECTURE</span>
                  <span className="text-gray-200 font-semibold">{inspectPkg.arch}</span>
                </div>
              </div>

              {depPreview && depPreview.pkg === inspectPkg.name && depPreview.action === 'remove' && (
                <div>
                  <label className="text-amber-300 block font-medium mb-1 flex items-center space-x-1">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                    <span>Dependency Removal Simulation</span>
                  </label>
                  <div className="bg-black/50 border border-amber-500/30 rounded-xl p-3 max-h-36 overflow-y-auto font-mono text-[11px] text-amber-100 whitespace-pre-wrap">
                    {depPreview.loading ? 'Simulating dependency removal...' : depPreview.output}
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-between items-center pt-3 border-t border-white/10">
              <button
                onClick={() => {
                  const cmd = pkgManager === 'dnf' 
                    ? `dnf info '${inspectPkg.name}'` 
                    : pkgManager === 'pacman'
                    ? `pacman -Qi '${inspectPkg.name}'`
                    : pkgManager === 'apk'
                    ? `apk info -a '${inspectPkg.name}'`
                    : `dpkg -s '${inspectPkg.name}'`;
                  runTerminalCommand(cmd);
                  openApp('terminal', 'Terminal');
                  setInspectPkg(null);
                }}
                className="px-3.5 py-2 rounded-xl text-xs bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white flex items-center space-x-1.5 cursor-pointer"
              >
                <Terminal className="w-3.5 h-3.5" />
                <span>Open in Terminal</span>
              </button>

              <div className="flex items-center space-x-2">
                <button
                  onClick={() => void handlePreviewDependencies(inspectPkg.name, 'remove')}
                  className="px-3 py-2 rounded-xl text-xs bg-white/10 hover:bg-white/15 text-amber-300 border border-amber-500/30 font-semibold cursor-pointer"
                  title="Simulate dependency removal without modifying packages"
                >
                  Preview Removal
                </button>
                <button
                  onClick={() => handleRequestUninstall(inspectPkg.name)}
                  className="px-3.5 py-2 rounded-xl text-xs bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border border-rose-500/30 font-semibold cursor-pointer"
                >
                  Uninstall
                </button>
                <button
                  onClick={() => { setInspectPkg(null); setDepPreview(null); }}
                  className="px-4 py-2 rounded-xl text-xs bg-blue-600 hover:bg-blue-500 text-white font-semibold shadow-md cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ──────────────────────────────────────────────────────────────────────────── */}
      {/* 6. INSTALL CUSTOM LINUX PACKAGE MODAL                                        */}
      {/* ──────────────────────────────────────────────────────────────────────────── */}
      {showInstallModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-md z-50 flex items-center justify-center p-6 animate-in fade-in duration-150">
          <form 
            onSubmit={(e) => {
              e.preventDefault();
              const val = validatePackageName(manualPkgInput);
              if (!val.valid) {
                setInputValidationErr(val.error || 'Invalid package name');
                return;
              }
              handleInstallPackage(manualPkgInput.trim());
              setManualPkgInput('');
              setInputValidationErr(null);
              setDepPreview(null);
            }}
            className="bg-[#181a2c] border border-white/15 rounded-3xl w-full max-w-md p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between pb-2 border-b border-white/10">
              <div className="flex items-center space-x-2 text-white font-bold text-sm">
                <Package className="w-4 h-4 text-blue-400" />
                <span>Install Custom Linux Package</span>
              </div>
              <button type="button" onClick={() => { setShowInstallModal(false); setInputValidationErr(null); setDepPreview(null); }} className="p-1 hover:bg-white/10 rounded-lg text-gray-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="text-xs text-gray-300 block mb-1 font-medium">Package Name</label>
              <input
                type="text"
                autoFocus
                required
                value={manualPkgInput}
                onChange={e => {
                  setManualPkgInput(e.target.value);
                  setInputValidationErr(null);
                }}
                placeholder="e.g. nginx, git, htop, curl, nodejs, build-essential"
                className={`w-full bg-[#101018] border rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none font-mono ${
                  inputValidationErr ? 'border-rose-500/80 focus:border-rose-500' : 'border-white/10 focus:border-blue-500'
                }`}
              />
              {inputValidationErr ? (
                <span className="text-[11px] text-rose-400 mt-1 block flex items-center space-x-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 inline mr-1" />
                  <span>{inputValidationErr}</span>
                </span>
              ) : (
                <span className="text-[10px] text-gray-500 mt-1 block font-mono">
                  Synthesizes: {buildInstallCommand(pkgManager as SupportedPackageManager, manualPkgInput.trim() || 'package')}
                </span>
              )}
            </div>

            {depPreview && depPreview.pkg === manualPkgInput.trim() && depPreview.action === 'install' && (
              <div className="bg-black/50 border border-amber-500/30 rounded-xl p-3 max-h-44 overflow-y-auto font-mono text-[11px] text-amber-100 whitespace-pre-wrap">
                {depPreview.loading ? 'Simulating dependency resolution...' : depPreview.output}
              </div>
            )}

            <div className="flex justify-end space-x-2 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => void handlePreviewDependencies(manualPkgInput, 'install')}
                disabled={!manualPkgInput.trim()}
                className="px-3.5 py-2 rounded-xl text-xs bg-white/10 hover:bg-white/15 disabled:opacity-40 text-amber-300 font-semibold cursor-pointer"
              >
                Preview Deps
              </button>
              <button
                type="button"
                onClick={() => { setShowInstallModal(false); setDepPreview(null); setInputValidationErr(null); }}
                className="px-3.5 py-2 rounded-xl text-xs text-gray-300 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!manualPkgInput.trim()}
                className="px-4 py-2 rounded-xl text-xs bg-blue-600 hover:bg-blue-500 disabled:opacity-50 font-semibold text-white shadow-md transition-all active:scale-95 cursor-pointer"
              >
                Install Now
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ──────────────────────────────────────────────────────────────────────────── */}
      {/* 7. UNINSTALL CONFIRMATION MODAL (NON-BLOCKING)                              */}
      {/* ──────────────────────────────────────────────────────────────────────────── */}
      {uninstallConfirmPkg && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-md z-50 flex items-center justify-center p-6 animate-in fade-in duration-150">
          <div className="bg-[#181a2c] border border-rose-500/30 rounded-3xl w-full max-w-md p-6 shadow-2xl space-y-4 font-sans">
            <div className="flex items-center space-x-3 pb-3 border-b border-white/10">
              <div className="w-10 h-10 rounded-2xl bg-rose-600/20 border border-rose-500/30 flex items-center justify-center text-rose-400 shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-sm text-white">Confirm Package Removal</h3>
                <span className="text-xs text-gray-400">Uninstall from remote Linux server</span>
              </div>
            </div>

            <p className="text-xs text-gray-300 leading-relaxed">
              Are you sure you want to remove package <strong className="text-white font-mono bg-white/10 px-1.5 py-0.5 rounded">{uninstallConfirmPkg}</strong>? Removing system packages can potentially affect depending services.
            </p>

            <div className="flex justify-end space-x-2 pt-2 border-t border-white/10">
              <button
                onClick={() => setUninstallConfirmPkg(null)}
                className="px-4 py-2 rounded-xl text-xs bg-white/10 hover:bg-white/15 text-gray-300 hover:text-white font-semibold transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => handleExecuteUninstall(uninstallConfirmPkg)}
                className="px-4 py-2 rounded-xl text-xs bg-rose-600 hover:bg-rose-500 text-white font-semibold shadow-md transition-all active:scale-95 cursor-pointer"
              >
                Uninstall Package
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ──────────────────────────────────────────────────────────────────────────── */}
      {/* 8. BATCH UNINSTALL CONFIRMATION MODAL                                        */}
      {/* ──────────────────────────────────────────────────────────────────────────── */}
      {batchUninstallModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-md z-50 flex items-center justify-center p-6 animate-in fade-in duration-150">
          <div className="bg-[#181a2c] border border-rose-500/30 rounded-3xl w-full max-w-md p-6 shadow-2xl space-y-4 font-sans">
            <div className="flex items-center space-x-3 pb-3 border-b border-white/10">
              <div className="w-10 h-10 rounded-2xl bg-rose-600/20 border border-rose-500/30 flex items-center justify-center text-rose-400 shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-sm text-white">Batch Package Removal</h3>
                <span className="text-xs text-gray-400">{selectedPackages.size} packages selected</span>
              </div>
            </div>

            <p className="text-xs text-gray-300 leading-relaxed">
              Are you sure you want to uninstall the following <strong>{selectedPackages.size}</strong> packages?
            </p>

            <div className="bg-[#101018] border border-white/10 rounded-xl p-3 max-h-36 overflow-y-auto font-mono text-xs text-gray-300 space-y-1">
              {Array.from(selectedPackages).map(p => (
                <div key={p} className="flex items-center space-x-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
                  <span>{p}</span>
                </div>
              ))}
            </div>

            <div className="flex justify-end space-x-2 pt-2 border-t border-white/10">
              <button
                onClick={() => setBatchUninstallModal(false)}
                className="px-4 py-2 rounded-xl text-xs bg-white/10 hover:bg-white/15 text-gray-300 hover:text-white font-semibold transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleExecuteBatchUninstall}
                className="px-4 py-2 rounded-xl text-xs bg-rose-600 hover:bg-rose-500 text-white font-semibold shadow-md transition-all active:scale-95 cursor-pointer"
              >
                Confirm Removal
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ──────────────────────────────────────────────────────────────────────────── */}
      {/* 9. CLOSE MODAL WHILE RUNNING CONFIRMATION                                    */}
      {/* ──────────────────────────────────────────────────────────────────────────── */}
      {showCloseRunningConfirm && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-[60] flex items-center justify-center p-6 animate-in fade-in duration-150">
          <div className="bg-[#181a2c] border border-amber-500/40 rounded-3xl w-full max-w-md p-6 shadow-2xl space-y-4 font-sans">
            <div className="flex items-center space-x-3 pb-3 border-b border-white/10">
              <div className="w-10 h-10 rounded-2xl bg-amber-600/20 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-sm text-white">Operation In Progress</h3>
                <span className="text-xs text-gray-400">Background Process on Server</span>
              </div>
            </div>

            <p className="text-xs text-gray-300 leading-relaxed">
              The package operation is still actively running on the remote host. Closing this monitor window will not terminate the remote background process. Are you sure you want to dismiss?
            </p>

            <div className="flex justify-end space-x-2 pt-2 border-t border-white/10">
              <button
                onClick={() => setShowCloseRunningConfirm(false)}
                className="px-4 py-2 rounded-xl text-xs bg-blue-600 hover:bg-blue-500 text-white font-semibold transition-colors cursor-pointer"
              >
                Keep Open
              </button>
              <button
                onClick={() => {
                  setShowCloseRunningConfirm(false);
                  setExecModal(null);
                }}
                className="px-4 py-2 rounded-xl text-xs bg-white/10 hover:bg-white/15 text-gray-300 hover:text-white font-semibold transition-all cursor-pointer"
              >
                Dismiss Window
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ──────────────────────────────────────────────────────────────────────────── */}
      {/* 10. MANDATORY SUCCESS / FAILED EXECUTION OUTPUT MODAL                        */}
      {/* ──────────────────────────────────────────────────────────────────────────── */}
      {execModal?.isOpen && (
        <div 
          className="fixed inset-0 bg-black/75 backdrop-blur-md z-50 flex items-center justify-center p-6 animate-in fade-in duration-200"
          onClick={handleCloseExecModal}
        >
          <div 
            className="bg-[#181a2c] border border-white/20 rounded-3xl w-full max-w-2xl h-[520px] flex flex-col shadow-2xl overflow-hidden font-sans"
            onClick={e => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-5 py-3.5 border-b border-white/10 bg-[#121422] flex items-center justify-between shrink-0">
              <div className="flex items-center space-x-3">
                <div className="flex space-x-1.5 items-center mr-1">
                  <span className="w-3 h-3 rounded-full bg-rose-500/80 inline-block" />
                  <span className="w-3 h-3 rounded-full bg-amber-500/80 inline-block" />
                  <span className="w-3 h-3 rounded-full bg-emerald-500/80 inline-block" />
                </div>
                <div className="flex items-center space-x-2">
                  <Terminal className="w-4 h-4 text-blue-400" />
                  <span className="font-sans text-xs font-bold text-white tracking-wide">{execModal.title}</span>
                </div>
              </div>

              {/* Status Badge */}
              <div className="flex items-center space-x-2">
                {execModal.status === 'running' && (
                  <span className="px-3 py-1 rounded-full bg-blue-500/20 text-blue-300 border border-blue-500/30 text-[11px] font-bold flex items-center space-x-1.5 animate-pulse">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>IN PROGRESS...</span>
                  </span>
                )}
                {execModal.status === 'success' && (
                  <span className="px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[11px] font-bold flex items-center space-x-1.5 shadow-[0_0_12px_rgba(52,211,153,0.35)]">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    <span>SUCCESS</span>
                  </span>
                )}
                {execModal.status === 'failed' && (
                  <span className="px-3 py-1 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[11px] font-bold flex items-center space-x-1.5 shadow-[0_0_12px_rgba(244,63,94,0.35)]">
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                    <span>FAILED</span>
                  </span>
                )}

                <button 
                  onClick={handleCloseExecModal} 
                  className="p-1 hover:bg-white/10 rounded-lg text-gray-400 hover:text-white transition-colors cursor-pointer"
                  title="Close Window"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Prominent Mandatory Status Banner */}
            <div className={`px-5 py-3 border-b text-xs flex items-center space-x-3 shrink-0 ${
              execModal.status === 'running'
                ? 'bg-blue-950/40 border-blue-500/30 text-blue-200'
                : execModal.status === 'success'
                ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-200'
                : 'bg-rose-950/50 border-rose-500/40 text-rose-200'
            }`}>
              {execModal.status === 'running' && (
                <>
                  <Loader2 className="w-5 h-5 text-blue-400 animate-spin shrink-0" />
                  <div className="flex-1">
                    <p className="font-semibold text-white">Execution in progress on server...</p>
                    <p className="text-[11px] text-blue-300/80">Please wait while the remote package manager downloads, unpacks, and configures files.</p>
                  </div>
                </>
              )}
              {execModal.status === 'success' && (
                <>
                  <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                  <div className="flex-1">
                    <p className="font-semibold text-emerald-300 text-sm">Operation Completed Successfully (Exit Code: 0)</p>
                    <p className="text-[11px] text-emerald-200/80">All actions finished cleanly. System caches updated.</p>
                  </div>
                </>
              )}
              {execModal.status === 'failed' && (
                <>
                  <AlertCircle className="w-5 h-5 text-rose-400 shrink-0" />
                  <div className="flex-1">
                    <p className="font-semibold text-rose-300 text-sm">Operation Failed (Exit Code: {execModal.exitCode ?? 1})</p>
                    <p className="text-[11px] text-rose-200/80">{execModal.errorMessage || 'The server reported an error during package execution. Please check terminal output below.'}</p>
                  </div>
                </>
              )}
            </div>

            {/* Live Terminal Log Area */}
            <div 
              ref={terminalLogRef}
              className="flex-1 p-4 bg-[#0d0f18] font-mono text-[11px] text-gray-300 overflow-y-auto whitespace-pre-wrap select-text leading-relaxed scrollbar-thin shadow-inner"
            >
              {execModal.output}
            </div>

            {/* Bottom Actions Bar */}
            <div className="px-5 py-3 bg-[#121422] border-t border-white/[0.08] flex items-center justify-between text-xs shrink-0">
              <div className="flex items-center space-x-2">
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(execModal.output);
                    setActionNotice({ text: 'Terminal log copied to clipboard', isError: false });
                  }}
                  className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white flex items-center space-x-1.5 transition-all cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Log</span>
                </button>
                <span className="text-gray-500 font-mono text-[11px] truncate max-w-xs">
                  cmd: {execModal.command}
                </span>
              </div>

              <div className="flex items-center space-x-2">
                {execModal.status === 'running' && execModal.operationType === 'batch' && (
                  <button
                    onClick={() => {
                      batchAbortRef.current = true;
                      setActionNotice({ text: 'Stopping batch queue after current item completes...', isError: false });
                    }}
                    className="px-3.5 py-1.5 bg-rose-600/80 hover:bg-rose-600 text-white rounded-xl text-xs font-semibold flex items-center space-x-1 cursor-pointer transition-all active:scale-95 shadow-md"
                  >
                    <Ban className="w-3.5 h-3.5" />
                    <span>Stop Queue</span>
                  </button>
                )}

                {execModal.status === 'failed' && (
                  <button
                    onClick={() => {
                      if (execModal.operationType === 'install') {
                        handleInstallPackage(execModal.packageName);
                      } else if (execModal.operationType === 'remove') {
                        handleRequestUninstall(execModal.packageName);
                      } else if (execModal.operationType === 'update') {
                        handleUpgradeSingle(execModal.packageName);
                      } else if (execModal.operationType === 'upgrade-all') {
                        handleUpgradeAll();
                      } else if (execModal.operationType === 'clean') {
                        handleCleanCaches();
                      }
                    }}
                    className="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl font-semibold transition-all active:scale-95 cursor-pointer shadow-md"
                  >
                    Retry Operation
                  </button>
                )}

                <button
                  onClick={handleCloseExecModal}
                  className={`px-5 py-2 text-white rounded-xl font-semibold transition-all active:scale-95 cursor-pointer flex items-center space-x-1.5 ${
                    execModal.status === 'success'
                      ? 'bg-emerald-600 hover:bg-emerald-500 shadow-lg shadow-emerald-600/30'
                      : execModal.status === 'failed'
                      ? 'bg-rose-600 hover:bg-rose-500 shadow-lg shadow-rose-600/30'
                      : 'bg-white/10 hover:bg-white/20 text-gray-300'
                  }`}
                >
                  {execModal.status === 'success' ? (
                    <>
                      <Check className="w-4 h-4" />
                      <span>Done (Close Window)</span>
                    </>
                  ) : execModal.status === 'failed' ? (
                    <span>Close Window</span>
                  ) : (
                    <span>Dismiss Window</span>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Permission Denied Alert Modal */}
      <PermissionAlertModal
        isOpen={!!restrictedAction}
        onClose={() => setRestrictedAction(null)}
        actionName={restrictedAction || ''}
        username={username}
        appName="Package Manager"
      />
    </div>
  );
}
