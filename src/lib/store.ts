import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { SavedConnection, WindowState, Notification, UserPrivilegeInfo } from './types';
export type { WindowState } from './types';
import { 
  sshConnect, sshDisconnect, settingsGet, settingsSave, 
  storeSaveConnection, storeDeleteConnection, storeListConnections,
  sshGetUserPrivilege, sshSetSudoPassword,
  markConnectionClosed, markConnectionOpened, isConnectionClosed
} from './tauri-bridge';
import { ensureServerDirectories } from './server-init';
import {
  calculateUsableDesktopArea,
  calculateCascadeLayout,
  calculateTileHorizontalLayout,
  calculateTileVerticalLayout,
  calculateTileGridLayout,
  rebalanceOffscreenWindows,
  WORKSPACE_PRESETS,
  buildPresetWindowGeometries,
} from '../shell/window-layout-utils';
import {
  clampNotificationQueue,
  createNotification,
  playAlertChime,
} from '../components/alert-utils';
import { DEFAULT_DAILY_USE_APPS, validatePinnedDockApps } from '../shell/dock-utils';

interface ConnectionState {
  connections: SavedConnection[];
  activeConnectionId: string | null;
  userPrivilege: UserPrivilegeInfo | null;
  userPrivileges: Record<string, UserPrivilegeInfo>;
  sudoDeactivatedMap: Record<string, boolean>;
  connectedServers: Map<string, { id: string; name: string; host: string; status: string }>;
  isDisconnected: boolean;
  disconnectReason: string | null;
  isReconnecting: boolean;
  reconnectAttempts: number;
  reconnectError: string | null;
  disconnectedServerId: string | null;
  setUserPrivilege: (priv: UserPrivilegeInfo | null, connId?: string) => void;
  fetchUserPrivilege: (connId?: string) => Promise<UserPrivilegeInfo>;
  setSudoPassword: (password: string, remember?: boolean, connId?: string) => Promise<UserPrivilegeInfo>;
  deactivateSudo: (connId?: string) => void;
  activateSudo: (connId?: string) => void;
  addConnection: (conn: SavedConnection) => void;
  updateConnection: (id: string, updates: Partial<SavedConnection>) => void;
  removeConnection: (id: string) => void;
  setActive: (id: string | null) => void;
  setDisconnected: (isDisconnected: boolean, reason?: string | null, serverId?: string | null) => void;
  isAlertDismissed: boolean;
  dismissedServerId: string | null;
  isShuttingDown: boolean;
  setShuttingDown: (val: boolean) => void;
  dismissDisconnectAlert: (serverId?: string | null) => void;
  triggerDisconnectAlert: (reason?: string, serverId?: string | null) => void;
  resetReconnectAttempts: () => void;
  connect: (id: string, overrideConfig?: Partial<SavedConnection>) => Promise<void>;
  reconnect: (targetServerId?: string) => Promise<void>;
  disconnect: (id: string) => Promise<void>;
  closeServer: (id: string) => Promise<void>;
  switchToOtherServer: (targetId: string) => Promise<void>;
  returnToServersList: () => void;
}

