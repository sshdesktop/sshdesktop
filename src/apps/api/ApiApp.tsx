import React, { useState, useEffect, useCallback, useRef } from 'react';
import { 
  Plus, X, Globe, Server, Shield, Layers, Code2, 
  Settings2, SplitSquareVertical, Save, Check, AlertCircle, Sparkles, FolderPlus, Cloud, RefreshCw, Terminal 
} from 'lucide-react';
import { useApiStore } from './apiStore';
import { useConnectionStore } from '../../lib/store';
import { apiSendRequest, ApiRequestPayload, ApiHeader, ApiQueryParam } from '../../lib/tauri-bridge';
import { clampRequestTimeoutSeconds } from '../../lib/security-utils';
import RequestUrlBar from './components/RequestUrlBar';
import RequestConfigTabs from './components/RequestConfigTabs';
import ResponseViewer from './components/ResponseViewer';
import ApiSidebar from './components/ApiSidebar';
import CodeSnippetModal from './components/CodeSnippetModal';
import { HttpMethod } from './types';

const METHOD_COLORS: Record<HttpMethod, string> = {
  GET: 'text-emerald-400',
  POST: 'text-amber-400',
  PUT: 'text-blue-400',
  PATCH: 'text-purple-400',
  DELETE: 'text-rose-400',
  HEAD: 'text-slate-400',
  OPTIONS: 'text-teal-400',
};

