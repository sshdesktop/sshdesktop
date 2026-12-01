import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import Editor from '@monaco-editor/react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import '@xterm/xterm/css/xterm.css';
import {
  FileCode,
  Check,
  RefreshCw,
  X,
  Plus,
  AlertCircle,
  Upload,
  ChevronRight,
  ChevronDown,
  Folder,
  File,
  Terminal as TerminalIcon,
  Settings,
  Code2,
  GitBranch,
  Trash2,
  Edit3,
  Copy,
  Scissors,
  Clipboard,
  AlertTriangle,
  FolderPlus,
  FilePlus,
  ArrowRight,
  GitCommit,
  GitPullRequest,
  RotateCcw,
  CheckSquare,
  Command,
  FileSearch,
  TerminalSquare,
  Columns2,
  Download,
  Eye,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Save,
  ShieldAlert,
  ShieldCheck,
  Lock,
  Unlock,
  Zap
} from 'lucide-react';
import {
  sftpReadTextFile,
  sftpReadFileBase64,
  sftpWriteTextFile,
  sftpListDir,
  sftpMkdir,
  sftpDelete,
  sftpRename,
  sshExec,
  terminalCreate,
  terminalWrite,
  terminalResize,
  terminalClose
} from '../../lib/tauri-bridge';
import { listen } from '@tauri-apps/api/event';
import { useConnectionStore, useEditorStore, useSettingsStore, useWindowStore } from '../../lib/store';
import { useUserPrivilege } from '../../lib/permissions';
import { LanguagePickerModal } from './LanguagePickerModal';
import { detectLanguage, getLanguageDisplayName } from './languages';
import { PortalContextMenu } from '../../components/PortalContextMenu';
import { PortalModal } from '../../components/PortalModal';

// ─── Types & Interfaces ─────────────────────────────────────────────
interface FileTab {
  id: string;
  name: string;
  remotePath: string;
  language: string;
  content: string;
  isModified: boolean;
  isMedia?: boolean;
  mediaType?: 'image' | 'video' | 'audio' | 'pdf';
  mediaUrl?: string;
  fileSize?: number;
  initialHash?: string;
  isReadOnly?: boolean;
  requiresSudo?: boolean;
  isReadOnlyFs?: boolean;
  readOnlyReason?: string;
}

const MAX_EDITOR_WARN_BYTES = 5 * 1024 * 1024;

async function computeContentSha256Hex(text: string): Promise<string | undefined> {
  try {
    if (typeof crypto === 'undefined' || !crypto.subtle) return undefined;
    const data = new TextEncoder().encode(text);
    const hashBuf = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hashBuf))
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return undefined;
  }
}

import { TreeItem, getOpenFolderPaths, getAncestorFolderPaths } from './editor-tree-utils';
export type { TreeItem };
export { getOpenFolderPaths, getAncestorFolderPaths };

interface TreeContextMenuState {
  visible: boolean;
  x: number;
  y: number;
  item: TreeItem | null;
}

interface TabContextMenuState {
  visible: boolean;
  x: number;
  y: number;
  tabId: string;
}

interface TerminalTab {
  id: string;
  title: string;
  folder: string;
}

interface TabInstance {
  term: XTerm;
  fitAddon: FitAddon;
  disposed: boolean;
  cleanup?: () => void;
}

interface GitFileStatus {
  path: string;
  staged: boolean;
  status: string; // 'M' | 'A' | 'D' | '?'
}

interface GitDiffState {
  visible: boolean;
  filePath: string;
  diff: string;
}

// ─── Helpers ────────────────────────────────────────────────────────

function isImageFile(filename: string): boolean {
  return /\.(png|jpe?g|gif|webp|svg|ico|bmp)$/i.test(filename);
}

function isVideoFile(filename: string): boolean {
  return /\.(mp4|webm|ogg|mov|mkv)$/i.test(filename);
}

function isAudioFile(filename: string): boolean {
  return /\.(mp3|wav|ogg|flac|aac|m4a)$/i.test(filename);
}

function isPdfFile(filename: string): boolean {
  return /\.pdf$/i.test(filename);
}

function isMediaFile(filename: string): boolean {
  return isImageFile(filename) || isVideoFile(filename) || isAudioFile(filename) || isPdfFile(filename);
}

function getMediaMime(filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  if (ext === 'png') return 'image/png';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'svg') return 'image/svg+xml';
  if (ext === 'ico') return 'image/x-icon';
  if (ext === 'bmp') return 'image/bmp';
  if (ext === 'mp4') return 'video/mp4';
  if (ext === 'webm') return 'video/webm';
  if (ext === 'ogg') return 'video/ogg';
  if (ext === 'mov') return 'video/quicktime';
  if (ext === 'mp3') return 'audio/mpeg';
  if (ext === 'wav') return 'audio/wav';
  if (ext === 'flac') return 'audio/flac';
  if (ext === 'pdf') return 'application/pdf';
  return 'application/octet-stream';
}

function isPermissionDenied(err: any): boolean {
  const msg = String(err?.message || err);
  return /permission denied|eacces|operation not permitted|not in sudoers|is not allowed to execute|password is required|authentication failure|sudoers|terminal is required|polkit|access denied/i.test(msg);
}

function parsePermissionError(err: any): string {
  const msg = String(err?.message || err);
  if (isPermissionDenied(msg)) {
    return 'Permission Denied: Administrator (sudo) privileges required on the server to perform this operation.';
  }
  return msg;
}