export const useConnectionStore = create<ConnectionState>()(
  persist(
    (set, get) => ({
      connections: [],
      activeConnectionId: null,
      userPrivilege: null,
      userPrivileges: {},
      sudoDeactivatedMap: {},
      connectedServers: new Map(),
      isDisconnected: false,
      disconnectReason: null,
      isAlertDismissed: false,
      dismissedServerId: null,
      isShuttingDown: false,
      setShuttingDown: (val) => set({ isShuttingDown: val }),
      isReconnecting: false,
      reconnectAttempts: 0,
      reconnectError: null,
      disconnectedServerId: null,
      setUserPrivilege: (priv, connId) => {
        const targetId = connId || get().activeConnectionId;
        if (!targetId) {
          set({ userPrivilege: priv });
          return;
        }
        set(state => ({
          userPrivileges: priv ? { ...state.userPrivileges, [targetId]: priv } : state.userPrivileges,
          userPrivilege: state.activeConnectionId === targetId ? priv : state.userPrivilege,
        }));
      },
      fetchUserPrivilege: async (connId) => {
        const id = connId || get().activeConnectionId || 'default';
        try {
          const priv = await sshGetUserPrivilege(id);
          set(state => ({
            userPrivileges: { ...state.userPrivileges, [id]: priv },
            userPrivilege: state.activeConnectionId === id ? priv : state.userPrivilege,
          }));
          return priv;
        } catch (err) {
          console.warn('Failed to fetch user privilege:', err);
          const conn = get().connections.find(c => c.id === id);
          const uname = conn?.username || 'root';
          const fallback: UserPrivilegeInfo = {
            username: uname,
            uid: uname === 'root' ? 0 : 1000,
            gid: uname === 'root' ? 0 : 1000,
            home_dir: uname === 'root' ? '/root' : `/home/${uname}`,
            is_root: uname === 'root',
            has_sudo: uname === 'root',
            sudo_type: uname === 'root' ? 'root' : 'none',
            sudo_verified: uname === 'root',
            groups: [uname],
          };
          // Only cache fallback if this server is actually connected; avoid poisoning cache mid-switch
          if (get().connectedServers.has(id)) {
            set(state => ({
              userPrivileges: { ...state.userPrivileges, [id]: fallback },
              userPrivilege: state.activeConnectionId === id ? fallback : state.userPrivilege,
            }));
          }
          return fallback;
        }
      },
      setSudoPassword: async (password: string, remember: boolean = false, connId?: string) => {
        const id = connId || get().activeConnectionId || 'default';
        const priv = await sshSetSudoPassword(id, password, remember);
        set(state => ({
          userPrivileges: { ...state.userPrivileges, [id]: { ...priv, sudo_verified: true } },
          userPrivilege: state.activeConnectionId === id ? { ...priv, sudo_verified: true } : state.userPrivilege,
          sudoDeactivatedMap: { ...state.sudoDeactivatedMap, [id]: false },
          connections: state.connections.map(c => c.id === id ? { ...c, password } : c)
        }));
        return priv;
      },
      deactivateSudo: (connId?: string) => {
        const id = connId || get().activeConnectionId;
        if (!id) return;
        set(state => ({
          sudoDeactivatedMap: { ...state.sudoDeactivatedMap, [id]: true },
        }));
      },
      activateSudo: (connId?: string) => {
        const id = connId || get().activeConnectionId;
        if (!id) return;
        set(state => ({
          sudoDeactivatedMap: { ...state.sudoDeactivatedMap, [id]: false },
        }));
        if (get().connectedServers.has(id)) {
          get().fetchUserPrivilege(id).catch(() => {});
        }
      },
      addConnection: (conn) => {
        const fullConn: SavedConnection = {
          ...conn,
          authMethod: conn.authMethod || (conn as any).auth_method || ((conn as any).privateKeyPath || (conn as any).private_key_path ? 'key' : 'password'),
          privateKeyPath: (conn as any).privateKeyPath || (conn as any).private_key_path,
          created_at: conn.created_at || Date.now(),
        };
        set((state) => ({ connections: [...state.connections.filter(c => c.id !== conn.id), fullConn] }));
        storeSaveConnection({
          id: fullConn.id,
          created_at: fullConn.created_at || Date.now(),
          last_connected_at: fullConn.last_connected_at || fullConn.lastConnected || Date.now(),
          name: fullConn.name,
          host: fullConn.host,
          port: Number(fullConn.port) || 22,
          username: fullConn.username,
          password: fullConn.password,
          private_key_path: (fullConn as any).privateKeyPath || (fullConn as any).private_key_path,
          auth_method: (fullConn as any).authMethod || (fullConn as any).auth_method,
          color: fullConn.color,
          group: fullConn.group,
          tags: fullConn.tags || [],
          keepalive_interval_sec: (fullConn as any).keepalive_interval_sec ?? (fullConn as any).keepaliveIntervalSec,
          proxy_jump: (fullConn as any).proxy_jump || (fullConn as any).proxyJump,
        }).catch((err) => {
          console.error('[SSH Desktop Store] Failed to save connection:', err);
        });
      },
      updateConnection: (id, updates) => {
        const existing = get().connections.find(c => c.id === id);
        if (!existing) return;
        const updated: SavedConnection = { 
          ...existing, 
          ...updates,
          authMethod: updates.authMethod || (updates as any).auth_method || existing.authMethod || 'password',
          privateKeyPath: (updates as any).privateKeyPath !== undefined ? (updates as any).privateKeyPath : (existing as any).privateKeyPath,
        };
        set((state) => ({ connections: state.connections.map(c => c.id === id ? updated : c) }));
        storeSaveConnection({
          id: updated.id,
          created_at: updated.created_at || Date.now(),
          last_connected_at: updated.last_connected_at || Date.now(),
          name: updated.name,
          host: updated.host,
          port: Number(updated.port) || 22,
          username: updated.username,
          password: updated.password,
          private_key_path: (updated as any).privateKeyPath || (updated as any).private_key_path,
          auth_method: (updated as any).authMethod || (updated as any).auth_method,
          color: updated.color,
          group: updated.group,
          tags: updated.tags || [],
          keepalive_interval_sec: (updated as any).keepalive_interval_sec ?? (updated as any).keepaliveIntervalSec,
          proxy_jump: (updated as any).proxy_jump || (updated as any).proxyJump,
        }).catch((err) => {
          console.error('[SSH Desktop Store] Failed to update connection:', err);
        });
      },
      removeConnection: (id) => {
        storeDeleteConnection(id).catch(() => {});
        set((state) => ({
          connections: state.connections.filter((c) => c.id !== id),
          activeConnectionId: state.activeConnectionId === id ? null : state.activeConnectionId,
          disconnectedServerId: state.disconnectedServerId === id ? null : state.disconnectedServerId
        }));
      },
      setActive: (id) => {
        if (!id) {
          set({ activeConnectionId: null, userPrivilege: null });
          return;
        }
        const target = get().connections.find(c => c.id === id);
        const cachedPriv = get().userPrivileges[id] || null;
        const validPriv = (cachedPriv && target && cachedPriv.username === target.username) ? cachedPriv : null;
        set({
          activeConnectionId: id,
          userPrivilege: validPriv,
          isDisconnected: false,
          disconnectReason: null,
          disconnectedServerId: null,
        });
        if (get().connectedServers.has(id)) {
          get().fetchUserPrivilege(id).then(priv => {
            if (priv?.home_dir) {
              ensureServerDirectories(id, priv.home_dir);
            }
          }).catch(() => {});
        }
      },
      dismissDisconnectAlert: (serverId) => {
        const targetId = serverId || get().disconnectedServerId || get().activeConnectionId;
        set({
          isDisconnected: false,
          disconnectReason: null,
          disconnectedServerId: null,
          isAlertDismissed: true,
          dismissedServerId: targetId || null,
          isReconnecting: false,
          reconnectAttempts: 0,
          reconnectError: null,
        });
      },
      setDisconnected: (isDisconnected, reason, serverId) => {
        const targetId = serverId || get().activeConnectionId || get().disconnectedServerId;
        set({
          isDisconnected,
          disconnectReason: reason || (isDisconnected ? 'Connection to remote server was lost or stopped.' : null),
          disconnectedServerId: isDisconnected ? (targetId || null) : null,
          isAlertDismissed: false,
          dismissedServerId: null,
          isReconnecting: false,
          reconnectAttempts: isDisconnected ? 0 : get().reconnectAttempts,
          reconnectError: null,
        });
      },
      triggerDisconnectAlert: (reason, serverId) => {
        if (get().isShuttingDown) return;
        const activeId = get().activeConnectionId;
        if (!activeId) return;

        const targetId = serverId || activeId;
        if (targetId && targetId !== activeId) return;

        if (get().isAlertDismissed && (get().dismissedServerId === targetId || !get().dismissedServerId)) {
          return;
        }

        if (isConnectionClosed(targetId)) {
          return;
        }

        const newMap = new Map(get().connectedServers);
        if (targetId) {
          newMap.delete(targetId);
        }
        set({
          isDisconnected: true,
          disconnectReason: reason || 'Connection to remote server was disconnected or stopped.',
          disconnectedServerId: targetId || null,
          connectedServers: newMap,
          isReconnecting: false,
          reconnectAttempts: 0,
          reconnectError: null,
        });
      },
      resetReconnectAttempts: () => {
        set({ reconnectAttempts: 0, reconnectError: null });
      },
      connect: async (id, overrideConfig) => {
        const conn = get().connections.find(c => c.id === id);
        const target: any = { ...conn, ...overrideConfig };
        if (!target.host) {
          throw new Error('Server IP or hostname is required');
        }

                const effectiveAuth = target.authMethod || target.auth_method || (target.privateKeyPath || target.private_key_path ? 'key' : 'password');
        const effectiveKey = effectiveAuth === 'key' ? (target.privateKeyPath || target.private_key_path) : undefined;

        if (effectiveAuth === 'key') {
          if (!effectiveKey || String(effectiveKey).trim().length === 0) {
            throw new Error(`Missing SSH Private Key: Profile "${target.name || target.host}" is set to SSH Key authentication, but no private key file was found. Please select or upload your SSH private key (OpenSSH, .pem, .key, id_ed25519).`);
          }
        }

        // Strictly await backend verification; will throw if credentials or host are invalid
        await sshConnect({
          id,
          name: target.name || `${target.username}@${target.host}`,
          host: target.host,
          port: Number(target.port) || 22,
          username: target.username,
          password: target.password,
          private_key_path: effectiveAuth === 'key' ? effectiveKey : undefined,
          private_key: effectiveAuth === 'key' ? (target.private_key || effectiveKey) : undefined,
          auth_method: effectiveAuth,
          auth_type: effectiveAuth,
          color: target.color,
          group: target.group,
          tags: target.tags || [],
          keepalive_interval_sec: target.keepalive_interval_sec ?? target.keepaliveIntervalSec,
          proxy_jump: target.proxy_jump || target.proxyJump,
        });

        // Persist to disk as well
        storeSaveConnection({
          id,
          created_at: target.created_at || Date.now(),
          last_connected_at: Date.now(),
          name: target.name || `${target.username}@${target.host}`,
          host: target.host,
          port: Number(target.port) || 22,
          username: target.username,
          password: target.password,
          private_key_path: target.privateKeyPath || target.private_key_path,
          auth_method: target.authMethod || target.auth_method,
          color: target.color,
          group: target.group,
          tags: target.tags || [],
          keepalive_interval_sec: target.keepalive_interval_sec ?? target.keepaliveIntervalSec,
          proxy_jump: target.proxy_jump || target.proxyJump,
        }).catch(() => {});

        // Only mark connected when backend verification succeeds
        const newMap = new Map(get().connectedServers);
        newMap.set(id, { id, name: target.name || target.host, host: target.host, status: 'connected' });

        // Ensure active connection in state preserves active session credentials for sudo elevation
        set(state => ({
          connections: state.connections.some(c => c.id === id)
            ? state.connections.map(c => c.id === id ? { ...c, ...target } : c)
            : [...state.connections, target]
        }));

        // Invalidate stale user privilege cache and reset deactivated override on fresh connect
        set(state => ({
          userPrivileges: { ...state.userPrivileges, [id]: undefined as any },
          sudoDeactivatedMap: { ...state.sudoDeactivatedMap, [id]: false },
          userPrivilege: state.activeConnectionId === id ? null : state.userPrivilege,
        }));

        // Resolve user privilege immediately for this specific server
        const priv = await get().fetchUserPrivilege(id).catch(() => null);
        const homeDir = priv?.home_dir || (target.username === 'root' ? '/root' : `/home/${target.username}`);

        set({
          connectedServers: newMap,
          activeConnectionId: id,
          userPrivilege: priv,
          isDisconnected: false,
          disconnectReason: null,
          disconnectedServerId: null,
          isAlertDismissed: false,
          dismissedServerId: null,
          isReconnecting: false,
          reconnectAttempts: 0,
          reconnectError: null,
        });

        // Ensure ~/.sshdesktop, ~/Desktop, ~/Downloads, ~/Documents exist on server
        await ensureServerDirectories(id, homeDir).catch(() => {});
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('sshdesktop:files-changed'));
        }
      },
      reconnect: async (targetServerId) => {
        const targetId = targetServerId || get().disconnectedServerId || get().activeConnectionId;
        if (!targetId) return;
        markConnectionOpened(targetId);
        set((s) => ({
          isReconnecting: true,
          reconnectError: null,
          reconnectAttempts: s.reconnectAttempts + 1,
          isAlertDismissed: false,
          dismissedServerId: null,
        }));
        try {
          await get().connect(targetId);
          set({
            isDisconnected: false,
            disconnectReason: null,
            disconnectedServerId: null,
            activeConnectionId: targetId,
            isAlertDismissed: false,
            dismissedServerId: null,
          });
        } catch (err: any) {
          set({ isReconnecting: false, reconnectError: err?.message || String(err) });
          throw err;
        }
      },
      disconnect: async (id) => {
        try {
          await sshDisconnect(id);
        } catch {}
        const newMap = new Map(get().connectedServers);
        newMap.delete(id);
        const nextPrivs = { ...get().userPrivileges };
        delete nextPrivs[id];
        const nextDeactivated = { ...get().sudoDeactivatedMap };
        delete nextDeactivated[id];
        const remaining = Array.from(newMap.keys());
        const nextActiveId = get().activeConnectionId === id ? (remaining[0] || null) : get().activeConnectionId;
        const nextPriv = nextActiveId ? nextPrivs[nextActiveId] || null : null;

        set({
          connectedServers: newMap,
          userPrivileges: nextPrivs,
          sudoDeactivatedMap: nextDeactivated,
          activeConnectionId: nextActiveId,
          userPrivilege: nextPriv,
          isDisconnected: false,
          disconnectReason: null,
          disconnectedServerId: null,
          isReconnecting: false,
          reconnectAttempts: 0,
          reconnectError: null,
        });
      },
      closeServer: async (id) => {
        markConnectionClosed(id);
        useWindowStore.getState().closeAllWindows?.(id);
        try {
          await sshDisconnect(id);
        } catch {}
        const newMap = new Map(get().connectedServers);
        newMap.delete(id);
        const nextPrivs = { ...get().userPrivileges };
        delete nextPrivs[id];
        const nextDeactivated = { ...get().sudoDeactivatedMap };
        delete nextDeactivated[id];

        const remainingConnected = Array.from(newMap.keys());
        const nextActiveId = remainingConnected.length > 0 ? remainingConnected[0] : null;
        const nextPriv = nextActiveId ? nextPrivs[nextActiveId] || null : null;

        if (!nextActiveId) {
          useWindowStore.getState().closeAllWindows?.();
        }

        set({
          connectedServers: newMap,
          userPrivileges: nextPrivs,
          sudoDeactivatedMap: nextDeactivated,
          activeConnectionId: nextActiveId,
          userPrivilege: nextPriv,
          isDisconnected: false,
          disconnectReason: null,
          disconnectedServerId: null,
          isAlertDismissed: false,
          dismissedServerId: null,
          isReconnecting: false,
          reconnectAttempts: 0,
          reconnectError: null,
        });
      },
      switchToOtherServer: async (targetId) => {
        const failedId = get().disconnectedServerId || get().activeConnectionId;
        if (failedId && failedId !== targetId) {
          markConnectionClosed(failedId);
          try {
            await sshDisconnect(failedId);
          } catch {}
        }
        markConnectionOpened(targetId);
        const newMap = new Map(get().connectedServers);
        if (failedId && failedId !== targetId) {
          newMap.delete(failedId);
        }
        const cachedPriv = get().userPrivileges[targetId] || null;
        set({
          isDisconnected: false,
          disconnectReason: null,
          disconnectedServerId: null,
          isAlertDismissed: false,
          dismissedServerId: null,
          activeConnectionId: targetId,
          userPrivilege: cachedPriv,
          connectedServers: newMap,
          isReconnecting: false,
          reconnectAttempts: 0,
          reconnectError: null,
        });
        get().fetchUserPrivilege(targetId).catch(() => {});
        const targetConn = get().connections.find(c => c.id === targetId);
        if (targetConn && !newMap.has(targetId)) {
          try {
            await get().connect(targetId, targetConn);
          } catch (err) {
            console.warn('Switch connect notice:', err);
          }
        }
      },
      returnToServersList: () => {
        const failedId = get().disconnectedServerId || get().activeConnectionId;
        if (failedId) {
          markConnectionClosed(failedId);
          try {
            sshDisconnect(failedId).catch(() => {});
          } catch {}
        }
        useWindowStore.getState().closeAllWindows?.();
        const newMap = new Map(get().connectedServers);
        if (failedId) {
          newMap.delete(failedId);
        }
        set({
          isDisconnected: false,
          disconnectReason: null,
          disconnectedServerId: null,
          isAlertDismissed: false,
          dismissedServerId: null,
          activeConnectionId: null,
          connectedServers: newMap,
          isReconnecting: false,
          reconnectAttempts: 0,
          reconnectError: null,
        });
      },
    }),
    {
      name: 'connection-storage',
      partialize: (state) => ({ connections: state.connections, activeConnectionId: state.activeConnectionId }),
      onRehydrateStorage: () => (state) => {
        storeListConnections().then((saved) => {
          if (saved && Array.isArray(saved) && saved.length > 0 && state) {
            const diskItems: SavedConnection[] = saved.map((s: any) => ({
              ...s,
              authMethod: s.auth_method || s.authMethod || (s.private_key_path ? 'key' : 'password'),
              privateKeyPath: s.private_key_path || s.privateKeyPath,
              created_at: s.created_at || Date.now(),
              keepalive_interval_sec: s.keepalive_interval_sec ?? s.keepaliveIntervalSec,
              proxy_jump: s.proxy_jump || s.proxyJump,
            }));
            const map = new Map<string, SavedConnection>();
            state.connections.forEach(c => map.set(c.id, c));
            diskItems.forEach(c => map.set(c.id, c));
            const merged = Array.from(map.values());
            useConnectionStore.setState({ connections: merged });
          }
        }).catch(() => {});
      }
    }
  )
);

