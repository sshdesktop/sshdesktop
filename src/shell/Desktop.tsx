import React, { useState, useEffect, useCallback, useRef } from 'react';
import Taskbar from './Taskbar';
import Dock from './Dock';
import WindowManager from './WindowManager';
import AppLauncher from './AppLauncher';

// Modular desktop subcomponents
import { 
  WallpaperItem, WALLPAPERS, DesktopItem, DesktopContextMenuState, 
  DesktopItemMenuState, ICON_CONFIGS 
} from './desktop/types';
export { WALLPAPERS, type WallpaperItem } from './desktop/types';
import WallpaperModal from './desktop/WallpaperModal';
import DesktopWidgets from './desktop/DesktopWidgets';
import DesktopLockScreen from './desktop/DesktopLockScreen';
import DesktopContextMenu from './desktop/DesktopContextMenu';
import DesktopDeleteModal from './desktop/DesktopDeleteModal';
import DesktopIconGrid from './desktop/DesktopIconGrid';
import DesktopActionModal, { DesktopActionType } from './desktop/DesktopActionModal';
import AppSwitcher from './desktop/AppSwitcher';
import MissionControl from './desktop/MissionControl';
import SudoAuthModal from '../components/SudoAuthModal';
import { ensureServerDirectories } from '../lib/server-init';
import { loadSettingsFromServer, restoreSettingsToStore, saveSettingsToServer } from '../lib/server-settings';

import { useWindowManager } from '../lib/hooks/useWindowManager';
import { 
  useSettingsStore, useConnectionStore, useWindowStore, 
  useEditorStore, useFileClipboardStore, useTelemetryStore 
} from '../lib/store';
import { useUserPrivilege } from '../lib/permissions';
import { 
  sftpMkdir, sftpWriteTextFile, sftpReadTextFile, sshExec, 
  sftpListDir, sftpRename, sftpDelete, systemGetDisks, systemGetStats 
} from '../lib/tauri-bridge';
import { Folder, FileCode, HardDrive } from 'lucide-react';
import { getNextAvailableCopyName } from '../apps/filemanager/types';
import {
  clampIconPosition,
  snapToGrid,
  resolveIconCollision,
  autoArrangeIcons,
  validateIconPositionsPayload,
  normalizeMarqueeBox,
  isItemIntersectingMarquee,
  sanitizeWallpaperUrl,
} from './desktop-utils';
import { notifySuccess, notifyError, notifyInfo } from '../components/alert-utils';

