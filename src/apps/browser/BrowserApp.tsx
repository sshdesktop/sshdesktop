import React, { useState, useEffect, useRef, useCallback } from 'react';
import { 
  Globe, ArrowLeft, ArrowRight, RotateCw, Home, Lock, 
  ShieldCheck, Star, Plus, X, Search, Activity, Terminal, 
  Layers, Code2, Server, ExternalLink, ZoomIn, ZoomOut,
  AlertCircle, Check, Sparkles, ChevronDown, Radio, Bookmark as BookmarkIcon,
  Laptop, Compass, Copy, ArrowUpRight, Zap, RefreshCw, FileText,
  Clock, Download, Upload, Trash2, FolderPlus, MoreHorizontal,
  Monitor, Smartphone
} from 'lucide-react';
import { BrowserTab, BrowserRoutingMode, BrowserBookmark, DevToolsPanel } from './types';
import { useBrowserStore } from './browserStore';
import { useConnectionStore } from '../../lib/store';
import { 
  sftpReadTextFile, 
  sftpWriteTextFile, 
  sftpMkdir,
  openExternalUrl,
  openBrowserWindow,
  closeBrowserWindow,
  focusBrowserWindow,
  sshStartSocks5,
  sshGetSocks5,
  getProxiedBrowserUrl,
  browserProxyFetch,
  isTauri
} from '../../lib/tauri-bridge';
import DiscoveredServicesBar from './components/DiscoveredServicesBar';
import BrowserDevTools from './components/BrowserDevTools';
import BrowserStartPage from './components/BrowserStartPage';
import { 
  normalizeTargetUrl,
  fetchViaSshGateway,
  prepareHtmlForSandbox,
  SafeHttpMethod
} from './utils/sshHttpGateway';

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