interface WindowStoreState {
  windows: WindowState[];
  nextZIndex: number;
  launchingAppId: string | null;
  closeInterceptors: Record<string, () => boolean | Promise<boolean>>;
  registerCloseInterceptor: (id: string, fn: () => boolean | Promise<boolean>) => void;
  unregisterCloseInterceptor: (id: string) => void;
  setLaunchingApp: (id: string | null) => void;
  openWindow: (win: Omit<WindowState, 'id' | 'zIndex'>) => void;
  closeWindow: (id: string) => void;
  focusWindow: (id: string) => void;
  minimizeWindow: (id: string) => void;
  restoreWindow: (id: string) => void;
  maximizeWindow: (id: string) => void;
  snapWindow: (id: string, snap: 'none' | 'left' | 'right' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'maximize') => void;
  toggleFullscreen: (id: string) => void;
  updatePosition: (id: string, x: number, y: number) => void;
  updateSize: (id: string, width: number, height: number) => void;
  bringToFront: (id: string) => void;
  minimizeAllWindows: () => void;
  restoreAllWindows: () => void;
  restoreToNormal: (id: string, x?: number, y?: number) => void;
  closeAllWindows: (serverId?: string) => void;
  cascadeWindows: (serverId?: string) => void;
  tileWindowsHorizontally: (serverId?: string) => void;
  tileWindowsVertically: (serverId?: string) => void;
  tileWindowsGrid: (serverId?: string) => void;
  applyWorkspacePreset: (presetId: 'devops' | 'sre' | 'data_api' | 'secops', serverId?: string) => void;
  rebalanceWindows: (viewportW?: number, viewportH?: number) => void;
}

