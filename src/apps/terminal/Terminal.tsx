import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { SearchAddon } from '@xterm/addon-search';
import '@xterm/xterm/css/xterm.css';
import {
  Plus, X, Terminal as TerminalIcon, Trash2, ChevronDown, ChevronUp, Server,
  ExternalLink, ShieldAlert, Activity, RefreshCw, Copy, CornerDownLeft,
  ZoomIn, ZoomOut, Clipboard, RotateCcw, Check, Sparkles,
  PanelBottomClose, Search, Edit3, Film, MoreHorizontal, Download, FileText
} from 'lucide-react';
import { useConnectionStore, useEditorStore } from '../../lib/store';
import { useWindowContext } from '../../shell/WindowContext';
import {
  isTauri, terminalCreate, terminalWrite, terminalResize, terminalClose,
  sshLaunchPutty, recordingsSave, recordingsList
} from '../../lib/tauri-bridge';
import { listen } from '@tauri-apps/api/event';
import { PortalContextMenu } from '../../components/PortalContextMenu';
import { notifyError, notifyInfo, notifySuccess } from '../../components/alert-utils';
import { TerminalRecordingsModal } from './components/TerminalRecordingsModal';
import { TerminalSuggestionBar } from './components/TerminalSuggestionBar';
import { TerminalSuggestionsDrawer } from './components/TerminalSuggestionsDrawer';
import { TERMINAL_THEMES, type TerminalThemeConfig } from './terminal-themes';
import {
  TerminalCommandSuggestion,
  CustomSnippet,
  TerminalSuggestionCategory,
  rankTerminalSuggestions,
  extractCommandPlaceholders,
  classifyCommandRisk,
  loadServerHistory,
  recordServerHistory,
  clearServerHistory,
  loadCustomSnippets,
  saveCustomSnippet,
  deleteCustomSnippet,
  applyTerminalLineBuffer,
  detectAlternateScreenTransition,
} from './terminal-suggestions';

export { TERMINAL_THEMES, type TerminalThemeConfig };

type TabStatus = 'connecting' | 'connected' | 'error';

interface Tab {
  id: string;
  title: string;
  shell: string;
  connId: string;
  serverName: string;
  status: TabStatus;
  dockerContainerId?: string;
}

interface TabInstance {
  term: XTerm;
  fitAddon: FitAddon;
  searchAddon: SearchAddon;
  disposed: boolean;
  cleanup?: () => void;
}

const MAX_EARLY_BUFFER_BYTES = 256 * 1024;
const MAX_RECORDING_FRAMES = 50000;
const MAX_RECORDING_BYTES = 20 * 1024 * 1024;

