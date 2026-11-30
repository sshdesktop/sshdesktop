import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { SearchAddon } from '@xterm/addon-search';
import '@xterm/xterm/css/xterm.css';
import { 
  Plus, X, Terminal as TerminalIcon, Trash2, ChevronDown, ChevronUp, Server, 
  ExternalLink, ShieldAlert, Activity, RefreshCw, Copy, CornerDownLeft,
  ZoomIn, ZoomOut, Clipboard, RotateCcw, Check, Sparkles, Palette,
  PanelBottomClose, Search, Edit3, Film
} from 'lucide-react';
import { useConnectionStore, useEditorStore } from '../../lib/store';
import { useWindowManager } from '../../lib/hooks/useWindowManager';
import { 
  isTauri, terminalCreate, terminalWrite, terminalResize, terminalClose, sshLaunchPutty, recordingsSave, recordingsList 
} from '../../lib/tauri-bridge';
import { listen } from '@tauri-apps/api/event';
import { PortalContextMenu } from '../../components/PortalContextMenu';
import { TerminalRecordingsModal } from './components/TerminalRecordingsModal';

export interface TerminalThemeConfig {
  id: string;
  name: string;
  dotColor: string;
  background: string;
  foreground: string;
  cursor: string;
  cursorAccent: string;
  selectionBackground: string;
  black: string;
  red: string;
  green: string;
  yellow: string;
  blue: string;
  magenta: string;
  cyan: string;
  white: string;
  brightBlack: string;
  brightRed: string;
  brightGreen: string;
  brightYellow: string;
  brightBlue: string;
  brightMagenta: string;
  brightCyan: string;
  brightWhite: string;
}

export const TERMINAL_THEMES: TerminalThemeConfig[] = [
  {
    id: 'tokyo-night',
    name: 'Tokyo Night Vivid',
    dotColor: '#7aa2f7',
    background: '#13141f',
    foreground: '#d5dcfe',
    cursor: '#7aa2f7',
    cursorAccent: '#13141f',
    selectionBackground: 'rgba(122, 162, 247, 0.35)',
    black: '#1f2335',
    red: '#f7768e',
    green: '#41e998',
    yellow: '#ffca5b',
    blue: '#7aa2f7',
    magenta: '#bb9af7',
    cyan: '#2ac3de',
    white: '#c0caf5',
    brightBlack: '#565f89',
    brightRed: '#ff7b72',
    brightGreen: '#73fadc',
    brightYellow: '#ffea79',
    brightBlue: '#89ddff',
    brightMagenta: '#d19eff',
    brightCyan: '#7dcfff',
    brightWhite: '#ffffff',
  },
  {
    id: 'cyberpunk-neon',
    name: 'Cyberpunk Neon',
    dotColor: '#00f5ff',
    background: '#0d0f18',
    foreground: '#f8fafc',
    cursor: '#00f5ff',
    cursorAccent: '#0d0f18',
    selectionBackground: 'rgba(0, 245, 255, 0.3)',
    black: '#1e2030',
    red: '#ff5370',
    green: '#22c55e',
    yellow: '#fbbf24',
    blue: '#3b82f6',
    magenta: '#d946ef',
    cyan: '#06b6d4',
    white: '#e2e8f0',
    brightBlack: '#64748b',
    brightRed: '#ff6e88',
    brightGreen: '#4ade80',
    brightYellow: '#fde047',
    brightBlue: '#60a5fa',
    brightMagenta: '#f472b6',
    brightCyan: '#22d3ee',
    brightWhite: '#ffffff',
  },
  {
    id: 'catppuccin-mocha',
    name: 'Catppuccin Mocha',
    dotColor: '#a6e3a1',
    background: '#181825',
    foreground: '#cdd6f4',
    cursor: '#f5e0dc',
    cursorAccent: '#181825',
    selectionBackground: 'rgba(137, 180, 250, 0.3)',
    black: '#313244',
    red: '#f38ba8',
    green: '#a6e3a1',
    yellow: '#f9e2af',
    blue: '#89b4fa',
    magenta: '#cba6f7',
    cyan: '#94e2d5',
    white: '#bac2de',
    brightBlack: '#585b70',
    brightRed: '#eba0ac',
    brightGreen: '#b5e8b0',
    brightYellow: '#fae3b0',
    brightBlue: '#96cdfb',
    brightMagenta: '#f5c2e7',
    brightCyan: '#89dceb',
    brightWhite: '#ffffff',
  },
  {
    id: 'one-dark',
    name: 'One Dark Vivid',
    dotColor: '#61afef',
    background: '#1e222a',
    foreground: '#abb2bf',
    cursor: '#528bff',
    cursorAccent: '#1e222a',
    selectionBackground: 'rgba(62, 68, 82, 0.8)',
    black: '#282c34',
    red: '#e06c75',
    green: '#98c379',
    yellow: '#e5c07b',
    blue: '#61afef',
    magenta: '#c678dd',
    cyan: '#56b6c2',
    white: '#abb2bf',
    brightBlack: '#5c6370',
    brightRed: '#be5046',
    brightGreen: '#b1e08e',
    brightYellow: '#ebcb8b',
    brightBlue: '#73baff',
    brightMagenta: '#d68ff6',
    brightCyan: '#6cdad1',
    brightWhite: '#ffffff',
  },
  {
    id: 'monokai-pro',
    name: 'Monokai Pro',
    dotColor: '#ffd866',
    background: '#19181a',
    foreground: '#fcfcfa',
    cursor: '#ffd866',
    cursorAccent: '#19181a',
    selectionBackground: 'rgba(255, 216, 102, 0.25)',
    black: '#2d2a2e',
    red: '#ff6188',
    green: '#a9dc76',
    yellow: '#ffd866',
    blue: '#78dce8',
    magenta: '#ab9df2',
    cyan: '#78dce8',
    white: '#fcfcfa',
    brightBlack: '#727072',
    brightRed: '#ff7b9b',
    brightGreen: '#b9e68a',
    brightYellow: '#ffe085',
    brightBlue: '#90e4ee',
    brightMagenta: '#beaff7',
    brightCyan: '#90e4ee',
    brightWhite: '#ffffff',
  },
];

interface Tab {
  id: string;
  title: string;
  shell: string;
  connId: string;
  serverName: string;
  dockerContainerId?: string;
}

interface TabInstance {
  term: XTerm;
  fitAddon: FitAddon;
  searchAddon: SearchAddon;
  disposed: boolean;
  cleanup?: () => void;
}