export const useWindowStore = create<WindowStoreState>((set, get) => ({
  windows: [],
  nextZIndex: 100,
  launchingAppId: null,
  closeInterceptors: {},
  registerCloseInterceptor: (id, fn) => set((state) => ({
    closeInterceptors: { ...state.closeInterceptors, [id]: fn }
  })),
  unregisterCloseInterceptor: (id) => set((state) => {
    const next = { ...state.closeInterceptors };
    delete next[id];
    return { closeInterceptors: next };
  }),
  closeAllWindows: (serverId) => set((state) => ({
    windows: serverId ? state.windows.filter(w => w.serverId !== serverId) : []
  })),
  setLaunchingApp: (id) => set({ launchingAppId: id }),
  openWindow: (win) => set((state) => {
    const id = `win-${Date.now()}`;
    const activeServer = useConnectionStore.getState().activeConnectionId;
    const isAutoFS = useSettingsStore.getState().autoFullScreen;
    return {
      windows: [
        ...state.windows.map(w => ({ ...w, focused: false })),
        {
          ...win,
          id,
          serverId: win.serverId || (activeServer ?? undefined),
          maximized: isAutoFS ? true : (win.maximized ?? false),
          snapState: 'none',
          fullscreen: false,
          zIndex: Math.max(state.nextZIndex, 100),
          focused: true
        }
      ],
      nextZIndex: state.nextZIndex + 1
    };
  }),
  closeWindow: async (id) => {
    const interceptor = get().closeInterceptors?.[id];
    if (interceptor) {
      try {
        const canClose = await interceptor();
        if (!canClose) return;
      } catch {
        return;
      }
    }
    set((state) => ({ windows: state.windows.filter(w => w.id !== id) }));
  },
  focusWindow: (id) => set((state) => {
    const rawWindows = state.windows.map(w => ({
      ...w,
      focused: w.id === id,
      minimized: w.id === id ? false : w.minimized,
      zIndex: w.id === id ? Math.max(state.nextZIndex, 100) : Math.max(w.zIndex || 100, 100)
    }));
    if (state.nextZIndex > 1000 || rawWindows.length > 8) {
      const sorted = [...rawWindows].sort((a, b) => (a.zIndex || 100) - (b.zIndex || 100));
      const compacted = sorted.map((w, idx) => ({ ...w, zIndex: 100 + idx }));
      return {
        windows: compacted,
        nextZIndex: 100 + compacted.length
      };
    }
    return {
      windows: rawWindows,
      nextZIndex: state.nextZIndex + 1
    };
  }),
  minimizeWindow: (id) => set((state) => ({
    windows: state.windows.map(w => w.id === id ? { ...w, minimized: true, focused: false } : w)
  })),
  restoreWindow: (id) => set((state) => ({
    windows: state.windows.map(w => w.id === id ? { ...w, minimized: false, focused: true, zIndex: Math.max(state.nextZIndex, 100) } : { ...w, focused: false }),
    nextZIndex: state.nextZIndex + 1
  })),
  minimizeAllWindows: () => set((state) => ({
    windows: state.windows.map(w => ({ ...w, minimized: true, focused: false }))
  })),
  restoreAllWindows: () => set((state) => ({
    windows: state.windows.map(w => ({ ...w, minimized: false }))
  })),
  maximizeWindow: (id) => set((state) => ({
    windows: state.windows.map(w => {
      if (w.id !== id) return w;
      const isCurrentlyMax = !!w.maximized || w.snapState === 'maximize' || !!w.fullscreen;
      return { 
        ...w, 
        maximized: !isCurrentlyMax,
        snapState: !isCurrentlyMax ? 'maximize' : 'none',
        fullscreen: false,
        minimized: false,
        focused: true
      };
    })
  })),
  snapWindow: (id, snap) => set((state) => ({
    windows: state.windows.map(w => w.id === id ? {
      ...w,
      snapState: snap,
      maximized: snap === 'maximize',
      fullscreen: false,
      minimized: false,
      focused: true
    } : w)
  })),
  toggleFullscreen: (id) => set((state) => ({
    windows: state.windows.map(w => w.id === id ? {
      ...w,
      fullscreen: !w.fullscreen,
      snapState: 'none',
      minimized: false,
      focused: true
    } : w)
  })),
  restoreToNormal: (id, x, y) => set((state) => ({
    windows: state.windows.map(w => w.id === id ? {
      ...w,
      fullscreen: false,
      maximized: false,
      snapState: 'none',
      minimized: false,
      focused: true,
      x: typeof x === 'number' ? x : w.x,
      y: typeof y === 'number' ? y : w.y,
    } : w)
  })),
  updatePosition: (id, x, y) => set((state) => ({
    windows: state.windows.map(w => w.id === id ? { ...w, x, y, snapState: 'none' } : w)
  })),
  updateSize: (id, width, height) => set((state) => ({
    windows: state.windows.map(w => w.id === id ? { ...w, width, height, snapState: 'none' } : w)
  })),
  bringToFront: (id) => set((state) => ({
    windows: state.windows.map(w => ({
      ...w,
      zIndex: w.id === id ? Math.max(state.nextZIndex, 100) : Math.max(w.zIndex || 100, 100),
      minimized: w.id === id ? false : w.minimized,
      focused: w.id === id
    })),
    nextZIndex: state.nextZIndex + 1
  })),
  cascadeWindows: (serverId) => {
    const state = get();
    const activeServer = serverId || useConnectionStore.getState().activeConnectionId;
    const targetWindows = state.windows.filter(w => !activeServer || !w.serverId || w.serverId === activeServer);
    const viewport = {
      w: typeof window !== 'undefined' ? window.innerWidth : 1920,
      h: typeof window !== 'undefined' ? window.innerHeight : 1080
    };
    const { autoHideDock, dockPosition } = useSettingsStore.getState();
    const usable = calculateUsableDesktopArea(viewport, { autoHideDock, dockPosition });
    const layouts = calculateCascadeLayout(targetWindows, usable);
    const layoutMap = new Map(layouts.map(l => [l.id, l]));

    set((s) => ({
      windows: s.windows.map(w => {
        const layout = layoutMap.get(w.id);
        if (!layout) return w;
        return {
          ...w,
          x: layout.x,
          y: layout.y,
          width: layout.width,
          height: layout.height,
          maximized: false,
          snapState: 'none',
          minimized: false,
        };
      })
    }));
  },
  tileWindowsHorizontally: (serverId) => {
    const state = get();
    const activeServer = serverId || useConnectionStore.getState().activeConnectionId;
    const targetWindows = state.windows.filter(w => !activeServer || !w.serverId || w.serverId === activeServer);
    const viewport = {
      w: typeof window !== 'undefined' ? window.innerWidth : 1920,
      h: typeof window !== 'undefined' ? window.innerHeight : 1080
    };
    const { autoHideDock, dockPosition } = useSettingsStore.getState();
    const usable = calculateUsableDesktopArea(viewport, { autoHideDock, dockPosition });
    const layouts = calculateTileHorizontalLayout(targetWindows, usable);
    const layoutMap = new Map(layouts.map(l => [l.id, l]));

    set((s) => ({
      windows: s.windows.map(w => {
        const layout = layoutMap.get(w.id);
        if (!layout) return w;
        return {
          ...w,
          x: layout.x,
          y: layout.y,
          width: layout.width,
          height: layout.height,
          maximized: false,
          snapState: 'none',
          minimized: false,
        };
      })
    }));
  },
  tileWindowsVertically: (serverId) => {
    const state = get();
    const activeServer = serverId || useConnectionStore.getState().activeConnectionId;
    const targetWindows = state.windows.filter(w => !activeServer || !w.serverId || w.serverId === activeServer);
    const viewport = {
      w: typeof window !== 'undefined' ? window.innerWidth : 1920,
      h: typeof window !== 'undefined' ? window.innerHeight : 1080
    };
    const { autoHideDock, dockPosition } = useSettingsStore.getState();
    const usable = calculateUsableDesktopArea(viewport, { autoHideDock, dockPosition });
    const layouts = calculateTileVerticalLayout(targetWindows, usable);
    const layoutMap = new Map(layouts.map(l => [l.id, l]));

    set((s) => ({
      windows: s.windows.map(w => {
        const layout = layoutMap.get(w.id);
        if (!layout) return w;
        return {
          ...w,
          x: layout.x,
          y: layout.y,
          width: layout.width,
          height: layout.height,
          maximized: false,
          snapState: 'none',
          minimized: false,
        };
      })
    }));
  },
  tileWindowsGrid: (serverId) => {
    const state = get();
    const activeServer = serverId || useConnectionStore.getState().activeConnectionId;
    const targetWindows = state.windows.filter(w => !activeServer || !w.serverId || w.serverId === activeServer);
    const viewport = {
      w: typeof window !== 'undefined' ? window.innerWidth : 1920,
      h: typeof window !== 'undefined' ? window.innerHeight : 1080
    };
    const { autoHideDock, dockPosition } = useSettingsStore.getState();
    const usable = calculateUsableDesktopArea(viewport, { autoHideDock, dockPosition });
    const layouts = calculateTileGridLayout(targetWindows, usable);
    const layoutMap = new Map(layouts.map(l => [l.id, l]));

    set((s) => ({
      windows: s.windows.map(w => {
        const layout = layoutMap.get(w.id);
        if (!layout) return w;
        return {
          ...w,
          x: layout.x,
          y: layout.y,
          width: layout.width,
          height: layout.height,
          maximized: false,
          snapState: 'none',
          minimized: false,
        };
      })
    }));
  },
  applyWorkspacePreset: (presetId, serverId) => {
    const preset = WORKSPACE_PRESETS[presetId];
    if (!preset) return;
    const activeServer = serverId || useConnectionStore.getState().activeConnectionId;
    const viewport = {
      w: typeof window !== 'undefined' ? window.innerWidth : 1920,
      h: typeof window !== 'undefined' ? window.innerHeight : 1080
    };
    const { autoHideDock, dockPosition } = useSettingsStore.getState();
    const usable = calculateUsableDesktopArea(viewport, { autoHideDock, dockPosition });
    const geometries = buildPresetWindowGeometries(preset, usable);

    set((state) => {
      const otherWindows = state.windows.filter(w => activeServer && w.serverId && w.serverId !== activeServer);
      const newWindows: WindowState[] = geometries.map((geo, idx) => ({
        id: `win-${Date.now()}-${idx}`,
        appId: geo.appId,
        title: geo.title,
        serverId: activeServer ?? undefined,
        x: geo.x,
        y: geo.y,
        width: geo.width,
        height: geo.height,
        minimized: false,
        maximized: false,
        fullscreen: false,
        snapState: 'none',
        focused: idx === geometries.length - 1,
        zIndex: 100 + idx,
      }));

      return {
        windows: [...otherWindows, ...newWindows],
        nextZIndex: 100 + newWindows.length + 1
      };
    });
  },
  rebalanceWindows: (viewportW, viewportH) => {
    const state = get();
    const viewport = {
      w: viewportW || (typeof window !== 'undefined' ? window.innerWidth : 1920),
      h: viewportH || (typeof window !== 'undefined' ? window.innerHeight : 1080)
    };
    const { autoHideDock, dockPosition } = useSettingsStore.getState();
    const usable = calculateUsableDesktopArea(viewport, { autoHideDock, dockPosition });
    const rebalanced = rebalanceOffscreenWindows(state.windows, usable);
    set({ windows: rebalanced });
  }
}));