export default function BrowserApp() {
  const { connections, activeConnectionId } = useConnectionStore();
  const activeServer = connections.find(c => c.id === activeConnectionId);
  const serverHost = activeServer ? `${activeServer.username}@${activeServer.host}` : 'remote-server';

  // Server bookmark path computation (~/.sshdesktop/browser_bookmarks.json)
  const username = activeServer?.username || 'root';
  const userHome = username === 'root' ? '/root' : `/home/${username}`;
  const bookmarksFilePath = `${userHome}/.sshdesktop/browser_bookmarks.json`;
  const legacyBookmarksFilePath = `${userHome}/.clouddesk/browser_bookmarks.json`;

  const { 
    bookmarks, setBookmarks, addBookmark, removeBookmark, 
    exportBookmarksJson, importBookmarksJson,
    history, addHistoryItem, deleteHistoryItem, clearHistory, exportHistoryJson,
    showBookmarksBar, setShowBookmarksBar,
    zoomLevel, setZoomLevel,
  } = useBrowserStore();

  // Tabs state - Start with clean New Tab in Server Network mode if connected
  const initialMode = activeConnectionId ? 'server' : 'user';
  const [tabs, setTabs] = useState<BrowserTab[]>([
    {
      id: 'tab-1',
      url: '',
      displayUrl: '',
      socks5Port: 1080,
      title: 'New Tab',
      isLoading: false,
      headers: {},
      networkMode: initialMode,
      userBrowserMode: 'embedded',
      routingMode: initialMode === 'server' ? 'ssh-gateway' : 'direct',
      viewMode: 'interactive',
      history: [],
      historyIndex: -1,
      isTunneled: false,
      devToolsOpen: false,
      activeDevToolsPanel: 'network',
    }
  ]);
  const [activeTabId, setActiveTabId] = useState<string>('tab-1');
  const [urlInput, setUrlInput] = useState('');
  const [tunnelStatusText, setTunnelStatusText] = useState<string | null>(null);
  const [copiedSocks, setCopiedSocks] = useState(false);
  const [copiedCurl, setCopiedCurl] = useState(false);
  const [viewportMode, setViewportMode] = useState<'desktop' | 'mobile'>('desktop');

  // History & Bookmarks Modals
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [showBookmarksModal, setShowBookmarksModal] = useState(false);
  const [bookmarksSearch, setBookmarksSearch] = useState('');
  const [importStatus, setImportStatus] = useState<string | null>(null);

  // Tab Context Menu
  const [tabContextMenu, setTabContextMenu] = useState<{
    tabId: string;
    x: number;
    y: number;
  } | null>(null);

  const urlInputRef = useRef<HTMLInputElement>(null);
  const bookmarkFileInputRef = useRef<HTMLInputElement>(null);

  const activeTab = tabs.find(t => t.id === activeTabId) || tabs[0];
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;

  // Clean up native browser webviews on unmount
  useEffect(() => {
    return () => {
      if (isTauri()) {
        for (const tab of tabsRef.current) {
          closeBrowserWindow(tab.id).catch(() => {});
        }
      }
    };
  }, []);

  // Sync url input with active tab displayUrl
  useEffect(() => {
    if (activeTab) {
      setUrlInput(activeTab.displayUrl || activeTab.url || '');
    }
  }, [activeTab?.id, activeTab?.displayUrl, activeTab?.url]);

  // Load server bookmarks from ~/.sshdesktop/browser_bookmarks.json
  useEffect(() => {
    if (!activeConnectionId) return;

    let isSubscribed = true;
    const hydrateServerBookmarks = async () => {
      try {
        let fileContent = await sftpReadTextFile(activeConnectionId, bookmarksFilePath).catch(() => '');
        if (!fileContent) {
          fileContent = await sftpReadTextFile(activeConnectionId, legacyBookmarksFilePath).catch(() => '');
        }
        if (fileContent && fileContent.trim() && isSubscribed) {
          try {
            const parsed = JSON.parse(fileContent);
            if (Array.isArray(parsed)) {
              setBookmarks(parsed);
            }
          } catch (jsonErr) {
            console.warn('[SSH Desktop Browser] Failed to parse bookmarks JSON:', jsonErr);
          }
        }
      } catch {
        try {
          await sftpMkdir(activeConnectionId, `${userHome}/.sshdesktop`).catch(() => {});
        } catch {}
      }
    };

    hydrateServerBookmarks();
    return () => {
      isSubscribed = false;
    };
  }, [activeConnectionId, bookmarksFilePath, legacyBookmarksFilePath, userHome, setBookmarks]);

  // Helper to persist bookmarks to server file ~/.sshdesktop/browser_bookmarks.json
  const persistBookmarksToServer = useCallback(async (updatedBookmarks: BrowserBookmark[]) => {
    if (!activeConnectionId) return;
    try {
      await sftpMkdir(activeConnectionId, `${userHome}/.sshdesktop`).catch(() => {});
      await sftpWriteTextFile(
        activeConnectionId,
        bookmarksFilePath,
        JSON.stringify(updatedBookmarks, null, 2)
      );
    } catch (err) {
      console.warn('[SSH Desktop Browser] Failed to save bookmarks to server:', err);
    }
  }, [activeConnectionId, bookmarksFilePath, userHome]);

  /**
   * Primary navigation function.
   * When networkMode is 'server' (SSH: ON):
   * Routes traffic through the connected SSH server via SOCKS5 proxy or HTTP gateway.
   */
  const navigateUrl = useCallback(async (
    targetInput: string, 
    tabIdOverride?: string, 
    networkModeOverride?: 'server' | 'user',
    method: 'GET' | 'POST' | 'PUT' | 'DELETE' = 'GET',
    body?: string
  ) => {
    const currentTabId = tabIdOverride || activeTabId;
    const currentTab = tabs.find(t => t.id === currentTabId) || activeTab;
    const effectiveNetworkMode = networkModeOverride || currentTab.networkMode || 'server';

    if (!targetInput.trim() || targetInput.trim() === 'about:newtab') {
      // Reset to Start Page
      setTabs(prev => prev.map(t => {
        if (t.id !== currentTabId) return t;
        return {
          ...t,
          url: '',
          displayUrl: '',
          socks5Port: 1080,
          title: 'New Tab',
          isLoading: false,
          error: null,
          isTunneled: false,
          htmlContent: undefined,
          jsonContent: undefined,
          textContent: undefined,
          statusCode: undefined,
          statusText: undefined,
          headers: {},
          latencyMs: undefined,
          bytesReceived: undefined,
          executedCommand: undefined,
          userBrowserMode: 'embedded',
          viewMode: 'interactive',
        };
      }));
      if (currentTabId === activeTabId) {
        setUrlInput('');
      }
      return;
    }

    const resolvedUrl = normalizeTargetUrl(targetInput);

    const effectiveBrowserMode = currentTab.userBrowserMode || 'embedded';

    // Update active tab loading state & history
    setTabs(prev => prev.map(t => {
      if (t.id !== currentTabId) return t;
      const newHistory = t.history.slice(0, t.historyIndex + 1);
      if (newHistory[newHistory.length - 1] !== resolvedUrl) {
        newHistory.push(resolvedUrl);
      }
      return {
        ...t,
        url: resolvedUrl,
        displayUrl: resolvedUrl,
        title: resolvedUrl,
        isLoading: true,
        error: null,
        history: newHistory,
        historyIndex: newHistory.length - 1,
        networkMode: effectiveNetworkMode,
        routingMode: effectiveNetworkMode === 'server' ? 'ssh-gateway' : 'direct',
        userBrowserMode: effectiveBrowserMode,
      };
    }));

    if (currentTabId === activeTabId) {
      setUrlInput(resolvedUrl);
    }

    // -------------------------------------------------------------
    // Branch 1: Server Network Mode (SSH: ON)
    // -------------------------------------------------------------
    if (effectiveNetworkMode === 'server') {
      if (!activeConnectionId) {
        setTabs(prev => prev.map(t => {
          if (t.id !== currentTabId) return t;
          return {
            ...t,
            isLoading: false,
            statusCode: 503,
            statusText: 'No Server Connection',
            error: `Not connected to an SSH server. Server Network mode (SSH: ON) routes all traffic through your remote Linux server via SOCKS5 proxy. Please connect to a server in SSH Desktop, or toggle to "SSH: OFF" to browse directly from your PC.`,
            isTunneled: false,
          };
        }));
        return;
      }

      setTunnelStatusText(`Starting SOCKS5 proxy & routing ${resolvedUrl} via SSH server...`);

      // 1. Start or resolve active SSH Dynamic SOCKS5 Proxy
      let socksPort = 1080;
      try {
        socksPort = await sshStartSocks5(activeConnectionId, 1080);
      } catch (e: any) {
        const errorMsg = e?.message || String(e);
        console.warn('[BrowserApp] SOCKS5 proxy start notice:', errorMsg);
        setTabs(prev => prev.map(t => {
          if (t.id !== currentTabId) return t;
          return {
            ...t,
            isLoading: false,
            statusCode: 502,
            statusText: 'Proxy Failed',
            error: `Failed to initialize SSH SOCKS5 proxy: ${errorMsg}. Please ensure your SSH connection is active.`,
            isTunneled: false,
          };
        }));
        return;
      }

      // If in Desktop Mode (native), launch/focus native browser window
      if (effectiveBrowserMode === 'native' && isTauri()) {
        openBrowserWindow(
          resolvedUrl,
          resolvedUrl,
          `socks5://127.0.0.1:${socksPort}`,
          currentTabId
        ).catch(err => {
          console.warn('[BrowserApp] Native browser window error:', err);
          openExternalUrl(resolvedUrl, activeConnectionId, true);
        });
      }

      // Fetch content via SSH Gateway cURL for in-tab Web Mode display
      try {
        const sshRes = await fetchViaSshGateway(
          activeConnectionId,
          resolvedUrl,
          method as SafeHttpMethod,
          {},
          body
        );

        let preparedHtml: string | undefined = undefined;
        let jsonVal: any = undefined;
        let textVal: string | undefined = undefined;

        if (sshRes.isJson) {
          try { jsonVal = JSON.parse(sshRes.body); } catch { textVal = sshRes.body; }
        } else if (sshRes.isHtml || sshRes.body.includes('<html') || sshRes.body.includes('<!DOCTYPE')) {
          preparedHtml = prepareHtmlForSandbox(sshRes.body, resolvedUrl);
        } else {
          textVal = sshRes.body;
        }

        setTabs(prev => prev.map(t => {
          if (t.id !== currentTabId) return t;
          return {
            ...t,
            url: resolvedUrl,
            displayUrl: resolvedUrl,
            title: resolvedUrl,
            isLoading: false,
            statusCode: sshRes.statusCode,
            statusText: sshRes.statusText,
            socks5Port: socksPort,
            isTunneled: true,
            routingMode: 'ssh-gateway',
            viewMode: t.viewMode || 'interactive',
            error: null,
            htmlContent: preparedHtml,
            jsonContent: jsonVal,
            textContent: textVal,
            latencyMs: sshRes.latencyMs,
            bytesReceived: sshRes.bytesReceived,
            headers: sshRes.headers || {},
          };
        }));
      } catch (gatewayErr: any) {
        console.warn('[BrowserApp] SSH gateway fetch notice:', gatewayErr);
        // Fallback for live streaming or complex web apps
        setTabs(prev => prev.map(t => {
          if (t.id !== currentTabId) return t;
          return {
            ...t,
            url: resolvedUrl,
            displayUrl: resolvedUrl,
            title: resolvedUrl,
            isLoading: false,
            statusCode: 200,
            statusText: 'SOCKS5 Active',
            socks5Port: socksPort,
            isTunneled: true,
            routingMode: 'ssh-gateway',
            viewMode: t.viewMode || 'interactive',
            error: null,
          };
        }));
      }

      setTunnelStatusText(`SSH SOCKS5 Proxy active on 127.0.0.1:${socksPort} (Encrypted Tunnel)`);

      addHistoryItem({
        url: resolvedUrl,
        title: resolvedUrl,
        statusCode: 200,
        serverHost: serverHost,
      });
    } else {
      // -------------------------------------------------------------
      // Branch 2: User Network Mode (SSH: OFF) - Direct Local PC
      // -------------------------------------------------------------
      if (effectiveBrowserMode === 'native' && isTauri()) {
        openBrowserWindow(
          resolvedUrl,
          resolvedUrl,
          undefined,
          currentTabId
        ).catch(err => {
          console.warn('[BrowserApp] Native browser window error:', err);
          openExternalUrl(resolvedUrl, activeConnectionId, false);
        });
      }

      try {
        let preparedHtml: string | undefined = undefined;
        let jsonVal: any = undefined;
        let textVal: string | undefined = undefined;
        let statusCode = 200;
        let finalUrl = resolvedUrl;

        if (isTauri()) {
          const proxyRes = await browserProxyFetch(resolvedUrl);
          statusCode = proxyRes.status;
          finalUrl = proxyRes.final_url || resolvedUrl;
          if (proxyRes.content_type?.toLowerCase().includes('json')) {
            try { jsonVal = JSON.parse(proxyRes.body); } catch { textVal = proxyRes.body; }
          } else if (proxyRes.content_type?.toLowerCase().includes('html') || proxyRes.body.includes('<html') || proxyRes.body.includes('<!DOCTYPE')) {
            preparedHtml = prepareHtmlForSandbox(proxyRes.body, finalUrl);
          } else {
            textVal = proxyRes.body;
          }
        } else {
          // Web Mode: fetch via proxy endpoint
          const proxyUrl = getProxiedBrowserUrl(resolvedUrl, activeConnectionId);
          try {
            const resp = await fetch(proxyUrl);
            statusCode = resp.status;
            const ct = resp.headers.get('content-type') || 'text/html';
            const bodyStr = await resp.text();
            if (ct.includes('json')) {
              try { jsonVal = JSON.parse(bodyStr); } catch { textVal = bodyStr; }
            } else if (ct.includes('html') || bodyStr.includes('<html') || bodyStr.includes('<!DOCTYPE')) {
              preparedHtml = prepareHtmlForSandbox(bodyStr, resolvedUrl);
            } else {
              textVal = bodyStr;
            }
          } catch {
            // direct iframe fallback
          }
        }

        setTabs(prev => prev.map(t => {
          if (t.id !== currentTabId) return t;
          return {
            ...t,
            url: resolvedUrl,
            displayUrl: finalUrl,
            title: resolvedUrl,
            isLoading: false,
            statusCode,
            statusText: statusCode === 200 ? 'PC Direct' : `HTTP ${statusCode}`,
            error: null,
            routingMode: 'direct',
            viewMode: t.viewMode || 'interactive',
            isTunneled: false,
            htmlContent: preparedHtml,
            jsonContent: jsonVal,
            textContent: textVal,
          };
        }));
      } catch (proxyErr) {
        console.warn('[BrowserApp] User network proxy error:', proxyErr);
        setTabs(prev => prev.map(t => {
          if (t.id !== currentTabId) return t;
          return {
            ...t,
            url: resolvedUrl,
            displayUrl: resolvedUrl,
            title: resolvedUrl,
            isLoading: false,
            statusCode: 200,
            statusText: 'PC Direct',
            error: null,
            routingMode: 'direct',
            viewMode: t.viewMode || 'interactive',
            isTunneled: false,
          };
        }));
      }

      addHistoryItem({
        url: resolvedUrl,
        title: resolvedUrl,
        statusCode: 200,
        serverHost: 'PC Network',
      });
    }
  }, [activeTabId, tabs, activeTab, activeConnectionId, serverHost, addHistoryItem]);

  // Handle switching between Web Mode (embedded in-tab) and Desktop Mode (native window / system browser)
  const handleSetBrowserMode = useCallback((tabId: string, mode: 'embedded' | 'native') => {
    setTabs(prev => prev.map(t => {
      if (t.id !== tabId) return t;
      return { ...t, userBrowserMode: mode };
    }));
    const targetTab = tabs.find(t => t.id === tabId);
    if (targetTab && (targetTab.displayUrl || targetTab.url)) {
      if (mode === 'native' && isTauri()) {
        const proxyArg = targetTab.networkMode === 'server' ? `socks5://127.0.0.1:${targetTab.socks5Port || 1080}` : undefined;
        openBrowserWindow(
          targetTab.displayUrl || targetTab.url,
          targetTab.title || targetTab.displayUrl || targetTab.url,
          proxyArg,
          tabId
        ).catch(() => {});
      }
    }
  }, [tabs]);

  // Listen for iframe navigation events triggered from sandboxed link clicks or form submissions
  useEffect(() => {
    const handleIframeNavMessage = (e: MessageEvent) => {
      if (e.data?.type === 'sshdesktop-browser-navigate' && e.data?.url) {
        navigateUrl(e.data.url, activeTabId);
      } else if (e.data?.type === 'sshdesktop-browser-submit' && e.data?.url) {
        navigateUrl(e.data.url, activeTabId, undefined, e.data.method, e.data.body);
      }
    };
    window.addEventListener('message', handleIframeNavMessage);
    return () => window.removeEventListener('message', handleIframeNavMessage);
  }, [activeTabId, navigateUrl]);

  // Toggle SSH Network mode (Server Network vs User Network) on specific tab
  const handleToggleNetworkMode = async (tabId: string) => {
    const currentTab = tabs.find(t => t.id === tabId);
    if (!currentTab) return;
    const newMode: 'server' | 'user' = currentTab.networkMode === 'server' ? 'user' : 'server';

    setTabs(prev => prev.map(t => {
      if (t.id !== tabId) return t;
      return {
        ...t,
        networkMode: newMode,
        routingMode: newMode === 'server' ? 'ssh-gateway' : 'direct',
      };
    }));

    if (currentTab.displayUrl || currentTab.url) {
      await navigateUrl(currentTab.displayUrl || currentTab.url, tabId, newMode);
    }
  };

  // Add new tab with clean Start Page
  const handleAddNewTab = useCallback(() => {
    const newId = `tab-${Date.now()}`;
    const defaultMode: 'server' | 'user' = activeTab ? activeTab.networkMode : (activeConnectionId ? 'server' : 'user');
    const newTab: BrowserTab = {
      id: newId,
      url: '',
      displayUrl: '',
      socks5Port: 1080,
      title: 'New Tab',
      isLoading: false,
      headers: {},
      networkMode: defaultMode,
      userBrowserMode: 'embedded',
      routingMode: defaultMode === 'server' ? 'ssh-gateway' : 'direct',
      viewMode: 'interactive',
      history: [],
      historyIndex: -1,
      isTunneled: false,
      devToolsOpen: false,
      activeDevToolsPanel: 'network',
    };
    setTabs(prev => [...prev, newTab]);
    setActiveTabId(newId);
    setUrlInput('');
  }, [activeTab, activeConnectionId]);

  const handleCloseTab = useCallback((id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (tabs.length === 1) return;
    if (isTauri()) {
      closeBrowserWindow(id).catch(() => {});
    }
    const remaining = tabs.filter(t => t.id !== id);
    setTabs(remaining);
    if (activeTabId === id) {
      const nextTab = remaining[remaining.length - 1];
      setActiveTabId(nextTab.id);
    }
  }, [tabs, activeTabId]);

  const handleDuplicateTab = (id: string) => {
    const target = tabs.find(t => t.id === id);
    if (!target) return;
    const newId = `tab-${Date.now()}`;
    const dup: BrowserTab = {
      ...target,
      id: newId,
      title: target.title ? `${target.title} (Copy)` : 'New Tab',
    };
    setTabs(prev => [...prev, dup]);
    setActiveTabId(newId);
    setTabContextMenu(null);
  };

  const handleCloseOtherTabs = (id: string) => {
    if (isTauri()) {
      for (const t of tabs) {
        if (t.id !== id) closeBrowserWindow(t.id).catch(() => {});
      }
    }
    setTabs(prev => prev.filter(t => t.id === id));
    setActiveTabId(id);
    setTabContextMenu(null);
  };

  const handleGoBack = () => {
    if (activeTab.historyIndex > 0) {
      const prevUrl = activeTab.history[activeTab.historyIndex - 1];
      setTabs(prev => prev.map(t => t.id === activeTabId ? { ...t, historyIndex: t.historyIndex - 1 } : t));
      navigateUrl(prevUrl);
    }
  };

  const handleGoForward = () => {
    if (activeTab.historyIndex < activeTab.history.length - 1) {
      const nextUrl = activeTab.history[activeTab.historyIndex + 1];
      setTabs(prev => prev.map(t => t.id === activeTabId ? { ...t, historyIndex: t.historyIndex + 1 } : t));
      navigateUrl(nextUrl);
    }
  };

  // Bookmark toggling and auto-saving to server ~/.sshdesktop/browser_bookmarks.json
  const isCurrentBookmarked = bookmarks.some(
    b => (activeTab.displayUrl && b.url === activeTab.displayUrl) || (activeTab.url && b.url === activeTab.url)
  );

  const handleToggleBookmark = useCallback(() => {
    if (!activeTab.displayUrl && !activeTab.url) return;
    let nextList: BrowserBookmark[];
    if (isCurrentBookmarked) {
      nextList = bookmarks.filter(
        b => b.url !== activeTab.displayUrl && b.url !== activeTab.url
      );
      const target = bookmarks.find(
        b => b.url === activeTab.displayUrl || b.url === activeTab.url
      );
      if (target) removeBookmark(target.id);
    } else {
      const newBm: BrowserBookmark = {
        id: `bm-${Date.now()}`,
        title: activeTab.title || activeTab.displayUrl,
        url: activeTab.displayUrl || activeTab.url,
        tag: activeTab.networkMode === 'server' ? 'dev' : 'public',
        icon: activeTab.networkMode === 'server' ? 'server' : 'globe',
      };
      nextList = [newBm, ...bookmarks];
      addBookmark(newBm);
    }
    persistBookmarksToServer(nextList);
  }, [activeTab, bookmarks, isCurrentBookmarked, removeBookmark, addBookmark, persistBookmarksToServer]);

  const handleRemoveBookmark = (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const nextList = bookmarks.filter(b => b.id !== id);
    removeBookmark(id);
    persistBookmarksToServer(nextList);
  };

  // Inspect panel switching per-tab
  const handlePanelChange = (panel: DevToolsPanel) => {
    setTabs(prev => prev.map(t => 
      t.id === activeTabId ? { ...t, activeDevToolsPanel: panel } : t
    ));
  };

  // Toggle Inspect panel on active tab
  const handleToggleDevTools = useCallback(() => {
    setTabs(prev => prev.map(t => 
      t.id === activeTabId ? { ...t, devToolsOpen: !t.devToolsOpen } : t
    ));
  }, [activeTabId]);

  // Comprehensive keyboard shortcut listener
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ctrl+T / Cmd+T: New Tab
      if ((e.ctrlKey || e.metaKey) && (e.key === 't' || e.key === 'T')) {
        e.preventDefault();
        handleAddNewTab();
        return;
      }

      // Ctrl+W / Cmd+W: Close Tab
      if ((e.ctrlKey || e.metaKey) && (e.key === 'w' || e.key === 'W')) {
        e.preventDefault();
        if (activeTabId) {
          handleCloseTab(activeTabId);
        }
        return;
      }

      // Ctrl+L / Cmd+L: Focus Omnibox
      if ((e.ctrlKey || e.metaKey) && (e.key === 'l' || e.key === 'L')) {
        e.preventDefault();
        urlInputRef.current?.focus();
        urlInputRef.current?.select();
        return;
      }

      // Ctrl+D / Cmd+D: Bookmark Active Tab
      if ((e.ctrlKey || e.metaKey) && (e.key === 'd' || e.key === 'D')) {
        e.preventDefault();
        handleToggleBookmark();
        return;
      }

      // Ctrl+R / Cmd+R or F5: Reload Active Tab
      if (((e.ctrlKey || e.metaKey) && (e.key === 'r' || e.key === 'R')) || e.key === 'F5') {
        e.preventDefault();
        if (activeTab && (activeTab.displayUrl || activeTab.url)) {
          navigateUrl(activeTab.displayUrl || activeTab.url);
        }
        return;
      }

      // F12 or Ctrl+Shift+I: Toggle DevTools
      if (e.key === 'F12' || ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'i' || e.key === 'I'))) {
        e.preventDefault();
        handleToggleDevTools();
        return;
      }

      // Ctrl+H / Cmd+H: Open History Modal
      if ((e.ctrlKey || e.metaKey) && (e.key === 'h' || e.key === 'H')) {
        e.preventDefault();
        setShowHistoryModal(prev => !prev);
        return;
      }

      // Escape: Dismiss modals or menus
      if (e.key === 'Escape') {
        setShowHistoryModal(false);
        setShowBookmarksModal(false);
        setTabContextMenu(null);
        return;
      }

      // Ctrl+1 to Ctrl+8: Quick Tab Jump
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key >= '1' && e.key <= '8') {
        const idx = parseInt(e.key, 10) - 1;
        if (tabs[idx]) {
          e.preventDefault();
          setActiveTabId(tabs[idx].id);
        }
        return;
      }

      // Ctrl+9: Jump to Last Tab
      if ((e.ctrlKey || e.metaKey) && e.key === '9') {
        e.preventDefault();
        if (tabs.length > 0) {
          setActiveTabId(tabs[tabs.length - 1].id);
        }
        return;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [tabs, activeTabId, activeTab, handleAddNewTab, handleCloseTab, handleToggleBookmark, handleToggleDevTools, navigateUrl]);

  const filteredHistory = historySearch.trim()
    ? history.filter(h => 
        h.url.toLowerCase().includes(historySearch.toLowerCase()) || 
        h.title.toLowerCase().includes(historySearch.toLowerCase())
      )
    : history;

  const filteredBookmarks = bookmarksSearch.trim()
    ? bookmarks.filter(b => 
        b.url.toLowerCase().includes(bookmarksSearch.toLowerCase()) || 
        b.title.toLowerCase().includes(bookmarksSearch.toLowerCase())
      )
    : bookmarks;

  return (
    <div 
      className="flex flex-col h-full w-full bg-[#1e1e2e] text-[#cdd6f4] select-none overflow-hidden font-sans browser-app"
      onClick={() => setTabContextMenu(null)}
    >
      {/* Top Tabs Bar */}
      <div className="flex items-center justify-between px-2 pt-1.5 bg-[#181825] border-b border-white/[0.08] shrink-0">
        <div className="flex items-center space-x-1 overflow-x-auto no-scrollbar">
          {tabs.map((tab, idx) => {
            const isActive = tab.id === activeTabId;
            return (
              <div
                key={tab.id}
                onClick={() => setActiveTabId(tab.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setTabContextMenu({ tabId: tab.id, x: e.clientX, y: e.clientY });
                }}
                className={`flex items-center space-x-2 px-3 py-1.5 rounded-t-xl text-xs transition-all cursor-pointer group max-w-[220px] border-t border-x ${
                  isActive
                    ? 'bg-[#1e1e2e] text-white border-white/10 font-medium shadow-sm'
                    : 'bg-[#11111b] text-gray-400 hover:text-gray-200 border-transparent hover:bg-white/5'
                }`}
              >
                {tab.isLoading ? (
                  <div className="w-3.5 h-3.5 border-2 border-blue-400 border-t-transparent rounded-full animate-spin shrink-0" />
                ) : (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleToggleNetworkMode(tab.id);
                    }}
                    className={`w-3.5 h-3.5 rounded-full flex items-center justify-center shrink-0 transition-transform active:scale-90 ${
                      tab.networkMode === 'server' ? 'text-emerald-400' : 'text-blue-400'
                    }`}
                    title={tab.networkMode === 'server' ? 'SSH Server Network (Click to toggle)' : 'PC Direct Network (Click to toggle)'}
                  >
                    {tab.networkMode === 'server' ? (
                      <Server className="w-3 h-3" />
                    ) : (
                      <Globe className="w-3 h-3" />
                    )}
                  </button>
                )}

                <span className="truncate flex-1 font-medium">{tab.title || tab.displayUrl || 'New Tab'}</span>

                {tab.userBrowserMode === 'native' && (
                  <span className="px-1 py-0.2 rounded text-[9px] font-bold bg-purple-500/20 text-purple-300 border border-purple-500/30 shrink-0" title="Desktop Mode Active">
                    Desk
                  </span>
                )}

                {tabs.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => handleCloseTab(tab.id, e)}
                    className="opacity-0 group-hover:opacity-100 hover:text-rose-400 p-0.5 rounded transition-opacity cursor-pointer"
                    title="Close tab (Ctrl+W)"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}

          <button
            type="button"
            onClick={handleAddNewTab}
            className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            title="New Tab (Ctrl+T)"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Top Right Quick Utilities */}
        <div className="flex items-center space-x-1.5 text-xs pb-1">
          <button
            type="button"
            onClick={() => setShowBookmarksModal(true)}
            className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            title="Bookmarks Manager"
          >
            <BookmarkIcon className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setShowHistoryModal(true)}
            className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            title="Browsing History (Ctrl+H)"
          >
            <Clock className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Navigation Toolbar & Omnibox */}
      <div className="flex items-center space-x-2 px-3 py-2 bg-[#181825] border-b border-white/[0.08] shrink-0">
        <div className="flex items-center space-x-1 text-gray-400">
          <button
            type="button"
            onClick={handleGoBack}
            disabled={activeTab.historyIndex <= 0}
            className="p-1.5 rounded-lg hover:bg-white/10 hover:text-white disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-gray-400 cursor-pointer transition-colors"
            title="Back (Alt+Left)"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleGoForward}
            disabled={activeTab.historyIndex >= activeTab.history.length - 1}
            className="p-1.5 rounded-lg hover:bg-white/10 hover:text-white disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-gray-400 cursor-pointer transition-colors"
            title="Forward (Alt+Right)"
          >
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              if (activeTab.displayUrl || activeTab.url) {
                navigateUrl(activeTab.displayUrl || activeTab.url);
              }
            }}
            className="p-1.5 rounded-lg hover:bg-white/10 hover:text-white cursor-pointer transition-colors"
            title="Reload (Ctrl+R / F5)"
          >
            <RotateCw className={`w-4 h-4 ${activeTab.isLoading ? 'animate-spin text-blue-400' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => navigateUrl('')}
            className="p-1.5 rounded-lg hover:bg-white/10 hover:text-white cursor-pointer transition-colors"
            title="Home (Start Page)"
          >
            <Home className="w-4 h-4" />
          </button>
        </div>

        {/* Every Tab Network Toggle: SSH ON (Server Network) vs SSH OFF (User Network) */}
        <button
          type="button"
          onClick={() => handleToggleNetworkMode(activeTab.id)}
          className={`flex items-center space-x-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium border transition-all cursor-pointer shadow-sm shrink-0 ${
            activeTab.networkMode === 'server'
              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25'
              : 'bg-blue-500/15 border-blue-500/40 text-blue-300 hover:bg-blue-500/25'
          }`}
          title={
            activeTab.networkMode === 'server'
              ? 'SSH: ON (Server Network): All requests sent to remote SSH server. Click to switch to PC Network.'
              : 'SSH: OFF (PC Network): Direct local PC browsing. Click to route via SSH server.'
          }
        >
          {activeTab.networkMode === 'server' ? (
            <>
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <Server className="w-3.5 h-3.5 text-emerald-400" />
              <span className="font-bold">SSH: ON</span>
              <span className="text-[10px] text-emerald-400/90 font-mono hidden md:inline">(Server)</span>
            </>
          ) : (
            <>
              <span className="w-2 h-2 rounded-full bg-blue-400" />
              <Laptop className="w-3.5 h-3.5 text-blue-400" />
              <span className="font-bold">SSH: OFF</span>
              <span className="text-[10px] text-blue-300/90 font-mono hidden md:inline">(PC Direct)</span>
            </>
          )}
        </button>

        {/* Browser Mode Switcher: Web Mode (In-Tab) vs Desktop Mode (Native / System Browser) */}
        <div className="flex items-center bg-[#11111b] p-0.5 rounded-xl border border-white/10 shrink-0">
          <button
            type="button"
            onClick={() => handleSetBrowserMode(activeTab.id, 'embedded')}
            className={`flex items-center space-x-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              activeTab.userBrowserMode === 'embedded' || !activeTab.userBrowserMode
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-gray-400 hover:text-white'
            }`}
            title="Web Mode: Interactive embedded browser directly inside this tab"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>Web Mode</span>
          </button>
          <button
            type="button"
            onClick={() => handleSetBrowserMode(activeTab.id, 'native')}
            className={`flex items-center space-x-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              activeTab.userBrowserMode === 'native'
                ? 'bg-purple-600 text-white shadow-sm'
                : 'text-gray-400 hover:text-white'
            }`}
            title="Desktop Mode: Native desktop window / system browser with in-tab controls"
          >
            <Laptop className="w-3.5 h-3.5" />
            <span>Desktop Mode</span>
          </button>
        </div>

        {/* Address Omnibox */}
        <div className="flex-1 flex items-center bg-[#11111b] border border-white/10 rounded-2xl px-3 py-1.5 focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/20 shadow-inner transition-all">
          {/* Security / Server Status Badge */}
          <div className="flex items-center space-x-1.5 text-xs mr-2">
            {activeTab.networkMode === 'server' ? (
              <span 
                className="flex items-center space-x-1 text-emerald-400"
                title={`Routing through SSH Server: ${serverHost}`}
              >
                <Server className="w-3.5 h-3.5 text-emerald-400" />
                <span className="font-semibold text-[10px] hidden sm:inline">SSH Server</span>
              </span>
            ) : activeTab.displayUrl?.startsWith('https://') ? (
              <span title="Direct PC HTTPS Connection">
                <Lock className="w-3.5 h-3.5 text-blue-400" />
              </span>
            ) : (
              <span title="Direct PC HTTP Connection">
                <Globe className="w-3.5 h-3.5 text-gray-400" />
              </span>
            )}
          </div>

          {/* URL Input Bar */}
          <input
            ref={urlInputRef}
            type="text"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                navigateUrl(urlInput);
              }
            }}
            placeholder="Type any public URL or IP (e.g. localhost:8080, 192.168.1.1, google.com)..."
            className="flex-1 bg-transparent border-none text-xs text-white font-mono focus:outline-none placeholder-gray-500 select-all"
          />

          {/* HTTP Status Code Badge (when SSH: ON) */}
          {activeTab.networkMode === 'server' && activeTab.statusCode && (
            <div 
              className={`flex items-center space-x-1 px-2 py-0.5 rounded-lg text-[10px] font-mono mr-1.5 shrink-0 border ${
                activeTab.statusCode >= 200 && activeTab.statusCode < 300
                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                  : activeTab.statusCode >= 300 && activeTab.statusCode < 400
                  ? 'bg-cyan-500/15 border-cyan-500/30 text-cyan-300'
                  : activeTab.statusCode >= 400 && activeTab.statusCode < 500
                  ? 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                  : 'bg-rose-500/15 border-rose-500/30 text-rose-300'
              }`}
              title={`HTTP Response Status: ${activeTab.statusCode} ${activeTab.statusText || ''}`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${
                activeTab.statusCode >= 200 && activeTab.statusCode < 300 ? 'bg-emerald-400' : 'bg-amber-400'
              }`} />
              <span>{activeTab.statusCode} {activeTab.statusText || 'OK'}</span>
            </div>
          )}

          {/* Latency Badge (when SSH: ON) */}
          {activeTab.networkMode === 'server' && activeTab.latencyMs !== undefined && (
            <div 
              className="flex items-center space-x-1 px-2 py-0.5 rounded-lg bg-blue-500/10 border border-blue-500/30 text-[10px] font-mono text-blue-300 mr-1.5 shrink-0"
              title={`Roundtrip latency through SSH server: ${activeTab.latencyMs}ms`}
            >
              <Zap className="w-2.5 h-2.5 text-blue-400" />
              <span>{activeTab.latencyMs}ms</span>
            </div>
          )}

          {/* Data Received Badge */}
          {activeTab.networkMode === 'server' && activeTab.bytesReceived && (
            <div 
              className="hidden lg:flex items-center space-x-1 px-2 py-0.5 rounded-lg bg-white/5 border border-white/10 text-[10px] font-mono text-gray-300 mr-1.5 shrink-0"
              title={`Data received: ${formatBytes(activeTab.bytesReceived)}`}
            >
              <span>{formatBytes(activeTab.bytesReceived)}</span>
            </div>
          )}

          {/* Bookmark Star Button */}
          {Boolean(activeTab.displayUrl || activeTab.url) && (
            <button
              type="button"
              onClick={handleToggleBookmark}
              className={`p-1 rounded-lg ml-1 transition-colors cursor-pointer ${
                isCurrentBookmarked ? 'text-amber-400' : 'text-gray-400 hover:text-white'
              }`}
              title={
                isCurrentBookmarked
                  ? `Remove Bookmark (synced with ${userHome}/.sshdesktop)`
                  : `Bookmark to ${userHome}/.sshdesktop (Ctrl+D)`
              }
            >
              <Star className={`w-3.5 h-3.5 ${isCurrentBookmarked ? 'fill-amber-400' : ''}`} />
            </button>
          )}

          {/* Open in Desktop PC Browser */}
          {Boolean(activeTab.displayUrl || activeTab.url) && (
            <button
              type="button"
              onClick={() => {
                if (isTauri()) {
                  const proxyArg = activeTab.networkMode === 'server' ? `socks5://127.0.0.1:${activeTab.socks5Port || 1080}` : undefined;
                  openBrowserWindow(activeTab.displayUrl || activeTab.url, activeTab.title || activeTab.displayUrl || activeTab.url, proxyArg, activeTab.id)
                    .catch(() => openExternalUrl(activeTab.displayUrl || activeTab.url, activeConnectionId, activeTab.networkMode === 'server'));
                } else {
                  openExternalUrl(activeTab.displayUrl || activeTab.url, activeConnectionId, activeTab.networkMode === 'server');
                }
              }}
              className="p-1 rounded-lg ml-1 text-gray-400 hover:text-blue-300 hover:bg-white/10 transition-colors cursor-pointer flex items-center space-x-1"
              title="Open in your default external PC browser (Chrome/Edge/Firefox)"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* View Mode Switcher: Interactive vs Telemetry */}
        {Boolean(activeTab.displayUrl || activeTab.url) && (
          <button
            type="button"
            onClick={() => {
              const nextMode = activeTab.viewMode === 'telemetry' ? 'interactive' : 'telemetry';
              setTabs(prev => prev.map(t => t.id === activeTab.id ? { ...t, viewMode: nextMode } : t));
            }}
            className={`flex items-center space-x-1 px-2.5 py-1.5 rounded-xl text-xs transition-colors cursor-pointer border ${
              activeTab.viewMode === 'telemetry'
                ? 'bg-purple-600/20 text-purple-300 border-purple-500/40'
                : 'bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white border-white/10'
            }`}
            title={activeTab.viewMode === 'telemetry' ? 'Switch to Interactive Webview / Iframe' : 'Switch to SOCKS5 Telemetry & Tunnel Inspector'}
          >
            {activeTab.viewMode === 'telemetry' ? (
              <>
                <Compass className="w-3.5 h-3.5 text-purple-400" />
                <span>Interactive</span>
              </>
            ) : (
              <>
                <Radio className="w-3.5 h-3.5 text-emerald-400" />
                <span>Telemetry</span>
              </>
            )}
          </button>
        )}

        {/* Inspect / DevTools Toggle */}
        <button
          type="button"
          onClick={handleToggleDevTools}
          className={`flex items-center space-x-1 px-2.5 py-1.5 rounded-xl text-xs transition-colors cursor-pointer border ${
            activeTab.devToolsOpen 
              ? 'bg-blue-600/30 text-blue-300 border-blue-500/40 shadow-sm' 
              : 'bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white border-white/10'
          }`}
          title="Inspect Network, Headers & SSH Response (F12 / DevTools)"
        >
          <Code2 className="w-3.5 h-3.5" />
          <span>Inspect</span>
        </button>
      </div>

      {/* Bookmarks Bar - Synced to ~/.sshdesktop/browser_bookmarks.json */}
      {showBookmarksBar && bookmarks.length > 0 && (
        <div className="flex items-center space-x-1.5 px-3 py-1.5 bg-[#181825]/90 border-b border-white/[0.06] overflow-x-auto no-scrollbar shrink-0 text-xs">
          <div className="flex items-center space-x-1 text-gray-500 mr-1 shrink-0 text-[10px] uppercase font-semibold">
            <BookmarkIcon className="w-3 h-3 text-amber-400/80" />
            <span>Server:</span>
          </div>

          {bookmarks.map(bm => (
            <div
              key={bm.id}
              onClick={() => navigateUrl(bm.url)}
              className="group flex items-center space-x-1.5 px-2.5 py-1 rounded-xl bg-white/5 hover:bg-white/10 hover:text-white text-gray-300 border border-white/5 text-[11px] transition-colors cursor-pointer shrink-0"
              title={`Open ${bm.url}`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${bm.tag === 'dev' ? 'bg-emerald-400' : 'bg-blue-400'}`} />
              <span className="truncate max-w-[140px]">{bm.title}</span>
              <button
                type="button"
                onClick={(e) => handleRemoveBookmark(bm.id, e)}
                className="opacity-0 group-hover:opacity-100 hover:text-rose-400 p-0.5 rounded transition-opacity"
                title="Remove bookmark from server"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Discovered Server Web Services Bar */}
      {activeConnectionId && (
        <DiscoveredServicesBar
          connId={activeConnectionId}
          onSelectService={(target) => navigateUrl(target)}
        />
      )}

      {/* Main Page Viewport - Active Tab Content with Zoom Level Applied */}
      <div 
        style={{ zoom: `${zoomLevel}%` }}
        className="flex-1 w-full h-full relative overflow-hidden bg-[#1e1e2e]"
      >
        {/* Loading overlay bar */}
        {activeTab.isLoading && (
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-blue-500 animate-pulse z-20" />
        )}

        {/* Tab Viewports */}
        {tabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          const isNewTab = !tab.url || tab.url === 'about:newtab';

          return (
            <div
              key={tab.id}
              style={{ display: isActive ? 'flex' : 'none' }}
              className="w-full h-full relative flex-col overflow-hidden bg-[#1e1e2e]"
            >
              {isNewTab ? (
                /* Clean Start Page */
                <BrowserStartPage
                  onNavigate={(target) => navigateUrl(target, tab.id, tab.networkMode)}
                  networkMode={tab.networkMode}
                  onToggleNetworkMode={() => handleToggleNetworkMode(tab.id)}
                  serverHost={serverHost}
                  isConnected={Boolean(activeConnectionId)}
                  bookmarks={bookmarks}
                  onSelectBookmark={(url) => navigateUrl(url, tab.id, tab.networkMode)}
                />
              ) : tab.error ? (
                /* Connection / Gateway Error Screen */
                <div className="w-full h-full flex flex-col items-center justify-center p-8 bg-[#1e1e2e] text-center select-none overflow-y-auto">
                  <div className="p-4 rounded-3xl bg-rose-500/10 border border-rose-500/20 text-rose-400 mb-4 shadow-xl">
                    <AlertCircle className="w-12 h-12" />
                  </div>
                  <h3 className="text-base font-bold text-white mb-1">
                    {tab.networkMode === 'server' ? 'Unable to reach destination via SSH Server' : 'Connection Notice'}
                  </h3>
                  <p className="text-xs text-gray-400 max-w-md mb-4 font-mono leading-relaxed">
                    {tab.error}
                  </p>
                  <div className="flex items-center space-x-3">
                    <button
                      type="button"
                      onClick={() => navigateUrl(tab.displayUrl || tab.url, tab.id)}
                      className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-md transition-all cursor-pointer flex items-center space-x-1.5"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      <span>Retry Request</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openExternalUrl(tab.displayUrl || tab.url, activeConnectionId, tab.networkMode === 'server')}
                      className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white text-xs font-semibold border border-white/10 transition-colors cursor-pointer flex items-center space-x-1.5"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Open in PC Browser</span>
                    </button>
                    {tab.networkMode === 'server' && (
                      <button
                        type="button"
                        onClick={() => handleToggleNetworkMode(tab.id)}
                        className="px-4 py-2 rounded-xl bg-emerald-600/30 hover:bg-emerald-600/50 text-emerald-300 text-xs font-semibold border border-emerald-500/30 transition-colors cursor-pointer"
                      >
                        Switch to SSH: OFF
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => navigateUrl('', tab.id)}
                      className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-gray-300 text-xs font-semibold border border-white/10 transition-colors cursor-pointer"
                    >
                      Return to Start Page
                    </button>
                  </div>
                </div>
              ) : tab.viewMode === 'interactive' ? (
                tab.userBrowserMode === 'native' ? (
                  /* Desktop Mode: Native OS Window & System Browser Hub with in-tab preview */
                  <div className="w-full h-full flex flex-col overflow-hidden bg-[#181825]">
                    {/* Top Desktop Controller Bar */}
                    <div className="p-4 bg-[#1e1e2e] border-b border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0 shadow-lg">
                      <div className="flex items-center space-x-3">
                        <div className="w-10 h-10 rounded-2xl bg-purple-500/15 border border-purple-500/30 flex items-center justify-center shrink-0">
                          <Laptop className="w-5 h-5 text-purple-400 animate-pulse" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center space-x-2">
                            <span className="text-sm font-bold text-white truncate max-w-[280px] sm:max-w-md">{tab.title || tab.displayUrl || tab.url}</span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-purple-500/20 text-purple-300 border border-purple-500/30 shrink-0">
                              Desktop Mode Active
                            </span>
                          </div>
                          <div className="text-xs text-gray-400 font-mono flex items-center space-x-2 mt-0.5">
                            <span className={tab.networkMode === 'server' ? 'text-emerald-400 font-semibold' : 'text-blue-400 font-semibold'}>
                              {tab.networkMode === 'server' ? `SOCKS5 127.0.0.1:${tab.socks5Port || 1080}` : 'PC Direct Network'}
                            </span>
                            <span>•</span>
                            <span className="truncate">{tab.networkMode === 'server' ? `Encrypted via ${serverHost}` : 'Local PC Interface'}</span>
                          </div>
                        </div>
                      </div>

                      {/* Desktop Action Buttons */}
                      <div className="flex items-center space-x-2 shrink-0">
                        {isTauri() && (
                          <button
                            type="button"
                            onClick={() => focusBrowserWindow(tab.id).catch(() => openBrowserWindow(tab.displayUrl || tab.url, tab.title || tab.displayUrl || tab.url, tab.networkMode === 'server' ? `socks5://127.0.0.1:${tab.socks5Port || 1080}` : undefined, tab.id))}
                            className="px-3.5 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold shadow-md transition-all cursor-pointer flex items-center space-x-1.5"
                            title="Bring native desktop window to the front"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>Bring Window to Front</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openExternalUrl(tab.displayUrl || tab.url, activeConnectionId, tab.networkMode === 'server')}
                          className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-md transition-all cursor-pointer flex items-center space-x-1.5"
                          title="Open page in external desktop browser (Chrome/Edge/Firefox)"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Open in System Browser</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSetBrowserMode(tab.id, 'embedded')}
                          className="px-3.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-gray-200 hover:text-white border border-white/10 text-xs font-semibold transition-colors cursor-pointer flex items-center space-x-1.5"
                          title="Switch to in-tab interactive web mode"
                        >
                          <Globe className="w-3.5 h-3.5 text-blue-400" />
                          <span>Switch to Web Mode</span>
                        </button>
                      </div>
                    </div>

                    {/* In-Tab Live Webview Preview */}
                    <div className="flex-1 relative overflow-hidden bg-white">
                      <iframe
                        srcDoc={tab.htmlContent}
                        src={!tab.htmlContent ? (tab.networkMode === 'server' ? getProxiedBrowserUrl(tab.url, activeConnectionId) : tab.url) : undefined}
                        sandbox="allow-same-origin allow-forms allow-scripts allow-popups"
                        className="w-full h-full border-none"
                        title={tab.title || tab.displayUrl || 'Browser Window'}
                      />
                    </div>
                  </div>
                ) : (
                  /* Web Mode: Full Interactive In-Tab Browser */
                  <div className="w-full h-full flex flex-col relative overflow-hidden bg-[#181825]">
                    {/* Floating Action Pill in top right */}
                    <div className="absolute top-3 right-4 flex items-center space-x-2 bg-[#181825]/95 backdrop-blur-md border border-white/15 px-3 py-1.5 rounded-2xl shadow-2xl z-30 text-xs">
                      <span className="text-[11px] font-mono text-gray-300 flex items-center space-x-1">
                        <span className={`w-1.5 h-1.5 rounded-full ${tab.networkMode === 'server' ? 'bg-emerald-400' : 'bg-blue-400'}`} />
                        <span>{tab.networkMode === 'server' ? 'SSH Tunnel' : 'Direct PC'}</span>
                      </span>

                      {/* Viewport Mode Toggle */}
                      <div className="flex items-center bg-black/40 rounded-lg p-0.5 border border-white/10">
                        <button
                          type="button"
                          onClick={() => setViewportMode('desktop')}
                          className={`p-1 rounded text-xs transition-colors cursor-pointer ${viewportMode === 'desktop' ? 'bg-blue-600 text-white' : 'text-gray-400 hover:text-white'}`}
                          title="Desktop View (Full Width)"
                        >
                          <Monitor className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setViewportMode('mobile')}
                          className={`p-1 rounded text-xs transition-colors cursor-pointer ${viewportMode === 'mobile' ? 'bg-blue-600 text-white' : 'text-gray-400 hover:text-white'}`}
                          title="Mobile View (375px Device Simulation)"
                        >
                          <Smartphone className="w-3 h-3" />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleSetBrowserMode(tab.id, 'native')}
                        className="text-purple-400 hover:text-purple-300 font-semibold flex items-center space-x-1 pl-1 border-l border-white/10 cursor-pointer"
                        title="Switch to Desktop Mode"
                      >
                        <Laptop className="w-3 h-3" />
                        <span>Desktop Mode</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => openExternalUrl(tab.displayUrl || tab.url, activeConnectionId, tab.networkMode === 'server')}
                        className="text-blue-400 hover:text-blue-300 font-semibold flex items-center space-x-1 pl-1 border-l border-white/10 cursor-pointer"
                        title="Open page directly in external PC desktop browser"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Popout</span>
                      </button>
                    </div>

                    {/* Webview Viewport */}
                    <div className={`h-full relative overflow-hidden transition-all duration-200 bg-white ${viewportMode === 'mobile' ? 'w-[375px] max-w-full mx-auto shadow-2xl border-x border-white/20' : 'w-full'}`}>
                      <iframe
                        srcDoc={tab.htmlContent}
                        src={!tab.htmlContent ? (tab.networkMode === 'server' ? getProxiedBrowserUrl(tab.url, activeConnectionId) : tab.url) : undefined}
                        sandbox="allow-same-origin allow-forms allow-scripts allow-popups"
                        className="w-full h-full border-none"
                        title={tab.title || tab.displayUrl || 'Browser Window'}
                      />
                    </div>
                  </div>
                )
              ) : tab.networkMode === 'server' ? (
                /* Server Network Telemetry & SOCKS5 Proxy Controller */
                <div className="w-full h-full flex flex-col overflow-hidden bg-[#181825]">
                  {/* Top SOCKS5 Tunnel Controller Bar */}
                  <div className="p-4 bg-[#1e1e2e] border-b border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0 shadow-lg">
                    <div className="flex items-center space-x-3">
                      <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
                        <Radio className="w-5 h-5 text-emerald-400 animate-pulse" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center space-x-2">
                          <span className="text-sm font-bold text-white truncate max-w-[280px] sm:max-w-md">{tab.title || tab.displayUrl || tab.url}</span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 shrink-0">
                            SOCKS5 Active
                          </span>
                        </div>
                        <div className="text-xs text-gray-400 font-mono flex items-center space-x-2 mt-0.5">
                          <span className="text-emerald-400 font-semibold">127.0.0.1:{tab.socks5Port || 1080}</span>
                          <span>•</span>
                          <span className="truncate">Encrypted via {serverHost}</span>
                        </div>
                      </div>
                    </div>

                    {/* SOCKS5 Action Buttons */}
                    <div className="flex items-center space-x-2 shrink-0">
                      {isTauri() && (
                        <button
                          type="button"
                          onClick={() => {
                            openBrowserWindow(
                              tab.displayUrl || tab.url,
                              tab.title || tab.displayUrl || tab.url,
                              `socks5://127.0.0.1:${tab.socks5Port || 1080}`,
                              tab.id
                            ).catch(() => openExternalUrl(tab.displayUrl || tab.url, activeConnectionId, true));
                          }}
                          className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white text-xs font-semibold shadow-md shadow-blue-900/30 transition-all cursor-pointer flex items-center space-x-1.5"
                          title="Open or focus native browser window"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Launch Native Window</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openExternalUrl(tab.displayUrl || tab.url, activeConnectionId, true)}
                        className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-semibold shadow-md shadow-emerald-900/30 transition-all cursor-pointer flex items-center space-x-1.5"
                        title="Open in your default external browser"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Open in System Browser</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(`socks5://127.0.0.1:${tab.socks5Port || 1080}`);
                          setCopiedSocks(true);
                          setTimeout(() => setCopiedSocks(false), 2000);
                        }}
                        className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white border border-white/10 text-xs font-mono transition-colors cursor-pointer flex items-center space-x-1.5"
                        title="Copy SOCKS5 proxy connection string"
                      >
                        {copiedSocks ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedSocks ? 'Copied' : `socks5://127.0.0.1:${tab.socks5Port || 1080}`}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          const curlCmd = `curl --socks5-hostname 127.0.0.1:${tab.socks5Port || 1080} "${tab.displayUrl || tab.url}"`;
                          navigator.clipboard.writeText(curlCmd);
                          setCopiedCurl(true);
                          setTimeout(() => setCopiedCurl(false), 2000);
                        }}
                        className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white border border-white/10 text-xs font-mono transition-colors cursor-pointer flex items-center space-x-1.5"
                        title="Copy cURL command with SOCKS5 proxy"
                      >
                        {copiedCurl ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Terminal className="w-3.5 h-3.5" />}
                        <span>{copiedCurl ? 'Copied cURL' : 'Copy cURL'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Main Content: SOCKS5 Service Gateway & Inspector */}
                  <div className="flex-1 overflow-auto p-4 space-y-4">
                    {/* Telemetry Metrics Bar */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div className="p-3 rounded-2xl bg-[#1e1e2e] border border-white/10">
                        <div className="text-[10px] text-gray-400 uppercase tracking-wider font-semibold">Tunnel Status</div>
                        <div className="text-sm font-bold font-mono text-emerald-400 mt-1 flex items-center space-x-1.5">
                          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                          <span>{tab.statusText || 'SOCKS5 Active'}</span>
                        </div>
                      </div>

                      <div className="p-3 rounded-2xl bg-[#1e1e2e] border border-white/10">
                        <div className="text-[10px] text-gray-400 uppercase tracking-wider font-semibold">Roundtrip Latency</div>
                        <div className="text-sm font-bold font-mono text-blue-400 mt-1 flex items-center space-x-1.5">
                          <Zap className="w-3.5 h-3.5" />
                          <span>{tab.latencyMs !== undefined ? `${tab.latencyMs}ms` : '< 10ms'}</span>
                        </div>
                      </div>

                      <div className="p-3 rounded-2xl bg-[#1e1e2e] border border-white/10">
                        <div className="text-[10px] text-gray-400 uppercase tracking-wider font-semibold">SOCKS5 Port</div>
                        <div className="text-sm font-bold font-mono text-purple-400 mt-1 flex items-center space-x-1.5">
                          <Server className="w-3.5 h-3.5" />
                          <span>:{tab.socks5Port || 1080}</span>
                        </div>
                      </div>

                      <div className="p-3 rounded-2xl bg-[#1e1e2e] border border-white/10">
                        <div className="text-[10px] text-gray-400 uppercase tracking-wider font-semibold">Data Transferred</div>
                        <div className="text-sm font-bold font-mono text-cyan-400 mt-1">
                          {formatBytes(tab.bytesReceived || 0)}
                        </div>
                      </div>
                    </div>

                    {/* SOCKS5 Setup & Browser Command Info Card */}
                    <div className="p-5 rounded-2xl bg-gradient-to-r from-blue-900/20 via-indigo-900/20 to-purple-900/20 border border-blue-500/20 text-xs text-gray-300 space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center space-x-2 text-blue-400 font-semibold text-sm">
                          <ShieldCheck className="w-5 h-5 text-emerald-400" />
                          <span>SSH Dynamic SOCKS5 Proxy Active</span>
                        </div>
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                          127.0.0.1:{tab.socks5Port || 1080}
                        </span>
                      </div>
                      <p className="text-xs text-gray-300 leading-relaxed">
                        All TCP and HTTP/HTTPS network traffic for this target is routed 100% encrypted through your remote SSH server (<strong>{serverHost}</strong>). You can open this target directly in your default system browser, or point any browser/CLI tool to the local SOCKS5 proxy endpoint.
                      </p>
                      
                      <div className="flex flex-wrap items-center gap-3 pt-2">
                        {isTauri() && (
                          <button
                            type="button"
                            onClick={() => {
                              openBrowserWindow(
                                tab.displayUrl || tab.url,
                                tab.title || tab.displayUrl || tab.url,
                                `socks5://127.0.0.1:${tab.socks5Port || 1080}`,
                                tab.id
                              ).catch(() => openExternalUrl(tab.displayUrl || tab.url, activeConnectionId, true));
                            }}
                            className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-md transition-all cursor-pointer flex items-center space-x-2"
                          >
                            <ExternalLink className="w-4 h-4" />
                            <span>Launch Native Window</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openExternalUrl(tab.displayUrl || tab.url, activeConnectionId, true)}
                          className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-md transition-all cursor-pointer flex items-center space-x-2"
                        >
                          <ExternalLink className="w-4 h-4" />
                          <span>Open in System Browser</span>
                        </button>
                        
                        <div className="flex items-center space-x-2 font-mono text-xs bg-black/40 px-3 py-2 rounded-xl border border-white/10">
                          <span className="text-gray-400">Proxy:</span>
                          <code className="text-emerald-300 font-bold select-all">
                            socks5://127.0.0.1:{tab.socks5Port || 1080}
                          </code>
                        </div>
                      </div>
                    </div>

                    {/* Quick Command Guide */}
                    <div className="p-4 rounded-2xl bg-[#11111b] border border-white/10 space-y-3 text-xs">
                      <div className="flex items-center space-x-2 text-gray-300 font-semibold">
                        <Terminal className="w-4 h-4 text-cyan-400" />
                        <span>Quick Proxy Commands</span>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="p-3 rounded-xl bg-[#181825] border border-white/5 space-y-1.5">
                          <div className="text-[11px] text-gray-400 font-medium">cURL Command</div>
                          <code className="block p-2 rounded-lg bg-black/50 text-[11px] font-mono text-emerald-300 select-all overflow-x-auto whitespace-pre">
                            curl --socks5-hostname 127.0.0.1:{tab.socks5Port || 1080} "{tab.displayUrl || tab.url}"
                          </code>
                        </div>
                        <div className="p-3 rounded-xl bg-[#181825] border border-white/5 space-y-1.5">
                          <div className="text-[11px] text-gray-400 font-medium">Chrome / Chromium with Proxy</div>
                          <code className="block p-2 rounded-lg bg-black/50 text-[11px] font-mono text-blue-300 select-all overflow-x-auto whitespace-pre">
                            chrome --proxy-server="socks5://127.0.0.1:{tab.socks5Port || 1080}" "{tab.displayUrl || tab.url}"
                          </code>
                        </div>
                      </div>
                    </div>

                    {/* Response Body Inspector */}
                    {tab.jsonContent !== undefined ? (
                      <div className="rounded-2xl bg-[#11111b] border border-white/10 p-4 font-mono text-xs text-emerald-300 overflow-auto">
                        <div className="flex items-center justify-between pb-2 mb-2 border-b border-white/10">
                          <span className="text-cyan-400 font-semibold flex items-center space-x-1.5">
                            <Code2 className="w-4 h-4" />
                            <span>JSON Response</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => navigator.clipboard.writeText(JSON.stringify(tab.jsonContent, null, 2))}
                            className="px-2.5 py-1 rounded bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white border border-white/10 flex items-center space-x-1 cursor-pointer transition-colors"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy JSON</span>
                          </button>
                        </div>
                        <pre className="overflow-auto">{JSON.stringify(tab.jsonContent, null, 2)}</pre>
                      </div>
                    ) : tab.htmlContent || tab.textContent ? (
                      <div className="rounded-2xl bg-[#11111b] border border-white/10 p-4 font-mono text-xs text-gray-200 overflow-auto">
                        <div className="flex items-center justify-between pb-2 mb-2 border-b border-white/10">
                          <span className="text-cyan-400 font-semibold flex items-center space-x-1.5">
                            <FileText className="w-4 h-4" />
                            <span>Response Preview ({tab.contentType || 'text/html'})</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => navigator.clipboard.writeText(tab.htmlContent || tab.textContent || '')}
                            className="px-2.5 py-1 rounded bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white border border-white/10 flex items-center space-x-1 cursor-pointer transition-colors"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy Content</span>
                          </button>
                        </div>
                        <pre className="overflow-auto whitespace-pre-wrap leading-relaxed">
                          {(tab.htmlContent || tab.textContent || '').slice(0, 10000)}
                          {(tab.htmlContent || tab.textContent || '').length > 10000 ? '\n\n... [Content truncated for preview. Use Open in System Browser to view full interactive page]' : ''}
                        </pre>
                      </div>
                    ) : null}
                  </div>
                </div>
              ) : (
                /* User Network Mode (SSH: OFF): Direct PC Browser Gateway */
                <div className="w-full h-full flex flex-col items-center justify-center p-8 bg-[#181825] text-center select-none">
                  <div className="w-16 h-16 rounded-3xl bg-blue-600/15 border border-blue-500/30 text-blue-400 flex items-center justify-center mb-4 shadow-xl">
                    <Globe className="w-8 h-8" />
                  </div>
                  <h3 className="text-lg font-bold text-white mb-1">Direct PC Network Mode</h3>
                  <p className="text-xs text-gray-400 font-mono max-w-md mb-6 leading-relaxed">
                    Target: <span className="text-blue-300">{tab.displayUrl || tab.url}</span>
                    <br />
                    Connecting directly from your local computer without SSH proxying.
                  </p>
                  <div className="flex items-center space-x-3">
                    {isTauri() ? (
                      <button
                        type="button"
                        onClick={() => {
                          openBrowserWindow(
                            tab.displayUrl || tab.url,
                            tab.title || tab.displayUrl || tab.url,
                            undefined,
                            tab.id
                          ).catch(() => openExternalUrl(tab.displayUrl || tab.url, activeConnectionId, false));
                        }}
                        className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-md transition-all cursor-pointer flex items-center space-x-1.5"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Launch Native Window</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openExternalUrl(tab.displayUrl || tab.url, activeConnectionId, false)}
                        className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-md transition-all cursor-pointer flex items-center space-x-1.5"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Open in System Browser</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleToggleNetworkMode(tab.id)}
                      className="px-4 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/40 text-emerald-300 text-xs font-semibold border border-emerald-500/30 transition-colors cursor-pointer flex items-center space-x-1.5"
                    >
                      <Radio className="w-3.5 h-3.5" />
                      <span>Switch to SSH SOCKS5 Proxy</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Developer Tools / Inspector Drawer */}
      {activeTab.devToolsOpen && (
        <BrowserDevTools
          key={activeTab.id}
          activeTab={activeTab}
          activePanel={activeTab.activeDevToolsPanel || 'network'}
          onPanelChange={handlePanelChange}
          onClose={() => {
            setTabs(prev => prev.map(t => 
              t.id === activeTab.id ? { ...t, devToolsOpen: false } : t
            ));
          }}
        />
      )}

      {/* Bottom Status Bar */}
      <div className="flex items-center justify-between px-3 py-1 bg-[#11111b] border-t border-white/[0.08] text-[11px] font-mono text-gray-400 shrink-0">
        <div className="flex items-center space-x-3">
          {activeTab.networkMode === 'server' ? (
            <span className="flex items-center space-x-1.5 text-emerald-400 font-semibold">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <Server className="w-3 h-3 text-emerald-400" />
              <span>SSH Server Network Active</span>
              {activeTab.latencyMs !== undefined && (
                <span className="text-[10px] text-blue-300 font-mono ml-1.5 border-l border-white/10 pl-2">
                  {activeTab.latencyMs}ms
                </span>
              )}
              {activeTab.statusCode && (
                <span className="text-[10px] text-emerald-300 font-mono ml-1.5 border-l border-white/10 pl-2">
                  HTTP {activeTab.statusCode} {activeTab.statusText || 'OK'}
                </span>
              )}
              {activeTab.bytesReceived && (
                <span className="text-[10px] text-gray-400 font-mono ml-1.5 border-l border-white/10 pl-2 hidden sm:inline">
                  {formatBytes(activeTab.bytesReceived)}
                </span>
              )}
            </span>
          ) : (
            <span className="flex items-center space-x-1 text-blue-400 font-semibold">
              <Globe className="w-3 h-3 text-blue-400" />
              <span>User Network (SSH: OFF) ➔ Local PC Direct</span>
            </span>
          )}

          {Boolean(activeTab.displayUrl || activeTab.url) && (
            <button
              type="button"
              onClick={() => openExternalUrl(activeTab.displayUrl || activeTab.url, activeConnectionId, activeTab.networkMode === 'server')}
              className="flex items-center space-x-1 text-blue-400 hover:text-blue-300 transition-colors cursor-pointer ml-1"
              title="Open current page in your PC desktop browser (Chrome/Edge)"
            >
              <ExternalLink className="w-3 h-3" />
              <span>Open in PC Browser</span>
            </button>
          )}

          <span className="hidden md:inline text-gray-500">
            SSH Host: <strong className="text-gray-300">{serverHost}</strong>
          </span>

          <span className="hidden sm:inline text-gray-500">
            Bookmarks: <strong className="text-amber-400">{bookmarksFilePath}</strong>
          </span>
        </div>

        {/* Zoom Controls */}
        <div className="flex items-center space-x-1.5">
          <button
            type="button"
            onClick={() => setZoomLevel(zoomLevel - 10)}
            className="p-0.5 hover:text-white cursor-pointer"
            title="Zoom Out"
          >
            <ZoomOut className="w-3 h-3" />
          </button>
          <span className="w-10 text-center">{zoomLevel}%</span>
          <button
            type="button"
            onClick={() => setZoomLevel(zoomLevel + 10)}
            className="p-0.5 hover:text-white cursor-pointer"
            title="Zoom In"
          >
            <ZoomIn className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Tab Context Menu */}
      {tabContextMenu && (
        <div 
          style={{ top: tabContextMenu.y, left: tabContextMenu.x }}
          className="fixed z-50 bg-[#1e1e2e] border border-white/15 rounded-xl shadow-2xl py-1 w-44 text-xs font-sans animate-in fade-in"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => handleDuplicateTab(tabContextMenu.tabId)}
            className="w-full px-3 py-1.5 text-left text-gray-300 hover:text-white hover:bg-white/10 transition-colors flex items-center space-x-2"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>Duplicate Tab</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const target = tabs.find(t => t.id === tabContextMenu.tabId);
              if (target && (target.displayUrl || target.url)) {
                navigator.clipboard.writeText(target.displayUrl || target.url);
              }
              setTabContextMenu(null);
            }}
            className="w-full px-3 py-1.5 text-left text-gray-300 hover:text-white hover:bg-white/10 transition-colors flex items-center space-x-2"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>Copy URL</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const current = tabs.find(t => t.id === tabContextMenu.tabId);
              const nextMode = current?.userBrowserMode === 'native' ? 'embedded' : 'native';
              handleSetBrowserMode(tabContextMenu.tabId, nextMode);
              setTabContextMenu(null);
            }}
            className="w-full px-3 py-1.5 text-left text-gray-300 hover:text-white hover:bg-white/10 transition-colors flex items-center space-x-2"
          >
            <Laptop className="w-3.5 h-3.5 text-purple-400" />
            <span>Switch to {tabs.find(t => t.id === tabContextMenu.tabId)?.userBrowserMode === 'native' ? 'Web Mode' : 'Desktop Mode'}</span>
          </button>
          <button
            type="button"
            onClick={() => handleCloseTab(tabContextMenu.tabId)}
            className="w-full px-3 py-1.5 text-left text-gray-300 hover:text-rose-400 hover:bg-white/10 transition-colors flex items-center space-x-2"
          >
            <X className="w-3.5 h-3.5" />
            <span>Close Tab</span>
          </button>
          <button
            type="button"
            onClick={() => handleCloseOtherTabs(tabContextMenu.tabId)}
            className="w-full px-3 py-1.5 text-left text-gray-300 hover:text-rose-400 hover:bg-white/10 transition-colors flex items-center space-x-2 border-t border-white/5 mt-1 pt-1.5"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Close Other Tabs</span>
          </button>
        </div>
      )}

      {/* Browsing History Modal */}
      {showHistoryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md p-4 animate-in fade-in">
          <div 
            className="w-full max-w-xl bg-[#1e1e2e] border border-white/15 rounded-2xl shadow-2xl p-5 space-y-4 max-h-[80vh] flex flex-col font-sans"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 border-b border-white/10">
              <div className="flex items-center space-x-2">
                <Clock className="w-4 h-4 text-cyan-400" />
                <span className="font-semibold text-sm text-gray-100">Browsing History</span>
                <span className="text-xs text-gray-400 font-mono">({history.length} entries)</span>
              </div>
              <button 
                type="button"
                onClick={() => setShowHistoryModal(false)}
                className="p-1 rounded-lg hover:bg-white/10 text-gray-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center space-x-2">
              <div className="flex-1 flex items-center bg-[#11111b] border border-white/10 rounded-xl px-3 py-1.5 focus-within:border-blue-500">
                <Search className="w-3.5 h-3.5 text-gray-500 mr-2 shrink-0" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Search visited URLs or titles..."
                  className="w-full bg-transparent text-xs text-gray-200 focus:outline-none placeholder-gray-500"
                  autoFocus
                />
              </div>

              <button
                type="button"
                onClick={() => {
                  const json = exportHistoryJson();
                  const blob = new Blob([json], { type: 'application/json' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `browser_history_${new Date().toISOString().slice(0, 10)}.json`;
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                className="px-3 py-1.5 bg-white/5 hover:bg-white/10 text-gray-300 rounded-xl text-xs flex items-center space-x-1.5 border border-white/10 transition-colors"
                title="Export history as JSON"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export</span>
              </button>

              <button
                type="button"
                onClick={() => clearHistory()}
                className="px-3 py-1.5 bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 rounded-xl text-xs flex items-center space-x-1.5 border border-rose-500/30 transition-colors"
                title="Clear all browsing history"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear All</span>
              </button>
            </div>

            {/* History List */}
            <div className="flex-1 overflow-y-auto space-y-1.5 max-h-96 pr-1">
              {filteredHistory.length === 0 ? (
                <div className="py-8 text-center text-xs text-gray-500">
                  {historySearch ? 'No history matching your search.' : 'No browsing history recorded.'}
                </div>
              ) : (
                filteredHistory.map((item) => (
                  <div
                    key={item.id}
                    className="p-2.5 rounded-xl bg-[#14141e] hover:bg-white/5 border border-white/5 flex items-center justify-between group transition-colors"
                  >
                    <div 
                      onClick={() => {
                        navigateUrl(item.url);
                        setShowHistoryModal(false);
                      }}
                      className="flex-1 min-w-0 cursor-pointer"
                    >
                      <div className="text-xs font-semibold text-gray-200 truncate group-hover:text-blue-400 transition-colors">
                        {item.title || item.url}
                      </div>
                      <div className="text-[10px] font-mono text-gray-400 truncate flex items-center space-x-2 mt-0.5">
                        <span className="text-cyan-400">{item.url}</span>
                        <span>•</span>
                        <span>{new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                        <span>•</span>
                        <span className="text-gray-500">{item.serverHost || 'Local'}</span>
                      </div>
                    </div>

                    <div className="flex items-center space-x-1 pl-2">
                      <button
                        type="button"
                        onClick={() => deleteHistoryItem(item.id)}
                        className="opacity-0 group-hover:opacity-100 p-1 hover:text-rose-400 text-gray-500 transition-opacity"
                        title="Remove from history"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Bookmarks Manager Modal */}
      {showBookmarksModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md p-4 animate-in fade-in">
          <div 
            className="w-full max-w-xl bg-[#1e1e2e] border border-white/15 rounded-2xl shadow-2xl p-5 space-y-4 max-h-[80vh] flex flex-col font-sans"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 border-b border-white/10">
              <div className="flex items-center space-x-2">
                <BookmarkIcon className="w-4 h-4 text-amber-400" />
                <span className="font-semibold text-sm text-gray-100">Bookmarks Manager</span>
                <span className="text-xs text-gray-400 font-mono">({bookmarks.length} saved)</span>
              </div>
              <button 
                type="button"
                onClick={() => setShowBookmarksModal(false)}
                className="p-1 rounded-lg hover:bg-white/10 text-gray-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center space-x-2">
              <div className="flex-1 flex items-center bg-[#11111b] border border-white/10 rounded-xl px-3 py-1.5 focus-within:border-blue-500">
                <Search className="w-3.5 h-3.5 text-gray-500 mr-2 shrink-0" />
                <input
                  type="text"
                  value={bookmarksSearch}
                  onChange={(e) => setBookmarksSearch(e.target.value)}
                  placeholder="Filter bookmarks..."
                  className="w-full bg-transparent text-xs text-gray-200 focus:outline-none placeholder-gray-500"
                  autoFocus
                />
              </div>

              {/* Import Bookmarks File */}
              <input
                ref={bookmarkFileInputRef}
                type="file"
                accept=".json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = (ev) => {
                    try {
                      const text = ev.target?.result as string;
                      importBookmarksJson(text);
                      persistBookmarksToServer(useBrowserStore.getState().bookmarks);
                      setImportStatus('Bookmarks imported successfully!');
                      setTimeout(() => setImportStatus(null), 3000);
                    } catch (err: any) {
                      setImportStatus(err?.message || 'Failed to import bookmarks');
                      setTimeout(() => setImportStatus(null), 4000);
                    }
                  };
                  reader.readAsText(file);
                }}
              />

              <button
                type="button"
                onClick={() => bookmarkFileInputRef.current?.click()}
                className="px-3 py-1.5 bg-white/5 hover:bg-white/10 text-gray-300 rounded-xl text-xs flex items-center space-x-1.5 border border-white/10 transition-colors"
                title="Import bookmarks from JSON"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Import</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const json = exportBookmarksJson();
                  const blob = new Blob([json], { type: 'application/json' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `browser_bookmarks_${new Date().toISOString().slice(0, 10)}.json`;
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                className="px-3 py-1.5 bg-white/5 hover:bg-white/10 text-gray-300 rounded-xl text-xs flex items-center space-x-1.5 border border-white/10 transition-colors"
                title="Export bookmarks as JSON"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export</span>
              </button>
            </div>

            {importStatus && (
              <div className="text-xs text-blue-300 bg-blue-500/10 border border-blue-500/20 px-3 py-1.5 rounded-xl">
                {importStatus}
              </div>
            )}

            {/* Bookmarks List */}
            <div className="flex-1 overflow-y-auto space-y-1.5 max-h-96 pr-1">
              {filteredBookmarks.length === 0 ? (
                <div className="py-8 text-center text-xs text-gray-500">
                  {bookmarksSearch ? 'No bookmarks match your search.' : 'No saved bookmarks.'}
                </div>
              ) : (
                filteredBookmarks.map((bm) => (
                  <div
                    key={bm.id}
                    className="p-2.5 rounded-xl bg-[#14141e] hover:bg-white/5 border border-white/5 flex items-center justify-between group transition-colors"
                  >
                    <div 
                      onClick={() => {
                        navigateUrl(bm.url);
                        setShowBookmarksModal(false);
                      }}
                      className="flex-1 min-w-0 cursor-pointer"
                    >
                      <div className="text-xs font-semibold text-gray-200 truncate group-hover:text-amber-300 transition-colors">
                        {bm.title}
                      </div>
                      <div className="text-[10px] font-mono text-gray-400 truncate flex items-center space-x-2 mt-0.5">
                        <span className="text-cyan-400">{bm.url}</span>
                        <span>•</span>
                        <span className="px-1.5 py-0.2 rounded bg-white/5 text-[9px] uppercase tracking-wider">{bm.tag}</span>
                      </div>
                    </div>

                    <div className="flex items-center space-x-1 pl-2">
                      <button
                        type="button"
                        onClick={(e) => handleRemoveBookmark(bm.id, e)}
                        className="opacity-0 group-hover:opacity-100 p-1 hover:text-rose-400 text-gray-500 transition-opacity"
                        title="Delete bookmark"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