export default function TerminalApp() {
  const connections = useConnectionStore(s => s.connections);
  const activeConnectionId = useConnectionStore(s => s.activeConnectionId) || 'default';
  const activeServer = connections.find(c => c.id === activeConnectionId);

  const [tabs, setTabs] = useState<Tab[]>([
    { 
      id: 'tab-1', 
      title: activeServer ? `${activeServer.name || activeServer.host}` : 'bash (1)', 
      shell: '/bin/bash',
      connId: activeConnectionId,
      serverName: activeServer?.name || activeServer?.host || 'server'
    }
  ]);
  const [activeTab, setActiveTab] = useState<string>('tab-1');
  const [showServerMenu, setShowServerMenu] = useState(false);
  const tabInstances = useRef<Map<string, TabInstance>>(new Map());
  const containersRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const initializingTabsRef = useRef<Set<string>>(new Set());
  const pendingInitialCommandsRef = useRef<Map<string, string>>(new Map());
  const [fontSize, setFontSize] = useState<number>(14);
  const fontSizeRef = useRef<number>(14);
  fontSizeRef.current = fontSize;

  // Tab Title Renaming state
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [tabTitleInput, setTabTitleInput] = useState<string>('');

  // Search & Find state
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchCaseSensitive, setSearchCaseSensitive] = useState(false);
  const [searchRegex, setSearchRegex] = useState(false);
  const [searchHasResults, setSearchHasResults] = useState(true);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Terminal Theme state & persistence
  const [themeId, setThemeId] = useState<string>(() => {
    return localStorage.getItem('sshdesktop_terminal_theme') || 'tokyo-night';
  });
  const [showThemeMenu, setShowThemeMenu] = useState(false);
  const currentTheme = TERMINAL_THEMES.find(t => t.id === themeId) || TERMINAL_THEMES[0];
  const themeRef = useRef<TerminalThemeConfig>(currentTheme);
  themeRef.current = currentTheme;

  // 4-Sided Margin / Padding state & persistence
  const [padding, setPadding] = useState<number>(() => {
    const saved = localStorage.getItem('sshdesktop_terminal_padding');
    return saved ? parseInt(saved, 10) : 16; // default 16px for comfortable margin
  });
  const [showMarginMenu, setShowMarginMenu] = useState(false);

  // Terminal Status Bar Footer visibility & persistence
  const [showFooter, setShowFooter] = useState<boolean>(() => {
    const saved = localStorage.getItem('sshdesktop_terminal_show_footer');
    return saved !== null ? saved === 'true' : true;
  });

  const terminalViewportRef = useRef<HTMLDivElement | null>(null);
  const [viewportDims, setViewportDims] = useState<{ width: number; height: number }>({ width: 800, height: 600 });

  // Adaptive padding: automatically clamp on short/small windows so the prompt has maximum rows
  const isCompactHeight = viewportDims.height > 0 && viewportDims.height < 320;
  const effectivePadding = isCompactHeight ? Math.min(padding, 4) : padding;

  const fitActiveTerminal = useCallback(() => {
    const inst = tabInstances.current.get(activeTab);
    if (inst && !inst.disposed) {
      try {
        inst.fitAddon.fit();
        if (inst.term.rows && inst.term.cols) {
          terminalResize(activeTab, inst.term.rows, inst.term.cols).catch(() => {});
        }
      } catch {}
    }
  }, [activeTab]);

  // Viewport resize observer to detect window resizing (drag handles, maximize, restore)
  useEffect(() => {
    if (!terminalViewportRef.current) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect) {
          const { width, height } = entry.contentRect;
          setViewportDims({ width, height });
        }
      }
      requestAnimationFrame(() => {
        fitActiveTerminal();
      });
    });

    ro.observe(terminalViewportRef.current);
    return () => ro.disconnect();
  }, [fitActiveTerminal]);

  const updateTheme = useCallback((newThemeId: string) => {
    setThemeId(newThemeId);
    localStorage.setItem('sshdesktop_terminal_theme', newThemeId);
    const targetTheme = TERMINAL_THEMES.find(t => t.id === newThemeId) || TERMINAL_THEMES[0];
    themeRef.current = targetTheme;
    tabInstances.current.forEach(inst => {
      if (!inst.disposed) {
        inst.term.options.theme = targetTheme;
      }
    });
  }, []);

  const updatePadding = useCallback((newPadding: number) => {
    setPadding(newPadding);
    localStorage.setItem('sshdesktop_terminal_padding', newPadding.toString());
    setTimeout(() => {
      tabInstances.current.forEach(inst => {
        if (!inst.disposed) {
          try {
            inst.fitAddon.fit();
          } catch {}
        }
      });
    }, 40);
  }, []);

  const updateZoom = useCallback((newSize: number) => {
    const clamped = Math.max(9, Math.min(32, newSize));
    setFontSize(clamped);
    fontSizeRef.current = clamped;
    tabInstances.current.forEach(inst => {
      if (!inst.disposed) {
        inst.term.options.fontSize = clamped;
        try {
          inst.fitAddon.fit();
        } catch {}
        requestAnimationFrame(() => {
          try {
            inst.fitAddon.fit();
          } catch {}
        });
      }
    });
  }, []);

  const handleFindNext = useCallback((query?: string) => {
    const q = query !== undefined ? query : searchQuery;
    if (!q) return;
    const inst = tabInstances.current.get(activeTab);
    if (inst && !inst.disposed) {
      const found = inst.searchAddon.findNext(q, {
        caseSensitive: searchCaseSensitive,
        regex: searchRegex,
        incremental: false,
      });
      setSearchHasResults(found);
    }
  }, [activeTab, searchQuery, searchCaseSensitive, searchRegex]);

  const handleFindPrev = useCallback((query?: string) => {
    const q = query !== undefined ? query : searchQuery;
    if (!q) return;
    const inst = tabInstances.current.get(activeTab);
    if (inst && !inst.disposed) {
      const found = inst.searchAddon.findPrevious(q, {
        caseSensitive: searchCaseSensitive,
        regex: searchRegex,
      });
      setSearchHasResults(found);
    }
  }, [activeTab, searchQuery, searchCaseSensitive, searchRegex]);

  const handleSearchChange = useCallback((val: string) => {
    setSearchQuery(val);
    const inst = tabInstances.current.get(activeTab);
    if (!val) {
      setSearchHasResults(true);
      inst?.searchAddon.clearDecorations();
      return;
    }
    if (inst && !inst.disposed) {
      const found = inst.searchAddon.findNext(val, {
        caseSensitive: searchCaseSensitive,
        regex: searchRegex,
        incremental: true,
      });
      setSearchHasResults(found);
    }
  }, [activeTab, searchCaseSensitive, searchRegex]);

  const saveTabRename = useCallback((id: string) => {
    const trimmed = tabTitleInput.trim();
    if (trimmed) {
      setTabs(prev => prev.map(t => t.id === id ? { ...t, title: trimmed } : t));
    }
    setEditingTabId(null);
  }, [tabTitleInput]);

  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; hasSelection: boolean } | null>(null);
  const [copiedNotice, setCopiedNotice] = useState(false);

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const inst = tabInstances.current.get(activeTab);
    const sel = inst?.term.getSelection() || '';
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      hasSelection: Boolean(sel && sel.trim().length > 0)
    });
  };

  useEffect(() => {
    const handleGlobalClick = () => setContextMenu(null);
    window.addEventListener('click', handleGlobalClick);
    return () => window.removeEventListener('click', handleGlobalClick);
  }, []);

  const handleCopySelection = () => {
    const inst = tabInstances.current.get(activeTab);
    const sel = inst?.term.getSelection();
    if (sel) {
      navigator.clipboard.writeText(sel);
      setCopiedNotice(true);
      setTimeout(() => setCopiedNotice(false), 2000);
    }
    setContextMenu(null);
  };

  const handlePasteClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        const bytes = Array.from(new TextEncoder().encode(text));
        await terminalWrite(activeTab, bytes);
      }
    } catch (err) {
      console.warn('Clipboard paste notice:', err);
    }
    setContextMenu(null);
  };

  const handleSelectAll = () => {
    const inst = tabInstances.current.get(activeTab);
    inst?.term.selectAll();
    setContextMenu(null);
  };

  const handleClearScreen = () => {
    const inst = tabInstances.current.get(activeTab);
    inst?.term.clear();
    const bytes = Array.from(new TextEncoder().encode('clear\r'));
    terminalWrite(activeTab, bytes).catch(() => {});
    setContextMenu(null);
  };

  const handleResetTerminal = () => {
    const inst = tabInstances.current.get(activeTab);
    inst?.term.reset();
    inst?.fitAddon.fit();
    setContextMenu(null);
  };

  // Listen to Tauri terminal-output events globally with cancellation protection
  useEffect(() => {
    let isCancelled = false;
    let unlistenFn: (() => void) | undefined;

    const handlePayload = (payload: any) => {
      if (!payload || !payload.terminal_id) return;
      const instance = tabInstances.current.get(payload.terminal_id);
      if (instance && !instance.disposed) {
        let decodedText = '';
        if (typeof payload.text === 'string') {
          decodedText = payload.text;
          instance.term.write(payload.text);
        } else if (payload.data) {
          let u8: Uint8Array;
          if (payload.data instanceof Uint8Array) {
            u8 = payload.data;
          } else if (Array.isArray(payload.data)) {
            u8 = new Uint8Array(payload.data);
          } else if (payload.data.buffer) {
            u8 = new Uint8Array(payload.data.buffer, payload.data.byteOffset || 0, payload.data.byteLength);
          } else {
            u8 = new Uint8Array(payload.data);
          }
          instance.term.write(u8);
          if (recordingRef.current?.active && recordingRef.current.tabId === payload.terminal_id) {
            try {
              decodedText = new TextDecoder('utf-8', { fatal: false }).decode(u8);
            } catch {
              decodedText = String.fromCharCode(...u8);
            }
          }
        }
        const rec = recordingRef.current;
        if (rec && rec.active && rec.tabId === payload.terminal_id && decodedText && rec.frames.length < 50000) {
          const elapsed = Math.max(0, (Date.now() - rec.startedAt) / 1000);
          rec.frames.push([Number(elapsed.toFixed(4)), 'o', decodedText]);
        }
      }
    };

    // 1. Web / DOM event listener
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

  // Cleanup all terminal sessions and instances when Terminal window unmounts
  useEffect(() => {
    return () => {
      tabInstances.current.forEach((inst, id) => {
        inst.disposed = true;
        inst.cleanup?.();
        try { inst.term.dispose(); } catch {}
        terminalClose(id).catch(() => {});
      });
      tabInstances.current.clear();
      initializingTabsRef.current.clear();
      containersRef.current.clear();
    };
  }, []);

  // Listen for environment variable sync events to immediately update active shells
  useEffect(() => {
    const handleEnvSync = (e: any) => {
      const { key, value, action } = e.detail || {};
      if (!key) return;
      const encoder = new TextEncoder();
      tabs.forEach(tab => {
        let cmd = '';
        if (action === 'delete') {
          cmd = `unset ${key}; hash -r\n`;
        } else {
          const escapedVal = (value || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
          cmd = `export ${key}="${escapedVal}"; hash -r\n`;
        }
        terminalWrite(tab.id, Array.from(encoder.encode(cmd))).catch(err => {
          console.warn('Failed to sync env to terminal tab:', err);
        });
      });
    };

    window.addEventListener('sshdesktop:env-sync', handleEnvSync);
    window.addEventListener('clouddesk:env-sync', handleEnvSync);
    return () => {
      window.removeEventListener('sshdesktop:env-sync', handleEnvSync);
      window.removeEventListener('clouddesk:env-sync', handleEnvSync);
    };
  }, [tabs]);

  const setupTabInstance = useCallback(async (tabId: string, el: HTMLDivElement) => {
    if (tabInstances.current.has(tabId) || initializingTabsRef.current.has(tabId)) {
      const inst = tabInstances.current.get(tabId);
      try {
        inst?.fitAddon.fit();
      } catch {}
      return;
    }
    initializingTabsRef.current.add(tabId);
    el.innerHTML = '';

    const term = new XTerm({
      cursorBlink: true,
      cursorStyle: 'block',
      scrollback: 10000,
      fontSize: fontSizeRef.current,
      fontFamily: "'JetBrains Mono', 'Fira Code', 'Consolas', monospace",
      theme: themeRef.current,
      allowTransparency: true,
      convertEol: true,
    });

    const fitAddon = new FitAddon();
    const searchAddon = new SearchAddon();
    term.loadAddon(fitAddon);
    term.loadAddon(searchAddon);
    term.loadAddon(new WebLinksAddon());

    term.open(el);
    try {
      fitAddon.fit();
    } catch {}
    setTimeout(() => {
      try {
        fitAddon.fit();
        if (term.cols && term.rows) {
          terminalResize(tabId, term.rows, term.cols).catch(() => {});
        }
      } catch {}
    }, 50);

    // Ctrl + Mouse Wheel Zoom (In / Out)
    const handleWheel = (e: WheelEvent) => {
      if (e.ctrlKey) {
        e.preventDefault();
        e.stopPropagation();
        if (e.deltaY < 0) {
          updateZoom(fontSizeRef.current + 1);
        } else if (e.deltaY > 0) {
          updateZoom(fontSizeRef.current - 1);
        }
      }
    };
    el.addEventListener('wheel', handleWheel, { passive: false, capture: true });

    // Keyboard Key Event Handler: Home / End command navigation, Copy/Paste, Search & Zoom
    term.attachCustomKeyEventHandler((e: KeyboardEvent) => {
      const isMac = navigator.platform?.toUpperCase().indexOf('MAC') >= 0;
      const isCmdOrCtrl = isMac ? e.metaKey : e.ctrlKey;

      // 1. Copy: Ctrl+C / Cmd+C / Ctrl+Shift+C when text is selected
      if ((isCmdOrCtrl || (e.ctrlKey && e.shiftKey)) && (e.key === 'c' || e.key === 'C')) {
        if (term.hasSelection()) {
          if (e.type === 'keydown') {
            const sel = term.getSelection();
            if (sel) {
              navigator.clipboard.writeText(sel).then(() => {
                setCopiedNotice(true);
                setTimeout(() => setCopiedNotice(false), 2000);
              }).catch(() => {});
            }
          }
          return false;
        }
        // When no text is selected, let Ctrl+C pass through as SIGINT interrupt
        return true;
      }

      // 2. Paste: Ctrl+V / Cmd+V / Ctrl+Shift+V
      if ((isCmdOrCtrl || (e.ctrlKey && e.shiftKey)) && (e.key === 'v' || e.key === 'V')) {
        if (e.type === 'keydown') {
          navigator.clipboard.readText().then(text => {
            if (text) {
              terminalWrite(tabId, Array.from(new TextEncoder().encode(text))).catch(() => {});
            }
          }).catch(err => {
            console.warn('Clipboard read notice:', err);
          });
        }
        return false;
      }

      // 3. Search / Find: Ctrl+F / Cmd+F
      if (isCmdOrCtrl && (e.key === 'f' || e.key === 'F')) {
        if (e.type === 'keydown') {
          setSearchOpen(prev => {
            const next = !prev;
            if (next) {
              setTimeout(() => searchInputRef.current?.focus(), 50);
            }
            return next;
          });
        }
        return false;
      }

      // 4. Select All: Ctrl+A / Cmd+A
      if (isCmdOrCtrl && (e.key === 'a' || e.key === 'A')) {
        if (e.type === 'keydown') {
          term.selectAll();
        }
        return false;
      }

      // Allow all standard navigation and cursor keys (ArrowUp, ArrowDown, ArrowLeft, ArrowRight,
      // Home, End, Delete, Tab, Enter) to be handled natively by xterm.js for 100% compliant
      // VT100/VT220 terminal emulation and proper bash readline / DECCKM cursor handling.

      // 5. Keyboard Zoom Shortcuts (Ctrl+Plus, Ctrl+Minus, Ctrl+0)
      if (e.ctrlKey && (e.key === '=' || e.key === '+' || e.key === 'Add')) {
        if (e.type === 'keydown') {
          updateZoom(fontSizeRef.current + 1);
        }
        return false;
      }
      if (e.ctrlKey && (e.key === '-' || e.key === '_' || e.key === 'Subtract')) {
        if (e.type === 'keydown') {
          updateZoom(fontSizeRef.current - 1);
        }
        return false;
      }
      if (e.ctrlKey && (e.key === '0' || e.key === 'NumPad0')) {
        if (e.type === 'keydown') {
          updateZoom(14);
        }
        return false;
      }
      if (e.ctrlKey && (e.key === 'b' || e.key === 'B')) {
        if (e.type === 'keydown') {
          setShowFooter(prev => {
            const next = !prev;
            localStorage.setItem('sshdesktop_terminal_show_footer', next.toString());
            return next;
          });
          setTimeout(fitActiveTerminal, 50);
        }
        return false;
      }
      return true;
    });

    const instance: TabInstance = {
      term,
      fitAddon,
      searchAddon,
      disposed: false,
      cleanup: () => {
        isDisposed = true;
        ro.disconnect();
        searchAddon.dispose();
        el.removeEventListener('wheel', handleWheel, { capture: true });
      },
    };
    let isDisposed = false;
    const ro = new ResizeObserver(() => {
      requestAnimationFrame(() => {
        if (!isDisposed && el.clientWidth > 0 && el.clientHeight > 0) {
          try {
            fitAddon.fit();
          } catch {}
        }
      });
    });
    ro.observe(el);

    tabInstances.current.set(tabId, instance);

    // Forward raw user keystrokes directly to PuTTY/plink PTY stream
    term.onData(data => {
      const encoder = new TextEncoder();
      const bytes = Array.from(encoder.encode(data));
      terminalWrite(tabId, bytes).catch(err => {
        console.warn('Terminal write notice:', err);
      });
    });

    // Resize event
    term.onResize(({ cols, rows }) => {
      terminalResize(tabId, rows, cols).catch(() => {});
    });

    // Create backend PTY session with actual fitted dimensions
    const tab = tabs.find(t => t.id === tabId);
    const connId = tab?.connId || activeConnectionId;
    const initialCols = term.cols && term.cols > 10 ? term.cols : 80;
    const initialRows = term.rows && term.rows > 5 ? term.rows : 24;
    try {
      await terminalCreate(connId, initialRows, initialCols, tabId);
      // Synchronize dimensions immediately to avoid 80x24 line wrap mismatch
      if (term.cols && term.rows) {
        terminalResize(tabId, term.rows, term.cols).catch(() => {});
      }
      // Backend PTY is confirmed ready - dispatch queued initial command if present
      const initialCmd = pendingInitialCommandsRef.current.get(tabId);
      if (initialCmd) {
        pendingInitialCommandsRef.current.delete(tabId);
        setTimeout(async () => {
          const encoder = new TextEncoder();
          const bytes = Array.from(encoder.encode(initialCmd));
          for (let attempt = 0; attempt < 4; attempt++) {
            try {
              await terminalWrite(tabId, bytes);
              break;
            } catch (e) {
              if (attempt === 3) console.warn('Failed to send initial tab command:', e);
              await new Promise(r => setTimeout(r, 250));
            }
          }
        }, 300);
      }
    } catch (err: any) {
      initializingTabsRef.current.delete(tabId);
      term.writeln(`\r\n\x1b[31m[Failed to initialize PTY: ${err?.message || err}]\x1b[0m\r\n`);
    }
  }, [tabs, activeConnectionId]);

  // Window resize handler
  useEffect(() => {
    const handleResize = () => {
      const activeInst = tabInstances.current.get(activeTab);
      try {
        activeInst?.fitAddon.fit();
      } catch {}
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [activeTab]);



  // Fit and focus on tab change
  useEffect(() => {
    const timer = setTimeout(() => {
      const activeInst = tabInstances.current.get(activeTab);
      try {
        activeInst?.fitAddon.fit();
        activeInst?.term.focus();
      } catch {}
    }, 40);
    return () => clearTimeout(timer);
  }, [activeTab]);



  // Execute external commands or directory requests sent to Terminal (e.g. Finder "Open Terminal Here")
  const pendingTerminalCommand = useEditorStore(s => s.pendingTerminalCommand);
  const clearTerminalCommand = useEditorStore(s => s.clearTerminalCommand);
  const pendingTerminalDir = useEditorStore(s => s.pendingTerminalDir);
  const clearPendingTerminalDir = useEditorStore(s => s.clearPendingTerminalDir);
  const isFirstMount = useRef(true);

  const addTab = (chosenConnId?: string, initialDir?: string) => {
    const newId = `tab-${Date.now()}`;
    const connId = chosenConnId || activeConnectionId || 'default';
    const s = connections.find(c => c.id === connId) || activeServer;
    const serverLabel = s?.name || s?.host || 'Server';
    const folderLabel = initialDir ? (initialDir === '/' ? '/' : initialDir.split('/').filter(Boolean).pop() || initialDir) : null;
    const nextNum = tabs.filter(t => t.connId === connId).length + 1;
    const title = folderLabel ? `${folderLabel} (${nextNum})` : `${serverLabel} (${nextNum})`;
    setTabs(prev => [
      ...prev,
      {
        id: newId,
        title,
        shell: '/bin/bash',
        connId,
        serverName: serverLabel
      }
    ]);
    setActiveTab(newId);
    setShowServerMenu(false);

    if (initialDir) {
      const cleanDir = initialDir.replace(/["$`\\]/g, '\\$&');
      pendingInitialCommandsRef.current.set(newId, `cd "${cleanDir}" && clear\n`);
    }
  };

  useEffect(() => {
    if (!pendingTerminalDir) return;
    const dir = pendingTerminalDir;
    clearPendingTerminalDir();

    if (isFirstMount.current && tabs.length === 1 && !tabInstances.current.has('tab-1')) {
      isFirstMount.current = false;
      const folderLabel = dir === '/' ? '/' : dir.split('/').filter(Boolean).pop() || dir;
      setTabs([{
        id: 'tab-1',
        title: `${folderLabel} (term)`,
        shell: '/bin/bash',
        connId: activeConnectionId,
        serverName: activeServer?.name || activeServer?.host || 'server'
      }]);
      const cleanDir = dir.replace(/["$`\\]/g, '\\$&');
      pendingInitialCommandsRef.current.set('tab-1', `cd "${cleanDir}" && clear\n`);
    } else {
      isFirstMount.current = false;
      addTab(activeConnectionId, dir);
    }
  }, [pendingTerminalDir, activeConnectionId, clearPendingTerminalDir]);

  useEffect(() => {
    if (!pendingTerminalCommand) return;
    const req = pendingTerminalCommand;
    clearTerminalCommand();

    const cmdStr = req.cmd.endsWith('\n') || req.cmd.endsWith('\r') ? req.cmd : req.cmd + '\n';

    // If a new tab is requested or if Terminal already has an active tab and newTab is specified
    if (req.newTab && (!isFirstMount.current || tabInstances.current.has('tab-1'))) {
      const newId = `tab-cmd-${Date.now()}`;
      const connId = activeConnectionId || 'default';
      const s = connections.find(c => c.id === connId) || activeServer;
      const serverLabel = s?.name || s?.host || 'Server';
      const tabTitle = req.title || 'terminal';

      pendingInitialCommandsRef.current.set(newId, cmdStr);

      setTabs(prev => [
        ...prev,
        {
          id: newId,
          title: tabTitle,
          shell: '/bin/bash',
          connId,
          serverName: serverLabel,
        }
      ]);
      setActiveTab(newId);
      return;
    }

    // If this is the initial mount and tab-1 has not connected yet:
    if (!tabInstances.current.has('tab-1')) {
      if (req.title) {
        setTabs(prev => prev.map(t => t.id === 'tab-1' ? { ...t, title: req.title! } : t));
      }
      pendingInitialCommandsRef.current.set('tab-1', cmdStr);
      return;
    }

    // Otherwise target activeTab with retries
    const targetTabId = activeTab;
    const sendWithRetry = async (attempts = 6) => {
      const encoder = new TextEncoder();
      const bytes = Array.from(encoder.encode(cmdStr));
      for (let i = 0; i < attempts; i++) {
        try {
          await terminalWrite(targetTabId, bytes);
          return;
        } catch (err) {
          if (i === attempts - 1) {
            console.warn('Failed terminalWrite after retries:', err);
          }
          await new Promise(r => setTimeout(r, 250));
        }
      }
    };
    sendWithRetry();
  }, [pendingTerminalCommand, activeTab, activeConnectionId, clearTerminalCommand, connections, activeServer]);

  // Also listen for direct window event dispatch for terminal commands
  useEffect(() => {
    const handleRunCmdEvent = (e: any) => {
      const detail = e.detail;
      if (!detail || !detail.cmd) return;
      const cmdStr = detail.cmd.endsWith('\n') || detail.cmd.endsWith('\r') ? detail.cmd : detail.cmd + '\n';
      if (detail.newTab) {
        const newId = `tab-cmd-${Date.now()}`;
        const connId = activeConnectionId || 'default';
        const s = connections.find(c => c.id === connId) || activeServer;
        const serverLabel = s?.name || s?.host || 'Server';
        const tabTitle = detail.title || 'terminal';
        pendingInitialCommandsRef.current.set(newId, cmdStr);
        setTabs(prev => [
          ...prev,
          {
            id: newId,
            title: tabTitle,
            shell: '/bin/bash',
            connId,
            serverName: serverLabel,
          }
        ]);
        setActiveTab(newId);
      } else {
        const encoder = new TextEncoder();
        terminalWrite(activeTab, Array.from(encoder.encode(cmdStr))).catch(() => {});
      }
    };

    window.addEventListener('sshdesktop:terminal-run-command', handleRunCmdEvent);
    window.addEventListener('clouddesk:terminal-run-command', handleRunCmdEvent);
    return () => {
      window.removeEventListener('sshdesktop:terminal-run-command', handleRunCmdEvent);
      window.removeEventListener('clouddesk:terminal-run-command', handleRunCmdEvent);
    };
  }, [activeTab, activeConnectionId, connections, activeServer]);

  const pendingDockerTerminal = useEditorStore(s => s.pendingDockerTerminal);
  const clearPendingDockerTerminal = useEditorStore(s => s.clearPendingDockerTerminal);

  useEffect(() => {
    if (!pendingDockerTerminal) return;
    const req = pendingDockerTerminal;
    clearPendingDockerTerminal();

    // Check if an existing tab is already running this container
    const existing = tabs.find(t => t.dockerContainerId === req.containerId);
    if (existing) {
      setActiveTab(existing.id);
      setTimeout(() => {
        const inst = tabInstances.current.get(existing.id);
        inst?.term.focus();
      }, 50);
      return;
    }

    const newId = `tab-docker-${Date.now()}`;
    const connId = activeConnectionId || 'default';
    const s = connections.find(c => c.id === connId) || activeServer;
    const serverLabel = s?.name || s?.host || 'Server';
    const execCmd = req.initialCmd || `docker exec -it ${req.containerId} sh -c "if command -v bash >/dev/null 2>&1; then exec bash; else exec sh; fi"\n`;

    // Queue command for execution right after terminalCreate finishes
    pendingInitialCommandsRef.current.set(newId, execCmd);

    setTabs(prev => [
      ...prev,
      {
        id: newId,
        title: `🐳 ${req.containerName}`,
        shell: 'docker exec',
        connId,
        serverName: serverLabel,
        dockerContainerId: req.containerId,
      }
    ]);
    setActiveTab(newId);
  }, [pendingDockerTerminal, tabs, activeConnectionId, clearPendingDockerTerminal, connections, activeServer]);

  const removeTab = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (tabs.length === 1) return;

    if (recordingRef.current?.tabId === id) {
      recordingRef.current = null;
      setRecordingActive(false);
    }

    terminalClose(id).catch(() => {});
    initializingTabsRef.current.delete(id);
    pendingInitialCommandsRef.current.delete(id);
    const inst = tabInstances.current.get(id);
    if (inst) {
      inst.disposed = true;
      inst.cleanup?.();
      inst.term.dispose();
      tabInstances.current.delete(id);
    }
    containersRef.current.delete(id);

    const remaining = tabs.filter(t => t.id !== id);
    setTabs(remaining);
    if (activeTab === id) {
      setActiveTab(remaining[remaining.length - 1].id);
    }
  };

  const sendQuickCommand = (cmd: string) => {
    const encoder = new TextEncoder();
    const bytes = Array.from(encoder.encode(cmd + '\n'));
    terminalWrite(activeTab, bytes);
    const inst = tabInstances.current.get(activeTab);
    inst?.term.focus();
  };

  const [recordingActive, setRecordingActive] = useState(false);
  const recordingRef = useRef<{ active: boolean; tabId: string; startedAt: number; frames: Array<[number, 'o', string]> } | null>(null);
  const [showRecordingsModal, setShowRecordingsModal] = useState(false);
  const [recordingsCount, setRecordingsCount] = useState<number>(0);

  const refreshRecordingsCount = useCallback(async () => {
    try {
      const list = await recordingsList();
      setRecordingsCount(Array.isArray(list) ? list.length : 0);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    refreshRecordingsCount();
  }, [refreshRecordingsCount]);

  const handleToggleRecording = async () => {
    const inst = tabInstances.current.get(activeTab);
    if (!recordingActive) {
      const initBanner = '\r\n\x1b[1;35m--- [Session Recording Active - asciicast v2] ---\x1b[0m\r\n';
      recordingRef.current = { 
        active: true, 
        tabId: activeTab, 
        startedAt: Date.now(), 
        frames: [[0, 'o', initBanner]] 
      };
      setRecordingActive(true);
      inst?.term.writeln(initBanner);
      return;
    }
    const rec = recordingRef.current;
    recordingRef.current = null;
    setRecordingActive(false);
    if (!rec || rec.frames.length === 0) {
      inst?.term.writeln('\r\n\x1b[33m[Audit Recording Stopped - no output captured]\x1b[0m\r\n');
      return;
    }
    const currentTab = tabs.find(t => t.id === activeTab);
    const conn = connections.find(c => c.id === (currentTab?.connId || activeConnectionId));
    const hostLabel = conn?.name || conn?.host || 'localhost';
    const header = JSON.stringify({
      version: 2,
      width: inst?.term.cols || 80,
      height: inst?.term.rows || 24,
      timestamp: Math.floor(rec.startedAt / 1000),
      title: `SSH Session - ${hostLabel}`,
    });
    const castContent = [header, ...rec.frames.map(f => JSON.stringify(f))].join('\n') + '\n';
    try {
      const saved = await recordingsSave(`SSH Session (${hostLabel})`, hostLabel, castContent);
      const byteCount = saved?.bytes ?? castContent.length;
      const recId = saved?.id ? saved.id.slice(0, 8) : 'done';
      inst?.term.writeln(`\r\n\x1b[32m[Session recording saved cleanly (${byteCount} bytes, id=${recId})]\x1b[0m`);
      inst?.term.writeln(`\x1b[36m[Tip: Click 'Recordings' in the toolbar to play or export session recordings]\x1b[0m\r\n`);
      refreshRecordingsCount();
      setShowRecordingsModal(true);
    } catch (err: any) {
      inst?.term.writeln(`\r\n\x1b[31m[Failed saving recording: ${err?.message || err}]\x1b[0m\r\n`);
    }
  };

  const handleReconnectTab = async () => {
    const inst = tabInstances.current.get(activeTab);
    if (!inst || inst.disposed) return;
    const currentTab = tabs.find(t => t.id === activeTab);
    const connId = currentTab?.connId || activeConnectionId;
    inst.term.writeln('\r\n\x1b[33m[Reconnecting SSH PTY session...]\x1b[0m');
    try {
      await terminalClose(activeTab).catch(() => {});
      const cols = inst.term.cols && inst.term.cols > 10 ? inst.term.cols : 80;
      const rows = inst.term.rows && inst.term.rows > 5 ? inst.term.rows : 24;
      await terminalCreate(connId, rows, cols, activeTab);
      inst.fitAddon.fit();
      inst.term.writeln('\x1b[32m[SSH PTY session reconnected cleanly]\x1b[0m\r\n');
      inst.term.focus();
    } catch (err: any) {
      inst.term.writeln(`\x1b[31m[Reconnect failed: ${err?.message || err}]\x1b[0m\r\n`);
    }
  };

  const handleLaunchPutty = async () => {
    const currentTab = tabs.find(t => t.id === activeTab);
    const connId = currentTab?.connId || activeConnectionId;
    try {
      if (!isTauri()) { alert('Native PuTTY launch requires the SSH Desktop Windows application; use the built-in browser SSH terminal here.'); return; }
      await sshLaunchPutty(connId);
    } catch (err: any) {
      alert(`Could not launch PuTTY: ${err?.message || err}`);
    }
  };

  return (
    <div className="flex flex-col h-full bg-[#14141e] text-gray-200 select-none">
      {/* macOS Terminal Tab Bar & Quick Tools */}
      <div className="flex items-center justify-between bg-[#11111a] border-b border-white/[0.08] px-2 pt-1.5 space-x-1 shrink-0 overflow-x-auto no-scrollbar gap-2">
        <div className="flex items-center space-x-1 overflow-x-auto no-scrollbar shrink-0">
          {tabs.map(tab => (
            <div
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              onDoubleClick={() => {
                setEditingTabId(tab.id);
                setTabTitleInput(tab.title);
              }}
              className={`flex items-center space-x-2 px-3 py-1.5 rounded-t-xl text-xs font-mono transition-colors cursor-pointer group shrink-0 ${
                activeTab === tab.id
                  ? 'bg-[#14141e] text-blue-400 font-semibold border-t-2 border-t-blue-500 shadow-sm'
                  : 'text-gray-400 hover:bg-white/[0.05] hover:text-gray-200'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0 animate-pulse" />
              <TerminalIcon className="w-3.5 h-3.5" />
              {editingTabId === tab.id ? (
                <input
                  type="text"
                  value={tabTitleInput}
                  onChange={e => setTabTitleInput(e.target.value)}
                  onBlur={() => saveTabRename(tab.id)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') saveTabRename(tab.id);
                    if (e.key === 'Escape') setEditingTabId(null);
                  }}
                  autoFocus
                  onClick={e => e.stopPropagation()}
                  className="bg-black/60 text-white border border-blue-500 rounded px-1.5 py-0.5 text-xs outline-none w-28 font-mono"
                />
              ) : (
                <span className="truncate max-w-[130px]" title="Double-click to rename tab">{tab.title}</span>
              )}
              {tabs.length > 1 && (
                <button
                  onClick={(e) => removeTab(tab.id, e)}
                  className="opacity-0 group-hover:opacity-100 hover:bg-white/20 p-0.5 rounded transition-opacity"
                  title="Close Tab"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          ))}

          <div className="relative shrink-0">
            <div className="flex items-center bg-white/[0.04] rounded-lg">
              <button
                onClick={() => addTab()}
                className="p-1.5 hover:bg-white/[0.08] rounded-l-lg text-gray-400 hover:text-white transition-colors"
                title="New Terminal Tab (Ctrl+T)"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
              {connections.length > 1 && (
                <button
                  onClick={() => setShowServerMenu(!showServerMenu)}
                  className="p-1.5 hover:bg-white/[0.08] rounded-r-lg text-gray-400 hover:text-white border-l border-white/10"
                  title="Select Server for New Tab"
                >
                  <ChevronDown className="w-3 h-3" />
                </button>
              )}
            </div>

            {showServerMenu && (
              <div 
                className="absolute left-0 top-8 bg-[#1e1e2e] border border-white/15 rounded-xl shadow-2xl py-1 z-50 text-xs w-52 font-sans"
                onClick={() => setShowServerMenu(false)}
              >
                <div className="px-3 py-1 text-[10px] uppercase font-bold text-gray-400 tracking-wider">
                  Open Tab On Server
                </div>
                {connections.map(c => (
                  <div
                    key={c.id}
                    onClick={() => addTab(c.id)}
                    className="px-3 py-1.5 hover:bg-blue-600 hover:text-white cursor-pointer flex items-center space-x-2"
                  >
                    <Server className="w-3.5 h-3.5" />
                    <span className="truncate">{c.name || c.host}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Quick Commands & PuTTY Launcher */}
        <div className="flex items-center space-x-1.5 pb-1 shrink-0">
          <button
            onClick={() => void handleToggleRecording()}
            className={`px-2.5 py-1 border rounded-lg text-xs font-mono flex items-center space-x-1 transition-colors cursor-pointer ${
              recordingActive
                ? 'bg-rose-600/30 hover:bg-rose-600/40 text-rose-200 border-rose-500/40 animate-pulse'
                : 'bg-white/5 hover:bg-white/10 text-gray-300 border-white/10'
            }`}
            title="Record terminal session as audit-ready asciicast v2 (.cast)"
          >
            <Activity className="w-3.5 h-3.5" />
            <span>{recordingActive ? 'Stop Rec' : 'Record'}</span>
          </button>

          <button
            onClick={() => setShowRecordingsModal(true)}
            className="px-2.5 py-1 bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white border border-white/10 rounded-lg text-xs font-mono flex items-center space-x-1.5 transition-colors cursor-pointer"
            title="View, play back, and export saved terminal session recordings"
          >
            <Film className="w-3.5 h-3.5 text-blue-400" />
            <span>Recordings</span>
            {recordingsCount > 0 && (
              <span className="px-1.5 py-0.2 bg-blue-500/30 text-blue-300 border border-blue-400/30 rounded-full text-[10px] font-semibold leading-none">
                {recordingsCount}
              </span>
            )}
          </button>

          <button
            onClick={() => void handleReconnectTab()}
            className="px-2.5 py-1 bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/20 rounded-lg text-xs font-mono flex items-center space-x-1 transition-colors cursor-pointer"
            title="Reconnect active PTY session cleanly"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Reconnect</span>
          </button>
          <button
            onClick={() => sendQuickCommand('sudo su -')}
            className="hidden sm:flex px-2.5 py-1 bg-red-500/10 hover:bg-red-500/20 text-red-300 border border-red-500/20 rounded-lg text-xs font-mono items-center space-x-1 transition-colors"
            title="Switch to Root Shell (sudo su -)"
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>sudo su -</span>
          </button>

          <button
            onClick={() => sendQuickCommand('top')}
            className="hidden md:flex px-2.5 py-1 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 border border-cyan-500/20 rounded-lg text-xs font-mono items-center space-x-1 transition-colors"
            title="Interactive Live Process Monitor (top)"
          >
            <Activity className="w-3.5 h-3.5" />
            <span>top</span>
          </button>

          <button
            onClick={() => sendQuickCommand("alias ls='ls --color=auto' grep='grep --color=auto' ll='ls -la --color=auto' 2>/dev/null; export TERM=xterm-256color COLORTERM=truecolor CLICOLOR=1; echo -e '\\033[1;32m✓ Full 256-Color & TrueColor Activated!\\033[0m'")}
            className="hidden lg:flex px-2.5 py-1 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/25 rounded-lg text-xs font-mono items-center space-x-1 transition-colors cursor-pointer"
            title="Enable full 256-color, truecolor, and colorful ls/grep command outputs in remote shell"
          >
            <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
            <span>Colorize</span>
          </button>

          {/* Find in Terminal (Ctrl+F) */}
          <button
            onClick={() => {
              setSearchOpen(prev => {
                const next = !prev;
                if (next) {
                  setTimeout(() => searchInputRef.current?.focus(), 50);
                } else {
                  tabInstances.current.get(activeTab)?.searchAddon.clearDecorations();
                }
                return next;
              });
            }}
            className={`px-2 py-1 border rounded-lg text-xs font-mono flex items-center space-x-1 transition-colors cursor-pointer ${
              searchOpen 
                ? 'bg-blue-600 text-white border-blue-500 shadow-sm' 
                : 'bg-white/5 hover:bg-white/10 text-gray-300 border-white/10'
            }`}
            title="Find in Terminal (Ctrl+F)"
          >
            <Search className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Find</span>
          </button>

          {isTauri() && (
            <button
              onClick={handleLaunchPutty}
              className="px-2.5 py-1 bg-blue-500/15 hover:bg-blue-500/25 text-blue-300 border border-blue-500/20 rounded-lg text-xs font-mono flex items-center space-x-1 transition-colors"
              title="Launch Standalone PuTTY Window with Auto-Login"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>PuTTY</span>
            </button>
          )}

          {/* Toggle Status Bar / Footer */}
          <button
            onClick={() => {
              const next = !showFooter;
              setShowFooter(next);
              localStorage.setItem('sshdesktop_terminal_show_footer', next.toString());
              setTimeout(fitActiveTerminal, 50);
            }}
            className={`p-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
              showFooter 
                ? 'text-blue-400 bg-white/10 hover:bg-white/15' 
                : 'text-gray-400 hover:text-white hover:bg-white/10'
            }`}
            title={showFooter ? "Hide Status Bar Footer (Ctrl+B / Click)" : "Show Status Bar Footer (Ctrl+B / Click)"}
          >
            <PanelBottomClose className="w-3.5 h-3.5" />
          </button>

          {/* Clear Terminal Screen Button */}
          <button
            onClick={handleClearScreen}
            className="px-2.5 py-1 bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white border border-white/10 rounded-lg text-xs font-mono flex items-center space-x-1.5 transition-colors cursor-pointer"
            title="Clear Terminal Screen (clear & reset buffer)"
          >
            <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden sm:inline">Clear</span>
          </button>
        </div>
      </div>

      {/* Terminal Viewports Container - Each tab keeps its DOM alive! */}
      <div 
        ref={terminalViewportRef}
        className="flex-1 relative overflow-hidden terminal-app"
        style={{ backgroundColor: currentTheme.background }}
        onContextMenu={handleContextMenu}
        onClick={() => {
          if (showThemeMenu) setShowThemeMenu(false);
          if (showMarginMenu) setShowMarginMenu(false);
          if (showServerMenu) setShowServerMenu(false);
        }}
      >
        {/* Floating Search / Find Bar */}
        {searchOpen && (
          <div 
            className="absolute top-2 right-4 z-30 flex items-center space-x-1.5 bg-[#1e1e2e]/95 backdrop-blur-md border border-white/20 rounded-xl px-2.5 py-1.5 shadow-2xl text-xs"
            onClick={e => e.stopPropagation()}
          >
            <Search className="w-3.5 h-3.5 text-gray-400" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={e => handleSearchChange(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  if (e.shiftKey) handleFindPrev();
                  else handleFindNext();
                } else if (e.key === 'Escape') {
                  setSearchOpen(false);
                  tabInstances.current.get(activeTab)?.searchAddon.clearDecorations();
                  tabInstances.current.get(activeTab)?.term.focus();
                }
              }}
              placeholder="Find in terminal..."
              className={`bg-black/40 text-white placeholder-gray-500 border rounded px-2 py-1 text-xs outline-none w-44 font-mono ${
                !searchHasResults && searchQuery ? 'border-rose-500 text-rose-300' : 'border-white/10 focus:border-blue-500'
              }`}
            />
            {!searchHasResults && searchQuery && (
              <span className="text-[10px] text-rose-400 font-mono">0 results</span>
            )}
            <button
              onClick={() => handleFindPrev()}
              className="p-1 hover:bg-white/10 rounded text-gray-400 hover:text-white transition-colors"
              title="Previous Match (Shift+Enter)"
            >
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => handleFindNext()}
              className="p-1 hover:bg-white/10 rounded text-gray-400 hover:text-white transition-colors"
              title="Next Match (Enter)"
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => {
                const nextCase = !searchCaseSensitive;
                setSearchCaseSensitive(nextCase);
                if (searchQuery) {
                  const inst = tabInstances.current.get(activeTab);
                  inst?.searchAddon.findNext(searchQuery, { caseSensitive: nextCase, regex: searchRegex });
                }
              }}
              className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold transition-colors ${
                searchCaseSensitive ? 'bg-blue-600 text-white' : 'bg-white/5 text-gray-400 hover:text-gray-200'
              }`}
              title="Match Case (Aa)"
            >
              Aa
            </button>
            <button
              onClick={() => {
                const nextRegex = !searchRegex;
                setSearchRegex(nextRegex);
                if (searchQuery) {
                  const inst = tabInstances.current.get(activeTab);
                  inst?.searchAddon.findNext(searchQuery, { caseSensitive: searchCaseSensitive, regex: nextRegex });
                }
              }}
              className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold transition-colors ${
                searchRegex ? 'bg-blue-600 text-white' : 'bg-white/5 text-gray-400 hover:text-gray-200'
              }`}
              title="Use Regular Expression (.*)"
            >
              .*
            </button>
            <button
              onClick={() => {
                setSearchOpen(false);
                tabInstances.current.get(activeTab)?.searchAddon.clearDecorations();
                tabInstances.current.get(activeTab)?.term.focus();
              }}
              className="p-1 hover:bg-white/10 rounded text-gray-400 hover:text-white transition-colors"
              title="Close Search (Escape)"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {tabs.map(tab => {
          const isActive = activeTab === tab.id;
          return (
            <div
              key={tab.id}
              className="absolute inset-0 select-text"
              style={{ 
                display: isActive ? 'block' : 'none',
                backgroundColor: currentTheme.background,
              }}
              onClick={() => {
                tabInstances.current.get(tab.id)?.term.focus();
              }}
            >
              <div
                ref={el => {
                  if (el) {
                    containersRef.current.set(tab.id, el);
                    setupTabInstance(tab.id, el);
                  }
                }}
                className="w-full h-full"
                style={{ 
                  position: 'absolute',
                  top: `${effectivePadding}px`,
                  bottom: `${effectivePadding}px`,
                  left: `${effectivePadding}px`,
                  right: `${effectivePadding}px`,
                  width: `calc(100% - ${effectivePadding * 2}px)`,
                  height: `calc(100% - ${effectivePadding * 2}px)`,
                  padding: 0,
                  margin: 0,
                  overflow: 'hidden',
                  backgroundColor: currentTheme.background,
                }}
              />
            </div>
          );
        })}
      </div>

      {/* Terminal Status Bar (Footer) */}
      {showFooter && (
        <div className="h-6 min-h-[24px] max-h-[24px] bg-[#0f0f18] border-t border-white/[0.08] px-2.5 flex items-center justify-between text-[11px] font-mono text-gray-400 shrink-0 relative select-none overflow-hidden whitespace-nowrap z-10">
          <div className="flex items-center space-x-2.5 overflow-hidden whitespace-nowrap shrink min-w-0">
            <span className="flex items-center space-x-1.5 text-emerald-400 shrink-0" title="PuTTY-Grade Raw PTY Engine">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
              <span className="hidden sm:inline">PuTTY Raw PTY</span>
            </span>
            <span className="text-cyan-400 font-semibold hidden md:flex items-center space-x-1 shrink-0" title="Full TrueColor / 256color support">
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 shrink-0" />
              <span>TrueColor</span>
            </span>
            <span className="hidden lg:inline text-gray-500 shrink-0">UTF-8</span>
            <span className="text-gray-500 hidden xl:inline shrink-0">Session: {activeTab}</span>
          </div>

          <div className="flex items-center space-x-1.5 shrink-0 ml-auto">
            {/* Theme Selector Popover */}
            <div className="relative">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setShowThemeMenu(!showThemeMenu);
                  setShowMarginMenu(false);
                }}
                className="flex items-center space-x-1 bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] rounded px-1.5 py-0.5 text-gray-300 transition-colors cursor-pointer text-[10px]"
                title="Change Terminal Color Theme"
              >
                <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: currentTheme.dotColor }} />
                <span className="hidden sm:inline truncate max-w-[80px]">{currentTheme.name}</span>
                <ChevronDown className="w-2.5 h-2.5 text-gray-400 shrink-0" />
              </button>

              {showThemeMenu && (
                <div 
                  className="absolute right-0 bottom-7 bg-[#1e1e2e] border border-white/15 rounded-xl shadow-2xl py-1 z-50 text-xs w-48 font-sans"
                  onClick={e => e.stopPropagation()}
                >
                  <div className="px-3 py-1 text-[10px] uppercase font-bold text-gray-400 tracking-wider">
                    Color Themes
                  </div>
                  {TERMINAL_THEMES.map(t => (
                    <button
                      key={t.id}
                      onClick={() => {
                        updateTheme(t.id);
                        setShowThemeMenu(false);
                      }}
                      className={`w-full text-left px-3 py-1.5 hover:bg-blue-600/30 hover:text-white cursor-pointer flex items-center justify-between transition-colors ${
                        themeId === t.id ? 'text-blue-400 font-semibold bg-white/[0.05]' : 'text-gray-300'
                      }`}
                    >
                      <div className="flex items-center space-x-2">
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: t.dotColor }} />
                        <span className="text-xs">{t.name}</span>
                      </div>
                      {themeId === t.id && <Check className="w-3.5 h-3.5 text-blue-400" />}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Margin / Padding Selector Popover */}
            <div className="relative">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setShowMarginMenu(!showMarginMenu);
                  setShowThemeMenu(false);
                }}
                className="flex items-center space-x-1 bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] rounded px-1.5 py-0.5 text-gray-300 transition-colors cursor-pointer text-[10px]"
                title="Terminal 4-Side Margins (Padding)"
              >
                <span>Margin: {padding}px</span>
                <ChevronDown className="w-2.5 h-2.5 text-gray-400 shrink-0" />
              </button>

              {showMarginMenu && (
                <div 
                  className="absolute right-0 bottom-7 bg-[#1e1e2e] border border-white/15 rounded-xl shadow-2xl py-1 z-50 text-xs w-44 font-sans"
                  onClick={e => e.stopPropagation()}
                >
                  <div className="px-3 py-1 text-[10px] uppercase font-bold text-gray-400 tracking-wider">
                    4-Side Margin
                  </div>
                  {[
                    { label: 'Comfortable (16px)', val: 16 },
                    { label: 'Spacious (20px)', val: 20 },
                    { label: 'Balanced (12px)', val: 12 },
                    { label: 'Compact (8px)', val: 8 },
                    { label: 'Ultra-Compact (4px)', val: 4 },
                    { label: 'Zero Margin (0px)', val: 0 },
                  ].map(opt => (
                    <button
                      key={opt.val}
                      onClick={() => {
                        updatePadding(opt.val);
                        setShowMarginMenu(false);
                      }}
                      className={`w-full text-left px-3 py-1.5 hover:bg-blue-600/30 hover:text-white cursor-pointer flex items-center justify-between transition-colors ${
                        padding === opt.val ? 'text-blue-400 font-semibold bg-white/[0.05]' : 'text-gray-300'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {padding === opt.val && <Check className="w-3.5 h-3.5 text-blue-400" />}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Font Zoom Indicator & Controls */}
            <div className="flex items-center bg-white/[0.04] border border-white/[0.08] rounded px-1 py-0.5 space-x-0.5 text-gray-300">
              <button
                onClick={() => updateZoom(fontSizeRef.current - 1)}
                className="hover:text-white transition-colors cursor-pointer p-0.5"
                title="Zoom out (Ctrl + - or Ctrl + Scroll Down)"
              >
                <ZoomOut className="w-3 h-3 text-gray-400 hover:text-white" />
              </button>
              <button
                onClick={() => updateZoom(14)}
                className="hover:text-blue-400 transition-colors cursor-pointer text-[10px] font-mono px-1 hover:bg-white/[0.06] rounded"
                title="Reset zoom to 100% / 14px (Ctrl + 0 or Click)"
              >
                {fontSize}px
              </button>
              <button
                onClick={() => updateZoom(fontSizeRef.current + 1)}
                className="hover:text-white transition-colors cursor-pointer p-0.5"
                title="Zoom in (Ctrl + + or Ctrl + Scroll Up)"
              >
                <ZoomIn className="w-3 h-3 text-blue-400 hover:text-blue-300" />
              </button>
            </div>

            <span className="hidden md:inline truncate max-w-[120px] text-[10px]">
              {activeServer?.username || 'root'}@{activeServer?.host || 'server'}
            </span>
            <span className="hidden lg:inline text-[10px] text-gray-500">/bin/bash</span>

            {/* Close footer button */}
            <button
              onClick={() => {
                setShowFooter(false);
                localStorage.setItem('sshdesktop_terminal_show_footer', 'false');
                setTimeout(fitActiveTerminal, 50);
              }}
              className="p-0.5 hover:text-white hover:bg-white/10 rounded transition-colors text-gray-400 cursor-pointer"
              title="Hide Status Bar / Footer (Ctrl+B to restore)"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        </div>
      )}

      {/* Floating Terminal Context Menu */}
      {contextMenu && (
        <PortalContextMenu 
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={() => setContextMenu(null)}
          className="w-52 bg-[#181825]/95 backdrop-blur-xl border border-white/15 rounded-xl shadow-[0_15px_50px_rgba(0,0,0,0.6)] py-1.5 text-xs text-gray-200 select-none font-sans"
        >
          {contextMenu.hasSelection && (
            <button
              onClick={handleCopySelection}
              className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center justify-between text-left transition-colors cursor-pointer"
            >
              <div className="flex items-center space-x-2">
                <Copy className="w-3.5 h-3.5 text-blue-400" />
                <span>Copy Selection</span>
              </div>
              <span className="text-[10px] text-gray-400 font-mono">Ctrl+C</span>
            </button>
          )}

          <button
            onClick={handlePasteClipboard}
            className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center justify-between text-left transition-colors cursor-pointer"
          >
            <div className="flex items-center space-x-2">
              <Clipboard className="w-3.5 h-3.5 text-emerald-400" />
              <span>Paste from Clipboard</span>
            </div>
            <span className="text-[10px] text-gray-400 font-mono">Ctrl+V</span>
          </button>

          <button
            onClick={handleSelectAll}
            className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center justify-between text-left transition-colors cursor-pointer"
          >
            <div className="flex items-center space-x-2">
              <CornerDownLeft className="w-3.5 h-3.5 text-gray-400" />
              <span>Select All</span>
            </div>
            <span className="text-[10px] text-gray-400 font-mono">Ctrl+A</span>
          </button>

          <button
            onClick={() => {
              setContextMenu(null);
              setSearchOpen(true);
              setTimeout(() => searchInputRef.current?.focus(), 50);
            }}
            className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center justify-between text-left transition-colors cursor-pointer"
          >
            <div className="flex items-center space-x-2">
              <Search className="w-3.5 h-3.5 text-blue-400" />
              <span>Find in Terminal</span>
            </div>
            <span className="text-[10px] text-gray-400 font-mono">Ctrl+F</span>
          </button>

          <button
            onClick={() => {
              const currentTab = tabs.find(t => t.id === activeTab);
              if (currentTab) {
                setEditingTabId(currentTab.id);
                setTabTitleInput(currentTab.title);
              }
              setContextMenu(null);
            }}
            className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center space-x-2 text-left transition-colors cursor-pointer"
          >
            <Edit3 className="w-3.5 h-3.5 text-amber-400" />
            <span>Rename Active Tab...</span>
          </button>

          <div className="my-1 border-t border-white/10 mx-2" />

          <button
            onClick={handleClearScreen}
            className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center space-x-2 text-left transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5 text-amber-400" />
            <span>Clear Screen (clear)</span>
          </button>

          <button
            onClick={handleResetTerminal}
            className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center space-x-2 text-left transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-cyan-400" />
            <span>Reset & Redraw</span>
          </button>

          <button
            onClick={() => {
              const next = !showFooter;
              setShowFooter(next);
              localStorage.setItem('sshdesktop_terminal_show_footer', next.toString());
              setTimeout(fitActiveTerminal, 50);
              setContextMenu(null);
            }}
            className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center justify-between text-left transition-colors cursor-pointer"
          >
            <div className="flex items-center space-x-2">
              <PanelBottomClose className="w-3.5 h-3.5 text-blue-400" />
              <span>{showFooter ? 'Hide Status Footer' : 'Show Status Footer'}</span>
            </div>
            <span className="text-[10px] text-gray-400 font-mono">Ctrl+B</span>
          </button>

          <div className="my-1 border-t border-white/10 mx-2" />

          <button
            onClick={() => { addTab(); setContextMenu(null); }}
            className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center space-x-2 text-left transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-emerald-400" />
            <span>New Terminal Tab</span>
          </button>

          {isTauri() && (
            <button
              onClick={() => { handleLaunchPutty(); setContextMenu(null); }}
              className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center space-x-2 text-left transition-colors cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5 text-blue-400" />
              <span>Launch Standalone PuTTY</span>
            </button>
          )}
        </PortalContextMenu>
      )}

      {/* Copy Toast */}
      {copiedNotice && (
        <div className="absolute bottom-10 right-4 bg-emerald-600/90 text-white px-3 py-1.5 rounded-lg shadow-xl text-xs flex items-center space-x-2 backdrop-blur-md animate-in fade-in slide-in-from-bottom-2 select-none z-[99999]">
          <Check className="w-3.5 h-3.5" />
          <span>Copied to clipboard!</span>
        </div>
      )}

      {/* Terminal Session Recordings Player & Audit Modal */}
      <TerminalRecordingsModal
        isOpen={showRecordingsModal}
        onClose={() => {
          setShowRecordingsModal(false);
          refreshRecordingsCount();
        }}
      />
    </div>
  );
}