export interface PinnedItem {
  id: string;
  name: string;
  path: string;
  type: 'dir' | 'file';
}

export interface DockerTerminalRequest {
  containerId: string;
  containerName: string;
  initialCmd?: string;
}

export interface TerminalCommandRequest {
  cmd: string;
  title?: string;
  newTab?: boolean;
}

interface EditorStoreState {
  pendingFilePath: string | null;
  openFileInEditor: (path: string) => void;
  clearPendingFile: () => void;
  finderTargetPath: string | null;
  navigateFinder: (path: string) => void;
  clearFinderTarget: () => void;
  pendingTerminalCommand: TerminalCommandRequest | null;
  runTerminalCommand: (cmd: string | TerminalCommandRequest, options?: { title?: string; newTab?: boolean }) => void;
  clearTerminalCommand: () => void;
  pendingTerminalDir: string | null;
  openTerminalInDir: (dir: string) => void;
  clearPendingTerminalDir: () => void;
  pendingDockerTerminal: DockerTerminalRequest | null;
  openDockerTerminalInApp: (containerId: string, containerName: string, initialCmd?: string) => void;
  clearPendingDockerTerminal: () => void;
}

export const useEditorStore = create<EditorStoreState>((set) => ({
  pendingFilePath: null,
  openFileInEditor: (path) => set({ pendingFilePath: path }),
  clearPendingFile: () => set({ pendingFilePath: null }),
  finderTargetPath: null,
  navigateFinder: (path) => set({ finderTargetPath: path }),
  clearFinderTarget: () => set({ finderTargetPath: null }),
  pendingTerminalCommand: null,
  runTerminalCommand: (cmd, options) => {
    const req: TerminalCommandRequest = typeof cmd === 'string'
      ? { cmd, title: options?.title, newTab: options?.newTab }
      : cmd;
    set({ pendingTerminalCommand: req });
  },
  clearTerminalCommand: () => set({ pendingTerminalCommand: null }),
  pendingTerminalDir: null,
  openTerminalInDir: (dir) => set({ pendingTerminalDir: dir }),
  clearPendingTerminalDir: () => set({ pendingTerminalDir: null }),
  pendingDockerTerminal: null,
  openDockerTerminalInApp: (containerId, containerName, initialCmd) => set({
    pendingDockerTerminal: { containerId, containerName, initialCmd }
  }),
  clearPendingDockerTerminal: () => set({ pendingDockerTerminal: null }),
}));