export default function Desktop() {
  const { activeConnectionId, connections } = useConnectionStore();
  const activeServer = connections.find(c => c.id === activeConnectionId);
  const { username, homeDir: userHome, hasSudo, isRoot } = useUserPrivilege();

  const serverConfigUser = activeServer?.username;
  const isPrivilegeStale = Boolean(serverConfigUser && username && username !== serverConfigUser);
  const effectiveLoginUser = (!isPrivilegeStale && username) || serverConfigUser || 'root';
  const effectiveUserHome = (!isPrivilegeStale && userHome) || (effectiveLoginUser === 'root' ? '/root' : `/home/${effectiveLoginUser}`);

  const {
    wallpaper,
    theme,
    accentColor,
    dockPosition,
    autoHideDock,
    terminalFontSize,
    desktopIconSize,
    showHiddenFiles,
    pollingInterval,
    autoFullScreen,
    favorites,
    updateSettings,
  } = useSettingsStore();
  const { openApp } = useWindowManager();
  const { navigateFinder, openFileInEditor, openTerminalInDir } = useEditorStore();
  const { windows, focusWindow, restoreWindow, closeWindow, minimizeAllWindows, snapWindow, bringToFront } = useWindowStore();
  const { clipboard, setClipboard, clearClipboard } = useFileClipboardStore();
  const updateTelemetry = useTelemetryStore(s => s.updateTelemetry);

  // Modals & Overlays state
  const [showWallpaperModal, setShowWallpaperModal] = useState(false);
  const [showWidgetsTray, setShowWidgetsTray] = useState(false);
  const [showStickiesWidget, setShowStickiesWidget] = useState(true);
  const [showAppLauncher, setShowAppLauncher] = useState(false);
  const [showMissionControl, setShowMissionControl] = useState(false);
  const [showAppSwitcher, setShowAppSwitcher] = useState(false);
  const [appSwitcherIndex, setAppSwitcherIndex] = useState(0);

  // Lock Screen State
  const [isLocked, setIsLocked] = useState(false);

  // Context Menu State
  const [desktopMenu, setDesktopMenu] = useState<DesktopContextMenuState | null>(null);
  const [desktopItemMenu, setDesktopItemMenu] = useState<DesktopItemMenuState | null>(null);

  // Delete Confirmation Modal State
  const [itemToDelete, setItemToDelete] = useState<DesktopItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Action Modal State (New Folder, New File, Rename)
  const [actionModal, setActionModal] = useState<{
    isOpen: boolean;
    type: DesktopActionType | null;
    initialValue?: string;
    item?: DesktopItem | null;
  }>({
    isOpen: false,
    type: null,
  });
  const [isActionSubmitting, setIsActionSubmitting] = useState(false);

  // Stacks & Sorting
  const [useStacks, setUseStacks] = useState(false);
  const [expandedStack, setExpandedStack] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<'name' | 'kind' | 'date'>('name');

  // Multi-selection & Marquee Drag Box
  const [selectedDesktopIds, setSelectedDesktopIds] = useState<Set<string>>(new Set());
  const [selectionBox, setSelectionBox] = useState<{ startX: number; startY: number; currentX: number; currentY: number } | null>(null);
  const [isSelecting, setIsSelecting] = useState(false);

  // Enterprise Unified Desktop Notification Dispatcher
  const showToast = useCallback((message: string, type: 'error' | 'success' | 'info' = 'info') => {
    if (type === 'error') {
      notifyError(message, 'Desktop', 'Desktop');
    } else if (type === 'success') {
      notifySuccess(message, 'Desktop', 'Desktop');
    } else {
      notifyInfo(message, 'Desktop', 'Desktop');
    }
  }, []);

  // Grid Snapping Mode (Persistent per user preference)
  const [enableGridSnap, setEnableGridSnap] = useState(() => {
    return typeof window !== 'undefined' ? localStorage.getItem('sshdesktop_grid_snap') !== 'false' : true;
  });

  const handleToggleGridSnap = useCallback(() => {
    setEnableGridSnap(prev => {
      const next = !prev;
      try {
        localStorage.setItem('sshdesktop_grid_snap', String(next));
      } catch {}
      return next;
    });
  }, []);

  // Stickies State & Debounce Ref
  const stickySyncTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const [stickyNoteContent, setStickyNoteContent] = useState(() => {
    return localStorage.getItem('sshdesktop_desktop_stickies') || localStorage.getItem('clouddesk_desktop_stickies') || '';
  });
  const [stickyColor, setStickyColor] = useState<'amber' | 'emerald' | 'purple' | 'rose' | 'blue'>('amber');

  // Dragging Desktop Icons
  const [draggingIcon, setDraggingIcon] = useState<{
    id: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    currentX: number;
    currentY: number;
  } | null>(null);

  // Icon Positions on Desktop (persisted locally per-user and in ~/.sshdesktop/icon_positions.json)
  const [iconPositions, setIconPositions] = useState<Record<string, { x: number; y: number }>>(() => {
    try {
      const raw = JSON.parse(
        localStorage.getItem(`sshdesktop_icon_positions_${effectiveLoginUser}`) ||
        localStorage.getItem('sshdesktop_desktop_icon_positions') ||
        localStorage.getItem('clouddesk_desktop_icon_positions') ||
        '{}'
      );
      const { sanitized } = validateIconPositionsPayload(raw);
      return sanitized;
    } catch {
      return {};
    }
  });

  // Remote Desktop Files & Folders strictly inside ~/Desktop
  const [desktopFolderItems, setDesktopFolderItems] = useState<Array<{
    name: string;
    is_dir: boolean;
    size: number;
    path: string;
  }>>([]);

  // Active Wallpaper Image URL (Sanitized against CSS injection and dangerous URI schemes)
  const isCustomWallpaper = wallpaper?.startsWith('data:') || wallpaper?.startsWith('http') || wallpaper?.startsWith('blob:');
  const activeWallpaperItem = WALLPAPERS.find(w => w.id === wallpaper) || WALLPAPERS[0];
  const activeWallpaperUrl = sanitizeWallpaperUrl(isCustomWallpaper ? wallpaper : activeWallpaperItem.url);

  // Load Remote Files strictly from ~/Desktop (Never list home root ~ so dotfiles & cache don't appear!)
  const loadDesktopFolder = useCallback(async () => {
    if (!activeConnectionId || !effectiveUserHome) {
      setDesktopFolderItems([]);
      return;
    }
    try {
      const desktopDir = `${effectiveUserHome}/Desktop`;
      // Ensure Desktop directory exists for this user: /home/<user>/Desktop
      await sftpMkdir(activeConnectionId, desktopDir).catch(() => {});
      let entries = await sftpListDir(activeConnectionId, desktopDir).catch(() => []);

      if (Array.isArray(entries)) {
        // Exclude hidden files / dotfiles (.*) like .cache, .bashrc from Desktop
        const validItems = entries
          .filter((e: any) => e.name && !e.name.startsWith('.'))
          .map((e: any) => ({
            name: e.name,
            is_dir: e.is_dir,
            size: e.size || 0,
            path: e.path || `${desktopDir}/${e.name}`,
          }));
        setDesktopFolderItems(validItems);

        // Remove deleted files from icon positions
        const validIds = new Set(validItems.map(i => `desktop-file-${i.path}`));
        setIconPositions(prev => {
          let changed = false;
          const next = { ...prev };
          for (const k of Object.keys(next)) {
            if (k.startsWith('desktop-file-') && !validIds.has(k)) {
              delete next[k];
              changed = true;
            }
          }
          if (changed) {
            try {
              localStorage.setItem(`sshdesktop_icon_positions_${effectiveLoginUser}`, JSON.stringify(next));
              sftpWriteTextFile(activeConnectionId, `${effectiveUserHome}/.sshdesktop/icon_positions.json`, JSON.stringify(next, null, 2)).catch(() => {});
            } catch {}
            return next;
          }
          return prev;
        });
      }
    } catch {
      setDesktopFolderItems([]);
    }
  }, [activeConnectionId, effectiveUserHome, effectiveLoginUser]);

  const hydratedServerKeyRef = useRef<string | null>(null);
  const lastSyncedSnapshotRef = useRef<string | null>(null);
  const settingsChangeSeqRef = useRef<number>(0);

  const getSyncSettingsSnapshot = (s: any) =>
    JSON.stringify({
      theme: s.theme || 'dark',
      accentColor: s.accentColor || '#89B4FA',
      wallpaper: s.wallpaper || 'sonoma',
      dockPosition: s.dockPosition || 'bottom',
      autoHideDock: Boolean(s.autoHideDock),
      terminalFontSize: Number(s.terminalFontSize) || 14,
      desktopIconSize: s.desktopIconSize || 'medium',
      showHiddenFiles: Boolean(s.showHiddenFiles),
      pollingInterval: Number(s.pollingInterval) || 15,
      autoFullScreen: Boolean(s.autoFullScreen),
      favorites: Array.isArray(s.favorites) ? s.favorites : [],
    });

  // Initialize server directories & auto-restore application settings on login: ~/.sshdesktop, ~/Desktop, ~/Downloads, ~/Documents
  useEffect(() => {
    if (!activeConnectionId) return;
    const serverKey = `${activeConnectionId}:${effectiveUserHome}`;
    setDesktopFolderItems([]);
    let cancelled = false;
    const initServer = async () => {
      try {
        await ensureServerDirectories(activeConnectionId, effectiveUserHome);

        // Auto-restore settings from ~/.sshdesktop/settings.json if present on server for login user
        const shouldAutoRestore = typeof window !== 'undefined' ? localStorage.getItem('sshdesktop_auto_restore_on_login') !== 'false' : true;
        if (shouldAutoRestore) {
          const seqBeforeLoad = settingsChangeSeqRef.current;
          try {
            const res = await loadSettingsFromServer(activeConnectionId, effectiveUserHome);
            if (!cancelled && res.success && res.data) {
              const serverData = res.data;
              if (settingsChangeSeqRef.current === seqBeforeLoad) {
                restoreSettingsToStore(serverData);
                lastSyncedSnapshotRef.current = getSyncSettingsSnapshot(useSettingsStore.getState());
              }
              if (serverData.icon_positions && Object.keys(serverData.icon_positions).length > 0) {
                const { sanitized } = validateIconPositionsPayload(serverData.icon_positions);
                setIconPositions(prev => ({ ...sanitized, ...prev }));
              }
              if (serverData.sticky_notes) {
                setStickyNoteContent(serverData.sticky_notes);
              }
            }
          } catch (settingsErr) {
            console.warn('[Server Settings] Auto-restore notice:', settingsErr);
          }
        }

        // Hydrate icon positions if ~/.sshdesktop/icon_positions.json exists
        try {
          const iconJson = await sftpReadTextFile(activeConnectionId, `${effectiveUserHome}/.sshdesktop/icon_positions.json`).catch(() => '');
          if (iconJson) {
            const parsed = JSON.parse(iconJson);
            const { valid, sanitized } = validateIconPositionsPayload(parsed);
            if (valid) {
              setIconPositions(prev => ({ ...sanitized, ...prev }));
            }
          }
        } catch {}

        // Hydrate stickies from ~/.sshdesktop/stickies.txt
        try {
          const stickiesTxt = await sftpReadTextFile(activeConnectionId, `${effectiveUserHome}/.sshdesktop/stickies.txt`).catch(() => '');
          if (stickiesTxt && stickiesTxt.trim().length > 0) {
            setStickyNoteContent(stickiesTxt);
            localStorage.setItem('sshdesktop_desktop_stickies', stickiesTxt);
          }
        } catch {}

        loadDesktopFolder();
      } catch (err) {
        console.warn('Server initialization notice:', err);
      } finally {
        if (!cancelled) {
          hydratedServerKeyRef.current = serverKey;
        }
      }
    };
    initServer();
    return () => {
      cancelled = true;
    };
  }, [activeConnectionId, effectiveUserHome, loadDesktopFolder]);

  // Persist Start Bar (dockPosition / autoHideDock) and desktop preferences to remote ~/.sshdesktop/settings.json
  // regardless of whether changed from Dock menu, Desktop context menu, or System Settings.
  useEffect(() => {
    settingsChangeSeqRef.current += 1;
    if (!activeConnectionId || !effectiveUserHome) return;

    const serverKey = `${activeConnectionId}:${effectiveUserHome}`;
    if (hydratedServerKeyRef.current !== serverKey) return;

    const snapshot = getSyncSettingsSnapshot(useSettingsStore.getState());
    if (lastSyncedSnapshotRef.current === snapshot) {
      return;
    }

    const shouldAutoSync = typeof window !== 'undefined'
      ? localStorage.getItem('sshdesktop_auto_sync_server') !== 'false'
      : true;
    if (!shouldAutoSync) return;

    const timer = setTimeout(() => {
      const currentState = useSettingsStore.getState();
      lastSyncedSnapshotRef.current = getSyncSettingsSnapshot(currentState);
      saveSettingsToServer(
        activeConnectionId,
        effectiveUserHome,
        currentState,
        { username: effectiveLoginUser }
      ).catch(() => {});
    }, 150);

    return () => clearTimeout(timer);
  }, [
    activeConnectionId,
    effectiveUserHome,
    effectiveLoginUser,
    theme,
    accentColor,
    wallpaper,
    dockPosition,
    autoHideDock,
    terminalFontSize,
    desktopIconSize,
    showHiddenFiles,
    pollingInterval,
    autoFullScreen,
    favorites,
  ]);

  // Listen for external updates to stickies and icon positions from Settings restore
  useEffect(() => {
    const handleStickiesUpdate = (e: any) => {
      if (typeof e.detail === 'string') setStickyNoteContent(e.detail);
    };
    const handleIconsUpdate = (e: any) => {
      if (e.detail && typeof e.detail === 'object') setIconPositions(prev => ({ ...e.detail, ...prev }));
    };
    window.addEventListener('sshdesktop-stickies-updated', handleStickiesUpdate);
    window.addEventListener('sshdesktop-icons-updated', handleIconsUpdate);
    return () => {
      window.removeEventListener('sshdesktop-stickies-updated', handleStickiesUpdate);
      window.removeEventListener('sshdesktop-icons-updated', handleIconsUpdate);
    };
  }, []);

  useEffect(() => {
    loadDesktopFolder();
    const handleFilesChanged = () => {
      loadDesktopFolder();
    };
    window.addEventListener('sshdesktop:files-changed', handleFilesChanged);
    window.addEventListener('clouddesk:files-changed', handleFilesChanged);
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && !document.hidden) {
        loadDesktopFolder();
      }
    }, 30000);
    return () => {
      window.removeEventListener('sshdesktop:files-changed', handleFilesChanged);
      window.removeEventListener('clouddesk:files-changed', handleFilesChanged);
      clearInterval(interval);
    };
  }, [loadDesktopFolder]);

  // Telemetry Polling (CPU, RAM, Disk in GB)
  useEffect(() => {
    if (!activeConnectionId) return;
    let isMounted = true;
    const fetchTelemetry = async () => {
      // Guard: do not poll remote server when window/tab is blurred or hidden
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const stats = await systemGetStats(activeConnectionId).catch(() => null);
        const disks = await systemGetDisks(activeConnectionId).catch(() => null);
        if (!isMounted) return;

        let rootDiskUsed = '—';
        let rootDiskTotal = '—';
        let rootDiskPct = 0;

        if (Array.isArray(disks) && disks.length > 0) {
          const rootDisk = disks.find((d: any) => d.mount_point === '/' || d.mountpoint === '/') || disks[0];
          if (rootDisk) {
            rootDiskPct = typeof rootDisk.percent === 'number' ? rootDisk.percent : parseInt(rootDisk.percent) || 0;
            rootDiskUsed = rootDisk.used || '0 GB';
            rootDiskTotal = rootDisk.total || '0 GB';
          }
        }

        if (stats) {
          const cpuAvg = Array.isArray(stats.cpu_percent) && stats.cpu_percent.length > 0
            ? Math.round(stats.cpu_percent.reduce((a: number, b: number) => a + b, 0) / stats.cpu_percent.length)
            : 0;
          const ramUsedMb = Math.round(stats.ram_used / (1024 * 1024));
          const ramTotalMb = Math.round(stats.ram_total / (1024 * 1024));
          const ramPct = ramTotalMb > 0 ? Math.round((ramUsedMb / ramTotalMb) * 100) : 0;

          updateTelemetry({
            cpu: cpuAvg,
            ramPct,
            ramUsed: `${(ramUsedMb / 1024).toFixed(1)} GB`,
            ramTotal: `${(ramTotalMb / 1024).toFixed(1)} GB`,
            diskPct: rootDiskPct,
            diskUsed: rootDiskUsed,
            diskTotal: rootDiskTotal,
            loadAvg: Array.isArray(stats.load_avg) ? stats.load_avg.map((l: number) => l.toFixed(2)).join(', ') : '0.00',
            uptime: `${Math.floor(stats.uptime_seconds / 86400)}d ${Math.floor((stats.uptime_seconds % 86400) / 3600)}h`,
            kernel: stats.kernel || 'Linux',
          });
        }
      } catch {}
    };

    fetchTelemetry();
    const interval = setInterval(fetchTelemetry, 30000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [activeConnectionId, updateTelemetry]);

  // Update position of icon and persist
  const updateIconPosition = useCallback((id: string, x: number, y: number) => {
    setIconPositions(prev => {
      const cfg = ICON_CONFIGS[desktopIconSize || 'medium'];
      const clamped = clampIconPosition(
        x,
        y,
        typeof window !== 'undefined' ? window.innerWidth : 1920,
        typeof window !== 'undefined' ? window.innerHeight : 1080,
        cfg.w,
        cfg.h
      );
      const next = { ...prev, [id]: clamped };
      try {
        localStorage.setItem(`sshdesktop_icon_positions_${effectiveLoginUser}`, JSON.stringify(next));
        localStorage.setItem('sshdesktop_desktop_icon_positions', JSON.stringify(next));
        if (activeConnectionId) {
          sftpWriteTextFile(activeConnectionId, `${effectiveUserHome}/.sshdesktop/icon_positions.json`, JSON.stringify(next, null, 2)).catch(() => {});
        }
      } catch {}
      return next;
    });
  }, [activeConnectionId, effectiveUserHome, effectiveLoginUser, desktopIconSize]);

  // Keep icon positions clamped inside visible boundaries on window resize / display resolution shifts
  useEffect(() => {
    const handleResize = () => {
      const cfg = ICON_CONFIGS[desktopIconSize || 'medium'];
      setIconPositions(prev => {
        let changed = false;
        const next: Record<string, { x: number; y: number }> = {};
        for (const [id, pos] of Object.entries(prev)) {
          const clamped = clampIconPosition(
            pos.x,
            pos.y,
            window.innerWidth,
            window.innerHeight,
            cfg.w,
            cfg.h
          );
          if (clamped.x !== pos.x || clamped.y !== pos.y) {
            changed = true;
            next[id] = clamped;
          } else {
            next[id] = pos;
          }
        }
        return changed ? next : prev;
      });
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [desktopIconSize]);

  // Freeform pointer drag for desktop icons
  useEffect(() => {
    if (!draggingIcon) return;

    const handleMouseMove = (e: MouseEvent) => {
      const deltaX = e.clientX - draggingIcon.startX;
      const deltaY = e.clientY - draggingIcon.startY;
      const cfg = ICON_CONFIGS[desktopIconSize || 'medium'];
      const clamped = clampIconPosition(
        draggingIcon.origX + deltaX,
        draggingIcon.origY + deltaY,
        window.innerWidth,
        window.innerHeight,
        cfg.w,
        cfg.h
      );
      setDraggingIcon(prev => prev ? { ...prev, currentX: clamped.x, currentY: clamped.y } : null);
    };

    const handleMouseUp = () => {
      if (draggingIcon) {
        let finalX = draggingIcon.currentX;
        let finalY = draggingIcon.currentY;
        const cfg = ICON_CONFIGS[desktopIconSize || 'medium'];

        // Deterministic Grid Snapping
        if (enableGridSnap) {
          const snapped = snapToGrid(finalX, finalY, cfg.colSpacing, cfg.rowSpacing);
          finalX = snapped.x;
          finalY = snapped.y;
        }

        // Resolves any existing collision cleanly without cascading overlaps
        const resolved = resolveIconCollision(
          finalX,
          finalY,
          iconPositions,
          draggingIcon.id,
          window.innerWidth,
          window.innerHeight,
          cfg.colSpacing,
          cfg.rowSpacing,
          24,
          48,
          cfg.w,
          cfg.h
        );

        updateIconPosition(draggingIcon.id, resolved.x, resolved.y);
        setDraggingIcon(null);
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [draggingIcon, desktopIconSize, enableGridSnap, iconPositions, updateIconPosition]);

  // Convert remote desktop files to DesktopItem models
  const allDesktopItems: DesktopItem[] = desktopFolderItems.map(item => {
    const ext = item.name.split('.').pop()?.toLowerCase() || '';
    const isMedia = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'mp4', 'webm', 'ogg', 'mp3', 'wav', 'pdf'].includes(ext);

    return {
      id: `desktop-file-${item.path}`,
      label: item.name,
      icon: item.is_dir ? Folder : FileCode,
      tileBg: item.is_dir ? 'from-amber-400 to-amber-600' : 'from-indigo-500 to-purple-600',
      kind: (item.is_dir ? 'folder' : 'file') as 'folder' | 'file',
      type: item.is_dir ? 'dir' : 'file',
      path: item.path,
      size: item.size,
      action: () => {
        if (item.is_dir) {
          navigateFinder(item.path);
          openApp('files', 'File Manager');
        } else if (isMedia) {
          navigateFinder(`${effectiveUserHome}/Desktop`);
          openApp('files', 'File Manager');
        } else {
          openFileInEditor(item.path);
          openApp('editor', 'Code Editor');
        }
      }
    };
  }).sort((a, b) => {
    if (sortBy === 'name') return a.label.localeCompare(b.label);
    if (sortBy === 'kind') return a.kind.localeCompare(b.kind);
    return 0;
  });

  // Marquee Selection Box
  const handleDesktopMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (
      target.closest('.window-shell') || 
      target.closest('.dock-bar') || 
      target.closest('.taskbar-bar') || 
      target.closest('.desktop-widget') || 
      target.closest('.desktop-icon') ||
      target.closest('.desktop-context-menu') ||
      target.closest('button')
    ) {
      return;
    }
    if (!e.shiftKey && !e.ctrlKey && !e.metaKey) {
      setSelectedDesktopIds(new Set());
    }
    setSelectionBox({
      startX: e.clientX,
      startY: e.clientY,
      currentX: e.clientX,
      currentY: e.clientY,
    });
    setIsSelecting(true);
    setDesktopMenu(null);
    setDesktopItemMenu(null);
  };

  const handleDesktopMouseMove = (e: React.MouseEvent) => {
    if (!isSelecting || !selectionBox) return;
    const curX = e.clientX;
    const curY = e.clientY;
    setSelectionBox(prev => prev ? { ...prev, currentX: curX, currentY: curY } : null);

    const marqueeRect = normalizeMarqueeBox({
      startX: selectionBox.startX,
      startY: selectionBox.startY,
      currentX: curX,
      currentY: curY,
    });

    const cfg = ICON_CONFIGS[desktopIconSize || 'medium'];
    const maxRows = Math.max(2, Math.floor((window.innerHeight - 160) / cfg.rowSpacing));
    const newSelected = new Set(selectedDesktopIds);
    allDesktopItems.forEach((item, idx) => {
      const pos = iconPositions[item.id] || {
        x: 24 + Math.floor(idx / maxRows) * cfg.colSpacing,
        y: 48 + (idx % maxRows) * cfg.rowSpacing,
      };
      if (isItemIntersectingMarquee(pos, cfg.w, cfg.h, marqueeRect)) {
        newSelected.add(item.id);
      }
    });
    setSelectedDesktopIds(newSelected);
  };

  const handleDesktopMouseUp = () => {
    setIsSelecting(false);
    setSelectionBox(null);
  };

  // Open Action Modal (New Folder, New File, Rename)
  const handleOpenActionModal = (type: DesktopActionType, item?: DesktopItem) => {
    setActionModal({
      isOpen: true,
      type,
      initialValue: item ? item.label : type === 'folder' ? 'New Folder' : 'notes.txt',
      item: item || null,
    });
  };

  const handleConfirmActionModal = async (name: string) => {
    if (!activeConnectionId || !actionModal.type) return;
    setIsActionSubmitting(true);
    try {
      if (actionModal.type === 'folder') {
        const desktopPath = `${effectiveUserHome}/Desktop/${name.trim()}`;
        await sftpMkdir(activeConnectionId, desktopPath);
      } else if (actionModal.type === 'file') {
        const desktopPath = `${effectiveUserHome}/Desktop/${name.trim()}`;
        await sftpWriteTextFile(activeConnectionId, desktopPath, '');
        openFileInEditor(desktopPath);
        openApp('editor', 'Code Editor');
      } else if (actionModal.type === 'rename' && actionModal.item?.path) {
        const parentDir = actionModal.item.path.substring(0, actionModal.item.path.lastIndexOf('/'));
        const targetPath = `${parentDir}/${name.trim()}`;
        await sftpRename(activeConnectionId, actionModal.item.path, targetPath);
      }
      await loadDesktopFolder();
      window.dispatchEvent(new CustomEvent('sshdesktop:files-changed'));
      window.dispatchEvent(new CustomEvent('clouddesk:files-changed'));
    } catch (err: any) {
      showToast(`Operation failed: ${err?.message || err}`, 'error');
    } finally {
      setIsActionSubmitting(false);
      setActionModal({ isOpen: false, type: null });
    }
  };

  const sq = (s: string) => `'${String(s || '').replace(/'/g, "'\\''")}'`;

  const handleDuplicateDesktopItem = async (item: DesktopItem) => {
    if (!item.path || !activeConnectionId) return;
    const parentDir = item.path.substring(0, item.path.lastIndexOf('/'));
    const existingNames = desktopFolderItems.map(i => i.name);
    const copyName = getNextAvailableCopyName(item.label, existingNames);
    const copyPath = `${parentDir}/${copyName}`;
    try {
      if (item.kind === 'folder') {
        await sshExec(activeConnectionId, `cp -r -- ${sq(item.path)} ${sq(copyPath)}`);
      } else {
        await sshExec(activeConnectionId, `cp -- ${sq(item.path)} ${sq(copyPath)}`);
      }
      await loadDesktopFolder();
      window.dispatchEvent(new CustomEvent('sshdesktop:files-changed'));
      window.dispatchEvent(new CustomEvent('clouddesk:files-changed'));
      showToast(`Duplicated "${item.label}" as "${copyName}"`, 'success');
    } catch (err: any) {
      showToast(`Could not duplicate: ${err?.message || err}`, 'error');
    }
  };

  const handleCompressDesktopItem = async (item: DesktopItem, format: 'tar.gz' | 'zip' = 'zip') => {
    if (!item.path || !activeConnectionId) return;
    const parentDir = item.path.substring(0, item.path.lastIndexOf('/'));
    const archiveName = format === 'zip' ? `${item.label}.zip` : `${item.label}.tar.gz`;
    try {
      const cmd = format === 'zip'
        ? `cd -- ${sq(parentDir)} && zip -r -- ${sq(archiveName)} ${sq(item.label)}`
        : `cd -- ${sq(parentDir)} && tar -czvf ${sq(archiveName)} -- ${sq(item.label)}`;
      await sshExec(activeConnectionId, cmd);
      await loadDesktopFolder();
      window.dispatchEvent(new CustomEvent('sshdesktop:files-changed'));
      window.dispatchEvent(new CustomEvent('clouddesk:files-changed'));
      showToast(`Compressed archive created: ${archiveName}`, 'success');
    } catch (err: any) {
      showToast(`Could not compress: ${err?.message || err}`, 'error');
    }
  };

  const handleExtractDesktopItem = async (item: DesktopItem) => {
    if (!item.path || !activeConnectionId) return;
    const parentDir = item.path.substring(0, item.path.lastIndexOf('/'));
    try {
      const lower = item.label.toLowerCase();
      let cmd = '';
      if (lower.endsWith('.zip')) {
        cmd = `cd -- ${sq(parentDir)} && unzip -o -- ${sq(item.label)}`;
      } else {
        cmd = `cd -- ${sq(parentDir)} && tar -xzvf ${sq(item.label)}`;
      }
      await sshExec(activeConnectionId, cmd);
      await loadDesktopFolder();
      window.dispatchEvent(new CustomEvent('sshdesktop:files-changed'));
      window.dispatchEvent(new CustomEvent('clouddesk:files-changed'));
      showToast(`Extracted archive: ${item.label}`, 'success');
    } catch (err: any) {
      showToast(`Could not extract archive: ${err?.message || err}`, 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!itemToDelete || !activeConnectionId) return;
    setIsDeleting(true);
    try {
      if (itemToDelete.path) {
        if (itemToDelete.kind === 'folder') {
          await sshExec(activeConnectionId, `rm -rf -- ${sq(itemToDelete.path)}`);
        } else {
          await sftpDelete(activeConnectionId, itemToDelete.path);
        }
        setIconPositions(prev => {
          const next = { ...prev };
          delete next[itemToDelete.id];
          try {
            localStorage.setItem(`sshdesktop_icon_positions_${effectiveLoginUser}`, JSON.stringify(next));
            localStorage.setItem('sshdesktop_desktop_icon_positions', JSON.stringify(next));
            if (activeConnectionId) {
              sftpWriteTextFile(activeConnectionId, `${effectiveUserHome}/.sshdesktop/icon_positions.json`, JSON.stringify(next, null, 2)).catch(() => {});
            }
          } catch {}
          return next;
        });
        await loadDesktopFolder();
        window.dispatchEvent(new CustomEvent('sshdesktop:files-changed'));
        window.dispatchEvent(new CustomEvent('clouddesk:files-changed'));
        showToast(`Deleted "${itemToDelete.label}" permanently`, 'info');
      }
    } catch (err: any) {
      showToast(`Could not delete item: ${err?.message || err}`, 'error');
    } finally {
      setIsDeleting(false);
      setItemToDelete(null);
    }
  };

  // Unified Paste (from clipboard to Desktop or specific folder)
  const handlePasteItems = async (targetFolder?: string) => {
    if (!activeConnectionId || !clipboard || clipboard.items.length === 0) return;
    const dest = targetFolder || `${effectiveUserHome}/Desktop`;
    const isDesktop = !targetFolder || targetFolder === `${effectiveUserHome}/Desktop`;
    const currentNames = isDesktop ? desktopFolderItems.map(i => i.name) : [];
    try {
      // Ensure destination directory exists on the remote host before copying/moving
      await sshExec(activeConnectionId, `mkdir -p -- ${sq(dest)}`);

      for (const item of clipboard.items) {
        let targetName = item.name;
        if (!clipboard.isCut && (currentNames.includes(targetName) || item.path.startsWith(dest))) {
          targetName = getNextAvailableCopyName(targetName, currentNames);
          currentNames.push(targetName);
        }
        const destPath = `${dest}/${targetName}`;
        const cmd = clipboard.isCut
          ? `mv -- ${sq(item.path)} ${sq(destPath)}`
          : `cp -r -- ${sq(item.path)} ${sq(destPath)}`;

        let res = await sshExec(activeConnectionId, cmd);
        if (res.exit_code !== 0) {
          // Fallback to sudo if normal user copy fails due to permissions
          const sudoCmd = `sudo ${cmd} && sudo chown -R ${sq(effectiveLoginUser)} ${sq(destPath)}`;
          res = await sshExec(activeConnectionId, sudoCmd);
          if (res.exit_code !== 0) {
            throw new Error(res.stderr || `Failed to paste ${item.name} to ${dest}`);
          }
        }
      }
      if (clipboard.isCut) {
        clearClipboard();
      }
      await loadDesktopFolder();
      window.dispatchEvent(new CustomEvent('sshdesktop:files-changed'));
      window.dispatchEvent(new CustomEvent('clouddesk:files-changed'));
      showToast(`Pasted ${clipboard.items.length} item(s)`, 'success');
    } catch (err: any) {
      showToast(`Paste failed: ${err?.message || err}`, 'error');
    }
  };

  // Arrange / Align icons to clean grid
  const handleCleanUpDesktop = () => {
    const cfg = ICON_CONFIGS[desktopIconSize || 'medium'];
    const arranged = autoArrangeIcons(
      allDesktopItems,
      typeof window !== 'undefined' ? window.innerWidth : 1920,
      typeof window !== 'undefined' ? window.innerHeight : 1080,
      cfg.colSpacing,
      cfg.rowSpacing,
      24,
      48,
      sortBy === 'date' ? 'none' : sortBy
    );
    setIconPositions(arranged);
    try {
      localStorage.setItem(`sshdesktop_icon_positions_${effectiveLoginUser}`, JSON.stringify(arranged));
      localStorage.setItem('sshdesktop_desktop_icon_positions', JSON.stringify(arranged));
      if (activeConnectionId) {
        sftpWriteTextFile(activeConnectionId, `${effectiveUserHome}/.sshdesktop/icon_positions.json`, JSON.stringify(arranged, null, 2)).catch(() => {});
      }
      showToast('Desktop icons cleaned up on grid', 'success');
    } catch {}
  };

  // Auto Arrange by specific criteria
  const handleAutoArrange = (mode: 'name' | 'kind') => {
    const cfg = ICON_CONFIGS[desktopIconSize || 'medium'];
    const arranged = autoArrangeIcons(
      allDesktopItems,
      typeof window !== 'undefined' ? window.innerWidth : 1920,
      typeof window !== 'undefined' ? window.innerHeight : 1080,
      cfg.colSpacing,
      cfg.rowSpacing,
      24,
      48,
      mode
    );
    setIconPositions(arranged);
    try {
      localStorage.setItem(`sshdesktop_icon_positions_${effectiveLoginUser}`, JSON.stringify(arranged));
      localStorage.setItem('sshdesktop_desktop_icon_positions', JSON.stringify(arranged));
      if (activeConnectionId) {
        sftpWriteTextFile(activeConnectionId, `${effectiveUserHome}/.sshdesktop/icon_positions.json`, JSON.stringify(arranged, null, 2)).catch(() => {});
      }
      showToast(`Icons arranged by ${mode}`, 'success');
    } catch {}
  };

  // Keyboard Shortcuts (Ctrl+F3, F3, Ctrl+Tab, Alt+Tab, Win+L, F2, Delete, Cmd+C, Cmd+V, etc.)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const targetEl = e.target as HTMLElement | null;
      const isEditableTarget = Boolean(
        !targetEl ||
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(targetEl.tagName) ||
        targetEl.isContentEditable ||
        targetEl.closest('.monaco-editor, .xterm, .code-editor')
      );
      const isInsideWindowOrModal = Boolean(
        targetEl?.closest('[data-window="true"], [data-window-id], [role="dialog"], .portal-context-menu, .spotlight-search')
      );
      const activeWinFocused = windows.some(
        w => !w.minimized && w.focused && (!w.serverId || w.serverId === activeConnectionId)
      );
      const isDesktopSurfaceFocused = !isEditableTarget && !isInsideWindowOrModal && (
        !activeWinFocused || Boolean(targetEl?.closest('.desktop-icon'))
      );

      // 1. Mission Control / Exposé (Ctrl+F3 / F3)
      if (
        e.key === 'F3' ||
        e.code === 'F3' ||
        (e.ctrlKey && (e.key === 'F3' || e.code === 'F3'))
      ) {
        e.preventDefault();
        setShowMissionControl(prev => !prev);
        return;
      }

      // 2. Lock Screen (Win+L / Ctrl+Alt+L / ⌃⌘Q)
      if (
        (e.ctrlKey && e.metaKey && e.key.toLowerCase() === 'q') ||
        (e.ctrlKey && e.altKey && e.key.toLowerCase() === 'l') ||
        (e.metaKey && e.key.toLowerCase() === 'l')
      ) {
        e.preventDefault();
        setIsLocked(true);
        return;
      }

      // 3. App Switcher HUD (Alt+Tab / Win+Tab; allow Ctrl+Tab inside Code Editor / Terminal / Browser)
      if (
        (!isInsideWindowOrModal && !isEditableTarget && e.ctrlKey && (e.code === 'Tab' || e.key === 'Tab')) ||
        (e.altKey && (e.code === 'Tab' || e.key === 'Tab')) ||
        (e.metaKey && (e.code === 'Tab' || e.key === 'Tab'))
      ) {
        e.preventDefault();
        const curWindows = windows.filter(w => !w.serverId || w.serverId === activeConnectionId);
        if (curWindows.length > 0) {
          setShowAppSwitcher(true);
          if (e.shiftKey) {
            setAppSwitcherIndex(prev => (prev - 1 + curWindows.length) % curWindows.length);
          } else {
            setAppSwitcherIndex(prev => (prev + 1) % curWindows.length);
          }
        }
        return;
      }

      // Never intercept desktop-icon shortcuts when user is interacting inside a window, modal, menu, or editor
      if (!isDesktopSurfaceFocused) {
        return;
      }

      // 4. Delete Selected Desktop Items
      if (e.key === 'Delete' || (e.metaKey && e.key === 'Backspace')) {
        if (selectedDesktopIds.size === 1) {
          const selId = Array.from(selectedDesktopIds)[0];
          const target = allDesktopItems.find(i => i.id === selId);
          if (target) {
            e.preventDefault();
            setItemToDelete(target);
          }
        }
        return;
      }

      // 5. Paste on Desktop (⌘V / Ctrl+V)
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'v') {
        handlePasteItems();
        return;
      }

      // 6. Select All Desktop Icons (⌘A / Ctrl+A)
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setSelectedDesktopIds(new Set(allDesktopItems.map(i => i.id)));
        return;
      }

      // 7. Escape: Clear Selection & Menus
      if (e.key === 'Escape') {
        setSelectedDesktopIds(new Set());
        setDesktopMenu(null);
        setDesktopItemMenu(null);
        return;
      }

      // 8. Enter: Open Selected Desktop Item
      if (e.key === 'Enter') {
        if (selectedDesktopIds.size === 1) {
          const selId = Array.from(selectedDesktopIds)[0];
          const target = allDesktopItems.find(i => i.id === selId);
          if (target) {
            e.preventDefault();
            setSelectedDesktopIds(new Set());
            target.action();
            return;
          }
        }
      }

      // 9. F2: Rename Selected Desktop Item
      if (e.key === 'F2') {
        if (selectedDesktopIds.size === 1) {
          const selId = Array.from(selectedDesktopIds)[0];
          const target = allDesktopItems.find(i => i.id === selId);
          if (target) {
            e.preventDefault();
            handleOpenActionModal('rename', target);
            return;
          }
        }
      }

      // 10. Arrow Keys: Navigate Desktop Grid Icons
      if (['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        if (allDesktopItems.length > 0) {
          e.preventDefault();
          const cfg = ICON_CONFIGS[desktopIconSize || 'medium'];
          const maxRows = Math.max(2, Math.floor((window.innerHeight - 160) / cfg.rowSpacing));
          const curSelected = Array.from(selectedDesktopIds)[0];
          const curIdx = curSelected ? allDesktopItems.findIndex(i => i.id === curSelected) : -1;

          let nextIdx = 0;
          if (curIdx === -1) {
            nextIdx = 0;
          } else if (e.key === 'ArrowDown') {
            nextIdx = Math.min(allDesktopItems.length - 1, curIdx + 1);
          } else if (e.key === 'ArrowUp') {
            nextIdx = Math.max(0, curIdx - 1);
          } else if (e.key === 'ArrowRight') {
            nextIdx = Math.min(allDesktopItems.length - 1, curIdx + maxRows);
          } else if (e.key === 'ArrowLeft') {
            nextIdx = Math.max(0, curIdx - maxRows);
          }

          const nextItem = allDesktopItems[nextIdx];
          if (nextItem) {
            setSelectedDesktopIds(new Set([nextItem.id]));
          }
          return;
        }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') {
        if (showAppSwitcher) {
          setShowAppSwitcher(false);
          const curWindows = windows.filter(w => !w.serverId || w.serverId === activeConnectionId);
          if (curWindows.length > 0) {
            const chosen = curWindows[appSwitcherIndex % curWindows.length];
            if (chosen) {
              restoreWindow(chosen.id);
              bringToFront(chosen.id);
              focusWindow(chosen.id);
            }
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('keyup', handleKeyUp, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('keyup', handleKeyUp, true);
    };
  }, [windows, activeConnectionId, showAppSwitcher, appSwitcherIndex, selectedDesktopIds, allDesktopItems]);

  return (
    <div 
      className="relative w-screen h-screen overflow-hidden select-none"
      onContextMenu={(e) => {
        const target = e.target as HTMLElement;
        if (
          target.closest('.window-shell') || 
          target.closest('.dock-bar') || 
          target.closest('.taskbar-bar') || 
          target.closest('.desktop-icon') || 
          target.closest('.desktop-widget')
        ) {
          e.preventDefault();
          return;
        }
        e.preventDefault();
        setDesktopItemMenu(null);
        setDesktopMenu({ x: e.clientX, y: e.clientY });
      }}
      onMouseDown={handleDesktopMouseDown}
      onMouseMove={handleDesktopMouseMove}
      onMouseUp={handleDesktopMouseUp}
    >
      {/* 4K Wallpaper Layer */}
      <div 
        className="absolute inset-0 bg-cover bg-center transition-all duration-700 ease-out"
        style={{ backgroundImage: `url(${activeWallpaperUrl})` }}
      />
      <div className={`absolute inset-0 pointer-events-none transition-colors duration-500 ${
        theme === 'light' ? 'bg-white/10 backdrop-brightness-105' : 'bg-black/20'
      }`} />

      {/* Marquee Drag-Selection Rectangle */}
      {isSelecting && selectionBox && (
        <div 
          className="fixed pointer-events-none z-[4] bg-blue-500/20 border border-blue-400 rounded-sm"
          style={{
            left: `${Math.min(selectionBox.startX, selectionBox.currentX)}px`,
            top: `${Math.min(selectionBox.startY, selectionBox.currentY)}px`,
            width: `${Math.abs(selectionBox.currentX - selectionBox.startX)}px`,
            height: `${Math.abs(selectionBox.currentY - selectionBox.startY)}px`,
          }}
        />
      )}

      {/* Top macOS Taskbar */}
      <Taskbar 
        onOpenWallpapers={() => setShowWallpaperModal(true)}
        onLockScreen={() => setIsLocked(true)}
        onToggleLauncher={() => setShowAppLauncher(!showAppLauncher)}
      />

      {/* Sonoma Desktop Widgets (Clock, Performance Monitor with human GB, Stickies) */}
      <DesktopWidgets
        showWidgetsTray={showWidgetsTray}
        onCloseWidgetsTray={() => setShowWidgetsTray(false)}
        showStickiesWidget={showStickiesWidget}
        setShowStickiesWidget={setShowStickiesWidget}
        stickyNoteContent={stickyNoteContent}
        onUpdateStickyNote={(content) => {
          setStickyNoteContent(content);
          try {
            localStorage.setItem('sshdesktop_desktop_stickies', content);
          } catch {}
          if (activeConnectionId) {
            if (stickySyncTimeoutRef.current) {
              clearTimeout(stickySyncTimeoutRef.current);
            }
            stickySyncTimeoutRef.current = setTimeout(() => {
              sftpWriteTextFile(activeConnectionId, `${effectiveUserHome}/.sshdesktop/stickies.txt`, content).catch(() => {});
            }, 1200);
          }
        }}
        stickyColor={stickyColor}
        setStickyColor={setStickyColor}
      />

      {/* Desktop Icons Grid & Drag Layer */}
      <DesktopIconGrid
        items={allDesktopItems}
        iconPositions={iconPositions}
        onStartDragIcon={(id, e) => {
          const cfg = ICON_CONFIGS[desktopIconSize || 'medium'];
          const maxRows = Math.max(2, Math.floor((window.innerHeight - 160) / cfg.rowSpacing));
          const idx = allDesktopItems.findIndex(i => i.id === id);
          const currentPos = iconPositions[id] || {
            x: 24 + Math.floor(idx / maxRows) * cfg.colSpacing,
            y: 48 + (idx % maxRows) * cfg.rowSpacing,
          };
          setDraggingIcon({
            id,
            startX: e.clientX,
            startY: e.clientY,
            origX: currentPos.x,
            origY: currentPos.y,
            currentX: currentPos.x,
            currentY: currentPos.y,
          });
        }}
        draggingIconId={draggingIcon?.id || null}
        draggingCurrentPos={draggingIcon ? { x: draggingIcon.currentX, y: draggingIcon.currentY } : null}
        selectedIds={selectedDesktopIds}
        onSelectIcon={(id, e) => {
          if (e.shiftKey || e.ctrlKey || e.metaKey) {
            setSelectedDesktopIds(prev => {
              const next = new Set(prev);
              if (next.has(id)) next.delete(id);
              else next.add(id);
              return next;
            });
          } else {
            setSelectedDesktopIds(new Set([id]));
          }
        }}
        onOpenItemMenu={(e, item) => {
          setDesktopMenu(null);
          setSelectedDesktopIds(new Set([item.id]));
          setDesktopItemMenu({ x: e.clientX, y: e.clientY, item });
        }}
        useStacks={useStacks}
        expandedStack={expandedStack}
        onToggleStack={(st) => setExpandedStack(prev => prev === st ? null : st)}
      />

      {/* Window Manager (Active Applications) */}
      <WindowManager />

      {/* macOS Bottom Dock / Start Bar */}
      <Dock 
        onToggleLauncher={() => setShowAppLauncher(!showAppLauncher)} 
      />

      {/* Right-Click Context Menu (Desktop & File/Folder Items) */}
      <DesktopContextMenu
        desktopMenu={desktopMenu}
        desktopItemMenu={desktopItemMenu}
        onClose={() => { setDesktopMenu(null); setDesktopItemMenu(null); }}
        onCreateFolder={() => handleOpenActionModal('folder')}
        onCreateFile={() => handleOpenActionModal('file')}
        onPaste={handlePasteItems}
        onRenameItem={(item) => handleOpenActionModal('rename', item)}
        onDuplicateItem={handleDuplicateDesktopItem}
        onCompressItem={handleCompressDesktopItem}
        onExtractItem={handleExtractDesktopItem}
        onDeleteItem={(item) => setItemToDelete(item)}
        onCleanUpDesktop={handleCleanUpDesktop}
        onResetGrid={() => {
          setIconPositions({});
          localStorage.removeItem('sshdesktop_desktop_icon_positions');
          localStorage.removeItem('clouddesk_desktop_icon_positions');
          if (activeConnectionId) {
            sftpWriteTextFile(activeConnectionId, `${effectiveUserHome}/.sshdesktop/icon_positions.json`, '{}').catch(() => {});
          }
        }}
        useStacks={useStacks}
        onToggleStacks={() => setUseStacks(!useStacks)}
        sortBy={sortBy}
        onSetSortBy={(s) => setSortBy(s)}
        onOpenMissionControl={() => setShowMissionControl(true)}
        onOpenWidgetsTray={() => setShowWidgetsTray(true)}
        onOpenWallpaperModal={() => setShowWallpaperModal(true)}
        onMinimizeAllWindows={() => minimizeAllWindows()}
        onLockScreen={() => setIsLocked(true)}
        onOpenTerminalHere={() => {
          openTerminalInDir(`${effectiveUserHome}/Desktop`);
          openApp('terminal', 'Terminal');
        }}
        onResetItemPosition={(item) => updateIconPosition(item.id, 24, 48)}
        enableGridSnap={enableGridSnap}
        onToggleGridSnap={handleToggleGridSnap}
        onAutoArrange={handleAutoArrange}
      />

      {/* Desktop Action Modal (New Folder, New File, Rename) */}
      <DesktopActionModal
        isOpen={actionModal.isOpen}
        type={actionModal.type}
        initialValue={actionModal.initialValue}
        item={actionModal.item}
        onClose={() => setActionModal({ isOpen: false, type: null })}
        onConfirm={handleConfirmActionModal}
        isSubmitting={isActionSubmitting}
      />

      {/* Delete Confirmation Modal */}
      <DesktopDeleteModal
        item={itemToDelete}
        isOpen={!!itemToDelete}
        onClose={() => setItemToDelete(null)}
        onConfirm={handleConfirmDelete}
        isDeleting={isDeleting}
      />

      {/* 4K Wallpaper Modal */}
      <WallpaperModal
        isOpen={showWallpaperModal}
        onClose={() => setShowWallpaperModal(false)}
      />

      {/* macOS Lock Screen */}
      <DesktopLockScreen
        isLocked={isLocked}
        onUnlock={() => setIsLocked(false)}
        wallpaperUrl={activeWallpaperUrl}
      />

      {/* App Launcher / Launchpad */}
      {showAppLauncher && <AppLauncher onClose={() => setShowAppLauncher(false)} />}

      {/* App Switcher HUD (Ctrl+Tab / Alt+Tab) */}
      <AppSwitcher
        isOpen={showAppSwitcher}
        windows={windows.filter(w => !w.serverId || w.serverId === activeConnectionId)}
        selectedIndex={appSwitcherIndex}
      />

      {/* Mission Control / Exposé (Ctrl+F3 / F3) */}
      <MissionControl
        isOpen={showMissionControl}
        onClose={() => setShowMissionControl(false)}
        windows={windows.filter(w => !w.serverId || w.serverId === activeConnectionId)}
        onSelectWindow={(winId) => {
          restoreWindow(winId);
          bringToFront(winId);
          focusWindow(winId);
          setShowMissionControl(false);
        }}
        onCloseWindow={(winId) => {
          closeWindow(winId);
        }}
      />

      {/* Global Sudo Administrator Authorization Dialog */}
      <SudoAuthModal />
    </div>
  );
}