function createUniqueTabId(prefix = 'tab'): string {
  const uid =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now()}-${uid}`;
}

export default function TerminalApp() {
  const windowCtx = useWindowContext();
  const windowServerId = windowCtx?.serverId;
  const isWindowServerActive = windowCtx?.isServerActive ?? true;
  const connections = useConnectionStore((s) => s.connections);
  const storeActiveConnectionId = useConnectionStore((s) => s.activeConnectionId) || 'default';
  // Lock each Terminal window to the server that owns its window so server switches never cross-wire PTY tabs
  const activeConnectionId = windowServerId || storeActiveConnectionId;
  const activeServer = connections.find((c) => c.id === activeConnectionId);

  const initialTabIdRef = useRef<string>('');
  if (!initialTabIdRef.current) {
    initialTabIdRef.current = createUniqueTabId();
  }
  const initialTabId = initialTabIdRef.current;

  const [tabs, setTabs] = useState<Tab[]>(() => [
    {
      id: initialTabId,
      title: activeServer ? `${activeServer.name || activeServer.host}` : 'bash (1)',
      shell: '/bin/bash',
      connId: activeConnectionId,
      serverName: activeServer?.name || activeServer?.host || 'server',
      status: 'connecting',
    },
  ]);
  const [activeTab, setActiveTab] = useState<string>(() => initialTabId);
  const [showServerMenu, setShowServerMenu] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);

  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const activeConnIdRef = useRef(activeConnectionId);
  activeConnIdRef.current = activeConnectionId;
  const isWindowServerActiveRef = useRef(isWindowServerActive);
  isWindowServerActiveRef.current = isWindowServerActive;

  const tabInstances = useRef<Map<string, TabInstance>>(new Map());
  const containersRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const initializingTabsRef = useRef<Set<string>>(new Set());
  const pendingInitialCommandsRef = useRef<Map<string, string>>(new Map());
  const earlyOutputBufferRef = useRef<Map<string, { chunks: string[]; bytes: number }>>(new Map());
  const lastSyncedPtySizeRef = useRef<Map<string, { rows: number; cols: number }>>(new Map());

  // Prompt tracking, alt-screen suppression & command suggestions state
  const promptBuffersRef = useRef<Map<string, string>>(new Map());
  const altScreenTabsRef = useRef<Set<string>>(new Set());
  const [promptQuery, setPromptQuery] = useState('');
  const [inAltScreen, setInAltScreen] = useState(false);
  const [suggestionsDrawerOpen, setSuggestionsDrawerOpen] = useState(false);
  const [drawerInitialQuery, setDrawerInitialQuery] = useState('');
  const [showSuggestionBar, setShowSuggestionBar] = useState<boolean>(() => {
    const saved = localStorage.getItem('sshdesktop_terminal_show_suggestions');
    return saved !== null ? saved === 'true' : true;
  });
  const [customSnippets, setCustomSnippets] = useState<CustomSnippet[]>(() => loadCustomSnippets());
  const [historyVersion, setHistoryVersion] = useState(0);

  const [fontSize, setFontSize] = useState<number>(() => {
    const saved = localStorage.getItem('sshdesktop_terminal_font_size');
    const parsed = saved ? parseInt(saved, 10) : 14;
    return Number.isFinite(parsed) ? Math.max(9, Math.min(32, parsed)) : 14;
  });
  const fontSizeRef = useRef<number>(fontSize);
  fontSizeRef.current = fontSize;

  // Live PTY grid size for status footer
  const [gridDims, setGridDims] = useState<{ cols: number; rows: number }>({ cols: 80, rows: 24 });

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
  const currentTheme = TERMINAL_THEMES.find((t) => t.id === themeId) || TERMINAL_THEMES[0];
  const themeRef = useRef<TerminalThemeConfig>(currentTheme);
  themeRef.current = currentTheme;

  // 4-Sided Margin / Padding state & persistence
  const [padding, setPadding] = useState<number>(() => {
    const saved = localStorage.getItem('sshdesktop_terminal_padding');
    return saved ? parseInt(saved, 10) : 16;
  });
  const [showMarginMenu, setShowMarginMenu] = useState(false);

  // Terminal Status Bar Footer visibility & persistence
  const [showFooter, setShowFooter] = useState<boolean>(() => {
    const saved = localStorage.getItem('sshdesktop_terminal_show_footer');
    return saved !== null ? saved === 'true' : true;
  });

  const terminalViewportRef = useRef<HTMLDivElement | null>(null);
  const [viewportDims, setViewportDims] = useState<{ width: number; height: number }>({ width: 800, height: 600 });

  const isCompactHeight = viewportDims.height > 0 && viewportDims.height < 320;
  const effectivePadding = isCompactHeight ? Math.min(padding, 4) : padding;

  const activeTabObj = tabs.find((t) => t.id === activeTab) || tabs[0];
  const activeTabConnId = activeTabObj?.connId || activeConnectionId;
  const activeTabServer = connections.find((c) => c.id === activeTabConnId) || activeServer;

  const serverHistory = useMemo(
    () => loadServerHistory(activeTabConnId),
    [activeTabConnId, historyVersion]
  );

  const liveSuggestions = useMemo(
    () => rankTerminalSuggestions(promptQuery, serverHistory, customSnippets, 'All', 6),
    [promptQuery, serverHistory, customSnippets]
  );

  const setTabStatus = useCallback((tabId: string, status: TabStatus) => {
    setTabs((prev) => prev.map((t) => (t.id === tabId ? { ...t, status } : t)));
  }, []);

  const fitAndResizeTab = useCallback((tabId: string) => {
    const inst = tabInstances.current.get(tabId);
    const el = containersRef.current.get(tabId);
    if (!inst || inst.disposed || !el || el.clientWidth === 0 || el.clientHeight === 0) return;
    try {
      inst.fitAddon.fit();
      const rows = inst.term.rows;
      const cols = inst.term.cols;
      if (rows > 0 && cols > 0) {
        if (tabId === activeTabRef.current) {
          setGridDims({ cols, rows });
        }
        const prev = lastSyncedPtySizeRef.current.get(tabId);
        if (!prev || prev.rows !== rows || prev.cols !== cols) {
          lastSyncedPtySizeRef.current.set(tabId, { rows, cols });
          terminalResize(tabId, rows, cols).catch(() => {});
        }
      }
    } catch {}
  }, []);

  const fitActiveTerminal = useCallback(() => {
    fitAndResizeTab(activeTabRef.current);
  }, [fitAndResizeTab]);

  useEffect(() => {
    if (!isWindowServerActive) return;
    const timer = setTimeout(() => {
      fitAndResizeTab(activeTabRef.current);
    }, 40);
    return () => clearTimeout(timer);
  }, [isWindowServerActive, fitAndResizeTab]);

  // Viewport resize observer (debounced via rAF)
  useEffect(() => {
    if (!terminalViewportRef.current) return;
    let rafId: number | null = null;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect) {
          const { width, height } = entry.contentRect;
          setViewportDims({ width, height });
        }
      }
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = null;
        fitActiveTerminal();
      });
    });

    ro.observe(terminalViewportRef.current);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [fitActiveTerminal]);

  const updateTheme = useCallback((newThemeId: string) => {
    setThemeId(newThemeId);
    localStorage.setItem('sshdesktop_terminal_theme', newThemeId);
    const targetTheme = TERMINAL_THEMES.find((t) => t.id === newThemeId) || TERMINAL_THEMES[0];
    themeRef.current = targetTheme;
    tabInstances.current.forEach((inst) => {
      if (!inst.disposed) {
        inst.term.options.theme = targetTheme;
      }
    });
  }, []);

  const updatePadding = useCallback(
    (newPadding: number) => {
      setPadding(newPadding);
      localStorage.setItem('sshdesktop_terminal_padding', newPadding.toString());
      setTimeout(() => {
        fitActiveTerminal();
      }, 40);
    },
    [fitActiveTerminal]
  );

  const updateZoom = useCallback(
    (newSize: number) => {
      const clamped = Math.max(9, Math.min(32, newSize));
      setFontSize(clamped);
      fontSizeRef.current = clamped;
      localStorage.setItem('sshdesktop_terminal_font_size', String(clamped));
      tabInstances.current.forEach((inst) => {
        if (!inst.disposed) {
          inst.term.options.fontSize = clamped;
        }
      });
      requestAnimationFrame(() => {
        fitActiveTerminal();
      });
    },
    [fitActiveTerminal]
  );

  const toggleFooter = useCallback(() => {
    setShowFooter((prev) => {
      const next = !prev;
      localStorage.setItem('sshdesktop_terminal_show_footer', next.toString());
      return next;
    });
    setTimeout(() => fitActiveTerminal(), 50);
  }, [fitActiveTerminal]);

  const toggleSuggestionBar = useCallback(() => {
    setShowSuggestionBar((prev) => {
      const next = !prev;
      localStorage.setItem('sshdesktop_terminal_show_suggestions', next.toString());
      return next;
    });
    setTimeout(() => fitActiveTerminal(), 50);
  }, [fitActiveTerminal]);

  const handleFindNext = useCallback(
    (query?: string) => {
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
    },
    [activeTab, searchQuery, searchCaseSensitive, searchRegex]
  );

  const handleFindPrev = useCallback(
    (query?: string) => {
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
    },
    [activeTab, searchQuery, searchCaseSensitive, searchRegex]
  );

  const handleSearchChange = useCallback(
    (val: string) => {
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
    },
    [activeTab, searchCaseSensitive, searchRegex]
  );

  const saveTabRename = useCallback(
    (id: string) => {
      const trimmed = tabTitleInput.trim();
      if (trimmed) {
        setTabs((prev) => prev.map((t) => (t.id === id ? { ...t, title: trimmed } : t)));
      }
      setEditingTabId(null);
    },
    [tabTitleInput]
  );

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
      hasSelection: Boolean(sel && sel.trim().length > 0),
    });
  };

  useEffect(() => {
    const handleGlobalClick = () => setContextMenu(null);
    window.addEventListener('click', handleGlobalClick);
    return () => window.removeEventListener('click', handleGlobalClick);
  }, []);

  const readBufferText = (tabId: string): string => {
    const inst = tabInstances.current.get(tabId);
    if (!inst || inst.disposed) return '';
    const buf = inst.term.buffer.active;
    const total = buf.length;
    const start = Math.max(0, total - 5000);
    const lines: string[] = [];
    for (let i = start; i < total; i++) {
      const line = buf.getLine(i);
      if (line) lines.push(line.translateToString(true));
    }
    return lines.join('\n').trimEnd();
  };

  const handleCopySelection = () => {
    const inst = tabInstances.current.get(activeTab);
    const sel = inst?.term.getSelection();
    if (sel) {
      navigator.clipboard.writeText(sel).catch(() => {});
      setCopiedNotice(true);
      setTimeout(() => setCopiedNotice(false), 2000);
    }
    setContextMenu(null);
  };

  const handleCopyFullBuffer = () => {
    const text = readBufferText(activeTab);
    if (text) {
      navigator.clipboard.writeText(text).catch(() => {});
      setCopiedNotice(true);
      setTimeout(() => setCopiedNotice(false), 2000);
    }
    setContextMenu(null);
  };

  const handleExportOutputLog = () => {
    const text = readBufferText(activeTab);
    if (!text) {
      notifyInfo('Terminal buffer is currently empty.', 'Terminal Export', 'Terminal');
      return;
    }
    const label = (activeTabObj?.title || 'terminal').replace(/[^a-zA-Z0-9_-]+/g, '-');
    const blob = new Blob([text + '\n'], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${label}-${new Date().toISOString().replace(/[:.]/g, '-')}.log`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    notifySuccess('Terminal scrollback exported cleanly.', 'Log Exported', 'Terminal');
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
    tabInstances.current.get(activeTab)?.term.selectAll();
    setContextMenu(null);
  };

  // Safe Clear Screen: clears xterm buffer & sends Form Feed (\x0c / Ctrl+L) instead of typing 'clear' into vim/top
  const handleClearBuffer = useCallback(() => {
    const tabId = activeTabRef.current;
    const inst = tabInstances.current.get(tabId);
    inst?.term.clear();
    if (!altScreenTabsRef.current.has(tabId)) {
      terminalWrite(tabId, [0x0c]).catch(() => {});
    }
    setContextMenu(null);
  }, []);

  const handleResetTerminal = () => {
    const inst = tabInstances.current.get(activeTab);
    inst?.term.reset();
    altScreenTabsRef.current.delete(activeTab);
    setInAltScreen(false);
    fitAndResizeTab(activeTab);
    setContextMenu(null);
  };

  const addTab = useCallback((chosenConnId?: string, initialDir?: string) => {
    const newId = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const connId = chosenConnId || activeConnIdRef.current || 'default';
    const currentConns = useConnectionStore.getState().connections;
    const s = currentConns.find((c) => c.id === connId);
    const serverLabel = s?.name || s?.host || 'Server';
    const folderLabel = initialDir
      ? initialDir === '/'
        ? '/'
        : initialDir.split('/').filter(Boolean).pop() || initialDir
      : null;
    const nextNum = tabsRef.current.filter((t) => t.connId === connId).length + 1;
    const title = folderLabel ? `${folderLabel} (${nextNum})` : `${serverLabel} (${nextNum})`;

    setTabs((prev) => [
      ...prev,
      {
        id: newId,
        title,
        shell: '/bin/bash',
        connId,
        serverName: serverLabel,
        status: 'connecting',
      },
    ]);
    setActiveTab(newId);
    setShowServerMenu(false);

    if (initialDir) {
      const cleanDir = initialDir.replace(/["$`\\]/g, '\\$&');
      pendingInitialCommandsRef.current.set(newId, `cd "${cleanDir}" && clear\n`);
    }
  }, []);

  const closeTabById = useCallback((id: string) => {
    if (tabsRef.current.length <= 1) return;

    if (recordingRef.current?.tabId === id) {
      recordingRef.current = null;
      setRecordingActive(false);
    }

    terminalClose(id).catch(() => {});
    initializingTabsRef.current.delete(id);
    pendingInitialCommandsRef.current.delete(id);
    earlyOutputBufferRef.current.delete(id);
    lastSyncedPtySizeRef.current.delete(id);
    promptBuffersRef.current.delete(id);
    altScreenTabsRef.current.delete(id);

    const inst = tabInstances.current.get(id);
    if (inst) {
      inst.disposed = true;
      inst.cleanup?.();
      inst.term.dispose();
      tabInstances.current.delete(id);
    }
    containersRef.current.delete(id);

    const remaining = tabsRef.current.filter((t) => t.id !== id);
    setTabs(remaining);
    if (activeTabRef.current === id && remaining.length > 0) {
      setActiveTab(remaining[remaining.length - 1].id);
    }
  }, []);

  const removeTab = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    closeTabById(id);
  };

  const insertTextToTerminal = useCallback((cmd: string, tabId = activeTabRef.current) => {
    const clean = cmd.replace(/\r?\n$/, '');
    const bytes = Array.from(new TextEncoder().encode(clean));
    terminalWrite(tabId, bytes).catch((err) => {
      console.warn('Terminal insert error:', err);
    });
    promptBuffersRef.current.set(tabId, clean);
    if (tabId === activeTabRef.current) {
      setPromptQuery(clean);
    }
    tabInstances.current.get(tabId)?.term.focus();
  }, []);

  const sendCommandToTab = useCallback((cmd: string, tabId = activeTabRef.current) => {
    const clean = cmd.replace(/\r?\n$/, '');
    if (!clean) return;
    const bytes = Array.from(new TextEncoder().encode(clean + '\n'));
    terminalWrite(tabId, bytes).catch((err) => {
      console.warn('Terminal command write error:', err);
    });
    const tabMeta = tabsRef.current.find((t) => t.id === tabId);
    recordServerHistory(tabMeta?.connId || activeConnIdRef.current, clean);
    setHistoryVersion((v) => v + 1);
    promptBuffersRef.current.set(tabId, '');
    if (tabId === activeTabRef.current) {
      setPromptQuery('');
    }
    tabInstances.current.get(tabId)?.term.focus();
  }, []);

  const handleExecuteFromDrawer = useCallback(
    (cmd: string, broadcastAll = false) => {
      if (broadcastAll) {
        tabsRef.current.forEach((t) => {
          sendCommandToTab(cmd, t.id);
        });
        notifyInfo(`Command broadcast to ${tabsRef.current.length} tabs.`, 'Broadcast Sent', 'Terminal');
      } else {
        sendCommandToTab(cmd, activeTabRef.current);
      }
    },
    [sendCommandToTab]
  );

  // Global terminal-output listener (Tauri IPC + WebSocket DOM events) with early buffering & alt-screen tracking
  useEffect(() => {
    let isCancelled = false;
    let unlistenFn: (() => void) | undefined;

    const handlePayload = (payload: any) => {
      if (!payload || !payload.terminal_id) return;
      const termId: string = payload.terminal_id;
      if (!tabsRef.current.some((t) => t.id === termId)) return;

      let decodedText = '';
      if (typeof payload.text === 'string') {
        decodedText = payload.text;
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
        try {
          decodedText = new TextDecoder('utf-8', { fatal: false }).decode(u8);
        } catch {
          decodedText = String.fromCharCode(...u8);
        }

        const instance = tabInstances.current.get(termId);
        if (instance && !instance.disposed) {
          instance.term.write(u8);
        } else {
          const buf = earlyOutputBufferRef.current.get(termId) || { chunks: [], bytes: 0 };
          if (buf.bytes < MAX_EARLY_BUFFER_BYTES && decodedText) {
            buf.chunks.push(decodedText);
            buf.bytes += decodedText.length;
            earlyOutputBufferRef.current.set(termId, buf);
          }
        }
      }

      if (typeof payload.text === 'string') {
        const instance = tabInstances.current.get(termId);
        if (instance && !instance.disposed) {
          instance.term.write(payload.text);
        } else {
          const buf = earlyOutputBufferRef.current.get(termId) || { chunks: [], bytes: 0 };
          if (buf.bytes < MAX_EARLY_BUFFER_BYTES) {
            buf.chunks.push(payload.text);
            buf.bytes += payload.text.length;
            earlyOutputBufferRef.current.set(termId, buf);
          }
        }
      }

      if (decodedText) {
        const wasAlt = altScreenTabsRef.current.has(termId);
        const nowAlt = detectAlternateScreenTransition(decodedText, wasAlt);
        if (nowAlt !== wasAlt) {
          if (nowAlt) altScreenTabsRef.current.add(termId);
          else altScreenTabsRef.current.delete(termId);
          if (termId === activeTabRef.current) {
            setInAltScreen(nowAlt);
          }
        }

        const rec = recordingRef.current;
        if (
          rec &&
          rec.active &&
          rec.tabId === termId &&
          rec.frames.length < MAX_RECORDING_FRAMES &&
          rec.totalBytes < MAX_RECORDING_BYTES
        ) {
          const elapsed = Math.max(0, (Date.now() - rec.startedAt) / 1000);
          rec.frames.push([Number(elapsed.toFixed(4)), 'o', decodedText]);
          rec.totalBytes += decodedText.length;
        }
      }
    };

    const handleWebTerminalOutput = (e: any) => {
      if (isCancelled) return;
      handlePayload(e.detail || e);
    };
    window.addEventListener('terminal-output', handleWebTerminalOutput);

    listen<any>('terminal-output', (event) => {
      if (isCancelled) return;
      handlePayload(event.payload);
    })
      .then((fn) => {
        if (isCancelled) fn();
        else unlistenFn = fn;
      })
      .catch(() => {});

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
        try {
          inst.term.dispose();
        } catch {}
        terminalClose(id).catch(() => {});
      });
      tabInstances.current.clear();
      initializingTabsRef.current.clear();
      containersRef.current.clear();
      earlyOutputBufferRef.current.clear();
      lastSyncedPtySizeRef.current.clear();
    };
  }, []);

  // Sync environment variable updates cleanly across open tabs
  useEffect(() => {
    const handleEnvSync = (e: any) => {
      const { key, value, action, connId } = e.detail || {};
      if (!key) return;
      if (!connId && !isWindowServerActiveRef.current) return;
      const encoder = new TextEncoder();
      tabsRef.current.forEach((tab) => {
        if (connId && tab.connId !== connId) return;
        const cmd =
          action === 'delete'
            ? `unset ${key}; hash -r\n`
            : `export ${key}="${(value || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"; hash -r\n`;
        terminalWrite(tab.id, Array.from(encoder.encode(cmd))).catch(() => {});
      });
    };

    window.addEventListener('sshdesktop:env-sync', handleEnvSync);
    window.addEventListener('clouddesk:env-sync', handleEnvSync);
    return () => {
      window.removeEventListener('sshdesktop:env-sync', handleEnvSync);
      window.removeEventListener('clouddesk:env-sync', handleEnvSync);
    };
  }, []);

  // Stable tab instance setup (dependencies kept empty via refs so tab state updates never re-init refs)
  const setupTabInstance = useCallback(async (tabId: string, el: HTMLDivElement) => {
    if (tabInstances.current.has(tabId) || initializingTabsRef.current.has(tabId)) {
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

    // Flush any early output chunks that arrived before xterm finished attaching
    const buffered = earlyOutputBufferRef.current.get(tabId);
    if (buffered && buffered.chunks.length > 0) {
      earlyOutputBufferRef.current.delete(tabId);
      for (const chunk of buffered.chunks) {
        term.write(chunk);
      }
    }

    setTimeout(() => {
      fitAndResizeTab(tabId);
    }, 50);

    const handleWheel = (e: WheelEvent) => {
      if (e.ctrlKey) {
        e.preventDefault();
        e.stopPropagation();
        if (e.deltaY < 0) updateZoom(fontSizeRef.current + 1);
        else if (e.deltaY > 0) updateZoom(fontSizeRef.current - 1);
      }
    };
    el.addEventListener('wheel', handleWheel, { passive: false, capture: true });

    term.attachCustomKeyEventHandler((e: KeyboardEvent) => {
      const isMac = navigator.platform?.toUpperCase().indexOf('MAC') >= 0;
      const isCmdOrCtrl = isMac ? e.metaKey : e.ctrlKey;

      // 1. Copy: Ctrl+C / Cmd+C / Ctrl+Shift+C when selection exists
      if ((isCmdOrCtrl || (e.ctrlKey && e.shiftKey)) && (e.key === 'c' || e.key === 'C')) {
        if (term.hasSelection()) {
          if (e.type === 'keydown') {
            const sel = term.getSelection();
            if (sel) {
              navigator.clipboard
                .writeText(sel)
                .then(() => {
                  setCopiedNotice(true);
                  setTimeout(() => setCopiedNotice(false), 2000);
                })
                .catch(() => {});
            }
          }
          return false;
        }
        return true;
      }

      // 2. Paste: Ctrl+V / Cmd+V / Ctrl+Shift+V
      if ((isCmdOrCtrl || (e.ctrlKey && e.shiftKey)) && (e.key === 'v' || e.key === 'V')) {
        if (e.type === 'keydown') {
          navigator.clipboard
            .readText()
            .then((text) => {
              if (text) {
                terminalWrite(tabId, Array.from(new TextEncoder().encode(text))).catch(() => {});
              }
            })
            .catch(() => {});
        }
        return false;
      }

      // 3. Command Suggestions Drawer: Ctrl+K / Cmd+K
      if (isCmdOrCtrl && (e.key === 'k' || e.key === 'K')) {
        if (e.type === 'keydown') {
          setDrawerInitialQuery(promptBuffersRef.current.get(tabId) || '');
          setSuggestionsDrawerOpen((prev) => !prev);
        }
        return false;
      }

      // 4. New Tab: Ctrl+T
      if (e.ctrlKey && !e.shiftKey && !e.altKey && (e.key === 't' || e.key === 'T')) {
        if (e.type === 'keydown') {
          addTab();
        }
        return false;
      }

      // 5. Close Tab: Ctrl+W (guarded when >1 tab)
      if (e.ctrlKey && !e.shiftKey && !e.altKey && (e.key === 'w' || e.key === 'W')) {
        if (e.type === 'keydown' && tabsRef.current.length > 1) {
          closeTabById(tabId);
        }
        return false;
      }

      // 6. Search / Find: Ctrl+F / Cmd+F
      if (isCmdOrCtrl && (e.key === 'f' || e.key === 'F')) {
        if (e.type === 'keydown') {
          setSearchOpen((prev) => {
            const next = !prev;
            if (next) setTimeout(() => searchInputRef.current?.focus(), 50);
            return next;
          });
        }
        return false;
      }

      // 7. Select All: Ctrl+A / Cmd+A
      if (isCmdOrCtrl && (e.key === 'a' || e.key === 'A')) {
        if (e.type === 'keydown') term.selectAll();
        return false;
      }

      // 8. Clear Screen Buffer: Ctrl+Shift+L
      if (e.ctrlKey && e.shiftKey && (e.key === 'l' || e.key === 'L')) {
        if (e.type === 'keydown') handleClearBuffer();
        return false;
      }

      // 9. Font Zoom Shortcuts
      if (e.ctrlKey && (e.key === '=' || e.key === '+' || e.key === 'Add')) {
        if (e.type === 'keydown') updateZoom(fontSizeRef.current + 1);
        return false;
      }
      if (e.ctrlKey && (e.key === '-' || e.key === '_' || e.key === 'Subtract')) {
        if (e.type === 'keydown') updateZoom(fontSizeRef.current - 1);
        return false;
      }
      if (e.ctrlKey && (e.key === '0' || e.key === 'NumPad0')) {
        if (e.type === 'keydown') updateZoom(14);
        return false;
      }

      // 10. Toggle Footer: Ctrl+B
      if (e.ctrlKey && !e.shiftKey && (e.key === 'b' || e.key === 'B')) {
        if (e.type === 'keydown') toggleFooter();
        return false;
      }

      return true;
    });

    let isDisposed = false;
    let tabRaf: number | null = null;
    const ro = new ResizeObserver(() => {
      if (tabRaf !== null) cancelAnimationFrame(tabRaf);
      tabRaf = requestAnimationFrame(() => {
        tabRaf = null;
        if (!isDisposed && el.clientWidth > 0 && el.clientHeight > 0) {
          fitAndResizeTab(tabId);
        }
      });
    });
    ro.observe(el);

    const instance: TabInstance = {
      term,
      fitAddon,
      searchAddon,
      disposed: false,
      cleanup: () => {
        isDisposed = true;
        if (tabRaf !== null) cancelAnimationFrame(tabRaf);
        ro.disconnect();
        searchAddon.dispose();
        el.removeEventListener('wheel', handleWheel, { capture: true });
      },
    };
    tabInstances.current.set(tabId, instance);

    // Track typed prompt buffer for inline command suggestions & per-server history
    term.onData((data) => {
      const encoder = new TextEncoder();
      const bytes = Array.from(encoder.encode(data));
      terminalWrite(tabId, bytes).catch((err) => {
        console.warn('Terminal write notice:', err);
      });

      if (!altScreenTabsRef.current.has(tabId)) {
        const curBuf = promptBuffersRef.current.get(tabId) || '';
        const { nextBuffer, committedCommand } = applyTerminalLineBuffer(curBuf, data);
        promptBuffersRef.current.set(tabId, nextBuffer);
        if (tabId === activeTabRef.current) {
          setPromptQuery(nextBuffer);
        }
        if (committedCommand) {
          const tabMeta = tabsRef.current.find((t) => t.id === tabId);
          recordServerHistory(tabMeta?.connId || activeConnIdRef.current, committedCommand);
          setHistoryVersion((v) => v + 1);
        }
      }
    });

    term.onResize(({ cols, rows }) => {
      if (tabId === activeTabRef.current) {
        setGridDims({ cols, rows });
      }
      const prev = lastSyncedPtySizeRef.current.get(tabId);
      if (!prev || prev.rows !== rows || prev.cols !== cols) {
        lastSyncedPtySizeRef.current.set(tabId, { rows, cols });
        terminalResize(tabId, rows, cols).catch(() => {});
      }
    });

    const tab = tabsRef.current.find((t) => t.id === tabId);
    const connId = tab?.connId || activeConnIdRef.current;
    const initialCols = term.cols && term.cols > 10 ? term.cols : 80;
    const initialRows = term.rows && term.rows > 5 ? term.rows : 24;
    try {
      await terminalCreate(connId, initialRows, initialCols, tabId);
      setTabStatus(tabId, 'connected');
      fitAndResizeTab(tabId);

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
              await new Promise((r) => setTimeout(r, 250));
            }
          }
        }, 300);
      }
    } catch (err: any) {
      initializingTabsRef.current.delete(tabId);
      setTabStatus(tabId, 'error');
      term.writeln(`\r\n\x1b[31m[Failed to initialize PTY: ${err?.message || err}]\x1b[0m\r\n`);
    }
  }, [addTab, closeTabById, fitAndResizeTab, handleClearBuffer, setTabStatus, toggleFooter, updateZoom]);

  // Fit, sync footer state, and focus on active tab change
  useEffect(() => {
    setPromptQuery(promptBuffersRef.current.get(activeTab) || '');
    setInAltScreen(altScreenTabsRef.current.has(activeTab));
    const timer = setTimeout(() => {
      fitAndResizeTab(activeTab);
      tabInstances.current.get(activeTab)?.term.focus();
    }, 40);
    return () => clearTimeout(timer);
  }, [activeTab, fitAndResizeTab]);

  // Execute external commands or directory requests sent to Terminal
  const pendingTerminalCommand = useEditorStore((s) => s.pendingTerminalCommand);
  const clearTerminalCommand = useEditorStore((s) => s.clearTerminalCommand);
  const pendingTerminalDir = useEditorStore((s) => s.pendingTerminalDir);
  const clearPendingTerminalDir = useEditorStore((s) => s.clearPendingTerminalDir);
  const isFirstMount = useRef(true);

  useEffect(() => {
    if (!pendingTerminalDir || !isWindowServerActive) return;
    const dir = pendingTerminalDir;
    clearPendingTerminalDir();

    const firstTabId = tabsRef.current[0]?.id || initialTabId;
    if (isFirstMount.current && tabsRef.current.length === 1 && !tabInstances.current.has(firstTabId)) {
      isFirstMount.current = false;
      const folderLabel = dir === '/' ? '/' : dir.split('/').filter(Boolean).pop() || dir;
      setTabs([
        {
          id: firstTabId,
          title: `${folderLabel} (term)`,
          shell: '/bin/bash',
          connId: activeConnectionId,
          serverName: activeServer?.name || activeServer?.host || 'server',
          status: 'connecting',
        },
      ]);
      const cleanDir = dir.replace(/["$`\\]/g, '\\$&');
      pendingInitialCommandsRef.current.set(firstTabId, `cd "${cleanDir}" && clear\n`);
    } else {
      isFirstMount.current = false;
      addTab(activeConnectionId, dir);
    }
  }, [pendingTerminalDir, isWindowServerActive, initialTabId, activeConnectionId, clearPendingTerminalDir, activeServer, addTab]);

  useEffect(() => {
    if (!pendingTerminalCommand || !isWindowServerActive) return;
    const req = pendingTerminalCommand;
    clearTerminalCommand();

    const cmdStr = req.cmd.endsWith('\n') || req.cmd.endsWith('\r') ? req.cmd : req.cmd + '\n';
    const firstTabId = tabsRef.current[0]?.id || initialTabId;

    if (req.newTab && (!isFirstMount.current || tabInstances.current.has(firstTabId))) {
      const newId = createUniqueTabId('tab-cmd');
      const connId = activeConnectionId || 'default';
      const s = connections.find((c) => c.id === connId) || activeServer;
      const serverLabel = s?.name || s?.host || 'Server';
      const tabTitle = req.title || 'terminal';

      pendingInitialCommandsRef.current.set(newId, cmdStr);
      setTabs((prev) => [
        ...prev,
        {
          id: newId,
          title: tabTitle,
          shell: '/bin/bash',
          connId,
          serverName: serverLabel,
          status: 'connecting',
        },
      ]);
      setActiveTab(newId);
      return;
    }

    if (!tabInstances.current.has(firstTabId)) {
      if (req.title) {
        setTabs((prev) => prev.map((t) => (t.id === firstTabId ? { ...t, title: req.title! } : t)));
      }
      pendingInitialCommandsRef.current.set(firstTabId, cmdStr);
      return;
    }

    const targetTabId = activeTab;
    const sendWithRetry = async (attempts = 6) => {
      const encoder = new TextEncoder();
      const bytes = Array.from(encoder.encode(cmdStr));
      for (let i = 0; i < attempts; i++) {
        try {
          await terminalWrite(targetTabId, bytes);
          return;
        } catch (err) {
          if (i === attempts - 1) console.warn('Failed terminalWrite after retries:', err);
          await new Promise((r) => setTimeout(r, 250));
        }
      }
    };
    sendWithRetry();
  }, [pendingTerminalCommand, isWindowServerActive, initialTabId, activeTab, activeConnectionId, clearTerminalCommand, connections, activeServer]);

  useEffect(() => {
    const handleRunCmdEvent = (e: any) => {
      const detail = e.detail;
      if (!detail || !detail.cmd) return;
      if (detail.connId ? detail.connId !== activeConnectionId : !isWindowServerActiveRef.current) {
        return;
      }
      const cmdStr = detail.cmd.endsWith('\n') || detail.cmd.endsWith('\r') ? detail.cmd : detail.cmd + '\n';
      if (detail.newTab) {
        const newId = createUniqueTabId('tab-cmd');
        const connId = activeConnectionId || 'default';
        const s = connections.find((c) => c.id === connId) || activeServer;
        const serverLabel = s?.name || s?.host || 'Server';
        const tabTitle = detail.title || 'terminal';
        pendingInitialCommandsRef.current.set(newId, cmdStr);
        setTabs((prev) => [
          ...prev,
          {
            id: newId,
            title: tabTitle,
            shell: '/bin/bash',
            connId,
            serverName: serverLabel,
            status: 'connecting',
          },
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

  const pendingDockerTerminal = useEditorStore((s) => s.pendingDockerTerminal);
  const clearPendingDockerTerminal = useEditorStore((s) => s.clearPendingDockerTerminal);

  useEffect(() => {
    if (!pendingDockerTerminal || !isWindowServerActive) return;
    const req = pendingDockerTerminal;
    clearPendingDockerTerminal();

    const existing = tabs.find((t) => t.dockerContainerId === req.containerId);
    if (existing) {
      setActiveTab(existing.id);
      setTimeout(() => tabInstances.current.get(existing.id)?.term.focus(), 50);
      return;
    }

    const newId = createUniqueTabId('tab-docker');
    const connId = activeConnectionId || 'default';
    const s = connections.find((c) => c.id === connId) || activeServer;
    const serverLabel = s?.name || s?.host || 'Server';
    const execCmd =
      req.initialCmd ||
      `docker exec -it ${req.containerId} sh -c "if command -v bash >/dev/null 2>&1; then exec bash; else exec sh; fi"\n`;

    pendingInitialCommandsRef.current.set(newId, execCmd);

    setTabs((prev) => [
      ...prev,
      {
        id: newId,
        title: `🐳 ${req.containerName}`,
        shell: 'docker exec',
        connId,
        serverName: serverLabel,
        status: 'connecting',
        dockerContainerId: req.containerId,
      },
    ]);
    setActiveTab(newId);
  }, [pendingDockerTerminal, tabs, activeConnectionId, clearPendingDockerTerminal, connections, activeServer]);

  const [recordingActive, setRecordingActive] = useState(false);
  const recordingRef = useRef<{
    active: boolean;
    tabId: string;
    startedAt: number;
    totalBytes: number;
    frames: Array<[number, 'o', string]>;
  } | null>(null);
  const [showRecordingsModal, setShowRecordingsModal] = useState(false);
  const [recordingsCount, setRecordingsCount] = useState<number>(0);

  const refreshRecordingsCount = useCallback(async () => {
    try {
      const list = await recordingsList(activeTabConnId);
      setRecordingsCount(Array.isArray(list) ? list.length : 0);
    } catch {}
  }, [activeTabConnId]);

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
        totalBytes: initBanner.length,
        frames: [[0, 'o', initBanner]],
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
    const currentTab = tabs.find((t) => t.id === activeTab);
    const targetConnId = currentTab?.connId || activeConnectionId;
    const conn = connections.find((c) => c.id === targetConnId);
    const hostLabel = conn?.name || conn?.host || 'localhost';
    const header = JSON.stringify({
      version: 2,
      width: inst?.term.cols || 80,
      height: inst?.term.rows || 24,
      timestamp: Math.floor(rec.startedAt / 1000),
      title: `SSH Session - ${hostLabel}`,
    });
    const castContent = [header, ...rec.frames.map((f) => JSON.stringify(f))].join('\n') + '\n';
    try {
      const saved = await recordingsSave(`SSH Session (${hostLabel})`, hostLabel, castContent, targetConnId);
      const byteCount = saved?.bytes ?? castContent.length;
      const recId = saved?.id ? saved.id.slice(0, 8) : 'done';
      const storageHint = saved?.storage_path ? ` at ${saved.storage_path}` : ' in ~/.sshdesktop/recordings';
      inst?.term.writeln(`\r\n\x1b[32m[Session recording saved cleanly (${byteCount} bytes, id=${recId})${storageHint}]\x1b[0m`);
      inst?.term.writeln(`\x1b[36m[Tip: Click 'Recordings' in the toolbar to play or export session recordings stored on this server]\x1b[0m\r\n`);
      refreshRecordingsCount();
      setShowRecordingsModal(true);
    } catch (err: any) {
      inst?.term.writeln(`\r\n\x1b[31m[Failed saving recording: ${err?.message || err}]\x1b[0m\r\n`);
    }
  };

  const handleReconnectTab = async () => {
    const inst = tabInstances.current.get(activeTab);
    if (!inst || inst.disposed) return;
    const currentTab = tabs.find((t) => t.id === activeTab);
    const connId = currentTab?.connId || activeConnectionId;
    setTabStatus(activeTab, 'connecting');
    inst.term.writeln('\r\n\x1b[33m[Reconnecting SSH PTY session...]\x1b[0m');
    try {
      await terminalClose(activeTab).catch(() => {});
      const cols = inst.term.cols && inst.term.cols > 10 ? inst.term.cols : 80;
      const rows = inst.term.rows && inst.term.rows > 5 ? inst.term.rows : 24;
      await terminalCreate(connId, rows, cols, activeTab);
      setTabStatus(activeTab, 'connected');
      lastSyncedPtySizeRef.current.delete(activeTab);
      fitAndResizeTab(activeTab);
      inst.term.writeln('\x1b[32m[SSH PTY session reconnected cleanly]\x1b[0m\r\n');
      inst.term.focus();
    } catch (err: any) {
      setTabStatus(activeTab, 'error');
      inst.term.writeln(`\x1b[31m[Reconnect failed: ${err?.message || err}]\x1b[0m\r\n`);
      notifyError(err?.message || String(err), 'Terminal Reconnect Failed', 'Terminal');
    }
  };

  const handleLaunchPutty = async () => {
    const currentTab = tabs.find((t) => t.id === activeTab);
    const connId = currentTab?.connId || activeConnectionId;
    try {
      if (!isTauri()) {
        notifyInfo(
          'Native PuTTY launch requires the SSH Desktop Windows desktop app; use the built-in browser SSH terminal here.',
          'PuTTY Unavailable in Web Mode',
          'Terminal'
        );
        return;
      }
      await sshLaunchPutty(connId);
    } catch (err: any) {
      notifyError(`Could not launch PuTTY: ${err?.message || err}`, 'PuTTY Launch Error', 'Terminal');
    }
  };

  const hasMultipleServersInTabs = new Set(tabs.map((t) => t.connId)).size > 1;

  return (
    <div
      className="flex flex-col h-full bg-[#14141e] text-gray-200 select-none relative"
      onClick={() => {
        if (showThemeMenu) setShowThemeMenu(false);
        if (showMarginMenu) setShowMarginMenu(false);
        if (showServerMenu) setShowServerMenu(false);
        if (showMoreMenu) setShowMoreMenu(false);
      }}
    >
      {/* Top Two-Zone Terminal Tab Bar & Action Toolbar */}
      <div className="flex items-center justify-between bg-[#11111a] border-b border-white/[0.08] px-2 pt-1.5 gap-2 shrink-0">
        {/* Left Zone: Scrollable Tabs & New Tab Server Switcher */}
        <div className="flex items-center space-x-1 overflow-x-auto no-scrollbar min-w-0 flex-1">
          {tabs.map((tab) => {
            const dotClass =
              tab.status === 'error'
                ? 'bg-rose-400'
                : tab.status === 'connecting'
                ? 'bg-amber-400 animate-pulse'
                : 'bg-emerald-400';

            return (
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
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotClass}`} title={`Session: ${tab.status}`} />
                <TerminalIcon className="w-3.5 h-3.5 shrink-0" />
                {editingTabId === tab.id ? (
                  <input
                    type="text"
                    value={tabTitleInput}
                    onChange={(e) => setTabTitleInput(e.target.value)}
                    onBlur={() => saveTabRename(tab.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') saveTabRename(tab.id);
                      if (e.key === 'Escape') setEditingTabId(null);
                    }}
                    autoFocus
                    onClick={(e) => e.stopPropagation()}
                    className="bg-black/60 text-white border border-blue-500 rounded px-1.5 py-0.5 text-xs outline-none w-28 font-mono"
                  />
                ) : (
                  <span className="truncate max-w-[135px]" title={`Double-click to rename tab (${tab.serverName})`}>
                    {tab.title}
                  </span>
                )}
                {hasMultipleServersInTabs && (
                  <span className="text-[9px] px-1 py-0.2 rounded bg-white/10 text-gray-300 font-sans truncate max-w-[68px]">
                    {tab.serverName}
                  </span>
                )}
                {tabs.length > 1 && (
                  <button
                    onClick={(e) => removeTab(tab.id, e)}
                    className="opacity-0 group-hover:opacity-100 hover:bg-white/20 p-0.5 rounded transition-opacity cursor-pointer"
                    title="Close Tab (Ctrl+W)"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}

          <div className="relative shrink-0 pb-1" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center bg-white/[0.04] rounded-lg">
              <button
                onClick={() => addTab()}
                className="p-1.5 hover:bg-white/[0.08] rounded-l-lg text-gray-400 hover:text-white transition-colors cursor-pointer"
                title="New Terminal Tab (Ctrl+T)"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
              {connections.length > 1 && (
                <button
                  onClick={() => {
                    setShowServerMenu((v) => !v);
                    setShowMoreMenu(false);
                  }}
                  className="p-1.5 hover:bg-white/[0.08] rounded-r-lg text-gray-400 hover:text-white border-l border-white/10 cursor-pointer"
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
                {connections.map((c) => (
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

        {/* Right Zone: Clean Action Controls */}
        <div className="flex items-center space-x-1.5 pb-1 shrink-0" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => {
              setDrawerInitialQuery(promptBuffersRef.current.get(activeTab) || '');
              setSuggestionsDrawerOpen(true);
            }}
            className={`px-2.5 py-1 border rounded-lg text-xs font-sans font-medium flex items-center space-x-1.5 transition-colors cursor-pointer ${
              suggestionsDrawerOpen
                ? 'bg-blue-600 text-white border-blue-500 shadow-sm'
                : 'bg-blue-500/15 hover:bg-blue-500/25 text-blue-300 hover:text-white border-blue-500/30'
            }`}
            title="Command Suggestions, Snippets & History (Ctrl+K)"
          >
            <Sparkles className="w-3.5 h-3.5 text-blue-400" />
            <span>Suggestions</span>
            <span className="hidden lg:inline text-[10px] text-blue-200/70 font-mono">Ctrl+K</span>
          </button>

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
            <span className="hidden sm:inline">{recordingActive ? 'Stop Rec' : 'Record'}</span>
          </button>

          <button
            onClick={() => setShowRecordingsModal(true)}
            className="px-2 py-1 bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white border border-white/10 rounded-lg text-xs font-mono flex items-center space-x-1.5 transition-colors cursor-pointer"
            title="View, play back, and export saved terminal session recordings"
          >
            <Film className="w-3.5 h-3.5 text-blue-400" />
            <span className="hidden xl:inline">Recordings</span>
            {recordingsCount > 0 && (
              <span className="px-1.5 py-0.2 bg-blue-500/30 text-blue-300 border border-blue-400/30 rounded-full text-[10px] font-semibold leading-none">
                {recordingsCount}
              </span>
            )}
          </button>

          <button
            onClick={() => {
              setSearchOpen((prev) => {
                const next = !prev;
                if (next) setTimeout(() => searchInputRef.current?.focus(), 50);
                else tabInstances.current.get(activeTab)?.searchAddon.clearDecorations();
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
            <span className="hidden lg:inline">Find</span>
          </button>

          <button
            onClick={() => void handleReconnectTab()}
            className="px-2 py-1 bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/20 rounded-lg text-xs font-mono flex items-center space-x-1 transition-colors cursor-pointer"
            title="Reconnect active PTY session cleanly"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Reconnect</span>
          </button>

          {/* Compact More Actions Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setShowMoreMenu((v) => !v);
                setShowServerMenu(false);
              }}
              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white border border-white/10 transition-colors cursor-pointer"
              title="Quick Tools, Export & Terminal Actions"
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
            </button>

            {showMoreMenu && (
              <div className="absolute right-0 top-8 w-56 bg-[#1e1e2e]/98 backdrop-blur-xl border border-white/15 rounded-xl shadow-2xl py-1.5 z-50 text-xs font-sans text-gray-200">
                <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-gray-400">
                  Quick Shell Actions
                </div>
                <button
                  type="button"
                  onClick={() => {
                    sendCommandToTab('sudo su -');
                    setShowMoreMenu(false);
                  }}
                  className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center space-x-2 text-left cursor-pointer"
                >
                  <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
                  <span>Root Shell (sudo su -)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    sendCommandToTab('top');
                    setShowMoreMenu(false);
                  }}
                  className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center space-x-2 text-left cursor-pointer"
                >
                  <Activity className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Live Process Monitor (top)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    sendCommandToTab(
                      "alias ls='ls --color=auto' grep='grep --color=auto' ll='ls -la --color=auto' 2>/dev/null; export TERM=xterm-256color COLORTERM=truecolor CLICOLOR=1; echo -e '\\033[1;32m✓ TrueColor Activated!\\033[0m'"
                    );
                    setShowMoreMenu(false);
                  }}
                  className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center space-x-2 text-left cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Colorize Shell Output</span>
                </button>

                <div className="my-1 border-t border-white/10" />

                <button
                  type="button"
                  onClick={() => {
                    handleCopyFullBuffer();
                    setShowMoreMenu(false);
                  }}
                  className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center space-x-2 text-left cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-blue-400" />
                  <span>Copy Full Scrollback</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleExportOutputLog();
                    setShowMoreMenu(false);
                  }}
                  className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center space-x-2 text-left cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Save Output Log (.txt)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleClearBuffer();
                    setShowMoreMenu(false);
                  }}
                  className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center justify-between text-left cursor-pointer"
                >
                  <span className="flex items-center space-x-2">
                    <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
                    <span>Clear Buffer</span>
                  </span>
                  <span className="text-[10px] text-gray-400 font-mono">Ctrl+Shift+L</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    toggleSuggestionBar();
                    setShowMoreMenu(false);
                  }}
                  className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center justify-between text-left cursor-pointer"
                >
                  <span className="flex items-center space-x-2">
                    <Sparkles className="w-3.5 h-3.5 text-blue-400" />
                    <span>{showSuggestionBar ? 'Hide Live Suggestions' : 'Show Live Suggestions'}</span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    toggleFooter();
                    setShowMoreMenu(false);
                  }}
                  className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center justify-between text-left cursor-pointer"
                >
                  <span className="flex items-center space-x-2">
                    <PanelBottomClose className="w-3.5 h-3.5 text-gray-400" />
                    <span>{showFooter ? 'Hide Status Footer' : 'Show Status Footer'}</span>
                  </span>
                  <span className="text-[10px] text-gray-400 font-mono">Ctrl+B</span>
                </button>

                {isTauri() && (
                  <>
                    <div className="my-1 border-t border-white/10" />
                    <button
                      type="button"
                      onClick={() => {
                        void handleLaunchPutty();
                        setShowMoreMenu(false);
                      }}
                      className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center space-x-2 text-left cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5 text-blue-400" />
                      <span>Launch Standalone PuTTY</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Terminal Viewports Container */}
      <div
        ref={terminalViewportRef}
        className="flex-1 relative overflow-hidden terminal-app"
        style={{ backgroundColor: currentTheme.background }}
        onContextMenu={handleContextMenu}
      >
        {/* Floating Search / Find Bar */}
        {searchOpen && (
          <div
            className="absolute top-2 right-4 z-30 flex items-center space-x-1.5 bg-[#1e1e2e]/95 backdrop-blur-md border border-white/20 rounded-xl px-2.5 py-1.5 shadow-2xl text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <Search className="w-3.5 h-3.5 text-gray-400" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => handleSearchChange(e.target.value)}
              onKeyDown={(e) => {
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
                  tabInstances.current.get(activeTab)?.searchAddon.findNext(searchQuery, {
                    caseSensitive: nextCase,
                    regex: searchRegex,
                  });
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
                  tabInstances.current.get(activeTab)?.searchAddon.findNext(searchQuery, {
                    caseSensitive: searchCaseSensitive,
                    regex: nextRegex,
                  });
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

        {tabs.map((tab) => {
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
                ref={(el) => {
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

      {/* Live Inline Command Suggestions Bar */}
      {showSuggestionBar && (
        <TerminalSuggestionBar
          promptBuffer={promptQuery}
          suggestions={liveSuggestions}
          inAltScreen={inAltScreen}
          onInsertSuggestion={(item) => {
            if (extractCommandPlaceholders(item.command).length > 0) {
              setDrawerInitialQuery(item.title);
              setSuggestionsDrawerOpen(true);
            } else {
              insertTextToTerminal(item.command);
            }
          }}
          onRunSuggestion={(item) => {
            if (
              extractCommandPlaceholders(item.command).length > 0 ||
              classifyCommandRisk(item.command) === 'destructive'
            ) {
              setDrawerInitialQuery(item.title);
              setSuggestionsDrawerOpen(true);
            } else {
              sendCommandToTab(item.command);
            }
          }}
          onOpenDrawer={() => {
            setDrawerInitialQuery(promptQuery);
            setSuggestionsDrawerOpen(true);
          }}
          onDismiss={toggleSuggestionBar}
        />
      )}

      {/* Terminal Status Bar (Footer) */}
      {showFooter && (
        <div className="h-6 min-h-[24px] max-h-[24px] bg-[#0f0f18] border-t border-white/[0.08] px-2.5 flex items-center justify-between text-[11px] font-mono text-gray-400 shrink-0 relative select-none overflow-hidden whitespace-nowrap z-10">
          <div className="flex items-center space-x-2.5 overflow-hidden whitespace-nowrap shrink min-w-0">
            <span className="flex items-center space-x-1.5 text-emerald-400 shrink-0" title="PuTTY-Grade Raw PTY Engine">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  activeTabObj?.status === 'error'
                    ? 'bg-rose-400'
                    : activeTabObj?.status === 'connecting'
                    ? 'bg-amber-400 animate-pulse'
                    : 'bg-emerald-400 animate-pulse'
                }`}
              />
              <span className="hidden sm:inline">PuTTY Raw PTY</span>
            </span>
            <span className="text-cyan-400 font-semibold hidden md:flex items-center space-x-1 shrink-0" title="Full TrueColor / 256color support">
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 shrink-0" />
              <span>TrueColor</span>
            </span>
            <span className="hidden lg:inline text-gray-500 shrink-0">UTF-8</span>
            <span className="hidden xl:inline text-gray-500 shrink-0">
              {gridDims.cols}×{gridDims.rows}
            </span>
          </div>

          <div className="flex items-center space-x-1.5 shrink-0 ml-auto">
            {!showSuggestionBar && (
              <button
                type="button"
                onClick={toggleSuggestionBar}
                className="flex items-center space-x-1 bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/25 rounded px-1.5 py-0.5 text-blue-300 transition-colors cursor-pointer text-[10px]"
                title="Show Live Command Suggestion Bar"
              >
                <Sparkles className="w-2.5 h-2.5" />
                <span className="hidden sm:inline">Suggestions</span>
              </button>
            )}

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
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="px-3 py-1 text-[10px] uppercase font-bold text-gray-400 tracking-wider">
                    Color Themes
                  </div>
                  {TERMINAL_THEMES.map((t) => (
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
                  onClick={(e) => e.stopPropagation()}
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
                  ].map((opt) => (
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

            <span className="hidden md:inline truncate max-w-[135px] text-[10px]" title={`${activeTabServer?.username || 'root'}@${activeTabServer?.host || activeTabObj?.serverName}`}>
              {activeTabServer?.username || 'root'}@{activeTabServer?.host || activeTabObj?.serverName || 'server'}
            </span>
            <span className="hidden lg:inline text-[10px] text-gray-500">
              {activeTabObj?.shell || '/bin/bash'}
            </span>

            <button
              onClick={toggleFooter}
              className="p-0.5 hover:text-white hover:bg-white/10 rounded transition-colors text-gray-400 cursor-pointer"
              title="Hide Status Bar / Footer (Ctrl+B to restore)"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        </div>
      )}

      {/* Searchable Command Suggestions & Snippets Drawer */}
      <TerminalSuggestionsDrawer
        isOpen={suggestionsDrawerOpen}
        onClose={() => {
          setSuggestionsDrawerOpen(false);
          setTimeout(() => tabInstances.current.get(activeTab)?.term.focus(), 40);
        }}
        initialQuery={drawerInitialQuery}
        history={serverHistory}
        customSnippets={customSnippets}
        tabCount={tabs.length}
        activeTabTitle={activeTabObj?.title || activeTab}
        onInsertCommand={(cmd) => insertTextToTerminal(cmd)}
        onExecuteCommand={handleExecuteFromDrawer}
        onSaveCustomSnippet={(input: {
          title: string;
          command: string;
          description?: string;
          category?: TerminalSuggestionCategory;
        }) => {
          setCustomSnippets(saveCustomSnippet(input));
        }}
        onDeleteCustomSnippet={(id) => {
          setCustomSnippets(deleteCustomSnippet(id));
        }}
        onClearHistory={() => {
          clearServerHistory(activeTabConnId);
          setHistoryVersion((v) => v + 1);
        }}
      />

      {/* Floating Terminal Context Menu */}
      {contextMenu && (
        <PortalContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={() => setContextMenu(null)}
          className="w-56 bg-[#181825]/95 backdrop-blur-xl border border-white/15 rounded-xl shadow-[0_15px_50px_rgba(0,0,0,0.6)] py-1.5 text-xs text-gray-200 select-none font-sans"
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
            onClick={handleCopyFullBuffer}
            className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center space-x-2 text-left transition-colors cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5 text-cyan-400" />
            <span>Copy Full Scrollback</span>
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
              setDrawerInitialQuery(promptBuffersRef.current.get(activeTab) || '');
              setSuggestionsDrawerOpen(true);
            }}
            className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center justify-between text-left transition-colors cursor-pointer"
          >
            <div className="flex items-center space-x-2">
              <Sparkles className="w-3.5 h-3.5 text-blue-400" />
              <span>Command Suggestions</span>
            </div>
            <span className="text-[10px] text-gray-400 font-mono">Ctrl+K</span>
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
              const currentTab = tabs.find((t) => t.id === activeTab);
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
            onClick={handleClearBuffer}
            className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center space-x-2 text-left transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5 text-amber-400" />
            <span>Clear Buffer</span>
          </button>

          <button
            onClick={handleResetTerminal}
            className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center space-x-2 text-left transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-cyan-400" />
            <span>Reset &amp; Redraw</span>
          </button>

          <button
            onClick={() => {
              toggleFooter();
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
            onClick={() => {
              addTab();
              setContextMenu(null);
            }}
            className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center justify-between text-left transition-colors cursor-pointer"
          >
            <div className="flex items-center space-x-2">
              <Plus className="w-3.5 h-3.5 text-emerald-400" />
              <span>New Terminal Tab</span>
            </div>
            <span className="text-[10px] text-gray-400 font-mono">Ctrl+T</span>
          </button>

          {isTauri() && (
            <button
              onClick={() => {
                void handleLaunchPutty();
                setShowMoreMenu(false);
                setContextMenu(null);
              }}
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
        connId={activeTabConnId}
        onClose={() => {
          setShowRecordingsModal(false);
          refreshRecordingsCount();
        }}
      />
    </div>
  );
}