interface SettingsState {
  theme: 'dark' | 'light' | 'auto';
  accentColor: string;
  terminalFontSize: number;
  dockPosition: 'bottom' | 'left' | 'right' | 'top';
  showHiddenFiles: boolean;
  pollingInterval: number;
  wallpaper: string;
  desktopIconSize: 'small' | 'medium' | 'large';
  autoFullScreen: boolean;
  autoHideDock: boolean;
  favorites: string[];
  pinnedDesktopItems: PinnedItem[];
  pinnedApps: string[];
  pinToDesktop: (item: PinnedItem) => void;
  unpinFromDesktop: (id: string) => void;
  addFavorite: (path: string) => void;
  removeFavorite: (path: string) => void;
  togglePinApp: (appId: string) => void;
  setPinnedApps: (apps: string[]) => void;
  hydrateFromBackend: (saved: any) => void;
  updateSettings: (
    newSettings: Partial<
      Omit<
        SettingsState,
        | 'updateSettings'
        | 'hydrateFromBackend'
        | 'addFavorite'
        | 'removeFavorite'
        | 'pinToDesktop'
        | 'unpinFromDesktop'
        | 'togglePinApp'
        | 'setPinnedApps'
      >
    >
  ) => void;
}

const VALID_DOCK_POSITIONS = ['bottom', 'left', 'right', 'top'] as const;
let localSettingsMutatedInSession = false;

