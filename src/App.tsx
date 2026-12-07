import React, { useEffect } from 'react';
import { useConnectionStore, useWindowStore, useSettingsStore, useNotificationStore } from './lib/store';
import { isTauri, storeSaveConnection, settingsGet, isConnectionClosed, markWebSessionAuthenticated } from './lib/tauri-bridge';
import ConnectionScreen from './pages/ConnectionScreen';
import Desktop from './shell/Desktop';
import DisconnectAlertModal from './shell/DisconnectAlertModal';
import AlertToastContainer from './components/AlertToastContainer';
import NotificationCenterDrawer from './shell/NotificationCenterDrawer';
import SoftwareUpdateModal from './components/SoftwareUpdateModal';
import AppDialogModal from './components/AppDialogModal';
import HostKeyVerifyModal from './components/HostKeyVerifyModal';
import WebAuthGate, { isWebAuthenticated } from './shell/WebAuthGate';
import { checkForUpdates } from './lib/update-checker';

export default function App() {
  const isNative = isTauri();
  const [isAuthenticated, setIsAuthenticated] = React.useState<boolean>(() => {
    return isNative || isWebAuthenticated();
  });

  // Re-verify on mount in case Tauri v2 window bindings settle after first millisecond
  useEffect(() => {
    if (!isAuthenticated && isTauri()) {
      setIsAuthenticated(true);
    }
  }, [isAuthenticated]);

  const expireWebSession = React.useCallback(() => {
    if (isTauri()) return;
    setIsAuthenticated(false);
    // Clear transient runtime SSH desktop/terminal state because backend destroyed session sockets on expiry
    useConnectionStore.setState({ activeConnectionId: null, connectedServers: new Map() });
  }, []);

  const handleAuthenticated = React.useCallback(() => {
    markWebSessionAuthenticated();
    setIsAuthenticated(true);
  }, []);

  // Automatically enforce session timeout for web mode (native desktop mode does not expire)
  useEffect(() => {
    const handleSessionExpired = () => {
      expireWebSession();
    };
    window.addEventListener('sshdesktop-session-expired', handleSessionExpired);

    const interval = setInterval(() => {
      if (!isTauri() && !isWebAuthenticated()) {
        expireWebSession();
      }
    }, 15000);

    return () => {
      window.removeEventListener('sshdesktop-session-expired', handleSessionExpired);
      clearInterval(interval);
    };
  }, [expireWebSession]);
  const activeConnectionId = useConnectionStore((state) => state.activeConnectionId);
  const theme = useSettingsStore((state) => state.theme);
  const launchingAppId = useWindowStore((state) => state.launchingAppId);

  // Load persisted settings once authenticated (Tauri immediately, Web after login)
  useEffect(() => {
    if (!isAuthenticated) return;
    settingsGet()
      .then((saved: any) => {
        if (saved && typeof saved === 'object') {
          useSettingsStore.getState().hydrateFromBackend(saved);
        }
      })
      .catch(() => {});
  }, [isAuthenticated]);

  // Check for application updates every time SSH Desktop opens and display modal if newer version exists
  const startupUpdateCheckedRef = React.useRef(false);
  useEffect(() => {
    if (!isAuthenticated || startupUpdateCheckedRef.current) return;
    startupUpdateCheckedRef.current = true;
    const timer = setTimeout(() => {
      checkForUpdates(false)
        .then((res) => {
          if (res.hasUpdate && !res.isSnoozed && !res.isSkipped && res.manifest) {
            window.dispatchEvent(
              new CustomEvent('sshdesktop:open-update-modal', {
                detail: { manifest: res.manifest },
              })
            );
          }
        })
        .catch(() => {});
    }, 1200);
    return () => clearTimeout(timer);
  }, [isAuthenticated]);

  // Sync connections to backend disk storage & auto-restore backend session on boot
  useEffect(() => {
    const { connections, activeConnectionId, connect } = useConnectionStore.getState();
    if (connections.length > 0) {
      for (const c of connections) {
        storeSaveConnection({
          id: c.id,
          created_at: c.created_at || Date.now(),
          last_connected_at: c.last_connected_at || c.lastConnected || Date.now(),
          name: c.name,
          host: c.host,
          port: Number(c.port) || 22,
          username: c.username,
          password: c.password,
          private_key_path: (c as any).privateKeyPath || (c as any).private_key_path,
          auth_method: (c as any).authMethod || (c as any).auth_method,
          color: c.color,
          group: c.group,
          tags: c.tags || [],
          keepalive_interval_sec: (c as any).keepalive_interval_sec ?? (c as any).keepaliveIntervalSec,
          proxy_jump: (c as any).proxy_jump || (c as any).proxyJump,
        }).catch(() => {});
      }
    }

    if (activeConnectionId && connections.length > 0) {
      const active = connections.find(c => c.id === activeConnectionId) || connections[0];
      if (active) {
        connect(active.id, active).catch((err: any) => {
          const errMsg = err?.message || String(err);
          console.warn('Startup connection notice:', errMsg);
          // When remote server is stopped or connection times out, trigger alert with exact server ID
          useConnectionStore.getState().triggerDisconnectAlert(
            `Connection to "${active.name || active.host}" timed out or server is stopped. (${errMsg}). Please check if the server is running.`,
            active.id
          );
        });
      }
    }

    // Global listener for SSH disconnect events dispatched by bridge
    const handleDisconnectEvent = (e: any) => {
      // 0. If application is shutting down, NEVER open disconnect alert!
      if (useConnectionStore.getState().isShuttingDown) {
        return;
      }

      const connId = e?.detail?.connId;
      const { activeConnectionId, connectedServers, isAlertDismissed, dismissedServerId } = useConnectionStore.getState();

      // 1. If user is NOT in an active desktop session (e.g. on server list screen), NEVER open alert!
      if (!activeConnectionId) {
        return;
      }

      // 2. If connId is specified and does not match the active session, suppress
      if (connId && connId !== activeConnectionId) {
        console.warn(`[Disconnect Event] Suppressed disconnect alert for non-active server "${connId}"`);
        return;
      }

      // 3. If active session is marked closed or not in connectedServers, suppress
      if (!connectedServers.has(activeConnectionId) || isConnectionClosed(activeConnectionId)) {
        return;
      }

      // 4. If alert was dismissed by user for this server, suppress
      if (isAlertDismissed && (dismissedServerId === activeConnectionId || !dismissedServerId)) {
        return;
      }

      const reason = e?.detail?.reason || 'SSH connection was lost or server was stopped.';
      useConnectionStore.getState().triggerDisconnectAlert(reason, connId || activeConnectionId);
    };

    // Global listener for cryptographic host key warnings and security alerts
    const handleSecurityAlertEvent = (e: any) => {
      const reason = e?.detail?.reason || 'Untrusted remote host key or cryptographic verification failure.';
      useNotificationStore.getState().addNotification({
        title: 'Security Alert: Untrusted Host Key',
        message: reason,
        type: 'error',
      });
    };

    const handleGenericNotify = (e: any) => {
      // Prevent duplicate notification ingestion if already processed by direct window hook
      if (!e?.detail || e.detail.__handled) return;
      useNotificationStore.getState().addNotification({
        id: e.detail.id,
        title: e.detail.title || 'Notification',
        message: e.detail.message || '',
        type: e.detail.type || 'info',
        duration: e.detail.duration,
        actionLabel: e.detail.actionLabel,
        actionId: e.detail.actionId,
        source: e.detail.source,
      });
    };

    // Direct store hookup for universal alert helpers
    (window as any).__sshdesktop_add_notification = (notif: any) => {
      useNotificationStore.getState().addNotification(notif);
    };

    // User gesture listener for OS native desktop notification permissions
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
      const handleUserClick = () => {
        Notification.requestPermission().catch(() => {});
      };
      window.addEventListener('click', handleUserClick, { once: true });
    }

    window.addEventListener('sshdesktop-ssh-disconnected', handleDisconnectEvent);
    window.addEventListener('clouddesk-ssh-disconnected', handleDisconnectEvent);
    window.addEventListener('sshdesktop-security-alert', handleSecurityAlertEvent);
    window.addEventListener('sshdesktop:notify', handleGenericNotify);
    return () => {
      delete (window as any).__sshdesktop_add_notification;
      window.removeEventListener('sshdesktop-ssh-disconnected', handleDisconnectEvent);
      window.removeEventListener('clouddesk-ssh-disconnected', handleDisconnectEvent);
      window.removeEventListener('sshdesktop-security-alert', handleSecurityAlertEvent);
      window.removeEventListener('sshdesktop:notify', handleGenericNotify);
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const isDark = theme === 'dark' || (theme === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    if (isDark) {
      root.classList.add('dark');
      root.classList.remove('light');
      root.setAttribute('data-theme', 'dark');
    } else {
      root.classList.remove('dark');
      root.classList.add('light');
      root.setAttribute('data-theme', 'light');
    }

    if (theme === 'auto') {
      const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
      const handler = (e: MediaQueryListEvent) => {
        if (e.matches) {
          root.classList.add('dark');
          root.classList.remove('light');
          root.setAttribute('data-theme', 'dark');
        } else {
          root.classList.remove('dark');
          root.classList.add('light');
          root.setAttribute('data-theme', 'light');
        }
      };
      mediaQuery.addEventListener('change', handler);
      return () => mediaQuery.removeEventListener('change', handler);
    }
  }, [theme]);

  // Global Protection: Disable browser reload, save page as, inspect, and handle right-click safely across all applications
  useEffect(() => {
    // 1. Right-click context menu interceptor (capture phase)
    const handleGlobalContextMenu = (e: MouseEvent) => {
      // Prevent native browser menu ("Reload", "Save as...", "Inspect") from ever appearing
      e.preventDefault();
    };

    // 2. Keyboard shortcuts interceptor (capture phase)
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      const isCtrlOrMeta = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      // Intercept browser reload: Ctrl+R, Ctrl+Shift+R, F5, Ctrl+F5
      if ((isCtrlOrMeta && key === 'r') || e.key === 'F5') {
        const target = e.target as HTMLElement | null;
        const isInsideTerminal = Boolean(target?.closest('.xterm') || target?.closest('.terminal-app'));

        // If inside a terminal: in Linux shell (bash/zsh), Ctrl+R triggers reverse command history search!
        // We MUST prevent browser reload (e.preventDefault()), but allow the terminal to process the Ctrl+R key code!
        if (isInsideTerminal && isCtrlOrMeta && key === 'r') {
          e.preventDefault();
          return;
        }

        // Always prevent host browser/webview reload
        e.preventDefault();
        e.stopPropagation();

        // Check if the currently focused window is the Browser app
        const windows = useWindowStore.getState().windows;
        const focusedWin = windows.find(w => w.focused);
        const isInsideBrowserApp = focusedWin?.appId === 'browser' || Boolean(target?.closest('.browser-app'));

        if (isInsideBrowserApp) {
          // Forward reload to active BrowserApp tab
          window.dispatchEvent(new CustomEvent('sshdesktop:browser-reload'));
        } else {
          // Inform the user that full application reload is safely prevented
          useNotificationStore.getState().addNotification({
            title: 'Reload Blocked',
            message: 'Session reload was prevented to protect your active SSH connections and open windows. Use System ▾ > Restart Session if you wish to reset.',
            type: 'info'
          });
        }
        return;
      }

      // Intercept browser "Save Page As" (Ctrl+S / Cmd+S)
      if (isCtrlOrMeta && key === 's') {
        const target = e.target as HTMLElement | null;
        const isEditable = Boolean(
          target?.tagName === 'INPUT' ||
          target?.tagName === 'TEXTAREA' ||
          target?.isContentEditable ||
          target?.closest('.monaco-editor') ||
          target?.closest('.code-editor') ||
          target?.closest('.note-editor')
        );

        // If not inside an editor that has its own save handler, block browser "Save Page As HTML..."
        if (!isEditable) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }

      // Intercept browser "Print" (Ctrl+P / Cmd+P) without blocking Code Editor Quick Open
      if (isCtrlOrMeta && key === 'p') {
        const target = e.target as HTMLElement | null;
        if (!target?.closest('.spotlight-search')) {
          e.preventDefault();
          const isEditorFocused = Boolean(target?.closest('.code-editor, .monaco-editor'));
          if (!isEditorFocused) {
            e.stopPropagation();
          }
        }
        return;
      }

      // Intercept browser "View Page Source" (Ctrl+U / Cmd+U)
      if (isCtrlOrMeta && key === 'u') {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
    };

    window.addEventListener('contextmenu', handleGlobalContextMenu, { capture: true });
    window.addEventListener('keydown', handleGlobalKeyDown, { capture: true });

    return () => {
      window.removeEventListener('contextmenu', handleGlobalContextMenu, { capture: true });
      window.removeEventListener('keydown', handleGlobalKeyDown, { capture: true });
    };
  }, []);

  const isLight = theme === 'light' || (theme === 'auto' && !window.matchMedia('(prefers-color-scheme: dark)').matches);

  if (!isAuthenticated) {
    return (
      <>
        <WebAuthGate onAuthenticated={handleAuthenticated} />
        <AppDialogModal />
        <HostKeyVerifyModal />
      </>
    );
  }

  return (
    <div className={`w-screen h-screen overflow-hidden bg-[var(--bg)] text-[var(--text)] flex flex-col ${isLight ? 'theme-light' : 'theme-dark'} ${launchingAppId ? 'is-app-launching' : ''}`}>
      <div className="flex-1 w-full h-full overflow-hidden relative">
        {activeConnectionId ? <Desktop /> : <ConnectionScreen />}
        <DisconnectAlertModal />
        <AlertToastContainer />
        <NotificationCenterDrawer />
        <SoftwareUpdateModal />
        <AppDialogModal />
        <HostKeyVerifyModal />
      </div>
    </div>
  );
}
