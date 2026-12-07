import { useWindowStore, useConnectionStore, useSettingsStore } from '../store';
import {
  calculateUsableDesktopArea,
  clampWindowDimensions,
  clampWindowCoordinates
} from '../../shell/window-layout-utils';

export function useWindowManager() {
  const store = useWindowStore();
  const activeConnId = useConnectionStore((s) => s.activeConnectionId);

  // Filter windows so each server gets its own isolated application workspace
  const currentServerWindows = store.windows.filter(
    (w) => !w.serverId || w.serverId === activeConnId
  );

  const openApp = (appId: string, title: string, icon?: string, forceFocus: boolean = false) => {
    // Check if an instance of this app is already open for THIS server
    const existing = store.windows.find(
      (w) => w.appId === appId && (!w.serverId || w.serverId === activeConnId)
    );

    if (existing) {
      // App already opened: do NOT reload, do NOT show launching spinner!
      // Simply restore if minimized, bring to front, and focus immediately.
      if (existing.minimized) {
        store.restoreWindow(existing.id);
      }
      store.bringToFront(existing.id);
      store.focusWindow(existing.id);
      return;
    }

    // First time opening app: compute safe screen-bounded coordinates and dimensions
    const offset = (currentServerWindows.length % 8) * 30;
    const rawW = appId === 'api' ? 1120 : appId === 'ssh' || appId === 'browser' ? 1060 : appId === 'terminal' ? 900 : appId === 'monitor' ? 1000 : appId === 'env' ? 950 : 850;
    const rawH = appId === 'api' ? 720 : appId === 'ssh' || appId === 'browser' ? 680 : appId === 'terminal' ? 550 : appId === 'monitor' ? 650 : appId === 'env' ? 640 : 600;

    const viewport = {
      w: typeof window !== 'undefined' ? window.innerWidth : 1920,
      h: typeof window !== 'undefined' ? window.innerHeight : 1080
    };
    const { autoHideDock, dockPosition } = useSettingsStore.getState();
    const usable = calculateUsableDesktopArea(viewport, { autoHideDock, dockPosition });
    const { width: clampedW, height: clampedH } = clampWindowDimensions(rawW, rawH, usable);
    const { x: clampedX, y: clampedY } = clampWindowCoordinates(80 + offset, 40 + offset, clampedW, clampedH, usable);

    store.openWindow({
      appId,
      title,
      icon,
      serverId: activeConnId ?? undefined,
      x: clampedX,
      y: clampedY,
      width: clampedW,
      height: clampedH,
      minimized: false,
      maximized: false,
      focused: true,
    });
  };

  return {
    windows: currentServerWindows,
    allWindows: store.windows,
    launchingAppId: store.launchingAppId,
    openApp,
    close: store.closeWindow,
    focus: store.focusWindow,
    minimize: store.minimizeWindow,
    restore: store.restoreWindow,
    maximize: store.maximizeWindow,
    snap: store.snapWindow,
    toggleFullscreen: store.toggleFullscreen,
    cascadeWindows: () => store.cascadeWindows(activeConnId ?? undefined),
    tileWindowsHorizontally: () => store.tileWindowsHorizontally(activeConnId ?? undefined),
    tileWindowsVertically: () => store.tileWindowsVertically(activeConnId ?? undefined),
    tileWindowsGrid: () => store.tileWindowsGrid(activeConnId ?? undefined),
    applyWorkspacePreset: (presetId: 'devops' | 'sre' | 'data_api' | 'secops') => store.applyWorkspacePreset(presetId, activeConnId ?? undefined),
    rebalanceWindows: store.rebalanceWindows,
  };
}