// ─── Main CodeEditor Component ───────────────────────────────────────
export default function CodeEditor() {
  const theme = useSettingsStore(s => s.theme);
  const isLight = theme === 'light' || (theme === 'auto' && typeof window !== 'undefined' && !window.matchMedia('(prefers-color-scheme: dark)').matches);

  // Active Connection Info
  const activeConnId = useConnectionStore(s => s.activeConnectionId) || 'default';
  const connections = useConnectionStore(s => s.connections);
  const activeConn = connections.find(c => c.id === activeConnId);
  const { pendingFilePath, clearPendingFile } = useEditorStore();
  const {
    isRoot,
    hasSudo,
    isSudoAuthenticated,
    isLoading: privIsLoading,
    refreshPrivilege,
    requestSudoElevation,
    executeWithSudoElevation,
  } = useUserPrivilege(activeConnId);

  // Compute default user home directory
  const defaultUserHome = useMemo(() => {
    if (!activeConn?.username || activeConn.username === 'root') {
      return '/root';
    }
    return `/home/${activeConn.username}`;
  }, [activeConn]);

  // Files and Editor State
  const [files, setFiles] = useState<FileTab[]>([]);
  const [activeFileId, setActiveFileId] = useState<string>('');
  const [savedSuccess, setSavedSuccess] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [loadingAction, setLoadingAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [permissionAlert, setPermissionAlert] = useState<{ title: string; message: string; path?: string } | null>(null);
  const [isDragOver, setIsDragOver] = useState<boolean>(false);

  // Editor Theme
  const [editorTheme, setEditorTheme] = useState<string>(() => {
    return localStorage.getItem('sshdesktop_editor_theme') || localStorage.getItem('clouddesk_editor_theme') || (isLight ? 'vs' : 'monokai');
  });

  // Editor ref for Monaco instance & latest callback refs to prevent stale closures
  const editorRef = useRef<any>(null);
  const monacoRef = useRef<any>(null);
  const handleSaveRef = useRef<() => Promise<void>>(() => Promise.resolve());
  const handleSaveAllRef = useRef<() => Promise<boolean>>(() => Promise.resolve(true));

  // Auto Save State & References
  const [autoSaveEnabled, setAutoSaveEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem('sshdesktop_editor_autosave');
    return saved !== null ? saved === 'true' : true;
  });
  const [autoSaveStatus, setAutoSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [lastAutoSaveTime, setLastAutoSaveTime] = useState<Date | null>(null);
  const autoSaveTimerRef = useRef<any>(null);
  const isAutoSavingRef = useRef<boolean>(false);
  const filesRef = useRef<FileTab[]>(files);
  useEffect(() => {
    filesRef.current = files;
  }, [files]);

  // VS Code Language Mode Selector State
  const [isLanguagePickerOpen, setIsLanguagePickerOpen] = useState<boolean>(false);
  const chordRef = useRef<{ key: string; time: number } | null>(null);

  // VS Code Activity Bar: 'explorer' | 'git' | 'settings'
  const [activeSidebarTab, setActiveSidebarTab] = useState<'explorer' | 'git' | 'settings'>('explorer');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    const saved = localStorage.getItem('sshdesktop_editor_sidebar_width') || localStorage.getItem('clouddesk_editor_sidebar_width');
    return saved ? Math.max(180, Math.min(500, parseInt(saved, 10))) : 260;
  });
  const isResizingSidebar = useRef(false);

  // Workspace Root & Tree Items
  const [projectRoot, setProjectRoot] = useState<string>(defaultUserHome);
  const [workspaceInput, setWorkspaceInput] = useState<string>(defaultUserHome);
  const [treeItems, setTreeItems] = useState<TreeItem[]>([]);
  const treeItemsRef = useRef<TreeItem[]>([]);
  const openFolderPathsRef = useRef<Set<string>>(new Set());

  // Keep treeItemsRef and openFolderPathsRef in sync
  useEffect(() => {
    treeItemsRef.current = treeItems;
    const currentOpen = getOpenFolderPaths(treeItems);
    currentOpen.forEach(p => openFolderPathsRef.current.add(p));
  }, [treeItems]);
  const [loadingTree, setLoadingTree] = useState(false);
  const [selectedFolder, setSelectedFolder] = useState<string>(defaultUserHome);
  const [selectedTreePath, setSelectedTreePath] = useState<string>('');
  const [selectedTreePaths, setSelectedTreePaths] = useState<Set<string>>(new Set());
  const treeContainerRef = useRef<HTMLDivElement>(null);

  // Clipboard for copy / move
  const [clipboardItems, setClipboardItems] = useState<{ paths: string[]; mode: 'copy' | 'cut' } | null>(null);

  // Sync refs for global keyboard shortcut listeners
  const selectedTreePathsRef = useRef(selectedTreePaths);
  selectedTreePathsRef.current = selectedTreePaths;
  const selectedTreePathRef = useRef(selectedTreePath);
  selectedTreePathRef.current = selectedTreePath;
  const clipboardItemsRef = useRef(clipboardItems);
  clipboardItemsRef.current = clipboardItems;
  const selectedFolderRef = useRef(selectedFolder);
  selectedFolderRef.current = selectedFolder;
  const projectRootRef = useRef(projectRoot);
  projectRootRef.current = projectRoot;
  const activeSidebarTabRef = useRef(activeSidebarTab);
  activeSidebarTabRef.current = activeSidebarTab;
  const sidebarOpenRef = useRef(sidebarOpen);
  sidebarOpenRef.current = sidebarOpen;

  // Right-click Context Menus
  const [treeContextMenu, setTreeContextMenu] = useState<TreeContextMenuState>({ visible: false, x: 0, y: 0, item: null });
  const [tabContextMenu, setTabContextMenu] = useState<TabContextMenuState>({ visible: false, x: 0, y: 0, tabId: '' });
  const [termContextMenu, setTermContextMenu] = useState<{ x: number; y: number; tabId: string; hasSelection: boolean } | null>(null);
  const [copiedNotice, setCopiedNotice] = useState<boolean>(false);
  const [editorToast, setEditorToast] = useState<string | null>(null);

  const showEditorToast = useCallback((msg: string) => {
    setEditorToast(msg);
    setTimeout(() => {
      setEditorToast(curr => (curr === msg ? null : curr));
    }, 2500);
  }, []);

  // Creation Modals with In-Modal Error Display
  const [showCreateModal, setShowCreateModal] = useState<'file' | 'folder' | null>(null);
  const [createTargetFolder, setCreateTargetFolder] = useState<string>('');
  const [newItemName, setNewItemName] = useState<string>('');
  const [createModalError, setCreateModalError] = useState<string | null>(null);

  // Rename & Delete Modals with In-Modal Error Display
  const [showRenameModal, setShowRenameModal] = useState<TreeItem | null>(null);
  const [renameNewName, setRenameNewName] = useState<string>('');
  const [renameModalError, setRenameModalError] = useState<string | null>(null);

  const [showDeleteModal, setShowDeleteModal] = useState<{ items: string[] } | null>(null);
  const [deleteModalError, setDeleteModalError] = useState<string | null>(null);

  // Tab Close / Unsaved Confirmation
  const [closeConfirmTab, setCloseConfirmTab] = useState<FileTab | null>(null);
  const [showAppCloseAlert, setShowAppCloseAlert] = useState<boolean>(false);

  // Quick Open File Modal (Ctrl+P)
  const [showQuickOpen, setShowQuickOpen] = useState<boolean>(false);
  const [quickOpenFilter, setQuickOpenFilter] = useState<string>('');

  // VS Code Command Palette Modal (Ctrl+Shift+P / F1)
  const [showCommandPalette, setShowCommandPalette] = useState<boolean>(false);
  const [paletteFilter, setPaletteFilter] = useState<string>('');

  // Editor Settings
  const [fontSize, setFontSize] = useState<number>(() => {
    const saved = localStorage.getItem('sshdesktop_editor_fontsize') || localStorage.getItem('clouddesk_editor_fontsize');
    return saved ? parseInt(saved, 10) : 13;
  });
  const [tabSize, setTabSize] = useState<number>(2);
  const [wordWrap, setWordWrap] = useState<'on' | 'off'>('on');
  const [minimapEnabled, setMinimapEnabled] = useState<boolean>(true);
  const [lineNumbers, setLineNumbers] = useState<'on' | 'off'>('on');

  // Cursor Status
  const [cursorPos, setCursorPos] = useState({ line: 1, col: 1 });

  // ─── Split File Editor ──────────────────────────────────────────
  const [isSplitEditor, setIsSplitEditor] = useState<boolean>(false);
  const [splitActiveFileId, setSplitActiveFileId] = useState<string>('');

  // ─── Multiple Integrated Terminals (Pure PTY Bash, No CMD Runner) ─
  const [showTerminal, setShowTerminal] = useState(false);
  const [terminals, setTerminals] = useState<TerminalTab[]>([
    { id: 'editor-term-1', title: '1: bash', folder: defaultUserHome }
  ]);
  const [activeTermId, setActiveTermId] = useState<string>('editor-term-1');
  const tabInstances = useRef<Map<string, TabInstance>>(new Map());
  const terminalContainers = useRef<Map<string, HTMLDivElement>>(new Map());

  // ─── Git Source Control State ──────────────────────────────────
  const [isGitRepo, setIsGitRepo] = useState<boolean>(true);
  const [currentBranch, setCurrentBranch] = useState('main');
  const [branchesList, setBranchesList] = useState<string[]>(['main']);
  const [showBranchMenu, setShowBranchMenu] = useState(false);
  const [newBranchInput, setNewBranchInput] = useState('');
  const [gitStatusFiles, setGitStatusFiles] = useState<GitFileStatus[]>([]);
  const [gitCommitMsg, setGitCommitMsg] = useState('');
  const [gitRunning, setGitRunning] = useState(false);
  const [gitLog, setGitLog] = useState<string[]>([]);
  const [gitSection, setGitSection] = useState<'status' | 'history'>('status');
  const [gitDiffModal, setGitDiffModal] = useState<GitDiffState>({ visible: false, filePath: '', diff: '' });

  // Image zoom preview state & drag flicker counter
  const [mediaZoom, setMediaZoom] = useState<number>(1);
  const dragCounterRef = useRef(0);

  // Reset image zoom whenever switching active file
  useEffect(() => {
    setMediaZoom(1);
  }, [activeFileId]);

  // Recent Files
  const [recentFiles, setRecentFiles] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('sshdesktop_recent_files') || localStorage.getItem('clouddesk_recent_files') || '[]');
    } catch {
      return [];
    }
  });

  const addRecentFile = useCallback((path: string) => {
    setRecentFiles(prev => {
      const filtered = prev.filter(p => p !== path);
      const updated = [path, ...filtered].slice(0, 20);
      try {
        localStorage.setItem('sshdesktop_recent_files', JSON.stringify(updated));
      } catch {}
      return updated;
    });
  }, []);

  // Guarantee activeFileId is set whenever files exist
  useEffect(() => {
    if ((!activeFileId || !files.some(f => f.id === activeFileId)) && files.length > 0) {
      setActiveFileId(files[0].id);
    }
  }, [files, activeFileId]);

  const activeFile = useMemo(() => {
    return files.find(f => f.id === activeFileId) || (files.length > 0 ? files[0] : null);
  }, [files, activeFileId]);

  const splitActiveFile = useMemo(() => {
    return files.find(f => f.id === splitActiveFileId) || (files.length > 1 ? files[1] : activeFile);
  }, [files, splitActiveFileId, activeFile]);

  // Compute active working directory
  const currentWorkingDir = useMemo(() => {
    if (activeFile?.remotePath) {
      const lastSlash = activeFile.remotePath.lastIndexOf('/');
      if (lastSlash > 0) return activeFile.remotePath.substring(0, lastSlash);
    }
    return selectedFolder || projectRoot || defaultUserHome;
  }, [activeFile, selectedFolder, projectRoot, defaultUserHome]);

  // Handle changing language mode for the active document
  const handleSelectLanguage = useCallback((newLangId: string) => {
    if (!activeFile) return;
    setFiles(prev =>
      prev.map(f => (f.id === activeFile.id ? { ...f, language: newLangId } : f))
    );
    // Dynamically update active Monaco model language
    if (editorRef.current && monacoRef.current) {
      const model = editorRef.current.getModel();
      if (model) {
        monacoRef.current.editor.setModelLanguage(model, newLangId);
      }
    }
  }, [activeFile]);

  // ─── Fetch real remote home directory on mount ──────────────────
  useEffect(() => {
    let isCancelled = false;
    const fetchRemoteHome = async () => {
      try {
        const res = await sshExec(activeConnId, 'echo "$HOME"');
        if (!isCancelled && res.exit_code === 0 && res.stdout.trim().startsWith('/')) {
          const home = res.stdout.trim();
          setProjectRoot(home);
          setWorkspaceInput(home);
          setSelectedFolder(home);
        }
      } catch {}
    };
    fetchRemoteHome();
    return () => { isCancelled = true; };
  }, [activeConnId]);

  // ─── Register Window Close Interceptor for Unsaved Files ─────────
  const registerCloseInterceptor = useWindowStore(s => s.registerCloseInterceptor);
  const unregisterCloseInterceptor = useWindowStore(s => s.unregisterCloseInterceptor);
  const windows = useWindowStore(s => s.windows);
  const closeWindow = useWindowStore(s => s.closeWindow);

  useEffect(() => {
    const editorWin = windows.find(w => w.appId === 'editor');
    if (!editorWin) return;

    registerCloseInterceptor(editorWin.id, () => {
      const modifiedFiles = files.filter(f => f.isModified);
      if (modifiedFiles.length > 0) {
        setShowAppCloseAlert(true);
        return false; // prevent closing immediately
      }
      return true; // safe to close
    });

    return () => {
      unregisterCloseInterceptor(editorWin.id);
    };
  }, [windows, files, registerCloseInterceptor, unregisterCloseInterceptor]);

  // ─── Define Custom Monaco Themes ─────────────────────────────────
  const handleMonacoMount = (editor: any, monaco: any) => {
    editorRef.current = editor;
    monacoRef.current = monaco;

    // 1. Monokai
    monaco.editor.defineTheme('monokai', {
      base: 'vs-dark',
      inherit: true,
      rules: [
        { token: 'comment', foreground: '75715e', fontStyle: 'italic' },
        { token: 'keyword', foreground: 'f92672', fontStyle: 'bold' },
        { token: 'string', foreground: 'e6db74' },
        { token: 'number', foreground: 'ae81ff' },
        { token: 'type', foreground: '66d9ef', fontStyle: 'italic' },
        { token: 'identifier.function', foreground: 'a6e22e' },
        { token: 'delimiter', foreground: 'f8f8f2' },
      ],
      colors: {
        'editor.background': '#272822',
        'editor.foreground': '#f8f8f2',
        'editorCursor.foreground': '#f8f8f0',
        'editor.lineHighlightBackground': '#3e3d32',
        'editorLineNumber.foreground': '#90908a',
        'editorLineNumber.activeForeground': '#c4c4b6',
        'editor.selectionBackground': '#49483e',
      }
    });

    // 2. Dracula
    monaco.editor.defineTheme('dracula', {
      base: 'vs-dark',
      inherit: true,
      rules: [
        { token: 'comment', foreground: '6272a4', fontStyle: 'italic' },
        { token: 'keyword', foreground: 'ff79c6' },
        { token: 'string', foreground: 'f1fa8c' },
        { token: 'number', foreground: 'bd93f9' },
        { token: 'type', foreground: '8be9fd' },
        { token: 'identifier.function', foreground: '50fa7b' },
      ],
      colors: {
        'editor.background': '#282a36',
        'editor.foreground': '#f8f8f2',
        'editorCursor.foreground': '#aeafad',
        'editor.lineHighlightBackground': '#44475a',
        'editorLineNumber.foreground': '#6272a4',
        'editor.selectionBackground': '#44475a',
      }
    });

    // 3. One Dark Pro
    monaco.editor.defineTheme('one-dark-pro', {
      base: 'vs-dark',
      inherit: true,
      rules: [
        { token: 'comment', foreground: '5c6370', fontStyle: 'italic' },
        { token: 'keyword', foreground: 'c678dd' },
        { token: 'string', foreground: '98c379' },
        { token: 'number', foreground: 'd19a66' },
        { token: 'type', foreground: 'e5c07b' },
        { token: 'identifier.function', foreground: '61afef' },
      ],
      colors: {
        'editor.background': '#282c34',
        'editor.foreground': '#abb2bf',
        'editorCursor.foreground': '#528bff',
        'editor.lineHighlightBackground': '#2c313a',
        'editorLineNumber.foreground': '#4b5263',
        'editor.selectionBackground': '#3e4451',
      }
    });

    // 4. GitHub Dark
    monaco.editor.defineTheme('github-dark', {
      base: 'vs-dark',
      inherit: true,
      rules: [
        { token: 'comment', foreground: '8b949e', fontStyle: 'italic' },
        { token: 'keyword', foreground: 'ff7b72' },
        { token: 'string', foreground: 'a5d6ff' },
        { token: 'number', foreground: '79c0ff' },
        { token: 'type', foreground: 'ffa657' },
        { token: 'identifier.function', foreground: 'd2a8ff' },
      ],
      colors: {
        'editor.background': '#0d1117',
        'editor.foreground': '#c9d1d9',
        'editorCursor.foreground': '#58a6ff',
        'editor.lineHighlightBackground': '#161b22',
        'editorLineNumber.foreground': '#484f58',
        'editor.selectionBackground': '#264f78',
      }
    });

    // 5. Catppuccin Mocha
    monaco.editor.defineTheme('catppuccin-mocha', {
      base: 'vs-dark',
      inherit: true,
      rules: [
        { token: 'comment', foreground: '6c7086', fontStyle: 'italic' },
        { token: 'keyword', foreground: 'cba6f7' },
        { token: 'string', foreground: 'a6e3a1' },
        { token: 'number', foreground: 'fab387' },
        { token: 'type', foreground: '89dceb' },
        { token: 'identifier.function', foreground: '89b4fa' },
      ],
      colors: {
        'editor.background': '#1e1e2e',
        'editor.foreground': '#cdd6f4',
        'editorCursor.foreground': '#f5e0dc',
        'editor.lineHighlightBackground': '#313244',
        'editorLineNumber.foreground': '#6c7086',
        'editor.selectionBackground': '#45475a',
      }
    });

    monaco.editor.setTheme(editorTheme);

    // Bind custom editor commands
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      handleSaveRef.current?.();
    });

    editor.addCommand(monaco.KeyMod.Alt | monaco.KeyCode.KeyZ, () => {
      setWordWrap(prev => (prev === 'on' ? 'off' : 'on'));
    });

    // Select Language Mode chord: Ctrl+K M / Cmd+K M
    try {
      editor.addCommand(
        monaco.KeyMod.chord(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyK, monaco.KeyCode.KeyM),
        () => {
          setIsLanguagePickerOpen(true);
        }
      );
    } catch {}

    editor.onDidChangeCursorPosition((e: any) => {
      setCursorPos({ line: e.position.lineNumber, col: e.position.column });
    });
  };

  useEffect(() => {
    localStorage.setItem('sshdesktop_editor_theme', editorTheme);
  }, [editorTheme]);

  // ─── Listen to Tauri terminal output globally ───────────────────
  useEffect(() => {
    let isCancelled = false;
    let unlistenFn: (() => void) | undefined;

    const handlePayload = (payload: any) => {
      if (!payload || !payload.terminal_id) return;
      const instance = tabInstances.current.get(payload.terminal_id);
      if (instance && !instance.disposed) {
        if (payload.text) {
          instance.term.write(payload.text);
        } else if (payload.data && Array.isArray(payload.data)) {
          const u8 = new Uint8Array(payload.data);
          instance.term.write(u8);
        }
      }
    };

    // 1. Web DOM event listener
    const handleWebTerminalOutput = (e: any) => {
      if (isCancelled) return;
      handlePayload(e.detail || e);
    };
    window.addEventListener('terminal-output', handleWebTerminalOutput);

    // 2. Native Tauri IPC listener
    listen<any>('terminal-output', (event) => {
      if (isCancelled) return;
      handlePayload(event.payload);
    }).then(fn => {
      if (isCancelled) {
        fn();
      } else {
        unlistenFn = fn;
      }
    }).catch(() => {
      // In web mode without native Tauri
    });

    return () => {
      isCancelled = true;
      window.removeEventListener('terminal-output', handleWebTerminalOutput);
      if (unlistenFn) unlistenFn();
    };
  }, []);

  // Cleanup all embedded terminal instances and kill backend PTY sessions when CodeEditor unmounts
  useEffect(() => {
    return () => {
      tabInstances.current.forEach((inst, id) => {
        inst.disposed = true;
        try { inst.cleanup?.(); } catch {}
        try { inst.term.dispose(); } catch {}
        terminalClose(id).catch(() => {});
      });
      tabInstances.current.clear();
    };
  }, []);

  // Mount real PTY instance into DOM element
  const mountPtyTerminal = useCallback(async (tabId: string, folder: string, el: HTMLDivElement) => {
    if (tabInstances.current.has(tabId)) {
      const inst = tabInstances.current.get(tabId);
      try { inst?.fitAddon.fit(); } catch {}
      return;
    }

    const term = new XTerm({
      cursorBlink: true,
      cursorStyle: 'bar',
      fontSize: 13,
      fontFamily: "'JetBrains Mono', 'Fira Code', 'Consolas', monospace",
      theme: {
        background: '#11111b',
        foreground: '#cdd6f4',
        cursor: '#58a6ff',
        selectionBackground: 'rgba(88, 166, 255, 0.35)',
        black: '#303446',
        red: '#e78284',
        green: '#a6d189',
        yellow: '#e5c890',
        blue: '#8caaee',
        magenta: '#f4b8e4',
        cyan: '#81c8be',
        white: '#c6d0f5',
      },
      allowTransparency: true,
      convertEol: true,
    });

    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.loadAddon(new WebLinksAddon());

    term.open(el);
    setTimeout(() => {
      try { fitAddon.fit(); } catch {}
    }, 60);

    // Terminal contextmenu listener on the mounted DOM element
    const onContextMenuHandler = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const sel = term.getSelection() || '';
      setTermContextMenu({
        x: Math.min(e.clientX, window.innerWidth - 230),
        y: Math.min(e.clientY, window.innerHeight - 280),
        tabId,
        hasSelection: Boolean(sel && sel.trim().length > 0),
      });
    };
    el.addEventListener('contextmenu', onContextMenuHandler);

    // Auto-fit terminal on drawer or window resize
    const ro = new ResizeObserver(() => {
      requestAnimationFrame(() => {
        if (!instance.disposed && el.clientWidth > 0 && el.clientHeight > 0) {
          try { fitAddon.fit(); } catch {}
        }
      });
    });
    ro.observe(el);

    const instance: TabInstance = {
      term,
      fitAddon,
      disposed: false,
      cleanup: () => {
        el.removeEventListener('contextmenu', onContextMenuHandler);
        ro.disconnect();
      }
    };
    tabInstances.current.set(tabId, instance);

    // Keyboard Key Event Handler: Smart Copy/Paste, Curses-safe Arrow keys, Home, End, Delete
    term.attachCustomKeyEventHandler((e: KeyboardEvent) => {
      const isCmdOrCtrl = e.ctrlKey || e.metaKey;

      // Smart Copy: Ctrl+C / Cmd+C copies selection when text is highlighted;
      // If nothing is selected, let SIGINT (\x03) pass natively to remote process
      if (isCmdOrCtrl && !e.shiftKey && (e.key === 'c' || e.key === 'C')) {
        const sel = term.getSelection();
        if (sel && sel.length > 0) {
          if (e.type === 'keydown') {
            navigator.clipboard.writeText(sel).then(() => {
              setCopiedNotice(true);
              setTimeout(() => setCopiedNotice(false), 2000);
            }).catch(() => {});
          }
          return false;
        }
        return true;
      }

      // Direct Paste: Ctrl+V / Cmd+V / Ctrl+Shift+V writes clipboard text directly to terminal PTY
      if (isCmdOrCtrl && (e.key === 'v' || e.key === 'V')) {
        if (e.type === 'keydown') {
          navigator.clipboard.readText().then(text => {
            if (text) {
              const bytes = Array.from(new TextEncoder().encode(text));
              terminalWrite(tabId, bytes).catch(() => {});
            }
          }).catch(() => {});
        }
        return false;
      }

      // Select All: Ctrl+A / Cmd+A
      if (isCmdOrCtrl && (e.key === 'a' || e.key === 'A')) {
        if (e.type === 'keydown') {
          term.selectAll();
        }
        return false;
      }

      // Allow all other keys (Arrow keys, Home, End, Delete, Enter, Tab) to be
      // handled natively by xterm.js with 100% compliant VT100/VT220 terminal emulation!
      return true;
    });

    term.onData(data => {
      const encoder = new TextEncoder();
      const bytes = Array.from(encoder.encode(data));
      terminalWrite(tabId, bytes).catch(() => {});
    });

    term.onResize(({ cols, rows }) => {
      terminalResize(tabId, rows, cols).catch(() => {});
    });

    try {
      await terminalCreate(activeConnId, term.rows || 20, term.cols || 80, tabId);
      if (term.rows && term.cols) {
        terminalResize(tabId, term.rows, term.cols).catch(() => {});
      }
      if (folder && folder !== '/') {
        const cdPayload = `cd '${folder.replace(/'/g, "'\\''")}' && clear\r\n`;
        const encoder = new TextEncoder();
        const bytes = Array.from(encoder.encode(cdPayload));
        setTimeout(async () => {
          for (let attempt = 0; attempt < 3; attempt++) {
            try {
              await terminalWrite(tabId, bytes);
              break;
            } catch {
              await new Promise(r => setTimeout(r, 200));
            }
          }
        }, 150);
      }
    } catch (err: any) {
      term.writeln(`\r\n\x1b[31m[Failed to connect bash PTY: ${err?.message || err}]\x1b[0m\r\n`);
    }
  }, [activeConnId]);

  // Terminal Context Menu Handlers
  const handleTerminalContextMenu = useCallback((e: React.MouseEvent, tabId: string) => {
    e.preventDefault();
    e.stopPropagation();
    const inst = tabInstances.current.get(tabId);
    const sel = inst?.term.getSelection() || '';
    setTermContextMenu({
      x: Math.min(e.clientX, window.innerWidth - 230),
      y: Math.min(e.clientY, window.innerHeight - 280),
      tabId,
      hasSelection: Boolean(sel && sel.trim().length > 0),
    });
  }, []);

  const handleTermCopy = useCallback(() => {
    if (!termContextMenu) return;
    const inst = tabInstances.current.get(termContextMenu.tabId);
    const sel = inst?.term.getSelection();
    if (sel) {
      navigator.clipboard.writeText(sel);
      setCopiedNotice(true);
      setTimeout(() => setCopiedNotice(false), 2000);
    }
    setTermContextMenu(null);
  }, [termContextMenu]);

  const handleTermPaste = useCallback(async () => {
    if (!termContextMenu) return;
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        const bytes = Array.from(new TextEncoder().encode(text));
        await terminalWrite(termContextMenu.tabId, bytes);
      }
    } catch (err) {
      console.warn('Terminal paste failed:', err);
    }
    setTermContextMenu(null);
  }, [termContextMenu]);

  const handleTermSelectAll = useCallback(() => {
    if (!termContextMenu) return;
    const inst = tabInstances.current.get(termContextMenu.tabId);
    inst?.term.selectAll();
    setTermContextMenu(null);
  }, [termContextMenu]);

  const handleTermClear = useCallback(() => {
    if (!termContextMenu) return;
    const inst = tabInstances.current.get(termContextMenu.tabId);
    inst?.term.clear();
    const bytes = Array.from(new TextEncoder().encode('clear\r'));
    terminalWrite(termContextMenu.tabId, bytes).catch(() => {});
    setTermContextMenu(null);
  }, [termContextMenu]);

  const handleTermReset = useCallback(() => {
    if (!termContextMenu) return;
    const inst = tabInstances.current.get(termContextMenu.tabId);
    inst?.term.reset();
    try { inst?.fitAddon.fit(); } catch {}
    setTermContextMenu(null);
  }, [termContextMenu]);

  // Fit terminal on toggle or tab switch without destroying canvas
  useEffect(() => {
    if (showTerminal) {
      const timer = setTimeout(() => {
        const activeInst = tabInstances.current.get(activeTermId);
        try {
          activeInst?.fitAddon.fit();
          activeInst?.term.focus();
        } catch {}
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [showTerminal, activeTermId]);

  // Add new bash terminal tab in current folder or specific folder
  const addNewTerminal = useCallback((targetFolder?: string) => {
    const newId = `editor-term-${Date.now()}`;
    const ptyCount = terminals.length + 1;
    const folder = targetFolder || currentWorkingDir;
    const newTab: TerminalTab = {
      id: newId,
      title: `${ptyCount}: bash`,
      folder
    };
    setTerminals(prev => [...prev, newTab]);
    setActiveTermId(newId);
    setShowTerminal(true);
  }, [terminals.length, currentWorkingDir]);

  // Open Terminal specifically at folder (e.g. from context menu)
  const openTerminalAtFolder = useCallback((folder: string) => {
    setSelectedFolder(folder);
    setShowTerminal(true);
    // If we have an existing terminal, navigate it or spawn new
    addNewTerminal(folder);
  }, [addNewTerminal]);

  const closeTerminal = useCallback((id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (terminals.length <= 1) return;
    const inst = tabInstances.current.get(id);
    if (inst) {
      inst.disposed = true;
      try { inst.cleanup?.(); } catch {}
      try { inst.term.dispose(); } catch {}
      tabInstances.current.delete(id);
    }
    terminalClose(id).catch(() => {});
    const remaining = terminals.filter(t => t.id !== id);
    setTerminals(remaining);
    if (activeTermId === id) {
      const closingIdx = terminals.findIndex(t => t.id === id);
      const nextIdx = closingIdx < remaining.length ? closingIdx : remaining.length - 1;
      setActiveTermId(remaining[nextIdx].id);
    }
  }, [terminals, activeTermId]);

  // ─── Directory Loader with Safe Permission Handling ───────────────
  const loadDirectory = useCallback(async (dirPath: string): Promise<TreeItem[]> => {
    try {
      const items = await sftpListDir(activeConnId, dirPath);
      if (Array.isArray(items)) {
        return items.map((it: any) => {
          const cleanName = (it.name || '').replace(/^['"]|['"]$/g, '').trim();
          const cleanPath = (it.path || `${dirPath}/${cleanName}`)
            .replace(/'/g, '')
            .replace(/"/g, '')
            .replace(/\/+/g, '/');
          return {
            name: cleanName,
            path: cleanPath,
            isDir: Boolean(it.is_dir || it.isDir),
            size: it.size || 0,
            isOpen: false,
            children: it.is_dir ? [] : undefined
          };
        }).sort((a, b) => {
          if (a.isDir && !b.isDir) return -1;
          if (!a.isDir && b.isDir) return 1;
          return a.name.localeCompare(b.name);
        });
      }
    } catch (err: any) {
      setError(parsePermissionError(err));
    }
    return [];
  }, [activeConnId]);

  // Recursively loads directories, keeping previously opened subfolders expanded in parallel!
  const loadDirectoryPreservingOpen = useCallback(async (dirPath: string, openPaths: Set<string>): Promise<TreeItem[]> => {
    const items = await loadDirectory(dirPath);
    await Promise.all(
      items.map(async (item) => {
        const norm = item.path.length > 1 ? item.path.replace(/\/+$/, '') : item.path;
        if (item.isDir && (openPaths.has(norm) || openPaths.has(item.path))) {
          item.isOpen = true;
          item.children = await loadDirectoryPreservingOpen(item.path, openPaths);
        }
      })
    );
    return items;
  }, [loadDirectory]);

  // Refresh Project Tree: Strictly verifies path exists BEFORE setting, preserving open folders
  const refreshProjectTree = useCallback(async (targetPath?: string, additionalOpenPath?: string) => {
    const rawPath = (targetPath || projectRoot).trim();
    if (!rawPath) {
      setError('Workspace root path cannot be empty.');
      return;
    }

    setLoadingTree(true);
    setLoadingAction('Scanning workspace...');
    setError(null);

    try {
      // 1. Strictly verify the directory exists using test -d on the server
      // Note: non-root sudo users may lack +x on parent root-owned folders (e.g. /etc/ssl/private),
      // so if hasSudo/isRoot is active we still allow sftpListDir (which uses elevated fallback).
      const checkRes = await sshExec(activeConnId, `[ -d '${rawPath.replace(/'/g, "'\\''")}' ] && echo "EXISTS" || echo "NOT_FOUND"`);
      if (checkRes.stdout.trim() !== 'EXISTS' && !(isRoot || hasSudo)) {
        setError(`Path not found: '${rawPath}'. The directory does not exist on the remote server.`);
        setLoadingTree(false);
        setLoadingAction(null);
        return;
      }

      // 2. Synchronously retrieve all open folder paths from persistent ref and treeItemsRef
      const openPaths = new Set<string>();
      if (openFolderPathsRef.current) {
        openFolderPathsRef.current.forEach(p => {
          openPaths.add(p);
          if (p.length > 1) openPaths.add(p.replace(/\/+$/, ''));
        });
      }
      if (treeItemsRef.current) {
        getOpenFolderPaths(treeItemsRef.current).forEach(p => {
          openPaths.add(p);
          if (p.length > 1) openPaths.add(p.replace(/\/+$/, ''));
        });
      }

      // If additionalOpenPath provided, add it and all its ancestors up to workspace root
      if (additionalOpenPath) {
        const ancestors = getAncestorFolderPaths(additionalOpenPath, rawPath);
        ancestors.forEach(a => {
          openPaths.add(a);
          if (a.length > 1) openPaths.add(a.replace(/\/+$/, ''));
          openFolderPathsRef.current.add(a);
        });
      }

      // 3. Directory exists: load contents preserving open subfolders in parallel
      const roots = await loadDirectoryPreservingOpen(rawPath, openPaths);
      treeItemsRef.current = roots;
      const refreshedOpen = getOpenFolderPaths(roots);
      refreshedOpen.forEach(p => openFolderPathsRef.current.add(p));

      setTreeItems(roots);
      setProjectRoot(rawPath);
      setWorkspaceInput(rawPath);
      if (additionalOpenPath) {
        setSelectedFolder(additionalOpenPath);
      }
    } catch (err: any) {
      setError(parsePermissionError(err));
    } finally {
      setLoadingTree(false);
      setLoadingAction(null);
    }
  }, [activeConnId, loadDirectoryPreservingOpen, projectRoot]);

  // Targeted in-place folder reload: updates only the specific folder's contents in the tree without closing any opened folders
  const reloadSubtree = useCallback(async (targetFolderPath: string) => {
    const rawTarget = targetFolderPath.trim();
    if (!rawTarget) {
      await refreshProjectTree();
      return;
    }
    const normTarget = rawTarget.length > 1 ? rawTarget.replace(/\/+$/, '') : rawTarget;
    const normRoot = projectRoot.length > 1 ? projectRoot.replace(/\/+$/, '') : projectRoot;

    if (normTarget === normRoot) {
      await refreshProjectTree();
      return;
    }

    try {
      const openPaths = new Set<string>();
      openFolderPathsRef.current.forEach(p => openPaths.add(p));
      getOpenFolderPaths(treeItemsRef.current).forEach(p => openPaths.add(p));
      openPaths.add(normTarget);
      openFolderPathsRef.current.add(normTarget);

      // Load updated children for this specific folder
      const newChildren = await loadDirectoryPreservingOpen(normTarget, openPaths);

      setTreeItems(prev => {
        const update = (nodes: TreeItem[]): TreeItem[] => {
          return nodes.map(node => {
            const nodeNorm = node.path.length > 1 ? node.path.replace(/\/+$/, '') : node.path;
            if (nodeNorm === normTarget || node.path === normTarget) {
              return { ...node, children: newChildren, isOpen: true, loading: false };
            }
            if (node.children) {
              return { ...node, children: update(node.children) };
            }
            return node;
          });
        };
        const updated = update(prev);
        treeItemsRef.current = updated;
        return updated;
      });
      setSelectedFolder(normTarget);
    } catch {
      // Fallback to refreshProjectTree if in-place subtree reload encounters any issue
      await refreshProjectTree(undefined, targetFolderPath);
    }
  }, [projectRoot, refreshProjectTree, loadDirectoryPreservingOpen]);

  useEffect(() => {
    refreshProjectTree();
  }, [refreshProjectTree]);

  // Open file in Editor or Media Viewer
  const openPathInEditor = useCallback(async (targetPath: string) => {
    if (!targetPath.trim()) return;
    const clean = targetPath.trim();
    const existing = files.find(f => f.remotePath === clean);
    if (existing) {
      setActiveFileId(existing.id);
      return;
    }

    const fileName = clean.split('/').filter(Boolean).pop() || 'file.txt';
    const isMedia = isMediaFile(fileName);

    setLoading(true);
    setLoadingAction(`Loading ${fileName}...`);
    setError(null);

    try {
      if (isMedia) {
        // Fetch media file safely as Base64 (with elevated SFTP fallback for protected system assets)
        const mime = getMediaMime(fileName);
        let rawB64 = '';
        try {
          rawB64 = (await sftpReadFileBase64(activeConnId, clean)).replace(/\s+/g, '');
        } catch {
          const b64Res = await sshExec(activeConnId, `base64 -w 0 '${clean.replace(/'/g, "'\\''")}' 2>/dev/null || base64 '${clean.replace(/'/g, "'\\''")}'`);
          rawB64 = b64Res.stdout.replace(/\s+/g, '');
        }
        
        let mediaType: 'image' | 'video' | 'audio' | 'pdf' = 'image';
        if (isVideoFile(fileName)) mediaType = 'video';
        else if (isAudioFile(fileName)) mediaType = 'audio';
        else if (isPdfFile(fileName)) mediaType = 'pdf';

        const dataUrl = rawB64 ? `data:${mime};base64,${rawB64}` : '';

        const newTab: FileTab = {
          id: String(Date.now()),
          name: fileName,
          remotePath: clean,
          language: 'media',
          content: '',
          isModified: false,
          isMedia: true,
          mediaType,
          mediaUrl: dataUrl,
        };

        setFiles(prev => [...prev, newTab]);
        setActiveFileId(newTab.id);
        addRecentFile(clean);
      } else {
        // Ensure privilege capabilities are resolved before locking system files as read-only
        let effectiveIsRoot = isRoot;
        let effectiveHasSudo = hasSudo;
        if (!effectiveIsRoot && !effectiveHasSudo && privIsLoading) {
          const resolvedPriv = await Promise.race([
            refreshPrivilege().catch(() => null),
            new Promise<null>(resolve => setTimeout(() => resolve(null), 2000)),
          ]);
          if (resolvedPriv) {
            effectiveIsRoot = Boolean(resolvedPriv.is_root);
            effectiveHasSudo = Boolean(resolvedPriv.has_sudo);
          }
        }

        // Large-file guard and write-permission verification before reading content into Monaco
        const escapedClean = clean.replace(/'/g, "'\\''");
        const checkRes = await sshExec(
          activeConnId,
          `printf "SIZE=%s\nWRITE=%s\nROFS=%s\n" "$(stat -c '%s' '${escapedClean}' 2>/dev/null || wc -c < '${escapedClean}' 2>/dev/null || echo 0)" "$([ -w '${escapedClean}' ] && echo '1' || echo '0')" "$(findmnt -no OPTIONS -T '${escapedClean}' 2>/dev/null | grep -qE '(^|,)ro(,|$)' && echo '1' || echo '0')"`
        ).catch(() => null);

        const checkOutput = (checkRes?.stdout || '').trim();
        let remoteSize = 0;

        const sizeMatch = checkOutput.match(/SIZE=(\d+)/);
        if (sizeMatch) {
          remoteSize = parseInt(sizeMatch[1], 10);
        }
        const writeMatch = checkOutput.match(/WRITE=(\d+)/);
        const directWritable = writeMatch ? writeMatch[1] === '1' : !(checkRes && checkRes.exit_code !== 0);
        const isReadOnlyFs = checkOutput.match(/ROFS=(\d+)/)?.[1] === '1';
        const isKernelPseudoFs = /^\/(proc|sys)(\/|$)/.test(clean);

        // Non-root users with sudo privileges can edit and save protected system files via sudo elevation
        const canSudoEdit = !directWritable && (effectiveIsRoot || effectiveHasSudo) && !isReadOnlyFs && !isKernelPseudoFs;
        const isReadOnly = isReadOnlyFs || (!directWritable && !canSudoEdit);
        const requiresSudo = !directWritable && canSudoEdit && !effectiveIsRoot;
        const readOnlyReason = isReadOnlyFs
          ? 'Filesystem is mounted read-only'
          : isReadOnly
          ? 'No write permission for current user (sudo privileges required)'
          : undefined;

        if (Number.isFinite(remoteSize) && remoteSize > MAX_EDITOR_WARN_BYTES) {
          const mb = (remoteSize / (1024 * 1024)).toFixed(1);
          if (!window.confirm(`'${fileName}' is ${mb} MB. Opening files larger than 5 MB in the editor can cause sluggishness. Continue anyway?`)) {
            setLoading(false);
            setLoadingAction(null);
            return;
          }
        }

        // Plaintext / Code File (automatically falls back to sudo read in Rust/Node for 0600 files)
        let content: string;
        try {
          content = await sftpReadTextFile(activeConnId, clean);
        } catch (readErr: any) {
          const readErrMsg = String(readErr?.message || readErr);
          if (effectiveHasSudo && !effectiveIsRoot && !isSudoAuthenticated && isPermissionDenied(readErrMsg)) {
            const elevatedContent = await executeWithSudoElevation(
              `Read Protected File '${fileName}'`,
              () => sftpReadTextFile(activeConnId, clean),
              'Code Editor'
            );
            if (elevatedContent === null) {
              return;
            }
            content = elevatedContent;
          } else {
            throw readErr;
          }
        }

        const initialHash = await computeContentSha256Hex(content);
        const newTab: FileTab = {
          id: String(Date.now()),
          name: fileName,
          remotePath: clean,
          language: detectLanguage(fileName),
          content,
          isModified: false,
          isMedia: false,
          fileSize: Number.isFinite(remoteSize) && remoteSize > 0 ? remoteSize : content.length,
          initialHash,
          isReadOnly,
          requiresSudo,
          isReadOnlyFs,
          readOnlyReason,
        };
        setFiles(prev => [...prev, newTab]);
        setActiveFileId(newTab.id);
        addRecentFile(clean);
      }
    } catch (err: any) {
      setError(parsePermissionError(err));
    } finally {
      setLoading(false);
      setLoadingAction(null);
    }
  }, [activeConnId, files, addRecentFile, isRoot, hasSudo, isSudoAuthenticated, privIsLoading, refreshPrivilege, executeWithSudoElevation]);

  // Automatically unlock open system files once sudo privilege state finishes loading
  useEffect(() => {
    if (!(isRoot || hasSudo)) return;
    setFiles(prev => {
      let changed = false;
      const next = prev.map(f => {
        if (f.isReadOnly && !f.isReadOnlyFs && !/^\/(proc|sys)(\/|$)/.test(f.remotePath)) {
          changed = true;
          return {
            ...f,
            isReadOnly: false,
            requiresSudo: !isRoot,
            readOnlyReason: undefined,
          };
        }
        return f;
      });
      return changed ? next : prev;
    });
  }, [isRoot, hasSudo]);

  // Handle external pending file requests (e.g. from Finder)
  useEffect(() => {
    if (pendingFilePath) {
      openPathInEditor(pendingFilePath);
      clearPendingFile();
    }
  }, [pendingFilePath, openPathInEditor, clearPendingFile]);

  // Helper to reliably save remote files via SFTP with seamless sudo elevation
  const saveFileWithElevatedFallback = useCallback(async (
    connId: string,
    remotePath: string,
    content: string,
    options?: { requiresSudo?: boolean; allowPrompt?: boolean; expectedHash?: string }
  ): Promise<boolean> => {
    const fileName = remotePath.split('/').pop() || remotePath;
    const allowPrompt = options?.allowPrompt !== false;

    const writeWithTimeout = () =>
      Promise.race([
        sftpWriteTextFile(connId, remotePath, content, options?.expectedHash),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Save operation timed out after 15 seconds. Please check server connection.')), 15000)
        ),
      ]);

    // If this system file needs sudo and sudo password isn't unlocked yet, prompt before timing out
    if (options?.requiresSudo && !isRoot && !isSudoAuthenticated && hasSudo) {
      if (!allowPrompt) {
        return false;
      }
      const res = await executeWithSudoElevation(
        `Save '${fileName}' with Sudo`,
        async () => {
          await writeWithTimeout();
          return true;
        },
        'Code Editor'
      );
      return res === true;
    }

    try {
      await writeWithTimeout();
      return true;
    } catch (err: any) {
      const errMsg = String(err?.message || err);
      if (allowPrompt && hasSudo && !isRoot && isPermissionDenied(errMsg)) {
        const retried = await executeWithSudoElevation(
          `Save '${fileName}' with Sudo`,
          async () => {
            await writeWithTimeout();
            return true;
          },
          'Code Editor'
        );
        return retried === true;
      }
      throw err;
    }
  }, [executeWithSudoElevation, hasSudo, isRoot, isSudoAuthenticated]);

  // Save active file
  const handleSave = useCallback(async () => {
    if (!activeFile || activeFile.isMedia) return;
    if (activeFile.isReadOnly) {
      showEditorToast(`Cannot save: '${activeFile.name}' is read-only (${activeFile.readOnlyReason || 'no write permission'})`);
      return;
    }
    setLoading(true);
    setLoadingAction(`Saving ${activeFile.name}...`);
    setError(null);
    setPermissionAlert(null);

    try {
      // Conflict detection: verify remote SHA-256 hasn't diverged externally since file was opened
      if (activeFile.initialHash) {
        const escapedPath = activeFile.remotePath.replace(/'/g, "'\\''");
        const hashRes = await sshExec(
          activeConnId,
          `(sha256sum '${escapedPath}' 2>/dev/null || shasum -a 256 '${escapedPath}' 2>/dev/null) | awk '{print $1}'`
        ).catch(() => null);
        const remoteHash = (hashRes?.stdout || '').trim().toLowerCase();
        if (/^[a-f0-9]{64}$/.test(remoteHash) && remoteHash !== activeFile.initialHash) {
          const forceOverwrite = window.confirm(
            `External Conflict Detected:\n'${activeFile.name}' has changed on the server since you opened it.\n\nClick OK to overwrite with your changes, or Cancel to keep the remote version intact.`
          );
          if (!forceOverwrite) {
            setLoading(false);
            setLoadingAction(null);
            return;
          }
        }
      }

      const saved = await saveFileWithElevatedFallback(activeConnId, activeFile.remotePath, activeFile.content, {
        requiresSudo: activeFile.requiresSudo,
        allowPrompt: true,
      });

      if (!saved) {
        showEditorToast(`Save cancelled: Sudo authentication is required to write '${activeFile.name}'`);
        return;
      }

      const nextHash = await computeContentSha256Hex(activeFile.content);
      setFiles(prev =>
        prev.map(f => (f.id === activeFile.id ? { ...f, isModified: false, initialHash: nextHash ?? f.initialHash } : f))
      );
      setSavedSuccess(true);
      showEditorToast(
        activeFile.requiresSudo
          ? `Saved ${activeFile.name} with sudo privileges`
          : `Saved ${activeFile.name} successfully`
      );
      setTimeout(() => setSavedSuccess(false), 2500);
    } catch (err: any) {
      const errMsg = String(err?.message || err);
      const isPerm = isPermissionDenied(errMsg);
      const userFacing = isPerm
        ? `Permission Denied: Administrator (sudo) privileges required to write to '${activeFile.remotePath}'.`
        : `Failed to save '${activeFile.name}': ${errMsg}`;
      
      setError(userFacing);
      if (isPerm) {
        setPermissionAlert({
          title: 'Permission Denied',
          message: `Administrator (sudo) privileges are required to save changes to this file.\n\nPlease verify that your user account has sudo privileges or connect with a root user session.\n\nServer response:\n${errMsg}`,
          path: activeFile.remotePath
        });
      }
    } finally {
      setLoading(false);
      setLoadingAction(null);
    }
  }, [activeConnId, activeFile, saveFileWithElevatedFallback, showEditorToast]);

  // Keep ref up to date to prevent stale closures in Monaco keybindings
  useEffect(() => {
    handleSaveRef.current = handleSave;
  }, [handleSave]);

  const handleSaveAll = useCallback(async (): Promise<boolean> => {
    const modified = files.filter(f => f.isModified && !f.isMedia && !f.isReadOnly);
    if (modified.length === 0) return true;
    setLoading(true);
    setLoadingAction('Saving all modified files...');
    setError(null);
    setPermissionAlert(null);

    const successfullySavedIds = new Set<string>();
    let firstPermErr: { path: string; msg: string } | null = null;

    for (const f of modified) {
      try {
        const saved = await saveFileWithElevatedFallback(activeConnId, f.remotePath, f.content, {
          requiresSudo: f.requiresSudo,
          allowPrompt: true,
        });
        if (saved) {
          successfullySavedIds.add(f.id);
        }
      } catch (err: any) {
        const errMsg = String(err?.message || err);
        if (isPermissionDenied(errMsg) && !firstPermErr) {
          firstPermErr = { path: f.remotePath, msg: errMsg };
        }
        setError(parsePermissionError(err));
      }
    }

    setFiles(prev => prev.map(f => successfullySavedIds.has(f.id) ? { ...f, isModified: false } : f));
    
    if (firstPermErr) {
      setPermissionAlert({
        title: 'Permission Denied',
        message: `Administrator (sudo) privileges are required to save changes to '${firstPermErr.path}'.\n\nServer response:\n${firstPermErr.msg}`,
        path: firstPermErr.path
      });
    }

    setLoading(false);
    setLoadingAction(null);
    return successfullySavedIds.size === modified.length;
  }, [activeConnId, files, saveFileWithElevatedFallback]);

  useEffect(() => {
    handleSaveAllRef.current = handleSaveAll;
  }, [handleSaveAll]);

  // Helper to re-verify if file permissions or sudo privileges have changed
  const handleRecheckPermissions = useCallback(async (tabId: string) => {
    const target = filesRef.current.find(f => f.id === tabId);
    if (!target || !target.remotePath) return;
    const priv = await refreshPrivilege().catch(() => null);
    const effectiveIsRoot = Boolean(priv?.is_root ?? isRoot);
    const effectiveHasSudo = Boolean(priv?.has_sudo ?? hasSudo);

    const escaped = target.remotePath.replace(/'/g, "'\\''");
    const checkRes = await sshExec(
      activeConnId,
      `printf "WRITE=%s\nROFS=%s\n" "$([ -w '${escaped}' ] && echo '1' || echo '0')" "$(findmnt -no OPTIONS -T '${escaped}' 2>/dev/null | grep -qE '(^|,)ro(,|$)' && echo '1' || echo '0')"`
    ).catch(() => null);
    const out = (checkRes?.stdout || '').trim();
    const directWritable = out.match(/WRITE=(\d+)/)?.[1] === '1';
    const isReadOnlyFs = out.match(/ROFS=(\d+)/)?.[1] === '1';
    const isKernelPseudoFs = /^\/(proc|sys)(\/|$)/.test(target.remotePath);
    const canSudoEdit = !directWritable && (effectiveIsRoot || effectiveHasSudo) && !isReadOnlyFs && !isKernelPseudoFs;
    const isWritable = !isReadOnlyFs && (directWritable || canSudoEdit);
    const requiresSudo = !directWritable && canSudoEdit && !effectiveIsRoot;

    setFiles(prev => prev.map(f => f.id === tabId ? {
      ...f,
      isReadOnly: !isWritable,
      requiresSudo,
      isReadOnlyFs,
      readOnlyReason: !isWritable
        ? (isReadOnlyFs ? 'Filesystem is mounted read-only' : 'No write permission for current user (sudo privileges required)')
        : undefined,
    } : f));
    showEditorToast(
      requiresSudo
        ? `Sudo write access enabled for ${target.name}`
        : isWritable
        ? `Write permission confirmed for ${target.name}`
        : `${target.name} is still read-only`
    );
  }, [activeConnId, hasSudo, isRoot, refreshPrivilege, showEditorToast]);

  // Enterprise Auto-Save All Files Controller
  const triggerAutoSaveAll = useCallback(async (customFiles?: FileTab[]) => {
    if (isAutoSavingRef.current) return;
    const targetFiles = customFiles || filesRef.current;
    // Skip files requiring sudo until sudo session password has been unlocked so typing never spams prompts
    const dirtyFiles = targetFiles.filter(f =>
      f.isModified &&
      !f.isMedia &&
      !f.isReadOnly &&
      Boolean(f.remotePath) &&
      !(f.requiresSudo && !isRoot && !isSudoAuthenticated)
    );
    if (dirtyFiles.length === 0) return;

    isAutoSavingRef.current = true;
    setAutoSaveStatus('saving');

    const savedIds = new Set<string>();
    const hashUpdates = new Map<string, string>();

    for (const f of dirtyFiles) {
      try {
        const saved = await saveFileWithElevatedFallback(activeConnId, f.remotePath, f.content, {
          requiresSudo: f.requiresSudo,
          allowPrompt: false,
        });
        if (saved) {
          const nextHash = await computeContentSha256Hex(f.content);
          savedIds.add(f.id);
          if (nextHash) hashUpdates.set(f.id, nextHash);
        }
      } catch (err: any) {
        console.warn(`[AutoSave] Could not auto-save ${f.name}:`, err);
        const errMsg = String(err?.message || err);
        if (isPermissionDenied(errMsg) && !(hasSudo || isRoot)) {
          setFiles(prev => prev.map(file => file.id === f.id ? {
            ...file,
            isReadOnly: true,
            readOnlyReason: 'Write permission denied',
          } : file));
        }
      }
    }

    if (savedIds.size > 0) {
      setFiles(prev => prev.map(f => {
        if (savedIds.has(f.id)) {
          return {
            ...f,
            isModified: false,
            initialHash: hashUpdates.get(f.id) || f.initialHash,
          };
        }
        return f;
      }));
      setAutoSaveStatus('saved');
      setLastAutoSaveTime(new Date());
      setTimeout(() => {
        setAutoSaveStatus(curr => (curr === 'saved' ? 'idle' : curr));
      }, 2500);
    } else {
      setAutoSaveStatus('idle');
    }

    isAutoSavingRef.current = false;
  }, [activeConnId, hasSudo, isRoot, isSudoAuthenticated, saveFileWithElevatedFallback]);

  // Debounced auto-save schedule after typing
  const scheduleAutoSave = useCallback(() => {
    if (!autoSaveEnabled) return;
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
    }
    autoSaveTimerRef.current = setTimeout(() => {
      triggerAutoSaveAll();
    }, 1500);
  }, [autoSaveEnabled, triggerAutoSaveAll]);

  // Window blur / background trigger for auto-save
  useEffect(() => {
    const handleWindowBlur = () => {
      if (autoSaveEnabled) {
        triggerAutoSaveAll();
      }
    };
    window.addEventListener('blur', handleWindowBlur);
    return () => {
      window.removeEventListener('blur', handleWindowBlur);
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
      }
    };
  }, [autoSaveEnabled, triggerAutoSaveAll]);

  // Tab Close Handling
  const requestCloseTab = (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const targetTab = files.find(f => f.id === id);
    if (!targetTab) return;

    if (targetTab.isModified) {
      setCloseConfirmTab(targetTab);
    } else {
      performCloseTab(id);
    }
  };

  const performCloseTab = (id: string) => {
    const idx = files.findIndex(f => f.id === id);
    const remaining = files.filter(f => f.id !== id);
    setFiles(remaining);
    if (activeFileId === id) {
      if (remaining.length === 0) {
        setActiveFileId('');
      } else {
        const nextIdx = idx < remaining.length ? idx : remaining.length - 1;
        setActiveFileId(remaining[nextIdx].id);
      }
    }
    if (splitActiveFileId === id) {
      setSplitActiveFileId(remaining.length > 0 ? remaining[0].id : '');
    }
    setCloseConfirmTab(null);
  };

  const handleConfirmSaveAndClose = async () => {
    if (!closeConfirmTab) return;
    try {
      const saved = await saveFileWithElevatedFallback(activeConnId, closeConfirmTab.remotePath, closeConfirmTab.content, {
        requiresSudo: closeConfirmTab.requiresSudo,
        allowPrompt: true,
      });
      if (saved) {
        performCloseTab(closeConfirmTab.id);
      }
    } catch (err: any) {
      const errMsg = String(err?.message || err);
      const isPerm = isPermissionDenied(errMsg);
      setError(parsePermissionError(err));
      if (isPerm) {
        setPermissionAlert({
          title: 'Permission Denied',
          message: `Administrator (sudo) privileges are required to save changes to '${closeConfirmTab.remotePath}'.\n\nServer response:\n${errMsg}`,
          path: closeConfirmTab.remotePath
        });
      }
      setCloseConfirmTab(null);
    }
  };

  // Close other tabs
  const handleCloseOtherTabs = (keepId: string) => {
    const modifiedOthers = files.filter(f => f.id !== keepId && f.isModified);
    if (modifiedOthers.length > 0) {
      if (!confirm(`You have ${modifiedOthers.length} unsaved file(s). Close and discard changes?`)) {
        return;
      }
    }
    setFiles(files.filter(f => f.id === keepId));
    setActiveFileId(keepId);
  };

  // Close tabs to the right
  const handleCloseTabsToRight = (targetId: string) => {
    const index = files.findIndex(f => f.id === targetId);
    if (index === -1) return;
    const toClose = files.slice(index + 1);
    const modified = toClose.filter(f => f.isModified);
    if (modified.length > 0) {
      if (!confirm(`You have ${modified.length} unsaved file(s) to the right. Discard and close?`)) {
        return;
      }
    }
    const remaining = files.slice(0, index + 1);
    setFiles(remaining);
    if (!remaining.some(f => f.id === activeFileId)) {
      setActiveFileId(targetId);
    }
  };

  // Close all tabs
  const handleCloseAllTabs = () => {
    const modified = files.filter(f => f.isModified);
    if (modified.length > 0) {
      if (!confirm(`You have ${modified.length} unsaved file(s). Discard changes and close all tabs?`)) {
        return;
      }
    }
    setFiles([]);
    setActiveFileId('');
  };

  // New Untitled File
  const newUntitledFile = () => {
    const id = String(Date.now());
    const folder = currentWorkingDir || '/tmp';
    const filename = `untitled-${files.length + 1}.txt`;
    const fullPath = `${folder.replace(/\/+$/, '')}/${filename}`;
    const nextFile: FileTab = {
      id,
      name: filename,
      remotePath: fullPath,
      language: 'plaintext',
      content: '// New document on Linux server\n',
      isModified: true,
      isMedia: false,
    };
    setFiles([...files, nextFile]);
    setActiveFileId(id);
  };

  // ─── Keyboard Shortcuts ──────────────────────────────────────────
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isCtrlOrCmd = e.ctrlKey || e.metaKey;

      // Alt + Z: Toggle Word Wrap
      if (e.altKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        setWordWrap(prev => (prev === 'on' ? 'off' : 'on'));
        return;
      }

      // Ctrl + K -> M chord: Select Language Mode
      if (isCtrlOrCmd && !e.shiftKey && e.key.toLowerCase() === 'k') {
        chordRef.current = { key: 'k', time: Date.now() };
        return;
      }
      if (chordRef.current && chordRef.current.key === 'k' && Date.now() - chordRef.current.time < 1500) {
        if (e.key.toLowerCase() === 'm') {
          e.preventDefault();
          chordRef.current = null;
          setIsLanguagePickerOpen(true);
          return;
        }
      }
      if (e.key.toLowerCase() !== 'control' && e.key.toLowerCase() !== 'meta') {
        chordRef.current = null;
      }

      // Ctrl + + / Ctrl + =: Zoom font size in
      if (isCtrlOrCmd && (e.key === '=' || e.key === '+' || e.key === 'Add')) {
        e.preventDefault();
        setFontSize(prev => {
          const next = Math.min(32, prev + 1);
          localStorage.setItem('sshdesktop_editor_fontsize', String(next));
          return next;
        });
        return;
      }

      // Ctrl + -: Zoom font size out
      if (isCtrlOrCmd && (e.key === '-' || e.key === '_' || e.key === 'Subtract')) {
        e.preventDefault();
        setFontSize(prev => {
          const next = Math.max(9, prev - 1);
          localStorage.setItem('sshdesktop_editor_fontsize', String(next));
          return next;
        });
        return;
      }

      // Ctrl + S: Save
      if (isCtrlOrCmd && !e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSaveRef.current?.();
        return;
      }

      // Ctrl + Shift + S: Save All
      if (isCtrlOrCmd && e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSaveAllRef.current?.();
        return;
      }

      // Ctrl + W: Close Active Tab
      if (isCtrlOrCmd && e.key.toLowerCase() === 'w') {
        e.preventDefault();
        if (activeFileId) requestCloseTab(activeFileId);
        return;
      }

      // Ctrl + N: New File
      if (isCtrlOrCmd && !e.shiftKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        newUntitledFile();
        return;
      }

      // Ctrl + B: Toggle Primary Sidebar
      if (isCtrlOrCmd && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setSidebarOpen(prev => !prev);
        return;
      }

      // Ctrl + ` (backtick): Toggle Integrated Bash Terminal Drawer
      if (isCtrlOrCmd && e.key === '`') {
        e.preventDefault();
        setShowTerminal(prev => !prev);
        return;
      }

      // Ctrl + P: Quick Open File
      if (isCtrlOrCmd && !e.shiftKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setShowQuickOpen(true);
        setQuickOpenFilter('');
        return;
      }

      // Ctrl + Shift + P / F1: Command Palette
      if ((isCtrlOrCmd && e.shiftKey && e.key.toLowerCase() === 'p') || e.key === 'F1') {
        e.preventDefault();
        setShowCommandPalette(true);
        setPaletteFilter('');
        return;
      }

      // Ctrl + Shift + E: Switch to Explorer
      if (isCtrlOrCmd && e.shiftKey && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        setActiveSidebarTab('explorer');
        setSidebarOpen(true);
        return;
      }

      // Ctrl + Shift + G: Switch to Source Control
      if (isCtrlOrCmd && e.shiftKey && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        setActiveSidebarTab('git');
        setSidebarOpen(true);
        fetchGitData();
        return;
      }

      // Explorer Left Sidebar shortcuts for Ctrl+C, Ctrl+X, Ctrl+V
      if (isCtrlOrCmd && !e.shiftKey && activeSidebarTabRef.current === 'explorer' && sidebarOpenRef.current) {
        const activeEl = document.activeElement;
        const isEditingInMonaco = activeEl?.classList.contains('inputarea') || activeEl?.closest('.monaco-editor');
        const isInputField = activeEl?.tagName === 'INPUT' || activeEl?.tagName === 'TEXTAREA';

        if (!isEditingInMonaco && !isInputField) {
          const key = e.key.toLowerCase();
          const paths = selectedTreePathsRef.current.size > 0
            ? Array.from(selectedTreePathsRef.current)
            : selectedTreePathRef.current
            ? [selectedTreePathRef.current]
            : [];

          if (key === 'c' && paths.length > 0) {
            e.preventDefault();
            handleCopyItems(paths);
            return;
          }
          if (key === 'x' && paths.length > 0) {
            e.preventDefault();
            handleCutItems(paths);
            return;
          }
          if (key === 'v' && clipboardItemsRef.current) {
            e.preventDefault();
            let targetDir = selectedFolderRef.current || projectRootRef.current;
            if (selectedTreePathRef.current) {
              const item = visibleItemsRef.current.find(it => it.path === selectedTreePathRef.current);
              if (item) {
                targetDir = item.isDir ? item.path : item.path.substring(0, item.path.lastIndexOf('/')) || targetDir;
              }
            }
            handlePasteItems(targetDir);
            return;
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeFileId, handleSave, handleSaveAll]);

  // ─── Resizable Left Sidebar ───────────────────────────────────────
  const startSidebarResize = (e: React.MouseEvent) => {
    e.preventDefault();
    isResizingSidebar.current = true;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      if (!isResizingSidebar.current) return;
      // Activity bar width is 48px
      const newWidth = Math.max(180, Math.min(550, moveEvent.clientX - 48));
      setSidebarWidth(newWidth);
      localStorage.setItem('sshdesktop_editor_sidebar_width', String(newWidth));
    };

    const handleMouseUp = () => {
      isResizingSidebar.current = false;
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  // ─── File & Folder Creation (Shows Errors Inside Modal) ──────────
  const runWithSudoRetry = useCallback(async <T,>(actionName: string, op: () => Promise<T>): Promise<T | null> => {
    try {
      return await op();
    } catch (err: any) {
      const msg = String(err?.message || err);
      if (hasSudo && !isRoot && !isSudoAuthenticated && isPermissionDenied(msg)) {
        return await executeWithSudoElevation(actionName, op, 'Code Editor');
      }
      throw err;
    }
  }, [executeWithSudoElevation, hasSudo, isRoot, isSudoAuthenticated]);

  const openCreateDialog = (type: 'file' | 'folder', targetDir?: string) => {
    const dest = targetDir || selectedFolder || projectRoot;
    setCreateTargetFolder(dest);
    setNewItemName('');
    setCreateModalError(null);
    setShowCreateModal(type);
  };

  const handleConfirmCreate = async () => {
    if (!newItemName.trim()) return;
    const cleanName = newItemName.trim();
    const targetDir = createTargetFolder.replace(/\/+$/, '');
    const fullPath = `${targetDir}/${cleanName}`;

    setLoading(true);
    setLoadingAction(`Creating ${cleanName}...`);
    setCreateModalError(null);

    try {
      if (showCreateModal === 'folder') {
        const res = await runWithSudoRetry(`Create Folder '${cleanName}'`, () => sftpMkdir(activeConnId, fullPath));
        if (res === null) return;
      } else {
        const res = await runWithSudoRetry(`Create File '${cleanName}'`, () => sftpWriteTextFile(activeConnId, fullPath, ''));
        if (res === null) return;
        await openPathInEditor(fullPath);
      }
      setShowCreateModal(null);
      setNewItemName('');
      await reloadSubtree(targetDir);
    } catch (err: any) {
      setCreateModalError(parsePermissionError(err));
    } finally {
      setLoading(false);
      setLoadingAction(null);
    }
  };

  // ─── Rename Item (Shows Errors Inside Modal) ──────────────────────
  const handleConfirmRename = async () => {
    if (!showRenameModal || !renameNewName.trim()) return;
    const oldPath = showRenameModal.path;
    const parentDir = oldPath.substring(0, oldPath.lastIndexOf('/'));
    const newPath = `${parentDir}/${renameNewName.trim()}`;

    setLoading(true);
    setLoadingAction(`Renaming to ${renameNewName.trim()}...`);
    setRenameModalError(null);

    try {
      const res = await runWithSudoRetry(`Rename '${showRenameModal.name}'`, () => sftpRename(activeConnId, oldPath, newPath));
      if (res === null) return;
      setFiles(prev => prev.map(f => f.remotePath === oldPath ? { ...f, name: renameNewName.trim(), remotePath: newPath } : f));

      // Update openFolderPathsRef if renamed item was an open folder
      const oldNorm = oldPath.replace(/\/+$/, '');
      const newNorm = newPath.replace(/\/+$/, '');
      if (openFolderPathsRef.current.has(oldNorm)) {
        openFolderPathsRef.current.delete(oldNorm);
        openFolderPathsRef.current.add(newNorm);
      }
      for (const p of Array.from(openFolderPathsRef.current)) {
        if (p.startsWith(`${oldNorm}/`)) {
          openFolderPathsRef.current.delete(p);
          openFolderPathsRef.current.add(p.replace(oldNorm, newNorm));
        }
      }

      setShowRenameModal(null);
      await reloadSubtree(parentDir || projectRoot);
    } catch (err: any) {
      setRenameModalError(parsePermissionError(err));
    } finally {
      setLoading(false);
      setLoadingAction(null);
    }
  };

  // ─── Multi-Item & Single Item Delete (Shows Errors Inside Modal) ──
  const openDeleteDialog = (paths: string[]) => {
    if (paths.length === 0) return;
    setShowDeleteModal({ items: paths });
    setDeleteModalError(null);
  };

  const handleConfirmDelete = async () => {
    if (!showDeleteModal || showDeleteModal.items.length === 0) return;
    setLoading(true);
    setLoadingAction(`Deleting ${showDeleteModal.items.length} item(s)...`);
    setDeleteModalError(null);

    try {
      for (const targetPath of showDeleteModal.items) {
        const res = await runWithSudoRetry(`Delete '${targetPath.split('/').pop() || targetPath}'`, () => sftpDelete(activeConnId, targetPath));
        if (res === null) return;
        // Clean up open folders ref
        const delNorm = targetPath.replace(/\/+$/, '');
        openFolderPathsRef.current.delete(delNorm);
        for (const p of Array.from(openFolderPathsRef.current)) {
          if (p.startsWith(`${delNorm}/`)) {
            openFolderPathsRef.current.delete(p);
          }
        }
      }
      // Remove deleted tabs
      const remainingTabs = files.filter(f => !showDeleteModal.items.includes(f.remotePath));
      setFiles(remainingTabs);
      if (showDeleteModal.items.includes(activeFile?.remotePath || '')) {
        setActiveFileId(remainingTabs.length > 0 ? remainingTabs[0].id : '');
      }
      setSelectedTreePaths(new Set());
      setSelectedTreePath('');

      const firstDel = showDeleteModal.items[0];
      const parentDir = firstDel ? (firstDel.substring(0, firstDel.lastIndexOf('/')) || projectRoot) : projectRoot;

      setShowDeleteModal(null);
      await reloadSubtree(parentDir);
      showEditorToast(`Deleted ${showDeleteModal.items.length === 1 ? 'item' : `${showDeleteModal.items.length} items`} successfully`);
    } catch (err: any) {
      setDeleteModalError(parsePermissionError(err));
    } finally {
      setLoading(false);
      setLoadingAction(null);
    }
  };

  // ─── File & Folder Copy / Cut / Paste ─────────────────────────────
  const handleCopyItems = useCallback((paths: string[]) => {
    if (paths.length === 0) return;
    setClipboardItems({ paths, mode: 'copy' });
    setTreeContextMenu(prev => ({ ...prev, visible: false }));
    const name = paths.length === 1 ? paths[0].split('/').pop() : `${paths.length} items`;
    showEditorToast(`Copied ${name} (Ctrl+V to paste)`);
  }, [showEditorToast]);

  const handleCutItems = useCallback((paths: string[]) => {
    if (paths.length === 0) return;
    setClipboardItems({ paths, mode: 'cut' });
    setTreeContextMenu(prev => ({ ...prev, visible: false }));
    const name = paths.length === 1 ? paths[0].split('/').pop() : `${paths.length} items`;
    showEditorToast(`Cut ${name} (Ctrl+V to paste)`);
  }, [showEditorToast]);

  // Generate duplicate naming pattern: 1.txt -> 1 - Copy.txt -> 1 - Copy(2).txt -> 1 - Copy(3).txt
  const generateDuplicateName = (rawOriginalName: string, existingNames: Set<string>): string => {
    // Strip any leading/trailing quotes
    const originalName = rawOriginalName.replace(/^['"]|['"]$/g, '').trim();
    const lastDot = originalName.lastIndexOf('.');
    const base = lastDot > 0 ? originalName.substring(0, lastDot) : originalName;
    const ext = lastDot > 0 ? originalName.substring(lastDot) : '';

    const copyNumRegex = /^(.*) - Copy\((\d+)\)$/;
    const copySingleRegex = /^(.*) - Copy$/;

    let stem = base;
    let nextNum = 1;

    const numMatch = base.match(copyNumRegex);
    if (numMatch) {
      stem = numMatch[1];
      nextNum = parseInt(numMatch[2], 10) + 1;
    } else {
      const singleMatch = base.match(copySingleRegex);
      if (singleMatch) {
        stem = singleMatch[1];
        nextNum = 2;
      }
    }

    while (true) {
      let candidate = '';
      if (nextNum === 1) {
        candidate = `${stem} - Copy${ext}`;
        nextNum = 2;
      } else {
        candidate = `${stem} - Copy(${nextNum})${ext}`;
        nextNum++;
      }

      if (!existingNames.has(candidate)) {
        existingNames.add(candidate);
        return candidate;
      }
    }
  };

  const handlePasteItems = useCallback(async (destFolder: string) => {
    if (!clipboardItems || clipboardItems.paths.length === 0) return;
    const targetDir = destFolder.replace(/\/+$/, '') || '/';
    setLoading(true);
    setLoadingAction(clipboardItems.mode === 'copy' ? 'Copying files...' : 'Moving files...');
    setError(null);

    try {
      // 1. Discover existing files in destination directory (normalized without quotes)
      let existingNames = new Set<string>();
      try {
        const entries = await sftpListDir(activeConnId, targetDir);
        existingNames = new Set(
          entries.map(e => (e.name || '').replace(/^['"]|['"]$/g, '').trim())
        );
      } catch (err) {
        console.warn('Could not list target directory before paste:', err);
      }

      let count = 0;

      for (const rawSrc of clipboardItems.paths) {
        // Strip any quotes that might exist on path or filename
        const src = rawSrc.replace(/'/g, '').replace(/"/g, '').trim();
        const srcFileName = (src.split('/').pop() || src).replace(/^['"]|['"]$/g, '').trim();
        const srcDir = src.substring(0, src.lastIndexOf('/')) || '/';
        const isSameDir = srcDir === targetDir;

        let targetFileName = srcFileName;
        // If copying into the same folder OR if target file already exists, create duplicate name
        if (clipboardItems.mode === 'copy' && (isSameDir || existingNames.has(srcFileName))) {
          targetFileName = generateDuplicateName(srcFileName, existingNames);
        } else {
          existingNames.add(targetFileName);
        }

        // Clean target filename strictly of any quotes
        targetFileName = targetFileName.replace(/^['"]|['"]$/g, '').trim();

        const targetFullPath = `${targetDir}/${targetFileName}`;
        const escapedSrc = src.replace(/'/g, "'\\''");
        const escapedDest = targetFullPath.replace(/'/g, "'\\''");

        if (clipboardItems.mode === 'cut') {
          const moved = await runWithSudoRetry(`Move '${srcFileName}'`, () => sftpRename(activeConnId, src, targetFullPath));
          if (moved === null) return;
        } else {
          let res = await sshExec(activeConnId, `cp -r '${escapedSrc}' '${escapedDest}' 2>&1`);
          if (res.exit_code !== 0) {
            res = await sshExec(activeConnId, `sudo -n cp -r '${escapedSrc}' '${escapedDest}' 2>&1`);
            if (res.exit_code !== 0) {
              throw new Error(res.stderr || res.stdout || `Failed to copy ${srcFileName}`);
            }
          }
        }
        count++;
      }

      if (clipboardItems.mode === 'cut') {
        setClipboardItems(null);
      }

      showEditorToast(
        clipboardItems.mode === 'copy'
          ? `Pasted ${count} item(s) as copy`
          : `Moved ${count} item(s) successfully`
      );

      // If cut/moved, refresh full workspace to update source & destination; if copied, reload destination subtree
      if (clipboardItems.mode === 'cut') {
        await refreshProjectTree(undefined, targetDir);
      } else {
        await reloadSubtree(targetDir);
      }
    } catch (err: any) {
      setError(parsePermissionError(err));
    } finally {
      setLoading(false);
      setLoadingAction(null);
      setTreeContextMenu(prev => ({ ...prev, visible: false }));
    }
  }, [activeConnId, clipboardItems, refreshProjectTree, reloadSubtree, showEditorToast]);

  // ─── Git Operations (Complete VS Code Git Engine) ─────────────────
  const fetchGitData = async () => {
    setGitRunning(true);
    setLoadingAction('Inspecting Git status...');
    try {
      const dir = projectRoot.replace(/'/g, "'\\''");

      // Verify if directory is a git repository
      const checkRepo = await sshExec(activeConnId, `cd '${dir}' && git rev-parse --is-inside-work-tree 2>/dev/null`);
      if (checkRepo.exit_code !== 0 || checkRepo.stdout.trim() !== 'true') {
        setIsGitRepo(false);
        setGitStatusFiles([]);
        setGitLog([]);
        return;
      }
      setIsGitRepo(true);

      // Current branch
      const branchRes = await sshExec(activeConnId, `cd '${dir}' && git rev-parse --abbrev-ref HEAD 2>/dev/null || echo "main"`);
      setCurrentBranch(branchRes.stdout.trim() || 'main');

      // All branches
      const allBranchesRes = await sshExec(activeConnId, `cd '${dir}' && git branch 2>/dev/null`);
      const branches = (allBranchesRes.stdout || '').split('\n')
        .map(b => b.replace('*', '').trim())
        .filter(Boolean);
      setBranchesList(branches.length > 0 ? branches : ['main']);

      // Status parse
      const statusRes = await sshExec(activeConnId, `cd '${dir}' && git status --porcelain 2>/dev/null`);
      const lines = (statusRes.stdout || '').split('\n').filter(Boolean);
      const parsedFiles: GitFileStatus[] = lines.map(line => {
        const x = line.substring(0, 1);
        const y = line.substring(1, 2);
        const path = line.substring(3).trim();
        const staged = x !== ' ' && x !== '?';
        const status = x !== ' ' ? x : y;
        return { path, staged, status };
      });
      setGitStatusFiles(parsedFiles);

      // Log History
      const logRes = await sshExec(activeConnId, `cd '${dir}' && git log -n 12 --pretty=format:"%h - %an, %ar : %s" 2>/dev/null`);
      setGitLog((logRes.stdout || '').split('\n').filter(Boolean));
    } catch (err: any) {
      setError(parsePermissionError(err));
    } finally {
      setGitRunning(false);
      setLoadingAction(null);
    }
  };

  const handleGitInit = async () => {
    setGitRunning(true);
    setLoadingAction('Initializing Git repository...');
    try {
      const dir = projectRoot.replace(/'/g, "'\\''");
      const res = await sshExec(activeConnId, `cd '${dir}' && git init`);
      if (res.exit_code === 0) {
        setIsGitRepo(true);
        await fetchGitData();
        await refreshProjectTree();
      } else {
        setError(res.stderr || res.stdout);
      }
    } catch (err: any) {
      setError(parsePermissionError(err));
    } finally {
      setGitRunning(false);
      setLoadingAction(null);
    }
  };

  const stageGitFile = async (filePath: string) => {
    setGitRunning(true);
    try {
      const dir = projectRoot.replace(/'/g, "'\\''");
      await sshExec(activeConnId, `cd '${dir}' && git add '${filePath.replace(/'/g, "'\\''")}'`);
      await fetchGitData();
    } finally {
      setGitRunning(false);
    }
  };

  const unstageGitFile = async (filePath: string) => {
    setGitRunning(true);
    try {
      const dir = projectRoot.replace(/'/g, "'\\''");
      await sshExec(activeConnId, `cd '${dir}' && git reset HEAD '${filePath.replace(/'/g, "'\\''")}'`);
      await fetchGitData();
    } finally {
      setGitRunning(false);
    }
  };

  const discardGitFile = async (filePath: string) => {
    if (!confirm(`Discard all changes to '${filePath}'?`)) return;
    setGitRunning(true);
    try {
      const dir = projectRoot.replace(/'/g, "'\\''");
      await sshExec(activeConnId, `cd '${dir}' && git checkout -- '${filePath.replace(/'/g, "'\\''")}' 2>/dev/null || git restore '${filePath.replace(/'/g, "'\\''")}'`);
      await fetchGitData();
      await refreshProjectTree();
    } finally {
      setGitRunning(false);
    }
  };

  const stageAllGitFiles = async () => {
    setGitRunning(true);
    try {
      const dir = projectRoot.replace(/'/g, "'\\''");
      await sshExec(activeConnId, `cd '${dir}' && git add -A`);
      await fetchGitData();
    } finally {
      setGitRunning(false);
    }
  };

  const unstageAllGitFiles = async () => {
    setGitRunning(true);
    try {
      const dir = projectRoot.replace(/'/g, "'\\''");
      await sshExec(activeConnId, `cd '${dir}' && git reset`);
      await fetchGitData();
    } finally {
      setGitRunning(false);
    }
  };

  const handleGitCommit = async (andPush = false) => {
    if (!gitCommitMsg.trim()) return;
    setGitRunning(true);
    setLoadingAction(andPush ? 'Committing & pushing...' : 'Committing changes...');
    try {
      const dir = projectRoot.replace(/'/g, "'\\''");
      const msg = gitCommitMsg.replace(/'/g, "'\\''");
      const cmd = andPush
        ? `cd '${dir}' && git commit -m '${msg}' && git push`
        : `cd '${dir}' && git commit -m '${msg}'`;
      const res = await sshExec(activeConnId, cmd);
      if (res.exit_code === 0) {
        setGitCommitMsg('');
        await fetchGitData();
      } else {
        setError(`Git commit notice: ${res.stderr || res.stdout}`);
      }
    } catch (err: any) {
      setError(parsePermissionError(err));
    } finally {
      setGitRunning(false);
      setLoadingAction(null);
    }
  };

  const handleGitPull = async () => {
    setGitRunning(true);
    setLoadingAction('Pulling changes from remote...');
    try {
      const dir = projectRoot.replace(/'/g, "'\\''");
      const res = await sshExec(activeConnId, `cd '${dir}' && git pull`);
      if (res.exit_code === 0) {
        await fetchGitData();
        await refreshProjectTree();
      } else {
        setError(res.stderr || res.stdout);
      }
    } catch (err: any) {
      setError(parsePermissionError(err));
    } finally {
      setGitRunning(false);
      setLoadingAction(null);
    }
  };

  const openGitDiff = async (filePath: string) => {
    setGitRunning(true);
    try {
      const dir = projectRoot.replace(/'/g, "'\\''");
      const res = await sshExec(activeConnId, `cd '${dir}' && git diff '${filePath.replace(/'/g, "'\\''")}'`);
      setGitDiffModal({
        visible: true,
        filePath,
        diff: res.stdout || 'No diff text or file is newly created.'
      });
    } finally {
      setGitRunning(false);
    }
  };

  const switchGitBranch = async (branch: string) => {
    setGitRunning(true);
    setLoadingAction(`Switching branch to '${branch}'...`);
    try {
      const dir = projectRoot.replace(/'/g, "'\\''");
      const res = await sshExec(activeConnId, `cd '${dir}' && git checkout '${branch.replace(/'/g, "'\\''")}'`);
      if (res.exit_code === 0) {
        await fetchGitData();
        await refreshProjectTree();
      } else {
        setError(res.stderr || res.stdout);
      }
    } finally {
      setGitRunning(false);
      setLoadingAction(null);
      setShowBranchMenu(false);
    }
  };

  const createGitBranch = async () => {
    if (!newBranchInput.trim()) return;
    setGitRunning(true);
    setLoadingAction(`Creating branch '${newBranchInput.trim()}'...`);
    try {
      const dir = projectRoot.replace(/'/g, "'\\''");
      const branch = newBranchInput.trim().replace(/'/g, "'\\''");
      const res = await sshExec(activeConnId, `cd '${dir}' && git checkout -b '${branch}'`);
      if (res.exit_code === 0) {
        setNewBranchInput('');
        await fetchGitData();
      } else {
        setError(res.stderr || res.stdout);
      }
    } finally {
      setGitRunning(false);
      setLoadingAction(null);
      setShowBranchMenu(false);
    }
  };

  // ─── Flatten Visible Tree Items for Keyboard Navigation ───────────
  const getVisibleTreeItems = useCallback((items: TreeItem[]): TreeItem[] => {
    const list: TreeItem[] = [];
    const walk = (nodes: TreeItem[]) => {
      for (const node of nodes) {
        list.push(node);
        if (node.isDir && node.isOpen && node.children) {
          walk(node.children);
        }
      }
    };
    walk(items);
    return list;
  }, []);

  const visibleItems = useMemo(() => getVisibleTreeItems(treeItems), [getVisibleTreeItems, treeItems]);
  const visibleItemsRef = useRef(visibleItems);
  visibleItemsRef.current = visibleItems;

  // Tree click with Folder expansion & Multi-select handling
  const handleItemClick = async (item: TreeItem, e: React.MouseEvent) => {
    // Multi-selection handling (Ctrl or Shift key)
    if (e.ctrlKey || e.metaKey) {
      e.stopPropagation();
      setSelectedTreePaths(prev => {
        const next = new Set(prev);
        if (next.has(item.path)) next.delete(item.path);
        else next.add(item.path);
        return next;
      });
      setSelectedTreePath(item.path);
      // "multiple section time do not open files" -> return immediately without opening
      return;
    }

    if (e.shiftKey && selectedTreePath) {
      e.stopPropagation();
      const startIdx = visibleItems.findIndex(it => it.path === selectedTreePath);
      const endIdx = visibleItems.findIndex(it => it.path === item.path);
      if (startIdx !== -1 && endIdx !== -1) {
        const [low, high] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
        const range = visibleItems.slice(low, high + 1).map(it => it.path);
        setSelectedTreePaths(new Set(range));
        setSelectedTreePath(item.path);
        return;
      }
    }

    // Normal Single Click
    setSelectedTreePaths(new Set([item.path]));
    setSelectedTreePath(item.path);

    if (item.isDir) {
      setSelectedFolder(item.path);
      const willBeOpen = !item.isOpen;
      const normPath = item.path.length > 1 ? item.path.replace(/\/+$/, '') : item.path;

      if (willBeOpen) {
        openFolderPathsRef.current.add(normPath);
        openFolderPathsRef.current.add(item.path);
      } else {
        openFolderPathsRef.current.delete(normPath);
        openFolderPathsRef.current.delete(item.path);
        for (const p of Array.from(openFolderPathsRef.current)) {
          if (p.startsWith(`${normPath}/`) || p.startsWith(`${item.path}/`)) {
            openFolderPathsRef.current.delete(p);
          }
        }
      }

      setTreeItems(prev => {
        const updateChildren = (list: TreeItem[]): TreeItem[] => {
          return list.map(node => {
            if (node.path === item.path) {
              return { ...node, isOpen: willBeOpen };
            }
            if (node.children) {
              return { ...node, children: updateChildren(node.children) };
            }
            return node;
          });
        };
        const updated = updateChildren(prev);
        treeItemsRef.current = updated;
        return updated;
      });

      if (willBeOpen && (!item.children || item.children.length === 0)) {
        item.loading = true;
        setLoadingAction(`Opening folder ${item.name}...`);
        const children = await loadDirectory(item.path);
        setTreeItems(prev => {
          const updateChildren = (list: TreeItem[]): TreeItem[] => {
            return list.map(node => {
              if (node.path === item.path) {
                return { ...node, children, isOpen: true, loading: false };
              }
              if (node.children) {
                return { ...node, children: updateChildren(node.children) };
              }
              return node;
            });
          };
          const updated = updateChildren(prev);
          treeItemsRef.current = updated;
          return updated;
        });
        setLoadingAction(null);
      }
    } else {
      const parentDir = item.path.substring(0, item.path.lastIndexOf('/'));
      setSelectedFolder(parentDir || projectRoot);
      openPathInEditor(item.path);
    }
    // Maintain keyboard focus on tree container for instant shortcuts
    treeContainerRef.current?.focus();
  };

  // Tree Keyboard Navigation: Arrow Up, Arrow Down, Enter, Delete, Ctrl+C (Copy), Ctrl+X (Cut), Ctrl+V (Paste)
  const handleTreeKeyDown = (e: React.KeyboardEvent) => {
    if (visibleItems.length === 0) return;
    const isCtrlOrCmd = e.ctrlKey || e.metaKey;
    const currentIndex = visibleItems.findIndex(it => it.path === selectedTreePath);

    // Ctrl + C: Copy selected file(s)
    if (isCtrlOrCmd && !e.shiftKey && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      const paths = selectedTreePaths.size > 0 ? Array.from(selectedTreePaths) : selectedTreePath ? [selectedTreePath] : [];
      if (paths.length > 0) {
        handleCopyItems(paths);
      }
      return;
    }

    // Ctrl + X: Cut selected file(s)
    if (isCtrlOrCmd && !e.shiftKey && e.key.toLowerCase() === 'x') {
      e.preventDefault();
      const paths = selectedTreePaths.size > 0 ? Array.from(selectedTreePaths) : selectedTreePath ? [selectedTreePath] : [];
      if (paths.length > 0) {
        handleCutItems(paths);
      }
      return;
    }

    // Ctrl + V: Paste file(s)
    if (isCtrlOrCmd && !e.shiftKey && e.key.toLowerCase() === 'v') {
      e.preventDefault();
      let targetDir = selectedFolder || projectRoot;
      if (selectedTreePath) {
        const item = visibleItems.find(it => it.path === selectedTreePath);
        if (item) {
          targetDir = item.isDir ? item.path : item.path.substring(0, item.path.lastIndexOf('/')) || targetDir;
        }
      }
      handlePasteItems(targetDir);
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const nextIdx = currentIndex < visibleItems.length - 1 ? currentIndex + 1 : 0;
      const nextItem = visibleItems[nextIdx];
      setSelectedTreePath(nextItem.path);
      setSelectedTreePaths(new Set([nextItem.path]));
      setTimeout(() => {
        try {
          const el = treeContainerRef.current?.querySelector(`[data-tree-path="${CSS.escape(nextItem.path)}"]`);
          el?.scrollIntoView({ block: 'nearest' });
        } catch {}
      }, 10);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prevIdx = currentIndex > 0 ? currentIndex - 1 : visibleItems.length - 1;
      const prevItem = visibleItems[prevIdx];
      setSelectedTreePath(prevItem.path);
      setSelectedTreePaths(new Set([prevItem.path]));
      setTimeout(() => {
        try {
          const el = treeContainerRef.current?.querySelector(`[data-tree-path="${CSS.escape(prevItem.path)}"]`);
          el?.scrollIntoView({ block: 'nearest' });
        } catch {}
      }, 10);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const current = visibleItems[currentIndex];
      if (current) {
        if (current.isDir) {
          handleItemClick(current, e as any);
        } else {
          openPathInEditor(current.path);
        }
      }
    } else if (e.key === 'Delete') {
      e.preventDefault();
      const pathsToDelete = selectedTreePaths.size > 0 ? Array.from(selectedTreePaths) : selectedTreePath ? [selectedTreePath] : [];
      if (pathsToDelete.length > 0) {
        openDeleteDialog(pathsToDelete);
      }
    }
  };

  // Right-click context menu on tree item
  const handleTreeContextMenu = (e: React.MouseEvent, item: TreeItem) => {
    e.preventDefault();
    e.stopPropagation();
    if (!selectedTreePaths.has(item.path)) {
      setSelectedTreePaths(new Set([item.path]));
      setSelectedTreePath(item.path);
    }
    setSelectedFolder(item.isDir ? item.path : item.path.substring(0, item.path.lastIndexOf('/')));
    setTreeContextMenu({
      visible: true,
      x: Math.min(e.clientX, window.innerWidth - 220),
      y: Math.min(e.clientY, window.innerHeight - 300),
      item
    });
  };

  // Right-click context menu on file tab
  const handleTabContextMenu = (e: React.MouseEvent, tabId: string) => {
    e.preventDefault();
    e.stopPropagation();
    setTabContextMenu({
      visible: true,
      x: Math.min(e.clientX, window.innerWidth - 200),
      y: Math.min(e.clientY, window.innerHeight - 200),
      tabId
    });
  };

  useEffect(() => {
    const closeMenus = () => {
      setTreeContextMenu(prev => ({ ...prev, visible: false }));
      setTabContextMenu(prev => ({ ...prev, visible: false }));
      setTermContextMenu(null);
    };
    window.addEventListener('click', closeMenus);
    return () => window.removeEventListener('click', closeMenus);
  }, []);

  // Recursive Tree Component
  const renderTree = (items: TreeItem[], depth = 0) => {
    return items.map(item => {
      const isSelected = selectedTreePaths.has(item.path) || selectedTreePath === item.path || activeFile?.remotePath === item.path;
      return (
        <div key={item.path}>
          <div
            data-tree-path={item.path}
            onClick={(e) => handleItemClick(item, e)}
            onContextMenu={(e) => handleTreeContextMenu(e, item)}
            style={{ paddingLeft: `${depth * 14 + 10}px` }}
            className={`py-1 pr-2 flex items-center justify-between text-xs cursor-pointer transition-colors group select-none ${
              item.loading ? 'cursor-mac-wait opacity-75' : ''
            } ${
              clipboardItems?.mode === 'cut' && clipboardItems.paths.includes(item.path)
                ? 'opacity-40 italic'
                : ''
            } ${
              isSelected
                ? 'bg-blue-600/30 text-blue-200 font-medium border-l-2 border-blue-500'
                : 'text-gray-300 hover:bg-white/5'
            }`}
          >
            <div className="flex items-center space-x-1.5 truncate">
              {item.isDir ? (
                <>
                  {item.loading ? (
                    <RefreshCw className="w-3.5 h-3.5 text-blue-400 animate-spin shrink-0" />
                  ) : item.isOpen ? (
                    <ChevronDown className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                  )}
                  <Folder className={`w-3.5 h-3.5 shrink-0 ${item.isOpen ? 'text-blue-400' : 'text-amber-400'}`} />
                </>
              ) : (
                <>
                  <span className="w-3.5 shrink-0" />
                  {isMediaFile(item.name) ? (
                    <Eye className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  ) : (
                    <File className="w-3.5 h-3.5 text-gray-400 group-hover:text-blue-400 shrink-0" />
                  )}
                </>
              )}
              <span className="truncate">{item.name}</span>
            </div>
          </div>
          {item.isDir && item.isOpen && item.children && (
            <div>{renderTree(item.children, depth + 1)}</div>
          )}
        </div>
      );
    });
  };

  const breadcrumbs = activeFile?.remotePath ? activeFile.remotePath.split('/').filter(Boolean) : [];

  // Command Palette Items
  const commandsList = useMemo(() => [
    { title: 'File: Save Active File', shortcut: '⌘S / Ctrl+S', action: () => handleSave() },
    { title: 'File: Save All Modified Files', shortcut: 'Ctrl+Shift+S', action: () => handleSaveAll() },
    {
      title: 'File: Toggle Auto-Save',
      shortcut: '',
      action: () => {
        setAutoSaveEnabled(prev => {
          const next = !prev;
          localStorage.setItem('sshdesktop_editor_autosave', String(next));
          showEditorToast(`Auto-Save ${next ? 'Enabled' : 'Disabled'}`);
          return next;
        });
      }
    },
    {
      title: 'File: Re-check Write Permissions for Active File',
      shortcut: '',
      action: () => activeFile?.id && handleRecheckPermissions(activeFile.id)
    },
    { title: 'File: New Untitled Document', shortcut: 'Ctrl+N', action: () => newUntitledFile() },
    { title: 'File: Close Active Editor', shortcut: 'Ctrl+W', action: () => activeFile?.id && requestCloseTab(activeFile.id) },
    { title: 'Edit: Find in Document', shortcut: '⌘F / Ctrl+F', action: () => editorRef.current?.trigger('keyboard', 'actions.find', null) },
    { title: 'Edit: Replace in Document', shortcut: '⌘H / Ctrl+H', action: () => editorRef.current?.trigger('keyboard', 'editor.action.startFindReplaceAction', null) },
    { title: 'Edit: Go to Line...', shortcut: 'Ctrl+G', action: () => editorRef.current?.trigger('keyboard', 'editor.action.gotoLine', null) },
    { title: 'View: Toggle Word Wrap', shortcut: 'Alt+Z', action: () => setWordWrap(w => w === 'on' ? 'off' : 'on') },
    { title: 'View: Zoom In Font Size', shortcut: 'Ctrl++', action: () => setFontSize(s => Math.min(32, s + 1)) },
    { title: 'View: Zoom Out Font Size', shortcut: 'Ctrl+-', action: () => setFontSize(s => Math.max(9, s - 1)) },
    { title: 'View: Toggle Integrated Terminal', shortcut: 'Ctrl+`', action: () => setShowTerminal(p => !p) },
    { title: 'View: Toggle Split Editor', shortcut: '', action: () => setIsSplitEditor(p => !p) },
    { title: 'View: Toggle Primary Sidebar', shortcut: 'Ctrl+B', action: () => setSidebarOpen(p => !p) },
    { title: 'View: Switch to Explorer', shortcut: 'Ctrl+Shift+E', action: () => { setActiveSidebarTab('explorer'); setSidebarOpen(true); } },
    { title: 'View: Switch to Source Control (Git)', shortcut: 'Ctrl+Shift+G', action: () => { setActiveSidebarTab('git'); setSidebarOpen(true); fetchGitData(); } },
    { title: 'Preferences: Monokai Theme', shortcut: '', action: () => setEditorTheme('monokai') },
    { title: 'Preferences: Dracula Theme', shortcut: '', action: () => setEditorTheme('dracula') },
    { title: 'Preferences: One Dark Pro Theme', shortcut: '', action: () => setEditorTheme('one-dark-pro') },
    { title: 'Preferences: GitHub Dark Theme', shortcut: '', action: () => setEditorTheme('github-dark') },
    { title: 'Preferences: Catppuccin Mocha Theme', shortcut: '', action: () => setEditorTheme('catppuccin-mocha') },
    { title: 'Change Language Mode (Syntax Highlighting)', shortcut: 'Ctrl+K M', action: () => setIsLanguagePickerOpen(true) },
    { title: 'Terminal: Add New Bash Terminal in Current Folder', shortcut: '', action: () => addNewTerminal() },
  ], [handleSave, handleSaveAll, handleRecheckPermissions, showEditorToast, activeFile, addNewTerminal]);

  return (
    <div className={`flex h-full bg-[#1e1e2e] text-[#cdd6f4] font-sans antialiased overflow-hidden select-none relative ${loading || loadingTree || loadingAction ? 'cursor-mac-wait' : ''}`}>
      {/* Top Animated Loading Bar */}
      {(loading || loadingTree || loadingAction) && (
        <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-blue-500 via-indigo-400 to-blue-500 animate-top-progress z-50 pointer-events-none" />
      )}

      {/* ─── 1. VS Code Left Activity Bar ─────────────────────────────── */}
      <div className="w-12 bg-[#14141e] border-r border-white/[0.08] flex flex-col items-center py-2 shrink-0 select-none z-20">
        <div className="flex flex-col items-center space-y-1 w-full">
          {/* Explorer */}
          <button
            onClick={() => {
              if (activeSidebarTab === 'explorer' && sidebarOpen) {
                setSidebarOpen(false);
              } else {
                setActiveSidebarTab('explorer');
                setSidebarOpen(true);
              }
            }}
            title="Explorer (Ctrl+Shift+E)"
            className={`w-10 h-10 rounded-lg flex items-center justify-center transition-all ${
              sidebarOpen && activeSidebarTab === 'explorer'
                ? 'text-white border-l-2 border-blue-500 bg-white/10'
                : 'text-gray-400 hover:text-white hover:bg-white/5'
            }`}
          >
            <Folder className="w-5 h-5" />
          </button>

          {/* Source Control (Git) */}
          <button
            onClick={() => {
              if (activeSidebarTab === 'git' && sidebarOpen) {
                setSidebarOpen(false);
              } else {
                setActiveSidebarTab('git');
                setSidebarOpen(true);
                fetchGitData();
              }
            }}
            title="Source Control (Ctrl+Shift+G)"
            className={`w-10 h-10 rounded-lg flex items-center justify-center transition-all relative ${
              sidebarOpen && activeSidebarTab === 'git'
                ? 'text-white border-l-2 border-blue-500 bg-white/10'
                : 'text-gray-400 hover:text-white hover:bg-white/5'
            }`}
          >
            <GitBranch className="w-5 h-5" />
            {gitStatusFiles.length > 0 && (
              <span className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-blue-600 text-[10px] font-bold text-white flex items-center justify-center">
                {gitStatusFiles.length}
              </span>
            )}
          </button>

          {/* Integrated Bash Terminal Drawer Toggle */}
          <button
            onClick={() => setShowTerminal(prev => !prev)}
            title="Integrated Terminal (Ctrl+`)"
            className={`w-10 h-10 rounded-lg flex items-center justify-center transition-all ${
              showTerminal
                ? 'text-emerald-400 bg-emerald-500/20'
                : 'text-gray-400 hover:text-white hover:bg-white/5'
            }`}
          >
            <TerminalSquare className="w-5 h-5" />
          </button>
        </div>

        {/* Bottom Activity Icons */}
        <div className="mt-auto flex flex-col items-center space-y-1 w-full">
          {/* Command Palette Trigger */}
          <button
            onClick={() => setShowCommandPalette(true)}
            title="Command Palette (F1 / Ctrl+Shift+P)"
            className="w-10 h-10 rounded-lg flex items-center justify-center text-gray-400 hover:text-white hover:bg-white/5 transition-all"
          >
            <Command className="w-4 h-4" />
          </button>

          {/* Settings */}
          <button
            onClick={() => {
              if (activeSidebarTab === 'settings' && sidebarOpen) {
                setSidebarOpen(false);
              } else {
                setActiveSidebarTab('settings');
                setSidebarOpen(true);
              }
            }}
            title="Editor Preferences & Themes"
            className={`w-10 h-10 rounded-lg flex items-center justify-center transition-all ${
              sidebarOpen && activeSidebarTab === 'settings'
                ? 'text-white bg-white/10'
                : 'text-gray-400 hover:text-white hover:bg-white/5'
            }`}
          >
            <Settings className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* ─── 2. VS Code Primary Sidebar (Resizable Width) ─────────────── */}
      {sidebarOpen && (
        <div
          style={{ width: `${sidebarWidth}px` }}
          className="bg-[#181825] border-r border-white/[0.08] flex flex-col shrink-0 select-none z-10 relative"
        >
          {/* Sidebar: Explorer */}
          {activeSidebarTab === 'explorer' && (
            <>
              {/* Explorer Header */}
              <div className="p-3 border-b border-white/[0.08] flex items-center justify-between">
                <span className="font-bold text-xs uppercase tracking-wider text-gray-300">Explorer</span>
                <div className="flex items-center space-x-1">
                  <button
                    onClick={() => openCreateDialog('file')}
                    title={`New File in '${selectedFolder}'`}
                    className="p-1 rounded text-gray-400 hover:text-white hover:bg-white/10"
                  >
                    <FilePlus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => openCreateDialog('folder')}
                    title={`New Folder in '${selectedFolder}'`}
                    className="p-1 rounded text-gray-400 hover:text-white hover:bg-white/10"
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => {
                      const toDel = selectedTreePaths.size > 0 ? Array.from(selectedTreePaths) : selectedTreePath ? [selectedTreePath] : [];
                      if (toDel.length > 0) openDeleteDialog(toDel);
                    }}
                    disabled={selectedTreePaths.size === 0 && !selectedTreePath}
                    title="Delete Selected Item(s)"
                    className="p-1 rounded text-gray-400 hover:text-rose-400 hover:bg-rose-500/10 disabled:opacity-30"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => refreshProjectTree()}
                    disabled={loadingTree}
                    title="Refresh Project Tree"
                    className="p-1 rounded text-gray-400 hover:text-white hover:bg-white/10"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingTree ? 'animate-spin text-blue-400' : ''}`} />
                  </button>
                </div>
              </div>

              {/* Workspace Root Directory Input */}
              <div className="p-2 border-b border-white/[0.08] bg-[#11111b]/40">
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider">
                    Workspace Root
                  </label>
                  <button
                    onClick={() => refreshProjectTree(workspaceInput)}
                    className="text-[10px] text-blue-400 hover:underline"
                  >
                    Open
                  </button>
                </div>
                <input
                  type="text"
                  value={workspaceInput}
                  onChange={e => setWorkspaceInput(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && refreshProjectTree(workspaceInput)}
                  placeholder="e.g. /home/username or /var/www"
                  className="w-full bg-[#11111b] border border-white/10 rounded px-2 py-1 text-xs text-white font-mono focus:outline-none focus:border-blue-500"
                />
                <div className="mt-1 text-[10px] text-gray-500 truncate">
                  Active folder: <strong className="text-gray-300">{selectedFolder.split('/').pop() || '/'}</strong>
                </div>
              </div>

              {/* Directory Tree with Arrow Keys Navigation */}
              <div
                ref={treeContainerRef}
                tabIndex={0}
                onKeyDown={handleTreeKeyDown}
                className="flex-1 overflow-y-auto py-1 font-mono text-xs focus:outline-none focus:ring-1 focus:ring-blue-500/30"
              >
                {treeItems.length === 0 ? (
                  <div className="p-4 text-center text-gray-500 text-xs">
                    {loadingTree ? 'Scanning workspace via SFTP...' : 'Folder empty or unreadable'}
                  </div>
                ) : (
                  renderTree(treeItems)
                )}
              </div>
            </>
          )}

          {/* Sidebar: Source Control (Git) */}
          {activeSidebarTab === 'git' && (
            <div className="flex-1 flex flex-col p-3 overflow-hidden text-xs">
              {/* Git Header */}
              <div className="flex items-center justify-between mb-3">
                <span className="font-bold text-xs uppercase tracking-wider text-gray-300">Source Control</span>
                {isGitRepo && (
                  <div className="flex items-center space-x-1">
                    <button onClick={fetchGitData} disabled={gitRunning} title="Refresh Git Status" className="p-1 rounded text-gray-400 hover:text-white">
                      <RefreshCw className={`w-3.5 h-3.5 ${gitRunning ? 'animate-spin text-blue-400' : ''}`} />
                    </button>
                    <button onClick={handleGitPull} disabled={gitRunning} title="Pull Changes (git pull)" className="p-1 rounded text-gray-400 hover:text-white">
                      <Download className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={stageAllGitFiles} disabled={gitRunning} title="Stage All Changes" className="p-1 rounded text-gray-400 hover:text-white">
                      <CheckSquare className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={unstageAllGitFiles} disabled={gitRunning} title="Unstage All Changes" className="p-1 rounded text-gray-400 hover:text-white">
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {!isGitRepo ? (
                /* Not a Git Repository: Show Initialize Repo Button */
                <div className="flex-1 flex flex-col items-center justify-center p-4 text-center">
                  <div className="w-12 h-12 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400 flex items-center justify-center mb-3">
                    <GitBranch className="w-6 h-6" />
                  </div>
                  <h4 className="text-xs font-bold text-white mb-1">No Git Repository</h4>
                  <p className="text-[11px] text-gray-400 mb-4 max-w-xs leading-relaxed">
                    The folder <strong className="text-gray-300 font-mono">{projectRoot}</strong> is not currently a Git repository.
                  </p>
                  <button
                    onClick={handleGitInit}
                    disabled={gitRunning}
                    className="w-full py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-semibold shadow-md flex items-center justify-center gap-1.5 transition-all"
                  >
                    {gitRunning ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                    <span>Initialize Repository (git init)</span>
                  </button>
                </div>
              ) : (
                <>
                  {/* Branch Selector Dropdown */}
                  <div className="relative mb-3">
                    <button
                      onClick={() => setShowBranchMenu(prev => !prev)}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[#11111b] border border-white/10 flex items-center justify-between text-xs font-mono text-blue-400"
                    >
                      <div className="flex items-center space-x-1.5 truncate">
                        <GitBranch className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{currentBranch}</span>
                      </div>
                      <ChevronDown className="w-3.5 h-3.5 text-gray-500 shrink-0" />
                    </button>

                    {showBranchMenu && (
                      <div className="absolute top-full left-0 right-0 mt-1 z-30 bg-[#14141e] border border-white/15 rounded-xl shadow-2xl p-2 font-mono">
                        <div className="text-[10px] uppercase font-bold text-gray-400 px-1 mb-1">Switch Branch</div>
                        <div className="max-h-32 overflow-y-auto space-y-1 mb-2">
                          {branchesList.map(b => (
                            <div
                              key={b}
                              onClick={() => switchGitBranch(b)}
                              className={`px-2 py-1 rounded text-xs cursor-pointer flex items-center justify-between ${b === currentBranch ? 'bg-blue-600/30 text-blue-400 font-bold' : 'hover:bg-white/5 text-gray-300'}`}
                            >
                              <span className="truncate">{b}</span>
                              {b === currentBranch && <Check className="w-3 h-3 text-blue-400" />}
                            </div>
                          ))}
                        </div>
                        <div className="pt-2 border-t border-white/10 flex gap-1">
                          <input
                            type="text"
                            placeholder="New branch..."
                            value={newBranchInput}
                            onChange={e => setNewBranchInput(e.target.value)}
                            onKeyDown={e => e.key === 'Enter' && createGitBranch()}
                            className="flex-1 bg-[#11111b] border border-white/10 rounded px-1.5 py-0.5 text-xs text-white"
                          />
                          <button onClick={createGitBranch} className="px-2 py-0.5 bg-blue-600 rounded text-xs text-white">Create</button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Commit Input Area */}
                  <div className="mb-3 space-y-1.5">
                    <textarea
                      rows={2}
                      value={gitCommitMsg}
                      onChange={e => setGitCommitMsg(e.target.value)}
                      placeholder="Commit message (Enter to commit)..."
                      className="w-full bg-[#11111b] border border-white/10 rounded-lg p-2 text-xs text-white focus:outline-none focus:border-blue-500 resize-none font-mono"
                    />
                    <div className="flex gap-1.5">
                      <button
                        onClick={() => handleGitCommit(false)}
                        disabled={gitRunning || !gitCommitMsg.trim()}
                        className="flex-1 py-1.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-1"
                      >
                        <GitCommit className="w-3.5 h-3.5" />
                        <span>Commit</span>
                      </button>
                      <button
                        onClick={() => handleGitCommit(true)}
                        disabled={gitRunning || !gitCommitMsg.trim()}
                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-lg text-xs font-semibold flex items-center gap-1"
                        title="Commit & Push to Remote"
                      >
                        <GitPullRequest className="w-3.5 h-3.5" />
                        <span>Push</span>
                      </button>
                    </div>
                  </div>

                  {/* Toggle Git Section: Changes vs History */}
                  <div className="flex border-b border-white/10 mb-2">
                    <button
                      onClick={() => setGitSection('status')}
                      className={`flex-1 py-1 text-center font-bold text-[11px] uppercase tracking-wider ${gitSection === 'status' ? 'text-blue-400 border-b-2 border-blue-500' : 'text-gray-400 hover:text-white'}`}
                    >
                      Changes ({gitStatusFiles.length})
                    </button>
                    <button
                      onClick={() => setGitSection('history')}
                      className={`flex-1 py-1 text-center font-bold text-[11px] uppercase tracking-wider ${gitSection === 'history' ? 'text-blue-400 border-b-2 border-blue-500' : 'text-gray-400 hover:text-white'}`}
                    >
                      History
                    </button>
                  </div>

                  {/* Changes List */}
                  {gitSection === 'status' && (
                    <div className="flex-1 overflow-y-auto space-y-1 font-mono text-xs">
                      {gitStatusFiles.length === 0 ? (
                        <div className="text-gray-500 text-center py-6 text-xs">
                          Working tree is clean. No changed files.
                        </div>
                      ) : (
                        gitStatusFiles.map(gf => (
                          <div
                            key={gf.path}
                            className="p-1.5 rounded bg-white/[0.03] hover:bg-white/[0.08] flex items-center justify-between group"
                          >
                            <div
                              onClick={() => openGitDiff(gf.path)}
                              title="Click to view diff"
                              className="flex items-center space-x-1.5 truncate cursor-pointer flex-1"
                            >
                              <span className={`font-bold px-1 rounded text-[10px] ${
                                gf.status === 'M' ? 'bg-amber-500/20 text-amber-400' :
                                gf.status === 'A' || gf.status === '?' ? 'bg-emerald-500/20 text-emerald-400' :
                                'bg-rose-500/20 text-rose-400'
                              }`}>
                                {gf.status}
                              </span>
                              <span className="truncate text-gray-300">{gf.path}</span>
                            </div>
                            <div className="flex items-center space-x-1 opacity-0 group-hover:opacity-100 transition-opacity">
                              <button
                                onClick={() => openPathInEditor(`${projectRoot}/${gf.path}`)}
                                title="Open file in editor"
                                className="p-0.5 rounded text-gray-400 hover:text-white"
                              >
                                <FileCode className="w-3 h-3" />
                              </button>
                              <button
                                onClick={() => discardGitFile(gf.path)}
                                title="Discard changes"
                                className="p-0.5 rounded text-gray-400 hover:text-rose-400"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                              {gf.staged ? (
                                <button
                                  onClick={() => unstageGitFile(gf.path)}
                                  title="Unstage change"
                                  className="p-0.5 rounded text-gray-400 hover:text-white"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                </button>
                              ) : (
                                <button
                                  onClick={() => stageGitFile(gf.path)}
                                  title="Stage change"
                                  className="p-0.5 rounded text-gray-400 hover:text-white"
                                >
                                  <Plus className="w-3 h-3 text-emerald-400" />
                                </button>
                              )}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {/* History View */}
                  {gitSection === 'history' && (
                    <div className="flex-1 overflow-y-auto space-y-2 font-mono text-xs">
                      {gitLog.length === 0 ? (
                        <div className="text-gray-500 text-center py-6">No commit history found</div>
                      ) : (
                        gitLog.map((logLine, idx) => (
                          <div key={idx} className="p-2 rounded bg-white/[0.03] text-[11px] text-gray-300 leading-relaxed border border-white/5">
                            {logLine}
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Sidebar: Preferences & Themes */}
          {activeSidebarTab === 'settings' && (
            <div className="flex-1 p-3 overflow-y-auto space-y-4 text-xs">
              <span className="font-bold text-xs uppercase tracking-wider text-gray-300 block mb-2">Editor Preferences</span>

              <div>
                <label className="text-gray-400 block mb-1">Color Theme</label>
                <select
                  value={editorTheme}
                  onChange={e => setEditorTheme(e.target.value)}
                  className="w-full bg-[#11111b] border border-white/10 rounded px-2 py-1.5 text-xs text-white focus:outline-none focus:border-blue-500"
                >
                  <option value="monokai">Monokai (Classic)</option>
                  <option value="dracula">Dracula</option>
                  <option value="one-dark-pro">One Dark Pro</option>
                  <option value="github-dark">GitHub Dark</option>
                  <option value="catppuccin-mocha">Catppuccin Mocha</option>
                  <option value="vs-dark">Visual Studio Dark</option>
                  <option value="vs">Visual Studio Light</option>
                </select>
              </div>

              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="text-gray-400">Font Size ({fontSize}px)</label>
                  <span className="text-[10px] text-gray-500">Ctrl + / Ctrl -</span>
                </div>
                <input
                  type="range"
                  min="9"
                  max="32"
                  value={fontSize}
                  onChange={e => {
                    const next = parseInt(e.target.value, 10);
                    setFontSize(next);
                    localStorage.setItem('sshdesktop_editor_fontsize', String(next));
                  }}
                  className="w-full"
                />
              </div>

              <div>
                <label className="text-gray-400 block mb-1">Tab Size</label>
                <div className="flex gap-2">
                  {[2, 4, 8].map(sz => (
                    <button
                      key={sz}
                      onClick={() => setTabSize(sz)}
                      className={`px-3 py-1 rounded text-xs font-mono ${tabSize === sz ? 'bg-blue-600 text-white' : 'bg-white/5 text-gray-400'}`}
                    >
                      {sz} spaces
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-white/10">
                <div>
                  <span className="text-gray-300 block">Word Wrap</span>
                  <span className="text-[10px] text-gray-500 font-mono">Alt + Z</span>
                </div>
                <button
                  onClick={() => setWordWrap(wordWrap === 'on' ? 'off' : 'on')}
                  className={`px-2 py-0.5 rounded text-xs font-mono ${wordWrap === 'on' ? 'bg-blue-600 text-white' : 'bg-white/5 text-gray-400'}`}
                >
                  {wordWrap.toUpperCase()}
                </button>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-gray-300">Minimap</span>
                <button
                  onClick={() => setMinimapEnabled(!minimapEnabled)}
                  className={`px-2 py-0.5 rounded text-xs font-mono ${minimapEnabled ? 'bg-blue-600 text-white' : 'bg-white/5 text-gray-400'}`}
                >
                  {minimapEnabled ? 'ENABLED' : 'DISABLED'}
                </button>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-gray-300">Line Numbers</span>
                <button
                  onClick={() => setLineNumbers(lineNumbers === 'on' ? 'off' : 'on')}
                  className={`px-2 py-0.5 rounded text-xs font-mono ${lineNumbers === 'on' ? 'bg-blue-600 text-white' : 'bg-white/5 text-gray-400'}`}
                >
                  {lineNumbers.toUpperCase()}
                </button>
              </div>
            </div>
          )}

          {/* Draggable Divider Handle between Sidebar and Editor */}
          <div
            onMouseDown={startSidebarResize}
            className="absolute top-0 right-0 w-1.5 h-full cursor-col-resize hover:bg-blue-500/50 transition-colors z-30"
            title="Drag to resize sidebar width"
          />
        </div>
      )}

      {/* ─── 3. Main Editor Area & Split Canvas ───────────────────────── */}
      <div className="flex-1 flex flex-col overflow-hidden bg-[#1e1e2e]">
        {/* Tab Bar (Cleaned up VS Code style without save/lang dropdown/terminal buttons) */}
        <div className="h-9 bg-[#181825] border-b border-white/[0.08] px-2 flex items-center justify-between shrink-0 select-none overflow-x-auto no-scrollbar gap-2">
          {/* File Tabs */}
          <div className="flex items-center space-x-1 overflow-x-auto scrollbar-none flex-1">
            {files.map(file => (
              <div
                key={file.id}
                onClick={() => {
                  if (autoSaveEnabled && activeFile && activeFile.isModified && !activeFile.isReadOnly && !activeFile.isMedia) {
                    triggerAutoSaveAll();
                  }
                  setActiveFileId(file.id);
                }}
                onContextMenu={(e) => handleTabContextMenu(e, file.id)}
                className={`flex items-center space-x-2 px-3 py-1 rounded-t-md text-xs font-mono transition-colors cursor-pointer group shrink-0 ${
                  activeFile?.id === file.id
                    ? 'bg-[#1e1e2e] text-blue-400 font-medium border-t-2 border-blue-500'
                    : 'text-gray-400 hover:bg-white/5 hover:text-gray-200'
                }`}
              >
                {file.isReadOnly ? (
                  <span title="Read-Only: No write permission" className="flex items-center shrink-0">
                    <Lock className="w-3.5 h-3.5 text-amber-400" />
                  </span>
                ) : file.requiresSudo ? (
                  <span title="System File: Editable via Sudo Privileges" className="flex items-center shrink-0">
                    <ShieldCheck className="w-3.5 h-3.5 text-indigo-400" />
                  </span>
                ) : file.isMedia ? (
                  <Eye className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                ) : (
                  <FileCode className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                )}
                <span className="truncate max-w-[130px]">{file.name}</span>
                {file.isReadOnly ? (
                  <span className="text-[9px] px-1 py-0.5 rounded bg-amber-500/15 text-amber-300 font-sans font-medium shrink-0 border border-amber-500/25">
                    RO
                  </span>
                ) : file.isModified ? (
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                ) : null}
                
                {/* Close Tab Button */}
                <button
                  onClick={(e) => requestCloseTab(file.id, e)}
                  title="Close tab (Ctrl+W)"
                  className="p-0.5 rounded hover:bg-white/20 text-gray-400 hover:text-white transition-opacity"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}

            <button
              onClick={newUntitledFile}
              className="p-1 hover:bg-white/10 rounded text-gray-400 hover:text-white shrink-0 ml-1"
              title="New Tab (Ctrl+N)"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Top Right Tools: Auto-Save, Save All, Save & Split Editor */}
          <div className="flex items-center space-x-1.5 shrink-0 ml-2">
            {/* Auto Save Toggle */}
            <button
              onClick={() => setAutoSaveEnabled(prev => {
                const next = !prev;
                localStorage.setItem('sshdesktop_editor_autosave', String(next));
                showEditorToast(`Auto-Save ${next ? 'Enabled' : 'Disabled'}`);
                return next;
              })}
              className={`px-2 py-1 rounded-md text-xs font-mono flex items-center space-x-1.5 transition-all shadow-sm ${
                autoSaveEnabled
                  ? 'bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 hover:bg-cyan-500/25'
                  : 'bg-white/5 border border-white/5 text-gray-400 hover:text-gray-200 hover:bg-white/10'
              }`}
              title={`Auto-Save: ${autoSaveEnabled ? 'Enabled (automatic save after edits)' : 'Disabled (click to enable)'}`}
            >
              <Zap className={`w-3.5 h-3.5 ${autoSaveEnabled ? 'text-cyan-400 fill-cyan-400/20' : 'text-gray-500'}`} />
              <span className="hidden md:inline">Auto Save</span>
              <span className={`text-[10px] px-1 py-0.5 rounded font-semibold ${autoSaveEnabled ? 'bg-cyan-400/20 text-cyan-200' : 'text-gray-500'}`}>
                {autoSaveEnabled ? 'ON' : 'OFF'}
              </span>
            </button>

            {/* Save All Button (when modified files exist) */}
            {files.some(f => f.isModified && !f.isMedia && !f.isReadOnly) && (
              <button
                onClick={() => handleSaveAll()}
                disabled={loading}
                className="px-2.5 py-1 rounded-md text-xs font-mono flex items-center space-x-1.5 transition-all bg-indigo-600/80 hover:bg-indigo-600 text-white font-medium shadow-sm shadow-indigo-600/20 cursor-pointer"
                title="Save All Modified Files (Ctrl+Shift+S)"
              >
                <Save className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Save All</span>
                <span className="bg-white/20 text-[10px] px-1.5 py-0.5 rounded-full font-bold">
                  {files.filter(f => f.isModified && !f.isMedia && !f.isReadOnly).length}
                </span>
              </button>
            )}

            {activeFile && !activeFile.isMedia && (
              activeFile.isReadOnly ? (
                <button
                  disabled
                  className="px-2.5 py-1 rounded-md text-xs font-mono flex items-center space-x-1.5 bg-amber-500/10 border border-amber-500/25 text-amber-300/80 cursor-not-allowed shadow-sm select-none"
                  title="Read-Only: You do not have write permission for this file"
                >
                  <Lock className="w-3.5 h-3.5 text-amber-400" />
                  <span className="hidden sm:inline">Read-Only</span>
                </button>
              ) : (
                <button
                  onClick={() => handleSave()}
                  disabled={loading || !activeFile.isModified}
                  className={`px-2.5 py-1 rounded-md text-xs font-mono flex items-center space-x-1.5 transition-all shadow-sm ${
                    savedSuccess
                      ? 'bg-emerald-600/90 text-white font-medium'
                      : activeFile.isModified
                      ? 'bg-blue-600 hover:bg-blue-500 text-white font-semibold cursor-pointer shadow-blue-500/20 shadow-md'
                      : 'bg-white/5 text-gray-400 hover:text-gray-200 hover:bg-white/10 opacity-70 cursor-default'
                  }`}
                  title={
                    activeFile.isModified
                      ? (activeFile.requiresSudo ? "Save File with Sudo (Ctrl+S)" : "Save File (Ctrl+S)")
                      : "File is saved"
                  }
                >
                  {loading && loadingAction?.includes('Saving') ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-white" />
                  ) : savedSuccess ? (
                    <Check className="w-3.5 h-3.5 text-white" />
                  ) : activeFile.requiresSudo ? (
                    <ShieldCheck className="w-3.5 h-3.5" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  <span className="hidden sm:inline">
                    {savedSuccess ? 'Saved' : activeFile.requiresSudo ? 'Save (Sudo)' : 'Save'}
                  </span>
                </button>
              )
            )}

            <button
              onClick={() => {
                setIsSplitEditor(prev => !prev);
                if (!isSplitEditor && files.length > 1 && !splitActiveFileId) {
                  setSplitActiveFileId(files[1].id);
                }
              }}
              className={`p-1.5 rounded text-xs transition-colors ${
                isSplitEditor ? 'bg-blue-600/30 text-blue-400' : 'text-gray-400 hover:text-white hover:bg-white/10'
              }`}
              title="Split Editor Right (Side by Side View)"
            >
              <Columns2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Breadcrumb Navigation Bar */}
        {activeFile && (
          <div className="h-6 bg-[#181825]/60 border-b border-white/[0.04] px-4 flex items-center justify-between text-[11px] font-mono text-gray-400 shrink-0">
            <div className="flex items-center space-x-1 truncate min-w-0">
              <span className="text-gray-500">{activeConn?.name || 'Remote Server'}</span>
              <span>›</span>
              {breadcrumbs.map((segment, idx) => (
                <React.Fragment key={idx}>
                  <span className={idx === breadcrumbs.length - 1 ? 'text-gray-200 font-medium' : 'text-gray-400'}>
                    {segment}
                  </span>
                  {idx < breadcrumbs.length - 1 && <span className="text-gray-600">›</span>}
                </React.Fragment>
              ))}
            </div>

            {activeFile.isReadOnly ? (
              <div className="flex items-center space-x-1 px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/25 text-amber-300 text-[10px] font-sans font-medium shrink-0 ml-2">
                <Lock className="w-3 h-3 text-amber-400" />
                <span>Read-Only File</span>
              </div>
            ) : activeFile.requiresSudo ? (
              <div className="flex items-center space-x-1 px-2 py-0.5 rounded bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 text-[10px] font-sans font-medium shrink-0 ml-2">
                <ShieldCheck className="w-3 h-3 text-indigo-400" />
                <span>Sudo Write Enabled</span>
              </div>
            ) : null}
          </div>
        )}

        {/* Sudo Elevated Editing Notice Banner */}
        {activeFile && !activeFile.isMedia && !activeFile.isReadOnly && activeFile.requiresSudo && (
          <div className="bg-indigo-500/10 border-b border-indigo-500/20 px-3.5 py-1 text-[11px] text-indigo-200 flex items-center justify-between z-20 shrink-0 select-none">
            <div className="flex items-center space-x-2 truncate">
              <ShieldCheck className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
              <span className="font-semibold text-indigo-200">Sudo Mode:</span>
              <span className="text-indigo-200/80 truncate">
                Editing system file &apos;{activeFile.name}&apos;. Changes preserve permissions and save with <code className="font-mono text-indigo-300">sudo</code>.
              </span>
            </div>
            {!isSudoAuthenticated && (
              <button
                onClick={() => requestSudoElevation(`Unlock Sudo for '${activeFile.name}'`, () => showEditorToast('Sudo session unlocked — Auto-Save enabled'), 'Code Editor')}
                className="px-2 py-0.5 rounded text-[10px] bg-indigo-500/25 hover:bg-indigo-500/40 text-indigo-100 border border-indigo-400/30 transition-colors flex items-center space-x-1 shrink-0 ml-2 cursor-pointer"
                title="Pre-authenticate sudo password for seamless saving and auto-save"
              >
                <ShieldAlert className="w-3 h-3" />
                <span>Unlock Sudo</span>
              </button>
            )}
          </div>
        )}

        {/* Read-Only File Alert Notice Banner */}
        {activeFile && !activeFile.isMedia && activeFile.isReadOnly && (
          <div className="bg-amber-500/10 border-b border-amber-500/20 px-3.5 py-1.5 text-xs text-amber-300 flex items-center justify-between z-20 shrink-0 select-none">
            <div className="flex items-center space-x-2 truncate">
              <Lock className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="font-semibold text-amber-200">Read-Only:</span>
              <span className="text-amber-300/80 truncate">
                No write permission for &apos;{activeFile.name}&apos;. Code modifications are locked.
              </span>
            </div>
            <button
              onClick={() => handleRecheckPermissions(activeFile.id)}
              className="px-2.5 py-0.5 rounded text-[11px] bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/30 transition-colors flex items-center space-x-1 shrink-0 ml-2"
              title="Re-check if write permissions were granted on the server"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Re-check</span>
            </button>
          </div>
        )}

        {/* Global Error Banner */}
        {error && (
          <div className="bg-rose-500/15 border-b border-rose-500/30 px-3 py-2 text-xs text-rose-300 flex items-center justify-between z-20">
            <div className="flex items-center space-x-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              <span className="font-mono">{error}</span>
            </div>
            <button onClick={() => setError(null)} className="text-gray-400 hover:text-white px-2 py-0.5">✕</button>
          </div>
        )}

        {/* Main Editor Canvas / Welcome Screen / Media Previewer */}
        <div
          className="flex-1 overflow-hidden relative flex"
          onDragEnter={(e) => { e.preventDefault(); dragCounterRef.current++; setIsDragOver(true); }}
          onDragOver={(e) => { e.preventDefault(); }}
          onDragLeave={() => {
            dragCounterRef.current--;
            if (dragCounterRef.current <= 0) {
              dragCounterRef.current = 0;
              setIsDragOver(false);
            }
          }}
          onDrop={async (e) => {
            e.preventDefault();
            dragCounterRef.current = 0;
            setIsDragOver(false);
            const rawText = e.dataTransfer.getData('text/plain') || e.dataTransfer.getData('application/sshdesktop-file') || e.dataTransfer.getData('application/clouddesk-file');
            if (rawText && rawText.startsWith('/')) {
              await openPathInEditor(rawText.trim());
            }
          }}
        >
          {isDragOver && (
            <div className="absolute inset-0 bg-blue-500/20 backdrop-blur-sm border-2 border-dashed border-blue-400 z-30 flex flex-col items-center justify-center pointer-events-none">
              <Upload className="w-10 h-10 text-blue-300 animate-bounce mb-2" />
              <span className="text-sm font-semibold text-white">Drop file to open in VS Code Studio</span>
            </div>
          )}

          {!activeFile ? (
            /* VS Code Welcome / Empty Screen */
            <div className="flex-1 h-full flex flex-col items-center justify-center p-8 bg-[#1e1e2e] text-center select-none">
              <div className="w-16 h-16 rounded-2xl bg-blue-600/10 border border-blue-500/20 flex items-center justify-center mb-4 text-blue-400 shadow-lg shadow-blue-500/5">
                <Code2 className="w-8 h-8" />
              </div>
              <h2 className="text-base font-bold text-white mb-1">Visual Studio Code Remote Studio</h2>
              <p className="text-xs text-gray-400 max-w-md mb-6">
                Connected to <strong className="text-blue-400 font-mono">{activeConn?.name || activeConn?.host || 'Linux Server'}</strong> via secure SFTP.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-lg w-full text-left">
                {/* Start Actions */}
                <div className="p-4 rounded-xl bg-white/[0.03] border border-white/[0.08]">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400 block mb-3">Start</span>
                  <div className="space-y-2 text-xs">
                    <button
                      onClick={newUntitledFile}
                      className="flex items-center space-x-2 text-blue-400 hover:text-blue-300 transition-colors w-full text-left"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>New Document (Ctrl+N)</span>
                    </button>
                    <button
                      onClick={() => openCreateDialog('file')}
                      className="flex items-center space-x-2 text-blue-400 hover:text-blue-300 transition-colors w-full text-left"
                    >
                      <FilePlus className="w-3.5 h-3.5" />
                      <span>Create File in Folder</span>
                    </button>
                    <button
                      onClick={() => setShowQuickOpen(true)}
                      className="flex items-center space-x-2 text-blue-400 hover:text-blue-300 transition-colors w-full text-left"
                    >
                      <FileSearch className="w-3.5 h-3.5" />
                      <span>Quick Open (Ctrl+P)</span>
                    </button>
                    <button
                      onClick={() => setShowTerminal(true)}
                      className="flex items-center space-x-2 text-blue-400 hover:text-blue-300 transition-colors w-full text-left"
                    >
                      <TerminalSquare className="w-3.5 h-3.5" />
                      <span>Open Integrated Terminal (Ctrl+`)</span>
                    </button>
                  </div>
                </div>

                {/* Recent Files */}
                <div className="p-4 rounded-xl bg-white/[0.03] border border-white/[0.08]">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400 block mb-3">Recent Files</span>
                  {recentFiles.length === 0 ? (
                    <span className="text-xs text-gray-500">No recently opened files</span>
                  ) : (
                    <div className="space-y-1.5 text-xs font-mono max-h-36 overflow-y-auto">
                      {recentFiles.slice(0, 6).map((rf, idx) => (
                        <div
                          key={idx}
                          onClick={() => openPathInEditor(rf)}
                          className="text-gray-300 hover:text-blue-400 cursor-pointer truncate flex items-center space-x-1.5"
                        >
                          <FileCode className="w-3 h-3 text-gray-500 shrink-0" />
                          <span className="truncate">{rf.split('/').pop()}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Shortcuts Cheat Sheet */}
              <div className="mt-8 flex flex-wrap justify-center items-center gap-6 text-[11px] text-gray-500 font-mono">
                <span>Save: <kbd className="px-1.5 py-0.5 rounded bg-white/10 text-gray-300">Ctrl+S</kbd></span>
                <span>Wrap: <kbd className="px-1.5 py-0.5 rounded bg-white/10 text-gray-300">Alt+Z</kbd></span>
                <span>Terminal: <kbd className="px-1.5 py-0.5 rounded bg-white/10 text-gray-300">Ctrl+`</kbd></span>
                <span>Zoom: <kbd className="px-1.5 py-0.5 rounded bg-white/10 text-gray-300">Ctrl + / -</kbd></span>
              </div>
            </div>
          ) : (
            /* Left Editor (or Single Editor) */
            <div className="flex-1 flex flex-col h-full overflow-hidden border-r border-white/5">
              {activeFile.isMedia ? (
                /* Rich Media Viewer (Images, Video, Audio, PDF) */
                <div className="flex-1 h-full flex flex-col items-center justify-center bg-[#14141e] p-4 overflow-auto relative">
                  {activeFile.mediaType === 'image' && (
                    <div className="flex flex-col items-center justify-center max-w-full max-h-full">
                      {/* Image Zoom Toolbar */}
                      <div className="absolute top-3 right-3 flex items-center space-x-1 bg-black/60 backdrop-blur-md border border-white/10 rounded-lg p-1 z-10">
                        <button
                          onClick={() => setMediaZoom(z => Math.max(0.2, z - 0.2))}
                          className="p-1 hover:bg-white/10 rounded text-gray-300 hover:text-white"
                          title="Zoom Out"
                        >
                          <ZoomOut className="w-3.5 h-3.5" />
                        </button>
                        <span className="text-[10px] font-mono px-1.5 text-gray-400">{Math.round(mediaZoom * 100)}%</span>
                        <button
                          onClick={() => setMediaZoom(z => Math.min(4, z + 0.2))}
                          className="p-1 hover:bg-white/10 rounded text-gray-300 hover:text-white"
                          title="Zoom In"
                        >
                          <ZoomIn className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => setMediaZoom(1)}
                          className="p-1 hover:bg-white/10 rounded text-gray-300 hover:text-white"
                          title="Reset Zoom"
                        >
                          <Maximize2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {activeFile.mediaUrl ? (
                        <div className="p-4 bg-[radial-gradient(#2a2a3e_1px,transparent_1px)] [background-size:16px_16px] rounded-xl border border-white/10 max-h-[80vh] overflow-auto flex items-center justify-center">
                          <img
                            src={activeFile.mediaUrl}
                            alt={activeFile.name}
                            style={{ transform: `scale(${mediaZoom})`, transformOrigin: 'center center' }}
                            className="max-h-[70vh] max-w-[80vw] object-contain rounded transition-transform duration-100 shadow-2xl"
                          />
                        </div>
                      ) : (
                        <div className="text-gray-400 text-xs">Loading image from server...</div>
                      )}
                      <div className="mt-3 text-xs text-gray-400 font-mono">
                        {activeFile.remotePath}
                      </div>
                    </div>
                  )}

                  {activeFile.mediaType === 'video' && (
                    <div className="flex flex-col items-center justify-center w-full h-full p-4">
                      {activeFile.mediaUrl ? (
                        <video
                          controls
                          src={activeFile.mediaUrl}
                          className="max-h-[75vh] max-w-[85vw] rounded-xl shadow-2xl border border-white/10 bg-black"
                        />
                      ) : (
                        <div className="text-gray-400 text-xs">Loading video stream from server...</div>
                      )}
                      <div className="mt-3 text-xs text-gray-400 font-mono">{activeFile.name}</div>
                    </div>
                  )}

                  {activeFile.mediaType === 'audio' && (
                    <div className="flex flex-col items-center justify-center p-8 bg-white/[0.03] border border-white/10 rounded-2xl">
                      <div className="text-sm font-semibold text-white mb-4">{activeFile.name}</div>
                      {activeFile.mediaUrl ? (
                        <audio controls src={activeFile.mediaUrl} className="w-80" />
                      ) : (
                        <div className="text-gray-400 text-xs">Loading audio...</div>
                      )}
                    </div>
                  )}

                  {activeFile.mediaType === 'pdf' && (
                    <div className="w-full h-full flex flex-col p-2">
                      {activeFile.mediaUrl ? (
                        <iframe
                          src={activeFile.mediaUrl}
                          className="w-full flex-1 rounded-xl border border-white/10 bg-white"
                          title={activeFile.name}
                        />
                      ) : (
                        <div className="text-gray-400 text-xs text-center py-12">Loading PDF...</div>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                /* Monaco Code Editor */
                <Editor
                  height="100%"
                  language={activeFile.language || 'plaintext'}
                  value={activeFile.content || ''}
                  theme={editorTheme}
                  onChange={(val) => {
                    if (val === undefined || activeFile.isReadOnly) return;
                    setFiles(prev =>
                      prev.map(f =>
                        f.id === activeFile.id ? { ...f, content: val, isModified: true } : f
                      )
                    );
                    if (autoSaveEnabled) {
                      scheduleAutoSave();
                    }
                  }}
                  onMount={handleMonacoMount}
                  options={{
                    fontSize,
                    tabSize,
                    wordWrap,
                    lineNumbers,
                    readOnly: Boolean(activeFile.isReadOnly),
                    readOnlyMessage: {
                      value: 'Cannot edit in read-only editor: You do not have write permission for this file.'
                    },
                    minimap: { enabled: minimapEnabled },
                    fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
                    scrollBeyondLastLine: false,
                    automaticLayout: true,
                    cursorBlinking: 'smooth',
                    renderWhitespace: 'selection',
                    bracketPairColorization: { enabled: true },
                  }}
                />
              )}
            </div>
          )}

          {/* Right Split Editor (Side by Side View) */}
          {isSplitEditor && splitActiveFile && (
            <div className="flex-1 flex flex-col h-full overflow-hidden">
              <div className="h-7 bg-[#14141e] border-b border-white/[0.08] px-3 flex items-center justify-between text-xs text-gray-300 select-none">
                <div className="flex items-center space-x-2 truncate">
                  {splitActiveFile.isReadOnly && (
                    <span className="flex items-center gap-1 text-[10px] text-amber-400 bg-amber-500/10 px-1.5 py-0.5 rounded border border-amber-500/20 font-mono">
                      <Lock className="w-2.5 h-2.5" />
                      <span>RO</span>
                    </span>
                  )}
                  <span className="font-mono text-[11px] truncate">{splitActiveFile.name}</span>
                </div>
                <select
                  value={splitActiveFile.id}
                  onChange={e => setSplitActiveFileId(e.target.value)}
                  className="bg-[#11111b] border border-white/10 rounded px-1.5 py-0.5 text-[10px] text-gray-300 font-mono"
                >
                  {files.map(f => (
                    <option key={f.id} value={f.id}>
                      {f.name} {f.isReadOnly ? '(Read-Only)' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex-1 overflow-hidden">
                <Editor
                  height="100%"
                  language={splitActiveFile.language || 'plaintext'}
                  value={splitActiveFile.content || ''}
                  theme={editorTheme}
                  onChange={(val) => {
                    if (val === undefined || splitActiveFile.isReadOnly) return;
                    setFiles(prev =>
                      prev.map(f =>
                        f.id === splitActiveFile.id ? { ...f, content: val, isModified: true } : f
                      )
                    );
                    if (autoSaveEnabled) {
                      scheduleAutoSave();
                    }
                  }}
                  options={{
                    fontSize,
                    tabSize,
                    wordWrap,
                    lineNumbers,
                    readOnly: Boolean(splitActiveFile.isReadOnly),
                    readOnlyMessage: {
                      value: 'Cannot edit in read-only editor: You do not have write permission for this file.'
                    },
                    minimap: { enabled: false },
                    fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
                    scrollBeyondLastLine: false,
                    automaticLayout: true,
                  }}
                />
              </div>
            </div>
          )}
        </div>

        {/* ─── 4. VS Code Integrated Multiple Terminals Drawer ───────── */}
        {/* KEPT CONTINUOUSLY MOUNTED IN DOM: Eliminates empty window on Ctrl+` close/reopen */}
        <div
          style={{ display: showTerminal ? 'flex' : 'none', height: '240px' }}
          className="bg-[#11111b] border-t border-white/10 flex-col shrink-0 z-20"
        >
          {/* Terminal Tab Bar & Controls */}
          <div className="h-8 bg-[#181825] px-2 flex items-center justify-between border-b border-white/[0.08] text-xs select-none">
            {/* Terminal Tabs */}
            <div className="flex items-center space-x-1 overflow-x-auto scrollbar-none flex-1">
              {terminals.map(term => {
                const isActive = activeTermId === term.id;
                return (
                  <div
                    key={term.id}
                    onClick={() => {
                      setActiveTermId(term.id);
                      const inst = tabInstances.current.get(term.id);
                      try { inst?.term.focus(); } catch {}
                    }}
                    className={`px-2.5 py-1 rounded text-xs font-mono flex items-center space-x-1.5 cursor-pointer transition-colors ${
                      isActive
                        ? 'bg-[#11111b] text-emerald-400 font-bold border-b border-emerald-400'
                        : 'text-gray-400 hover:bg-white/5 hover:text-white'
                    }`}
                  >
                    <TerminalIcon className="w-3 h-3 shrink-0 text-emerald-400" />
                    <span className="truncate max-w-[120px]">{term.title}</span>
                    {terminals.length > 1 && (
                      <button
                        onClick={(e) => closeTerminal(term.id, e)}
                        className="hover:bg-white/20 p-0.5 rounded text-gray-500 hover:text-white"
                        title="Kill Terminal"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </div>
                );
              })}

              {/* Add Bash Terminal Button */}
              <button
                onClick={() => addNewTerminal()}
                className="p-1 rounded text-gray-400 hover:text-white hover:bg-white/10 ml-1"
                title="New Bash Terminal in Current Folder"
              >
                <Plus className="w-3.5 h-3.5 text-emerald-400" />
              </button>
            </div>

            {/* Terminal Controls */}
            <div className="flex items-center space-x-2 shrink-0 ml-2">
              <span className="text-[10px] text-gray-400 font-mono bg-white/5 px-2 py-0.5 rounded truncate max-w-xs">
                📁 {currentWorkingDir}
              </span>
              <button
                onClick={() => {
                  const inst = tabInstances.current.get(activeTermId);
                  if (inst) {
                    inst.term.clear();
                    const bytes = Array.from(new TextEncoder().encode('clear\r'));
                    terminalWrite(activeTermId, bytes).catch(() => {});
                  }
                }}
                className="p-1 text-gray-400 hover:text-amber-400 hover:bg-white/5 rounded transition-colors"
                title="Clear Terminal Screen (clear)"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => closeTerminal(activeTermId)}
                className="p-1 text-gray-400 hover:text-rose-400 hover:bg-white/5 rounded"
                title="Kill Current Terminal"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setShowTerminal(false)}
                className="p-1 text-gray-400 hover:text-white hover:bg-white/5 rounded"
                title="Close Terminal Panel (Ctrl+`)"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Terminal Canvas */}
          <div className="flex-1 overflow-hidden relative bg-[#11111b]">
            {terminals.map(term => {
              const isActive = term.id === activeTermId;
              return (
                <div
                  key={term.id}
                  style={{ display: isActive ? 'block' : 'none' }}
                  className="w-full h-full p-2"
                  onContextMenu={(e) => handleTerminalContextMenu(e, term.id)}
                  ref={el => {
                    if (el) {
                      terminalContainers.current.set(term.id, el);
                      mountPtyTerminal(term.id, term.folder, el);
                    }
                  }}
                />
              );
            })}
          </div>
        </div>

        {/* ─── 5. VS Code Bottom Status Bar ────────────────────────────── */}
        <div className="h-6 bg-[#14141e] border-t border-white/[0.08] px-3 flex items-center justify-between text-[11px] font-mono text-gray-400 shrink-0 select-none">
          <div className="flex items-center space-x-3 truncate">
            {isGitRepo ? (
              <button
                onClick={() => { setActiveSidebarTab('git'); setSidebarOpen(true); fetchGitData(); }}
                className="flex items-center gap-1 text-blue-400 hover:underline"
              >
                <GitBranch className="w-3 h-3" />
                <span>{currentBranch}</span>
              </button>
            ) : (
              <span className="text-gray-500 flex items-center gap-1">
                <GitBranch className="w-3 h-3" />
                <span>No Git Repo</span>
              </span>
            )}
            <span className="text-gray-400 truncate max-w-xs">
              SFTP: {activeFile?.remotePath || selectedFolder || projectRoot}
            </span>
            {loadingAction && (
              <span className="text-blue-400 flex items-center gap-1 animate-pulse">
                <RefreshCw className="w-2.5 h-2.5 animate-spin" />
                <span>{loadingAction}</span>
              </span>
            )}
          </div>

          <div className="flex items-center space-x-3.5">
            {activeFile?.fileSize !== undefined && activeFile.fileSize > 0 && (
              <span title="File Size">
                {activeFile.fileSize < 1024
                  ? `${activeFile.fileSize} B`
                  : activeFile.fileSize < 1024 * 1024
                  ? `${(activeFile.fileSize / 1024).toFixed(1)} KB`
                  : `${(activeFile.fileSize / (1024 * 1024)).toFixed(1)} MB`}
              </span>
            )}
            <span title="Character Encoding">UTF-8</span>
            <span title="End of Line Sequence">LF</span>
            <span>Ln {cursorPos.line}, Col {cursorPos.col}</span>
            <span>Spaces: {tabSize}</span>
            <span>Font: {fontSize}px</span>
            <span>Wrap: {wordWrap.toUpperCase()}</span>
            {/* Permission State Indicator */}
            {activeFile && (
              activeFile.isReadOnly ? (
                <button
                  onClick={() => handleRecheckPermissions(activeFile.id)}
                  className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-sans font-semibold text-amber-400 bg-amber-500/10 border border-amber-500/30 hover:bg-amber-500/20 transition-all cursor-pointer"
                  title="File is Read-Only (no write permission). Click to re-check write permissions."
                >
                  <Lock className="w-2.5 h-2.5" />
                  <span>Read-Only</span>
                </button>
              ) : activeFile.requiresSudo ? (
                <button
                  onClick={() => handleRecheckPermissions(activeFile.id)}
                  className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-sans font-semibold text-indigo-300 bg-indigo-500/15 border border-indigo-500/30 hover:bg-indigo-500/25 transition-all cursor-pointer"
                  title="System file editable with sudo privileges. Click to re-check permissions."
                >
                  <ShieldCheck className="w-2.5 h-2.5 text-indigo-400" />
                  <span>Writable (Sudo)</span>
                </button>
              ) : (
                <span
                  className="flex items-center gap-1 text-[10px] text-gray-400 font-sans"
                  title="File is writable"
                >
                  <Unlock className="w-2.5 h-2.5 text-emerald-400" />
                  <span>Writable</span>
                </span>
              )
            )}

            {/* Auto-Save Toggle & Live Status */}
            <button
              onClick={() => {
                setAutoSaveEnabled(prev => {
                  const next = !prev;
                  localStorage.setItem('sshdesktop_editor_autosave', String(next));
                  showEditorToast(`Auto-Save ${next ? 'enabled' : 'disabled'}`);
                  return next;
                });
              }}
              className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-sans transition-all cursor-pointer ${
                autoSaveEnabled
                  ? autoSaveStatus === 'saving'
                    ? 'text-cyan-400 bg-cyan-500/15 border border-cyan-500/30 font-medium'
                    : autoSaveStatus === 'saved'
                    ? 'text-emerald-400 bg-emerald-500/15 border border-emerald-500/30 font-medium'
                    : 'text-emerald-400 hover:bg-white/5 border border-emerald-500/20'
                  : 'text-gray-500 hover:text-gray-300 hover:bg-white/5 border border-transparent'
              }`}
              title={autoSaveEnabled ? 'Auto-Save is ON. Click to toggle.' : 'Auto-Save is OFF. Click to toggle.'}
            >
              {autoSaveStatus === 'saving' ? (
                <RefreshCw className="w-2.5 h-2.5 animate-spin text-cyan-400" />
              ) : (
                <Zap className={`w-2.5 h-2.5 ${autoSaveEnabled ? 'text-amber-400 fill-amber-400' : 'text-gray-500'}`} />
              )}
              <span>
                {autoSaveStatus === 'saving'
                  ? 'Auto-saving...'
                  : autoSaveStatus === 'saved'
                  ? 'Auto-saved'
                  : autoSaveEnabled
                  ? 'Auto-Save: ON'
                  : 'Auto-Save: OFF'}
              </span>
            </button>

            {/* Language Mode Selector Button */}
            <button
              onClick={() => setIsLanguagePickerOpen(true)}
              className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-sans font-medium text-blue-400 hover:text-white hover:bg-blue-600/25 transition-all border border-blue-500/20 hover:border-blue-400/50 cursor-pointer shadow-sm group select-none"
              title="Select Language Mode (Change syntax highlighting) [Ctrl+K M]"
            >
              <Code2 className="w-3 h-3 text-blue-400 group-hover:scale-110 transition-transform" />
              <span className="truncate max-w-[140px]">
                {getLanguageDisplayName(activeFile?.language || 'plaintext')}
              </span>
              <ChevronDown className="w-2.5 h-2.5 text-blue-400/60 group-hover:text-blue-300 transition-colors" />
            </button>
            <span className={activeFile?.isModified ? 'text-amber-400 font-semibold' : 'text-emerald-400'}>
              {activeFile?.isModified ? '● Modified' : '✓ Clean'}
            </span>
            <button
              onClick={() => setShowTerminal(prev => !prev)}
              className="text-gray-400 hover:text-white flex items-center gap-1"
            >
              <TerminalIcon className="w-3 h-3" />
              <span>Terminal ({terminals.length})</span>
            </button>
          </div>
        </div>
      </div>

      {/* ─── 6. Context Menu on File Tree Items ──────────────────────── */}
      {treeContextMenu.visible && treeContextMenu.item && (
        <PortalContextMenu
          x={treeContextMenu.x}
          y={treeContextMenu.y}
          onClose={() => setTreeContextMenu(prev => ({ ...prev, visible: false }))}
          className="w-52 bg-[#181825] border border-white/10 rounded-lg shadow-2xl py-1 text-xs font-sans text-gray-200 backdrop-blur-xl"
        >
          <div className="px-3 py-1 text-[10px] text-gray-400 font-mono truncate border-b border-white/10">
            {treeContextMenu.item.name}
          </div>

          {treeContextMenu.item.isDir && (
            <>
              <button
                onClick={() => {
                  openCreateDialog('file', treeContextMenu.item!.path);
                  setTreeContextMenu(prev => ({ ...prev, visible: false }));
                }}
                className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-blue-600 hover:text-white text-left transition-colors"
              >
                <FilePlus className="w-3.5 h-3.5 text-blue-400" />
                <span>New File Here</span>
              </button>
              <button
                onClick={() => {
                  openCreateDialog('folder', treeContextMenu.item!.path);
                  setTreeContextMenu(prev => ({ ...prev, visible: false }));
                }}
                className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-blue-600 hover:text-white text-left transition-colors"
              >
                <FolderPlus className="w-3.5 h-3.5 text-amber-400" />
                <span>New Folder Here</span>
              </button>
              <div className="h-px bg-white/10 my-1" />
            </>
          )}

          {/* Copy & Cut */}
          <button
            onClick={() => handleCopyItems(selectedTreePaths.size > 0 ? Array.from(selectedTreePaths) : [treeContextMenu.item!.path])}
            className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-blue-600 hover:text-white text-left transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2">
              <Copy className="w-3.5 h-3.5 text-blue-400" />
              <span>Copy</span>
            </div>
            <kbd className="text-[10px] text-gray-400 font-mono">Ctrl+C</kbd>
          </button>
          <button
            onClick={() => handleCutItems(selectedTreePaths.size > 0 ? Array.from(selectedTreePaths) : [treeContextMenu.item!.path])}
            className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-blue-600 hover:text-white text-left transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2">
              <Scissors className="w-3.5 h-3.5 text-amber-400" />
              <span>Cut</span>
            </div>
            <kbd className="text-[10px] text-gray-400 font-mono">Ctrl+X</kbd>
          </button>

          {/* Paste */}
          {clipboardItems && (
            <button
              onClick={() => {
                const targetDir = treeContextMenu.item!.isDir ? treeContextMenu.item!.path : treeContextMenu.item!.path.substring(0, treeContextMenu.item!.path.lastIndexOf('/'));
                handlePasteItems(targetDir);
              }}
              className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-blue-600 hover:text-white text-left transition-colors text-emerald-400 cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <Clipboard className="w-3.5 h-3.5" />
                <span>Paste ({clipboardItems.paths.length} items)</span>
              </div>
              <kbd className="text-[10px] text-emerald-300 font-mono">Ctrl+V</kbd>
            </button>
          )}

          <div className="h-px bg-white/10 my-1" />

          {/* Open Terminal Here - Strictly Opens at This Folder Location */}
          <button
            onClick={() => {
              const dir = treeContextMenu.item!.isDir
                ? treeContextMenu.item!.path
                : treeContextMenu.item!.path.substring(0, treeContextMenu.item!.path.lastIndexOf('/'));
              openTerminalAtFolder(dir);
              setTreeContextMenu(prev => ({ ...prev, visible: false }));
            }}
            className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-blue-600 hover:text-white text-left transition-colors"
          >
            <TerminalIcon className="w-3.5 h-3.5 text-emerald-400" />
            <span>Open in Terminal Here</span>
          </button>

          <button
            onClick={() => {
              setRenameNewName(treeContextMenu.item!.name);
              setRenameModalError(null);
              setShowRenameModal(treeContextMenu.item);
              setTreeContextMenu(prev => ({ ...prev, visible: false }));
            }}
            className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-blue-600 hover:text-white text-left transition-colors"
          >
            <Edit3 className="w-3.5 h-3.5 text-gray-400" />
            <span>Rename...</span>
          </button>

          <button
            onClick={() => {
              navigator.clipboard.writeText(treeContextMenu.item!.path);
              setTreeContextMenu(prev => ({ ...prev, visible: false }));
            }}
            className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-blue-600 hover:text-white text-left transition-colors"
          >
            <Copy className="w-3.5 h-3.5 text-gray-400" />
            <span>Copy Path</span>
          </button>

          <div className="h-px bg-white/10 my-1" />

          <button
            onClick={() => {
              const toDel = selectedTreePaths.size > 0 ? Array.from(selectedTreePaths) : [treeContextMenu.item!.path];
              openDeleteDialog(toDel);
              setTreeContextMenu(prev => ({ ...prev, visible: false }));
            }}
            className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-rose-600 hover:text-white text-rose-400 text-left transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete</span>
          </button>
        </PortalContextMenu>
      )}

      {/* ─── 7. Context Menu on File Tabs ───────────────────────────── */}
      {tabContextMenu.visible && (
        <PortalContextMenu
          x={tabContextMenu.x}
          y={tabContextMenu.y}
          onClose={() => setTabContextMenu(prev => ({ ...prev, visible: false }))}
          className="w-48 bg-[#181825] border border-white/10 rounded-lg shadow-2xl py-1 text-xs font-sans text-gray-200 backdrop-blur-xl"
        >
          {(() => {
            const targetTab = files.find(f => f.id === tabContextMenu.tabId);
            return (
              <>
                {targetTab && !targetTab.isMedia && (
                  targetTab.isReadOnly ? (
                    <button
                      disabled
                      className="w-full px-3 py-1.5 flex items-center justify-between text-gray-500 opacity-60 cursor-not-allowed text-left"
                      title="File is read-only (no write permission)"
                    >
                      <span className="flex items-center gap-1.5">
                        <Lock className="w-3 h-3 text-amber-500" />
                        <span>Save (Read-Only)</span>
                      </span>
                      <kbd className="text-[10px] text-gray-600">Locked</kbd>
                    </button>
                  ) : (
                    <button
                      onClick={() => {
                        if (activeFileId === targetTab.id) {
                          handleSave();
                        } else {
                          setActiveFileId(targetTab.id);
                          setTimeout(() => handleSave(), 50);
                        }
                        setTabContextMenu(prev => ({ ...prev, visible: false }));
                      }}
                      className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-blue-600 hover:text-white text-left"
                    >
                      <span>Save</span>
                      <kbd className="text-[10px] text-gray-400">Ctrl+S</kbd>
                    </button>
                  )
                )}
                {targetTab && targetTab.isReadOnly && (
                  <button
                    onClick={() => {
                      handleRecheckPermissions(targetTab.id);
                      setTabContextMenu(prev => ({ ...prev, visible: false }));
                    }}
                    className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-amber-600/30 text-amber-400 text-left transition-colors"
                  >
                    <RefreshCw className="w-3 h-3 text-amber-400" />
                    <span>Re-check Write Permission</span>
                  </button>
                )}
                {targetTab && (
                  <>
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(targetTab.remotePath);
                        showEditorToast('Copied full path to clipboard');
                        setTabContextMenu(prev => ({ ...prev, visible: false }));
                      }}
                      className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white text-left"
                    >
                      Copy Path
                    </button>
                    <button
                      onClick={() => {
                        const rel = targetTab.remotePath.startsWith(projectRoot)
                          ? targetTab.remotePath.slice(projectRoot.length).replace(/^\/+/, '')
                          : targetTab.name;
                        navigator.clipboard.writeText(rel);
                        showEditorToast('Copied relative path to clipboard');
                        setTabContextMenu(prev => ({ ...prev, visible: false }));
                      }}
                      className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white text-left"
                    >
                      Copy Relative Path
                    </button>
                    <button
                      onClick={() => {
                        setSelectedTreePath(targetTab.remotePath);
                        setSelectedTreePaths(new Set([targetTab.remotePath]));
                        setActiveSidebarTab('explorer');
                        setSidebarOpen(true);
                        setTabContextMenu(prev => ({ ...prev, visible: false }));
                      }}
                      className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white text-left"
                    >
                      Reveal in Explorer
                    </button>
                    <div className="h-px bg-white/10 my-1" />
                  </>
                )}
                <button
                  onClick={() => {
                    requestCloseTab(tabContextMenu.tabId);
                    setTabContextMenu(prev => ({ ...prev, visible: false }));
                  }}
                  className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-blue-600 hover:text-white text-left"
                >
                  <span>Close Tab</span>
                  <kbd className="text-[10px] text-gray-400">Ctrl+W</kbd>
                </button>
                <button
                  onClick={() => {
                    handleCloseOtherTabs(tabContextMenu.tabId);
                    setTabContextMenu(prev => ({ ...prev, visible: false }));
                  }}
                  className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white text-left"
                >
                  Close Other Tabs
                </button>
                <button
                  onClick={() => {
                    handleCloseTabsToRight(tabContextMenu.tabId);
                    setTabContextMenu(prev => ({ ...prev, visible: false }));
                  }}
                  className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white text-left"
                >
                  Close Tabs to the Right
                </button>
                <div className="h-px bg-white/10 my-1" />
                <button
                  onClick={() => {
                    handleCloseAllTabs();
                    setTabContextMenu(prev => ({ ...prev, visible: false }));
                  }}
                  className="w-full px-3 py-1.5 hover:bg-rose-600 hover:text-white text-rose-400 text-left"
                >
                  Close All Tabs
                </button>
              </>
            );
          })()}
        </PortalContextMenu>
      )}

      {/* ─── 8. Unsaved File Close Confirmation Modal ───────────────── */}
      {closeConfirmTab && (
        <PortalModal isOpen={!!closeConfirmTab} onClose={() => setCloseConfirmTab(null)}>
          <div className="w-full max-w-sm bg-[#181825] border border-white/15 rounded-2xl shadow-2xl p-5 text-center animate-in zoom-in-95 duration-150">
            <div className="w-12 h-12 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center mx-auto mb-3">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold text-white mb-1">
              Do you want to save the changes you made to "{closeConfirmTab.name}"?
            </h3>
            <p className="text-xs text-gray-400 mb-5">
              Your changes will be lost if you close without saving.
            </p>
            <div className="flex flex-col sm:flex-row gap-2 justify-center">
              <button
                onClick={handleConfirmSaveAndClose}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-sm transition-all"
              >
                Save
              </button>
              <button
                onClick={() => performCloseTab(closeConfirmTab.id)}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-rose-600 hover:text-white text-gray-300 text-xs font-semibold transition-all"
              >
                Don't Save
              </button>
              <button
                onClick={() => setCloseConfirmTab(null)}
                className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-gray-400 text-xs font-semibold transition-all"
              >
                Cancel
              </button>
            </div>
          </div>
        </PortalModal>
      )}

      {/* ─── 9. Unsaved Application Window Close Alert Modal ─────────── */}
      {showAppCloseAlert && (
        <PortalModal isOpen={showAppCloseAlert} onClose={() => setShowAppCloseAlert(false)}>
          <div className="w-full max-w-md bg-[#181825] border border-amber-500/30 rounded-2xl shadow-2xl p-6 text-center animate-in zoom-in-95 duration-150">
            <div className="w-14 h-14 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-7 h-7" />
            </div>
            <h3 className="text-base font-bold text-white mb-1">
              Unsaved Changes in Code Editor
            </h3>
            <p className="text-xs text-gray-400 mb-4">
              You have {files.filter(f => f.isModified).length} file(s) with unsaved changes. Closing now will discard them:
            </p>
            <div className="max-h-32 overflow-y-auto bg-black/30 rounded-lg p-2 mb-5 font-mono text-xs text-amber-300 text-left space-y-1">
              {files.filter(f => f.isModified).map(f => (
                <div key={f.id} className="truncate">• {f.name}</div>
              ))}
            </div>
            <div className="flex flex-col sm:flex-row gap-2 justify-center">
              <button
                onClick={async () => {
                  const allSaved = await handleSaveAll();
                  if (allSaved) {
                    const editorWin = windows.find(w => w.appId === 'editor');
                    if (editorWin) {
                      unregisterCloseInterceptor(editorWin.id);
                      closeWindow(editorWin.id);
                    }
                    setShowAppCloseAlert(false);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-md"
              >
                Save All & Close
              </button>
              <button
                onClick={() => {
                  const editorWin = windows.find(w => w.appId === 'editor');
                  if (editorWin) {
                    unregisterCloseInterceptor(editorWin.id);
                    closeWindow(editorWin.id);
                  }
                  setShowAppCloseAlert(false);
                }}
                className="px-4 py-2 rounded-xl bg-rose-600/80 hover:bg-rose-600 text-white text-xs font-semibold shadow-md"
              >
                Discard & Close
              </button>
              <button
                onClick={() => setShowAppCloseAlert(false)}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-gray-300 text-xs font-semibold"
              >
                Cancel
              </button>
            </div>
          </div>
        </PortalModal>
      )}

      {/* ─── 10. New File / Folder Modal (Errors Shown Inside Modal) ─── */}
      {showCreateModal && (
        <PortalModal isOpen={!!showCreateModal} onClose={() => setShowCreateModal(null)}>
          <div className="w-full max-w-sm bg-[#181825] border border-white/15 rounded-2xl shadow-2xl p-5 animate-in zoom-in-95 duration-150">
            <div className="flex items-center space-x-2 mb-3">
              {showCreateModal === 'folder' ? (
                <FolderPlus className="w-5 h-5 text-amber-400" />
              ) : (
                <FilePlus className="w-5 h-5 text-blue-400" />
              )}
              <h3 className="text-sm font-bold text-white">
                Create New {showCreateModal === 'folder' ? 'Folder' : 'File'}
              </h3>
            </div>
            <p className="text-xs text-gray-400 mb-2 truncate">
              In: <strong className="text-gray-200 font-mono">{createTargetFolder}</strong>
            </p>

            {createModalError && (
              <div className="mb-3 p-2.5 rounded-lg bg-rose-500/20 border border-rose-500/40 text-xs text-rose-300 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span className="font-mono">{createModalError}</span>
              </div>
            )}

            <input
              type="text"
              autoFocus
              value={newItemName}
              onChange={e => setNewItemName(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleConfirmCreate()}
              placeholder={showCreateModal === 'folder' ? 'e.g. components' : 'e.g. server.py, index.html'}
              className="w-full bg-[#11111b] border border-white/10 rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-blue-500 mb-4"
            />
            <div className="flex justify-end space-x-2">
              <button
                onClick={() => setShowCreateModal(null)}
                className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-gray-400 text-xs"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmCreate}
                disabled={!newItemName.trim()}
                className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold"
              >
                Create
              </button>
            </div>
          </div>
        </PortalModal>
      )}

      {/* ─── 11. Rename Modal (Errors Shown Inside Modal) ───────────── */}
      {showRenameModal && (
        <PortalModal isOpen={!!showRenameModal} onClose={() => setShowRenameModal(null)}>
          <div className="w-full max-w-sm bg-[#181825] border border-white/15 rounded-2xl shadow-2xl p-5 animate-in zoom-in-95 duration-150">
            <h3 className="text-sm font-bold text-white mb-2">Rename Item</h3>
            <p className="text-xs text-gray-400 mb-2 truncate font-mono">{showRenameModal.path}</p>

            {renameModalError && (
              <div className="mb-3 p-2.5 rounded-lg bg-rose-500/20 border border-rose-500/40 text-xs text-rose-300 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span className="font-mono">{renameModalError}</span>
              </div>
            )}

            <input
              type="text"
              autoFocus
              value={renameNewName}
              onChange={e => setRenameNewName(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleConfirmRename()}
              className="w-full bg-[#11111b] border border-white/10 rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-blue-500 mb-4"
            />
            <div className="flex justify-end space-x-2">
              <button
                onClick={() => setShowRenameModal(null)}
                className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-gray-400 text-xs"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmRename}
                disabled={!renameNewName.trim()}
                className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold"
              >
                Rename
              </button>
            </div>
          </div>
        </PortalModal>
      )}

      {/* ─── 12. Delete Modal (Errors Shown Inside Modal) ───────────── */}
      {showDeleteModal && (
        <PortalModal isOpen={!!showDeleteModal} onClose={() => setShowDeleteModal(null)}>
          <div className="w-full max-w-sm bg-[#181825] border border-rose-500/20 rounded-2xl shadow-2xl p-5 text-center animate-in zoom-in-95 duration-150">
            <div className="w-12 h-12 rounded-full bg-rose-500/20 text-rose-400 flex items-center justify-center mx-auto mb-3">
              <Trash2 className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold text-white mb-1">
              Delete {showDeleteModal.items.length === 1 ? 'Item' : `${showDeleteModal.items.length} Items`}?
            </h3>

            {deleteModalError ? (
              <div className="mb-4 p-2.5 rounded-lg bg-rose-500/20 border border-rose-500/40 text-xs text-rose-300 flex items-start gap-2 text-left">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span className="font-mono">{deleteModalError}</span>
              </div>
            ) : (
              <div className="max-h-28 overflow-y-auto text-xs text-gray-400 mb-3 font-mono text-left bg-black/20 p-2 rounded">
                {showDeleteModal.items.map(p => (
                  <div key={p} className="truncate">• {p.split('/').pop()}</div>
                ))}
              </div>
            )}

            <p className="text-xs text-gray-500 mb-4">This operation cannot be undone on the remote server.</p>
            <div className="flex justify-center space-x-2">
              <button
                onClick={() => setShowDeleteModal(null)}
                className="px-4 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-gray-400 text-xs"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmDelete}
                className="px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold"
              >
                Delete Permanently
              </button>
            </div>
          </div>
        </PortalModal>
      )}

      {/* ─── 13. Git Diff Viewer Modal ──────────────────────────────── */}
      {gitDiffModal.visible && (
        <PortalModal isOpen={gitDiffModal.visible} onClose={() => setGitDiffModal(prev => ({ ...prev, visible: false }))}>
          <div className="w-full max-w-3xl h-[75vh] max-h-[85vh] bg-[#181825] border border-white/15 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
            <div className="h-10 bg-[#14141e] px-4 flex items-center justify-between border-b border-white/10">
              <span className="font-mono text-xs font-bold text-blue-400">git diff: {gitDiffModal.filePath}</span>
              <button onClick={() => setGitDiffModal(prev => ({ ...prev, visible: false }))} className="text-gray-400 hover:text-white">✕</button>
            </div>
            <div className="flex-1 overflow-auto p-4 font-mono text-xs whitespace-pre bg-[#11111b] select-text">
              {gitDiffModal.diff.split('\n').map((line, i) => {
                let colorClass = 'text-gray-300';
                if (line.startsWith('+')) colorClass = 'text-emerald-400 bg-emerald-500/10';
                else if (line.startsWith('-')) colorClass = 'text-rose-400 bg-rose-500/10';
                else if (line.startsWith('@@')) colorClass = 'text-blue-400 font-bold';
                return (
                  <div key={i} className={`px-2 py-0.5 rounded-sm ${colorClass}`}>
                    {line}
                  </div>
                );
              })}
            </div>
          </div>
        </PortalModal>
      )}

      {/* ─── 14. Quick Open File Modal (Ctrl+P) ─────────────────────── */}
      {showQuickOpen && (
        <PortalModal isOpen={showQuickOpen} onClose={() => setShowQuickOpen(false)} className="!items-start pt-20">
          <div className="w-full max-w-md bg-[#181825] border border-white/15 rounded-xl shadow-2xl p-3 animate-in zoom-in-95 duration-100">
            <div className="flex items-center space-x-2 pb-2 border-b border-white/10">
              <FileSearch className="w-4 h-4 text-gray-400 shrink-0" />
              <input
                type="text"
                autoFocus
                placeholder="Search file by name to open..."
                value={quickOpenFilter}
                onChange={e => setQuickOpenFilter(e.target.value)}
                className="w-full bg-transparent border-none text-xs text-white font-mono focus:outline-none"
              />
              <span className="text-[10px] text-gray-500 font-mono">ESC</span>
            </div>
            <div className="max-h-64 overflow-y-auto pt-2 space-y-1">
              {(() => {
                const map = new Map<string, { path: string; name: string; tag: string }>();
                // 1. Open files
                for (const f of files) {
                  map.set(f.remotePath, { path: f.remotePath, name: f.name, tag: 'Open' });
                }
                // 2. Recent files
                for (const rf of recentFiles) {
                  if (!map.has(rf)) {
                    map.set(rf, { path: rf, name: rf.split('/').filter(Boolean).pop() || rf, tag: 'Recent' });
                  }
                }
                // 3. Workspace tree files
                for (const it of visibleItems) {
                  if (!it.isDir && !map.has(it.path)) {
                    map.set(it.path, { path: it.path, name: it.name, tag: 'Workspace' });
                  }
                }
                const q = quickOpenFilter.toLowerCase().trim();
                const matched = Array.from(map.values()).filter(item =>
                  !q || item.name.toLowerCase().includes(q) || item.path.toLowerCase().includes(q)
                );

                if (matched.length === 0) {
                  return <div className="text-gray-500 text-center py-4 text-xs font-mono">No matching files found</div>;
                }

                return matched.map(item => (
                  <div
                    key={item.path}
                    onClick={() => { openPathInEditor(item.path); setShowQuickOpen(false); }}
                    className="p-2 rounded bg-white/[0.03] hover:bg-blue-600/20 cursor-pointer flex items-center justify-between text-xs font-mono group"
                  >
                    <div className="flex items-center space-x-2 truncate">
                      <FileCode className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                      <span className="text-white font-semibold truncate">{item.name}</span>
                      <span className="text-[10px] text-gray-500 truncate">{item.path}</span>
                    </div>
                    <div className="flex items-center space-x-2 shrink-0">
                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-white/5 text-gray-400 font-sans group-hover:text-white">
                        {item.tag}
                      </span>
                      <ArrowRight className="w-3 h-3 text-gray-500 shrink-0" />
                    </div>
                  </div>
                ));
              })()}
            </div>
          </div>
        </PortalModal>
      )}

      {/* ─── 15. VS Code Command Palette Modal (F1 / Ctrl+Shift+P) ──── */}
      {showCommandPalette && (
        <PortalModal isOpen={showCommandPalette} onClose={() => setShowCommandPalette(false)} className="!items-start pt-20">
          <div className="w-full max-w-lg bg-[#181825] border border-white/15 rounded-xl shadow-2xl p-3 animate-in zoom-in-95 duration-100">
            <div className="flex items-center space-x-2 pb-2 border-b border-white/10">
              <Command className="w-4 h-4 text-blue-400 shrink-0" />
              <input
                type="text"
                autoFocus
                placeholder="Type a command to run..."
                value={paletteFilter}
                onChange={e => setPaletteFilter(e.target.value)}
                className="w-full bg-transparent border-none text-xs text-white font-mono focus:outline-none"
              />
              <span className="text-[10px] text-gray-500 font-mono">ESC</span>
            </div>
            <div className="max-h-64 overflow-y-auto pt-2 space-y-1">
              {commandsList
                .filter(c => c.title.toLowerCase().includes(paletteFilter.toLowerCase()))
                .map((cmd, idx) => (
                  <div
                    key={idx}
                    onClick={() => { cmd.action(); setShowCommandPalette(false); }}
                    className="p-2 rounded bg-white/[0.03] hover:bg-blue-600/20 cursor-pointer flex items-center justify-between text-xs font-mono"
                  >
                    <span className="text-gray-200">{cmd.title}</span>
                    {cmd.shortcut && (
                      <kbd className="px-1.5 py-0.5 rounded bg-white/10 text-gray-400 text-[10px]">{cmd.shortcut}</kbd>
                    )}
                  </div>
                ))}
            </div>
          </div>
        </PortalModal>
      )}

      {/* ─── 16. Permission Denied Alert Dialog ─────────────────────── */}
      {permissionAlert && (
        <PortalModal isOpen={!!permissionAlert} onClose={() => setPermissionAlert(null)}>
          <div 
            className="bg-[#181a28] border border-rose-500/30 rounded-2xl max-w-md w-full shadow-2xl p-5 text-gray-200 flex flex-col space-y-4"
          >
            <div className="flex items-start space-x-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/20 border border-rose-500/40 flex items-center justify-center text-rose-400 shrink-0">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="text-sm font-bold text-white mb-1">
                  {permissionAlert.title}
                </h3>
                <p className="text-xs text-gray-300 leading-relaxed whitespace-pre-wrap font-sans">
                  {permissionAlert.message}
                </p>
                {permissionAlert.path && (
                  <div className="mt-2 text-[11px] font-mono bg-black/40 px-2.5 py-1.5 rounded-lg border border-white/10 text-rose-300 break-all select-text">
                    {permissionAlert.path}
                  </div>
                )}
              </div>
            </div>
            <div className="flex justify-end pt-2 border-t border-white/10">
              <button
                onClick={() => setPermissionAlert(null)}
                className="px-4 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold shadow-lg transition-colors cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        </PortalModal>
      )}
      {/* ─── 17. VS Code Select Language Mode Modal (Ctrl+K M) ───────── */}
      <LanguagePickerModal
        isOpen={isLanguagePickerOpen}
        currentLanguage={activeFile?.language || 'plaintext'}
        fileName={activeFile?.name}
        onSelectLanguage={handleSelectLanguage}
        onClose={() => setIsLanguagePickerOpen(false)}
      />

      {/* ─── 18. Terminal Right-Click Context Menu ───────────────────── */}
      {termContextMenu && (
        <PortalContextMenu
          x={termContextMenu.x}
          y={termContextMenu.y}
          onClose={() => setTermContextMenu(null)}
          className="w-56 bg-[#181825] border border-white/10 rounded-lg shadow-2xl py-1 text-xs font-sans text-gray-200 backdrop-blur-xl select-none"
        >
          {termContextMenu.hasSelection ? (
            <button
              onClick={handleTermCopy}
              className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-blue-600 hover:text-white text-left transition-colors cursor-pointer"
            >
              <div className="flex items-center space-x-2">
                <Copy className="w-3.5 h-3.5 text-blue-400" />
                <span>Copy Selection</span>
              </div>
              <kbd className="text-[10px] text-gray-400 font-mono">Ctrl+C</kbd>
            </button>
          ) : (
            <button
              disabled
              className="w-full px-3 py-1.5 flex items-center justify-between text-gray-500 text-left cursor-not-allowed opacity-50"
            >
              <div className="flex items-center space-x-2">
                <Copy className="w-3.5 h-3.5" />
                <span>Copy</span>
              </div>
              <span className="text-[10px] font-mono">Ctrl+C</span>
            </button>
          )}

          <button
            onClick={handleTermPaste}
            className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-blue-600 hover:text-white text-left transition-colors cursor-pointer"
          >
            <div className="flex items-center space-x-2">
              <Clipboard className="w-3.5 h-3.5 text-emerald-400" />
              <span>Paste into Terminal</span>
            </div>
            <kbd className="text-[10px] text-gray-400 font-mono">Ctrl+V</kbd>
          </button>

          <button
            onClick={handleTermSelectAll}
            className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-blue-600 hover:text-white text-left transition-colors cursor-pointer"
          >
            <div className="flex items-center space-x-2">
              <CheckSquare className="w-3.5 h-3.5 text-indigo-400" />
              <span>Select All</span>
            </div>
            <kbd className="text-[10px] text-gray-400 font-mono">Ctrl+A</kbd>
          </button>

          <div className="my-1 border-t border-white/10 mx-2" />

          <button
            onClick={handleTermClear}
            className="w-full px-3 py-1.5 flex items-center space-x-2 hover:bg-blue-600 hover:text-white text-left transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5 text-amber-400" />
            <span>Clear Screen (clear)</span>
          </button>

          <button
            onClick={handleTermReset}
            className="w-full px-3 py-1.5 flex items-center space-x-2 hover:bg-blue-600 hover:text-white text-left transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-cyan-400" />
            <span>Reset & Redraw</span>
          </button>

          <div className="my-1 border-t border-white/10 mx-2" />

          <button
            onClick={() => { addNewTerminal(); setTermContextMenu(null); }}
            className="w-full px-3 py-1.5 flex items-center space-x-2 hover:bg-blue-600 hover:text-white text-left transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-emerald-400" />
            <span>New Terminal Tab</span>
          </button>
        </PortalContextMenu>
      )}

      {/* Copied Notice Toast */}
      {copiedNotice && (
        <div className="fixed bottom-12 right-6 bg-emerald-600 text-white px-3 py-1.5 rounded-lg shadow-2xl text-xs flex items-center space-x-2 backdrop-blur-md animate-in fade-in slide-in-from-bottom-2 select-none z-50">
          <Check className="w-3.5 h-3.5" />
          <span>Copied to clipboard!</span>
        </div>
      )}

      {/* Editor Toast Notification */}
      {editorToast && (
        <div className="fixed bottom-12 right-6 bg-[#181825] border border-blue-500/40 text-blue-200 px-3.5 py-2 rounded-lg shadow-2xl text-xs flex items-center space-x-2 backdrop-blur-md animate-in fade-in slide-in-from-bottom-2 select-none z-50">
          <Check className="w-3.5 h-3.5 text-blue-400" />
          <span>{editorToast}</span>
        </div>
      )}
    </div>
  );
}