function buildBackendSettingsPayload(
  state: Pick<
    SettingsState,
    | 'theme'
    | 'accentColor'
    | 'terminalFontSize'
    | 'dockPosition'
    | 'autoHideDock'
    | 'desktopIconSize'
    | 'autoFullScreen'
    | 'pollingInterval'
    | 'showHiddenFiles'
    | 'wallpaper'
    | 'favorites'
    | 'pinnedApps'
  >
) {
  return {
    theme: state.theme,
    accent_color: state.accentColor,
    terminal_font_size: state.terminalFontSize,
    terminal_color_scheme: 'catppuccin-mocha',
    editor_font_size: 14,
    dock_position: state.dockPosition,
    auto_hide_dock: Boolean(state.autoHideDock),
    desktop_icon_size: state.desktopIconSize || 'medium',
    auto_full_screen: Boolean(state.autoFullScreen),
    polling_interval_ms: (state.pollingInterval || 15) * 1000,
    show_hidden_files: state.showHiddenFiles,
    wallpaper: state.wallpaper,
    favorites: state.favorites,
    pinned_apps: state.pinnedApps,
  };
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      theme: 'dark',
      accentColor: '#89B4FA',
      terminalFontSize: 14,
      dockPosition: 'bottom',
      showHiddenFiles: false,
      pollingInterval: 15,
      wallpaper: 'sonoma',
      desktopIconSize: 'medium',
      autoFullScreen: false,
      autoHideDock: false,
      favorites: ['/', '/home', '/etc', '/var/log', '/tmp'],
      pinnedDesktopItems: [],
      pinnedApps: [...DEFAULT_DAILY_USE_APPS],
      pinToDesktop: (item) => set((state) => ({
        pinnedDesktopItems: [...state.pinnedDesktopItems.filter(p => p.id !== item.id), item]
      })),
      unpinFromDesktop: (id) => set((state) => ({
        pinnedDesktopItems: state.pinnedDesktopItems.filter(p => p.id !== id)
      })),
      addFavorite: (path) => set((state) => {
        const nextFavs = Array.from(new Set([...state.favorites, path]));
        const next = { ...state, favorites: nextFavs };
        settingsSave(buildBackendSettingsPayload(next)).catch(() => {});
        return { favorites: nextFavs };
      }),
      removeFavorite: (path) => set((state) => {
        const nextFavs = state.favorites.filter(p => p !== path);
        const next = { ...state, favorites: nextFavs };
        settingsSave(buildBackendSettingsPayload(next)).catch(() => {});
        return { favorites: nextFavs };
      }),
      togglePinApp: (appId: string) => set((state) => {
        const isPinned = state.pinnedApps.includes(appId);
        const nextPinned = isPinned
          ? state.pinnedApps.filter(id => id !== appId)
          : [...state.pinnedApps, appId];
        const validated = validatePinnedDockApps(nextPinned).pinned;
        const next = { ...state, pinnedApps: validated };
        settingsSave(buildBackendSettingsPayload(next)).catch(() => {});
        return { pinnedApps: validated };
      }),
      setPinnedApps: (apps: string[]) => set((state) => {
        const validated = validatePinnedDockApps(apps).pinned;
        const next = { ...state, pinnedApps: validated };
        settingsSave(buildBackendSettingsPayload(next)).catch(() => {});
        return { pinnedApps: validated };
      }),
      hydrateFromBackend: (saved) => {
        if (!saved || typeof saved !== 'object') return;
        set((state) => {
          const canApplyPersistedLayout = saved._persisted !== false;
          const nextDockPosition =
            !localSettingsMutatedInSession &&
            canApplyPersistedLayout &&
            VALID_DOCK_POSITIONS.includes(saved.dock_position)
              ? saved.dock_position
              : state.dockPosition;
          return {
            theme: (saved.theme as any) || state.theme,
            accentColor: saved.accent_color || state.accentColor,
            terminalFontSize: saved.terminal_font_size || state.terminalFontSize,
            dockPosition: nextDockPosition as any,
            autoHideDock:
              !localSettingsMutatedInSession &&
              canApplyPersistedLayout &&
              typeof saved.auto_hide_dock === 'boolean'
                ? saved.auto_hide_dock
                : state.autoHideDock,
            desktopIconSize:
              canApplyPersistedLayout &&
              ['small', 'medium', 'large'].includes(saved.desktop_icon_size)
                ? saved.desktop_icon_size
                : state.desktopIconSize,
            autoFullScreen:
              canApplyPersistedLayout && typeof saved.auto_full_screen === 'boolean'
                ? saved.auto_full_screen
                : state.autoFullScreen,
            showHiddenFiles:
              saved.show_hidden_files !== undefined ? saved.show_hidden_files : state.showHiddenFiles,
            pollingInterval: saved.polling_interval_ms
              ? Math.round(saved.polling_interval_ms / 1000)
              : state.pollingInterval,
            wallpaper: saved.wallpaper || state.wallpaper,
            favorites: saved.favorites || state.favorites,
            pinnedApps:
              saved.pinned_apps && Array.isArray(saved.pinned_apps)
                ? validatePinnedDockApps(saved.pinned_apps).pinned
                : state.pinnedApps,
          };
        });
      },
      updateSettings: (newSettings) => set((state) => {
        localSettingsMutatedInSession = true;
        const next = { ...state, ...newSettings };
        if (!VALID_DOCK_POSITIONS.includes(next.dockPosition as any)) {
          next.dockPosition = 'bottom';
        }
        const safePinned = next.pinnedApps ? validatePinnedDockApps(next.pinnedApps).pinned : state.pinnedApps;
        next.pinnedApps = safePinned;
        settingsSave(buildBackendSettingsPayload(next)).catch(() => {});
        return next;
      })
    }),
    {
      name: 'settings-storage',
      onRehydrateStorage: () => (state) => {
        if (state && !VALID_DOCK_POSITIONS.includes(state.dockPosition)) {
          state.dockPosition = 'bottom';
        }
      }
    }
  )
);