export default function ApiApp() {
  const { 
    tabs, 
    activeTabId, 
    sidebarOpen, 
    setSidebarOpen, 
    addTab, 
    closeTab, 
    setActiveTabId, 
    updateActiveTab, 
    updateTabById,
    addToHistory, 
    collections, 
    environments,
    history,
    saveToCollection, 
    createCollection, 
    resolveVariables,
    hydrateFromServer,
    syncToServer,
    exportSanitizedBundle,
    importFromCurl,
    isSyncingServer,
    lastServerSync
  } = useApiStore();

  const { activeConnectionId, connections } = useConnectionStore();
  const activeServer = connections.find(c => c.id === activeConnectionId);
  const userHome = activeServer?.username === 'root' ? '/root' : `/home/${activeServer?.username || 'user'}`;

  const activeTab = tabs.find(t => t.id === activeTabId) || tabs[0];

  // Resizable Sidebar Width (min 180px, max 550px, default 260px)
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('sshdesktop_api_sidebar_width');
      return saved ? Math.max(180, Math.min(550, Number(saved))) : 260;
    } catch {
      return 260;
    }
  });
  const isResizingSidebar = useRef(false);

  const startSidebarResize = (e: React.MouseEvent) => {
    e.preventDefault();
    isResizingSidebar.current = true;
    const startX = e.clientX;
    const startW = sidebarWidth;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      if (!isResizingSidebar.current) return;
      const newWidth = Math.max(180, Math.min(550, startW + (moveEvent.clientX - startX)));
      setSidebarWidth(newWidth);
      try {
        localStorage.setItem('sshdesktop_api_sidebar_width', String(newWidth));
      } catch {}
    };

    const handleMouseUp = () => {
      isResizingSidebar.current = false;
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  // Modals state
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [saveRequestName, setSaveRequestName] = useState('');
  const [targetCollectionId, setTargetCollectionId] = useState('');
  const [showCreateCollectionModal, setShowCreateCollectionModal] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState('');
  const [newCollectionDesc, setNewCollectionDesc] = useState('');
  const [showCodeModal, setShowCodeModal] = useState(false);
  const [tabToCloseDirty, setTabToCloseDirty] = useState<string | null>(null);
  const [showCurlModal, setShowCurlModal] = useState(false);
  const [curlInput, setCurlInput] = useState('');
  const [curlError, setCurlError] = useState<string | null>(null);

  // In-flight abort controller reference
  const isCancelledRef = useRef(false);

  // Hydrate from remote server ~/.sshdesktop/api_studio.json on initial connect
  useEffect(() => {
    if (activeConnectionId && userHome) {
      hydrateFromServer(activeConnectionId, userHome);
    }
  }, [activeConnectionId, userHome]);

  // Debounced auto-sync to server on data changes
  useEffect(() => {
    if (!activeConnectionId || !userHome) return;
    const timer = setTimeout(() => {
      syncToServer(activeConnectionId, userHome);
    }, 2000);
    return () => clearTimeout(timer);
  }, [collections, environments, activeConnectionId, userHome]);

  // Send request execution
  const handleSendRequest = useCallback(async () => {
    if (!activeTab || activeTab.isLoading) return;

    isCancelledRef.current = false;
    updateActiveTab({ isLoading: true, error: null, response: null });

    try {
      // 1. Resolve environment variables: {{baseUrl}}, {{token}}, etc.
      const resolvedUrl = resolveVariables(activeTab.url);
      const resolvedRawBody = resolveVariables(activeTab.rawBody);

      // 2. Prepare headers with Auth auto-injection
      const finalHeaders: ApiHeader[] = activeTab.headers
        .filter(h => h.enabled && h.key.trim())
        .map(h => ({
          key: resolveVariables(h.key.trim()),
          value: resolveVariables(h.value),
          enabled: true,
        }));

      // Inject Auth
      if (activeTab.auth.type === 'bearer' && activeTab.auth.bearerToken?.trim()) {
        const token = resolveVariables(activeTab.auth.bearerToken.trim());
        finalHeaders.push({
          key: 'Authorization',
          value: `Bearer ${token}`,
          enabled: true,
        });
      } else if (activeTab.auth.type === 'basic' && activeTab.auth.basicUser) {
        const user = resolveVariables(activeTab.auth.basicUser);
        const pass = resolveVariables(activeTab.auth.basicPass || '');
        const credentials = btoa(`${user}:${pass}`);
        finalHeaders.push({
          key: 'Authorization',
          value: `Basic ${credentials}`,
          enabled: true,
        });
      } else if (activeTab.auth.type === 'apikey' && activeTab.auth.apiKeyName && activeTab.auth.apiKeyValue) {
        const keyName = resolveVariables(activeTab.auth.apiKeyName);
        const keyVal = resolveVariables(activeTab.auth.apiKeyValue);
        if (activeTab.auth.apiKeyLocation === 'header' || !activeTab.auth.apiKeyLocation) {
          finalHeaders.push({
            key: keyName,
            value: keyVal,
            enabled: true,
          });
        }
      }

      // 3. Prepare Query Params with Auth injection if location is query
      const finalQueryParams: ApiQueryParam[] = activeTab.queryParams
        .filter(q => q.enabled && q.key.trim())
        .map(q => ({
          key: resolveVariables(q.key.trim()),
          value: resolveVariables(q.value),
          enabled: true,
        }));

      if (activeTab.auth.type === 'apikey' && activeTab.auth.apiKeyLocation === 'query' && activeTab.auth.apiKeyName && activeTab.auth.apiKeyValue) {
        finalQueryParams.push({
          key: resolveVariables(activeTab.auth.apiKeyName),
          value: resolveVariables(activeTab.auth.apiKeyValue),
          enabled: true,
        });
      }

      // 4. Construct Payload
      const payload: ApiRequestPayload = {
        method: activeTab.method,
        url: resolvedUrl,
        use_ssh_tunnel: activeTab.useSshTunnel,
        conn_id: activeTab.useSshTunnel ? activeConnectionId || undefined : undefined,
        headers: finalHeaders,
        query_params: finalQueryParams,
        body_type: activeTab.bodyType,
        raw_body: activeTab.bodyType !== 'none' ? resolvedRawBody : undefined,
        form_data: activeTab.bodyType === 'form-data' ? activeTab.formData : undefined,
        timeout_seconds: clampRequestTimeoutSeconds(activeTab.timeoutSeconds, 30),
        follow_redirects: activeTab.followRedirects ?? true,
        verify_ssl: activeTab.verifySsl ?? false,
      };

      const res = await apiSendRequest(payload);

      if (!isCancelledRef.current) {
        updateActiveTab({
          isLoading: false,
          response: res,
          error: null,
        });
        addToHistory(activeTab, res);
      }
    } catch (err: any) {
      if (!isCancelledRef.current) {
        const errorMsg = typeof err === 'string' ? err : err.message || 'API request failed';
        updateActiveTab({
          isLoading: false,
          response: null,
          error: errorMsg,
        });
      }
    }
  }, [activeTab, activeConnectionId, resolveVariables, updateActiveTab, addToHistory]);

  const handleCancelRequest = useCallback(() => {
    isCancelledRef.current = true;
    updateActiveTab({
      isLoading: false,
      error: 'Request cancelled by user',
    });
  }, [updateActiveTab]);

  // Tab close confirmation handler
  const handleCloseTab = (tabId: string) => {
    const target = tabs.find(t => t.id === tabId);
    if (target?.isDirty) {
      setTabToCloseDirty(tabId);
      return;
    }
    closeTab(tabId);
  };

  // Keyboard shortcut listener for sending request and beforeunload guard
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        handleSendRequest();
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 't') {
        e.preventDefault();
        addTab();
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'w') {
        e.preventDefault();
        if (activeTab) handleCloseTab(activeTab.id);
      }
    };

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (tabs.some(t => t.isDirty)) {
        e.preventDefault();
        e.returnValue = '';
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [handleSendRequest, addTab, activeTab, tabs]);

  return (
    <div className="flex flex-col h-full bg-[#181825] text-gray-200 select-none overflow-hidden font-sans">
      {/* 1. TOP TABS BAR */}
      <div className="h-10 bg-[#11111b] border-b border-white/[0.08] flex items-center justify-between px-2 shrink-0 overflow-x-auto no-scrollbar">
        {/* Left: Tab Items */}
        <div className="flex items-center space-x-1 shrink-0 overflow-x-auto no-scrollbar">
          {/* Sidebar Toggle */}
          <button
            type="button"
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className={`p-1.5 rounded-lg text-xs transition-colors mr-1 cursor-pointer ${
              sidebarOpen ? 'bg-blue-600/20 text-blue-400 border border-blue-500/30' : 'text-gray-400 hover:text-white hover:bg-white/10'
            }`}
            title="Toggle Sidebar"
          >
            <Layers className="w-3.5 h-3.5" />
          </button>

          {tabs.map((tab) => {
            const isActive = tab.id === activeTabId;
            const methodColor = METHOD_COLORS[tab.method] || 'text-gray-400';

            return (
              <div
                key={tab.id}
                onClick={() => setActiveTabId(tab.id)}
                className={`flex items-center space-x-2 px-3 py-1.5 rounded-xl cursor-pointer text-xs transition-all max-w-[200px] border ${
                  isActive
                    ? 'bg-[#181825] border-white/15 text-white shadow-sm font-medium'
                    : 'bg-transparent border-transparent text-gray-400 hover:bg-white/5 hover:text-gray-200'
                }`}
              >
                <span className={`font-mono text-[10px] font-bold shrink-0 ${methodColor}`}>
                  {tab.method}
                </span>

                <span className="truncate text-xs">
                  {tab.name || 'Untitled Request'}
                </span>

                {tab.isDirty && (
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" title="Unsaved changes" />
                )}

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleCloseTab(tab.id);
                  }}
                  className="p-0.5 rounded-md hover:bg-white/10 text-gray-500 hover:text-white shrink-0 transition-colors"
                  title="Close tab"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            );
          })}

          {/* Add Tab Button */}
          <button
            type="button"
            onClick={() => addTab()}
            className="p-1.5 rounded-xl hover:bg-white/10 text-gray-400 hover:text-white transition-colors cursor-pointer"
            title="New Request Tab (⌘T / Ctrl+T)"
          >
            <Plus className="w-4 h-4" />
          </button>

          {/* Import cURL button */}
          <button
            type="button"
            onClick={() => {
              setCurlInput('');
              setCurlError(null);
              setShowCurlModal(true);
            }}
            className="flex items-center space-x-1 px-2 py-1 rounded-xl bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white border border-white/10 text-xs transition-colors cursor-pointer"
            title="Import request from cURL command"
          >
            <Terminal className="w-3 h-3 text-blue-400" />
            <span className="font-mono text-[11px]">cURL</span>
          </button>
        </div>

        {/* Right: Remote Storage Sync & SSH Server Indicator */}
        <div className="flex items-center space-x-2 text-xs font-mono text-gray-400 shrink-0 pl-2">
          <button
            type="button"
            onClick={() => {
              const json = exportSanitizedBundle();
              const blob = new Blob([json], { type: 'application/json' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `sshdesktop-api-sanitized-${new Date().toISOString().slice(0, 10)}.json`;
              a.click();
              URL.revokeObjectURL(url);
            }}
            className="flex items-center space-x-1 bg-white/5 hover:bg-white/10 border border-white/10 px-2.5 py-1 rounded-xl text-gray-300 hover:text-white transition-colors cursor-pointer"
            title="Export API collections and environments with Authorization headers, bearer tokens, and secrets stripped"
          >
            <Shield className="w-3.5 h-3.5 text-emerald-400" />
            <span>Safe Export</span>
          </button>
          {activeServer && activeConnectionId ? (
            <button
              type="button"
              onClick={() => syncToServer(activeConnectionId, userHome)}
              className="flex items-center space-x-1.5 bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/20 px-2.5 py-1 rounded-xl text-blue-300 transition-colors cursor-pointer"
              title={`Click to save/sync API data with ${userHome}/.sshdesktop/api_studio.json`}
            >
              <Cloud className={`w-3.5 h-3.5 ${isSyncingServer ? 'animate-pulse text-amber-400' : 'text-blue-400'}`} />
              <span className="truncate max-w-[220px]">
                {isSyncingServer ? 'Saving to server...' : `Saved in ${userHome}/.sshdesktop`}
              </span>
            </button>
          ) : (
            <div className="flex items-center space-x-1.5 text-gray-500 text-[11px] px-2 py-1">
              <Globe className="w-3.5 h-3.5" />
              <span>Direct Mode (Offline)</span>
            </div>
          )}
        </div>
      </div>

      {/* 2. MAIN WORKSPACE WITH RESIZABLE SIDEBAR */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Left Sidebar (Resizable) */}
        {sidebarOpen && (
          <>
            <div 
              style={{ width: `${sidebarWidth}px` }} 
              className="shrink-0 h-full overflow-hidden select-none"
            >
              <ApiSidebar 
                onOpenCreateCollectionModal={() => setShowCreateCollectionModal(true)} 
              />
            </div>

            {/* Draggable Divider Handle */}
            <div
              onMouseDown={startSidebarResize}
              className="w-1 hover:w-1.5 h-full cursor-col-resize hover:bg-blue-500/60 active:bg-blue-500 transition-all z-20 shrink-0 bg-white/[0.08]"
              title="Drag to resize sidebar width"
            />
          </>
        )}

        {/* Center Request/Response Workspace */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          {/* URL & Method Bar */}
          <RequestUrlBar
            activeTab={activeTab}
            onSend={handleSendRequest}
            onCancel={handleCancelRequest}
            onOpenSaveModal={() => {
              setSaveRequestName(activeTab.name || '');
              setTargetCollectionId(collections[0]?.id || '');
              setShowSaveModal(true);
            }}
            onOpenCodeModal={() => setShowCodeModal(true)}
            onOpenCurlModal={() => {
              setCurlInput('');
              setCurlError(null);
              setShowCurlModal(true);
            }}
          />

          {/* Split: Request Options (Top) & Response Inspector (Bottom) */}
          <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
            {/* Top Half: Request Configuration (Headers, Params, Auth, Body) */}
            <div className="h-[48%] min-h-[160px] border-b border-white/[0.08] overflow-hidden flex flex-col">
              <RequestConfigTabs key={activeTab.id} activeTab={activeTab} />
            </div>

            {/* Bottom Half: Response Inspector (Status, Timing, Body, Headers) */}
            <div className="flex-1 min-h-[180px] overflow-hidden flex flex-col">
              <ResponseViewer
                key={activeTab.id}
                response={activeTab.response}
                isLoading={activeTab.isLoading}
                error={activeTab.error}
              />
            </div>
          </div>
        </div>
      </div>

      {/* 3. SAVE TO COLLECTION MODAL */}
      {showSaveModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md p-4">
          <div className="w-full max-w-md bg-[#1e1e2e] border border-white/15 rounded-2xl shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-sm text-gray-200">Save Request</span>
              <button onClick={() => setShowSaveModal(false)} className="text-gray-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-gray-300">Request Name</label>
                <input
                  type="text"
                  value={saveRequestName}
                  onChange={(e) => setSaveRequestName(e.target.value)}
                  placeholder="e.g. Get User Profile"
                  className="w-full bg-[#11111b] border border-white/10 rounded-xl px-3 py-2 text-xs text-gray-200 focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-gray-300">Collection</label>
                {collections.length === 0 ? (
                  <div className="text-xs text-amber-400 bg-amber-500/10 border border-amber-500/20 p-2.5 rounded-xl space-y-1.5">
                    <div>No collections exist yet. Please create a collection first.</div>
                    <button
                      type="button"
                      onClick={() => {
                        setShowSaveModal(false);
                        setShowCreateCollectionModal(true);
                      }}
                      className="text-blue-400 font-bold hover:underline"
                    >
                      + Create Collection
                    </button>
                  </div>
                ) : (
                  <select
                    value={targetCollectionId || collections[0]?.id}
                    onChange={(e) => setTargetCollectionId(e.target.value)}
                    className="w-full bg-[#11111b] border border-white/10 rounded-xl px-3 py-2 text-xs text-gray-200 focus:outline-none"
                  >
                    {collections.map(c => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            <div className="flex justify-end space-x-2 pt-2">
              <button
                type="button"
                onClick={() => setShowSaveModal(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-gray-400 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={collections.length === 0}
                onClick={() => {
                  const colId = targetCollectionId || collections[0]?.id;
                  if (colId) {
                    saveToCollection(colId, saveRequestName);
                    updateActiveTab({ name: saveRequestName, isDirty: false });
                    setShowSaveModal(false);
                  }
                }}
                className="px-5 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white rounded-xl text-xs font-semibold shadow-md cursor-pointer"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 4. CREATE COLLECTION MODAL */}
      {showCreateCollectionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md p-4">
          <div className="w-full max-w-md bg-[#1e1e2e] border border-white/15 rounded-2xl shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-sm text-gray-200">Create New Collection</span>
              <button onClick={() => setShowCreateCollectionModal(false)} className="text-gray-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-gray-300">Collection Name</label>
                <input
                  type="text"
                  value={newCollectionName}
                  onChange={(e) => setNewCollectionName(e.target.value)}
                  placeholder="e.g. Authentication Services"
                  className="w-full bg-[#11111b] border border-white/10 rounded-xl px-3 py-2 text-xs text-gray-200 focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-gray-300">Description (Optional)</label>
                <input
                  type="text"
                  value={newCollectionDesc}
                  onChange={(e) => setNewCollectionDesc(e.target.value)}
                  placeholder="e.g. Endpoints routed through internal network"
                  className="w-full bg-[#11111b] border border-white/10 rounded-xl px-3 py-2 text-xs text-gray-200 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end space-x-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreateCollectionModal(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-gray-400 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (newCollectionName.trim()) {
                    createCollection(newCollectionName, newCollectionDesc);
                    setNewCollectionName('');
                    setNewCollectionDesc('');
                    setShowCreateCollectionModal(false);
                  }
                }}
                className="px-5 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-semibold shadow-md cursor-pointer"
              >
                Create
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 5. CODE SNIPPET MODAL */}
      <CodeSnippetModal
        isOpen={showCodeModal}
        onClose={() => setShowCodeModal(false)}
        request={activeTab}
      />

      {/* 6. DIRTY TAB CLOSE CONFIRMATION MODAL */}
      {tabToCloseDirty && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm bg-[#1e1e2e] border border-white/15 rounded-2xl shadow-2xl p-5 space-y-4">
            <div className="flex items-center space-x-2.5">
              <div className="p-2 rounded-xl bg-amber-500/10 text-amber-400">
                <AlertCircle className="w-5 h-5" />
              </div>
              <h3 className="font-semibold text-sm text-gray-100">Unsaved Changes</h3>
            </div>
            <p className="text-xs text-gray-400 leading-relaxed">
              Request "{tabs.find(t => t.id === tabToCloseDirty)?.name || 'Untitled'}" has unsaved modifications. Closing this tab will discard any unsaved changes.
            </p>
            <div className="flex justify-end space-x-2 pt-1">
              <button
                type="button"
                onClick={() => setTabToCloseDirty(null)}
                className="px-3.5 py-1.5 text-xs text-gray-300 hover:text-white rounded-xl bg-white/5 hover:bg-white/10 transition-colors cursor-pointer"
              >
                Keep Editing
              </button>
              <button
                type="button"
                onClick={() => {
                  closeTab(tabToCloseDirty);
                  setTabToCloseDirty(null);
                }}
                className="px-4 py-1.5 rounded-xl text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 transition-colors cursor-pointer"
              >
                Discard & Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 7. IMPORT FROM CURL MODAL */}
      {showCurlModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md p-4">
          <div className="w-full max-w-lg bg-[#1e1e2e] border border-white/15 rounded-2xl shadow-2xl p-5 space-y-4 font-sans">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <Terminal className="w-4 h-4 text-blue-400" />
                <span className="font-semibold text-sm text-gray-200">Import from cURL</span>
              </div>
              <button 
                onClick={() => setShowCurlModal(false)} 
                className="p-1 rounded-lg hover:bg-white/10 text-gray-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-gray-400">
              Paste a raw cURL command from your browser DevTools, Postman, or terminal. Method, headers, query parameters, auth tokens, and request body will be automatically extracted.
            </p>

            <div className="space-y-1.5">
              <textarea
                value={curlInput}
                onChange={(e) => {
                  setCurlInput(e.target.value);
                  if (curlError) setCurlError(null);
                }}
                rows={6}
                placeholder={"curl 'https://api.example.com/v1/items' \\\n  -H 'Authorization: Bearer token123' \\\n  -H 'Content-Type: application/json' \\\n  --data '{\"query\":\"active\"}'"}
                className="w-full bg-[#11111b] border border-white/10 rounded-xl p-3 text-xs font-mono text-gray-200 placeholder-gray-600 focus:outline-none focus:border-blue-500 resize-none"
                autoFocus
              />
              {curlError && (
                <div className="text-xs text-rose-400 flex items-center space-x-1.5 pt-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{curlError}</span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] text-gray-500 font-mono">
                Supports -X, -H, -d, --data-raw, -u, --url
              </span>
              <div className="flex space-x-2">
                <button
                  type="button"
                  onClick={() => setShowCurlModal(false)}
                  className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-gray-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!curlInput.trim()) {
                      setCurlError('Please paste a cURL command');
                      return;
                    }
                    try {
                      importFromCurl(curlInput.trim());
                      setShowCurlModal(false);
                      setCurlInput('');
                    } catch (err: any) {
                      setCurlError(err?.message || 'Failed to parse cURL command');
                    }
                  }}
                  className="px-4 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-semibold shadow-md cursor-pointer"
                >
                  Import Request
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