interface NotificationState {
  notifications: Notification[];
  dismissedToastIds: Set<string>;
  isCenterOpen: boolean;
  addNotification: (n: Omit<Notification, 'id' | 'timestamp' | 'read'> & { id?: string }) => string;
  markRead: (id: string) => void;
  markAllRead: () => void;
  dismissToast: (id: string) => void;
  removeNotification: (id: string) => void;
  clearAll: () => void;
  toggleNotificationCenter: (open?: boolean) => void;
}

export const useNotificationStore = create<NotificationState>((set, get) => ({
  notifications: [],
  dismissedToastIds: new Set<string>(),
  isCenterOpen: false,
  addNotification: (n) => {
    const now = Date.now();
    // Intelligent Enterprise Deduplication & Debounce:
    // If an item with the same ID already exists in recent queue,
    // or if an identical notification (same title, message, and type) arrived within 1500ms,
    // ignore duplicate to prevent double alerts / double audio chimes.
    const existing = get().notifications.find(
      (item) =>
        (Boolean(n.id) && item.id === n.id) ||
        (item.title === n.title &&
         item.message === n.message &&
         item.type === n.type &&
         now - item.timestamp < 1500)
    );

    if (existing) {
      return existing.id;
    }

    const item = createNotification(n.title, n.message, n.type, {
      id: n.id,
      duration: n.duration,
      actionLabel: n.actionLabel,
      actionId: n.actionId,
      source: n.source,
    });
    playAlertChime(item.type);

    set((state) => ({
      notifications: clampNotificationQueue([item, ...state.notifications])
    }));
    return item.id;
  },
  markRead: (id) => set((state) => ({
    notifications: state.notifications.map(n => n.id === id ? { ...n, read: true } : n)
  })),
  markAllRead: () => set((state) => ({
    notifications: state.notifications.map(n => ({ ...n, read: true }))
  })),
  dismissToast: (id) => set((state) => {
    const nextSet = new Set(state.dismissedToastIds);
    nextSet.add(id);
    return { dismissedToastIds: nextSet };
  }),
  removeNotification: (id) => set((state) => {
    const nextSet = new Set(state.dismissedToastIds);
    nextSet.delete(id);
    return {
      notifications: state.notifications.filter(n => n.id !== id),
      dismissedToastIds: nextSet,
    };
  }),
  clearAll: () => set({ notifications: [], dismissedToastIds: new Set<string>() }),
  toggleNotificationCenter: (open) => set((state) => ({
    isCenterOpen: typeof open === 'boolean' ? open : !state.isCenterOpen
  })),
}));

export interface ServerTelemetry {
  cpu: number;
  ramPct: number;
  ramUsed: string;
  ramTotal: string;
  diskPct: number;
  diskUsed: string;
  diskTotal: string;
  loadAvg: string;
  uptime: string;
  kernel: string;
  pingMs: number;
  lastUpdated: number;
}

interface TelemetryStoreState extends ServerTelemetry {
  updateTelemetry: (data: Partial<ServerTelemetry>) => void;
}

export const useTelemetryStore = create<TelemetryStoreState>((set) => ({
  cpu: 0,
  ramPct: 0,
  ramUsed: '—',
  ramTotal: '—',
  diskPct: 0,
  diskUsed: '—',
  diskTotal: '—',
  loadAvg: '—',
  uptime: '—',
  kernel: 'Linux',
  pingMs: 0,
  lastUpdated: 0,
  updateTelemetry: (data) => set((state) => ({ ...state, ...data, lastUpdated: Date.now() })),
}));

export interface FileClipboardItem {
  name: string;
  path: string;
  is_dir: boolean;
}

export interface FileClipboardState {
  items: FileClipboardItem[];
  isCut: boolean;
  sourceDir: string;
}

interface FileClipboardStoreState {
  clipboard: FileClipboardState | null;
  setClipboard: (cb: FileClipboardState | null) => void;
  clearClipboard: () => void;
}

export const useFileClipboardStore = create<FileClipboardStoreState>((set) => ({
  clipboard: null,
  setClipboard: (cb) => set({ clipboard: cb }),
  clearClipboard: () => set({ clipboard: null }),
}));

