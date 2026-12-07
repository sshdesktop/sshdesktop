/**
 * Enterprise Application Window Layout & Geometry Utility Suite
 * 
 * Provides mathematical layout algorithms, window tiling, cascading,
 * Aero Snap assist calculations, multi-monitor bounds clamping, z-index compaction,
 * responsive viewport rebalancing, and role-based workspace presets.
 */

import { WindowState } from '../lib/types';

export interface UsableDesktopArea {
  top: number;
  left: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}

export type DockPosition = 'bottom' | 'left' | 'right' | 'top';

export interface DesktopGeometryConfig {
  topBarHeight?: number;
  dockPosition?: DockPosition;
  dockHeight?: number;
  dockWidth?: number;
  autoHideDock?: boolean;
}

export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WindowLayoutItem {
  id: string;
  appId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  snapState?: WindowState['snapState'];
  maximized?: boolean;
}

export interface WorkspacePreset {
  id: 'devops' | 'sre' | 'data_api' | 'secops';
  label: string;
  description: string;
  apps: Array<{
    appId: string;
    title: string;
    relativeBounds: {
      xPercent: number;
      yPercent: number;
      widthPercent: number;
      heightPercent: number;
    };
  }>;
}

export const MIN_WINDOW_WIDTH = 420;
export const MIN_WINDOW_HEIGHT = 280;
export const DEFAULT_TOPBAR_HEIGHT = 32;
export const DEFAULT_DOCK_HEIGHT = 76;
export const DEFAULT_DOCK_WIDTH = 68;

/**
 * Computes exact usable desktop canvas area taking taskbar and dock into account.
 */
export function calculateUsableDesktopArea(
  viewport: { w: number; h: number },
  config: DesktopGeometryConfig = {}
): UsableDesktopArea {
  const topBarH = config.topBarHeight ?? DEFAULT_TOPBAR_HEIGHT;
  const isAutoHide = Boolean(config.autoHideDock);
  const dockPos: DockPosition = config.dockPosition || 'bottom';

  let left = 0;
  let top = topBarH;
  let bottomDockReservation = 0;
  let topDockReservation = 0;
  let leftDockReservation = 0;
  let rightDockReservation = 0;

  if (!isAutoHide) {
    if (dockPos === 'bottom') {
      bottomDockReservation = config.dockHeight ?? DEFAULT_DOCK_HEIGHT;
    } else if (dockPos === 'top') {
      topDockReservation = config.dockHeight ?? DEFAULT_DOCK_HEIGHT;
      top = topBarH + topDockReservation;
    } else if (dockPos === 'left') {
      leftDockReservation = config.dockWidth ?? DEFAULT_DOCK_WIDTH;
      left = leftDockReservation;
    } else if (dockPos === 'right') {
      rightDockReservation = config.dockWidth ?? DEFAULT_DOCK_WIDTH;
    }
  }

  const width = Math.max(300, viewport.w - leftDockReservation - rightDockReservation);
  const height = Math.max(200, viewport.h - topBarH - topDockReservation - bottomDockReservation);

  return {
    top,
    left,
    width,
    height,
    right: left + width,
    bottom: top + height,
  };
}

/**
 * Clamps window width and height to guarantee it fits inside the visible workspace.
 */
export function clampWindowDimensions(
  width: number,
  height: number,
  usableArea: UsableDesktopArea,
  minWidth = MIN_WINDOW_WIDTH,
  minHeight = MIN_WINDOW_HEIGHT
): { width: number; height: number } {
  const safeMinWidth = Math.min(minWidth, usableArea.width);
  const safeMinHeight = Math.min(minHeight, usableArea.height);

  const clampedW = Math.max(safeMinWidth, Math.min(usableArea.width, Math.round(width)));
  const clampedH = Math.max(safeMinHeight, Math.min(usableArea.height, Math.round(height)));

  return { width: clampedW, height: clampedH };
}

/**
 * Clamps window position coordinates so that the titlebar and window controls
 * are always visible and interactive on screen.
 */
export function clampWindowCoordinates(
  x: number,
  y: number,
  width: number,
  height: number,
  usableArea: UsableDesktopArea
): { x: number; y: number } {
  // Titlebar must stay below topBar
  const minY = usableArea.top;
  // At least 40px of titlebar must remain visible from bottom edge
  const maxY = Math.max(minY, usableArea.bottom - 40);

  // At least 80px of window must remain visible from left and right edges
  const minX = usableArea.left - (width - 80);
  const maxX = usableArea.right - 80;

  const clampedX = Math.round(Math.max(minX, Math.min(maxX, x)));
  const clampedY = Math.round(Math.max(minY, Math.min(maxY, y)));

  return { x: clampedX, y: clampedY };
}

/**
 * Calculates a diagonal cascade layout for all non-minimized windows.
 * Intelligently wraps around if the cascade approaches the bottom or right edges.
 */
export function calculateCascadeLayout(
  windows: WindowState[],
  usableArea: UsableDesktopArea,
  stepOffset = 34
): WindowLayoutItem[] {
  const activeWindows = windows.filter(w => !w.minimized);
  if (activeWindows.length === 0) return [];

  const targetWidth = Math.min(920, Math.max(MIN_WINDOW_WIDTH, Math.round(usableArea.width * 0.72)));
  const targetHeight = Math.min(650, Math.max(MIN_WINDOW_HEIGHT, Math.round(usableArea.height * 0.75)));

  const maxCascadesX = Math.max(1, Math.floor((usableArea.width - targetWidth) / stepOffset));
  const maxCascadesY = Math.max(1, Math.floor((usableArea.height - targetHeight) / stepOffset));
  const maxCascades = Math.min(maxCascadesX, maxCascadesY) || 5;

  return activeWindows.map((win, index) => {
    const cycle = index % maxCascades;
    const cascadeGeneration = Math.floor(index / maxCascades);
    const generationOffset = (cascadeGeneration * 20) % 60;

    const x = usableArea.left + 30 + (cycle * stepOffset) + generationOffset;
    const y = usableArea.top + 20 + (cycle * stepOffset) + generationOffset;

    const { x: clampedX, y: clampedY } = clampWindowCoordinates(x, y, targetWidth, targetHeight, usableArea);

    return {
      id: win.id,
      appId: win.appId,
      x: clampedX,
      y: clampedY,
      width: targetWidth,
      height: targetHeight,
      snapState: 'none',
      maximized: false,
    };
  });
}

/**
 * Tiles windows horizontally into equal stacked rows.
 */
export function calculateTileHorizontalLayout(
  windows: WindowState[],
  usableArea: UsableDesktopArea
): WindowLayoutItem[] {
  const activeWindows = windows.filter(w => !w.minimized);
  const count = activeWindows.length;
  if (count === 0) return [];

  const rowHeight = Math.max(MIN_WINDOW_HEIGHT, Math.floor(usableArea.height / count));
  const width = usableArea.width;

  return activeWindows.map((win, i) => {
    const y = usableArea.top + (i * rowHeight);
    const height = (i === count - 1) ? (usableArea.bottom - y) : rowHeight;

    return {
      id: win.id,
      appId: win.appId,
      x: usableArea.left,
      y,
      width,
      height: Math.max(MIN_WINDOW_HEIGHT, height),
      snapState: 'none',
      maximized: false,
    };
  });
}

/**
 * Tiles windows vertically into equal side-by-side columns.
 */
export function calculateTileVerticalLayout(
  windows: WindowState[],
  usableArea: UsableDesktopArea
): WindowLayoutItem[] {
  const activeWindows = windows.filter(w => !w.minimized);
  const count = activeWindows.length;
  if (count === 0) return [];

  const colWidth = Math.max(MIN_WINDOW_WIDTH, Math.floor(usableArea.width / count));
  const height = usableArea.height;

  return activeWindows.map((win, i) => {
    const x = usableArea.left + (i * colWidth);
    const width = (i === count - 1) ? (usableArea.right - x) : colWidth;

    return {
      id: win.id,
      appId: win.appId,
      x,
      y: usableArea.top,
      width: Math.max(MIN_WINDOW_WIDTH, width),
      height,
      snapState: 'none',
      maximized: false,
    };
  });
}

/**
 * Tiles windows into an optimal 2D grid matrix (e.g. 2x2, 2x3, 3x3).
 */
export function calculateTileGridLayout(
  windows: WindowState[],
  usableArea: UsableDesktopArea
): WindowLayoutItem[] {
  const activeWindows = windows.filter(w => !w.minimized);
  const count = activeWindows.length;
  if (count === 0) return [];

  if (count === 1) {
    const targetW = Math.min(1080, Math.round(usableArea.width * 0.85));
    const targetH = Math.min(720, Math.round(usableArea.height * 0.85));
    const x = usableArea.left + Math.floor((usableArea.width - targetW) / 2);
    const y = usableArea.top + Math.floor((usableArea.height - targetH) / 2);
    return [{
      id: activeWindows[0].id,
      appId: activeWindows[0].appId,
      x,
      y,
      width: targetW,
      height: targetH,
      snapState: 'none',
      maximized: false,
    }];
  }

  if (count === 2) {
    return calculateTileVerticalLayout(activeWindows, usableArea);
  }

  // Determine grid dimensions
  let cols = 2;
  let rows = Math.ceil(count / cols);

  if (count >= 5 && count <= 6) {
    cols = 3;
    rows = 2;
  } else if (count >= 7) {
    cols = 3;
    rows = Math.ceil(count / 3);
  }

  const baseColWidth = Math.floor(usableArea.width / cols);
  const baseRowHeight = Math.floor(usableArea.height / rows);

  return activeWindows.map((win, index) => {
    const r = Math.floor(index / cols);
    const c = index % cols;

    // Last row might have fewer items; expand remaining items across available width
    const itemsInThisRow = (r === rows - 1) ? (count - (r * cols)) : cols;
    const colWidth = (itemsInThisRow < cols && itemsInThisRow > 0)
      ? Math.floor(usableArea.width / itemsInThisRow)
      : baseColWidth;

    const x = usableArea.left + (c * colWidth);
    const y = usableArea.top + (r * baseRowHeight);

    const isLastCol = (c === itemsInThisRow - 1);
    const isLastRow = (r === rows - 1);

    const width = isLastCol ? (usableArea.right - x) : colWidth;
    const height = isLastRow ? (usableArea.bottom - y) : baseRowHeight;

    return {
      id: win.id,
      appId: win.appId,
      x,
      y,
      width: Math.max(MIN_WINDOW_WIDTH, width),
      height: Math.max(MIN_WINDOW_HEIGHT, height),
      snapState: 'none',
      maximized: false,
    };
  });
}

/**
 * Computes exact coordinate geometry for Aero Snap states.
 */
export function calculateAeroSnapLayout(
  snapState: WindowState['snapState'],
  usableArea: UsableDesktopArea
): WindowBounds {
  const halfW = Math.floor(usableArea.width / 2);
  const halfH = Math.floor(usableArea.height / 2);

  switch (snapState) {
    case 'maximize':
      return {
        x: usableArea.left,
        y: usableArea.top,
        width: usableArea.width,
        height: usableArea.height,
      };
    case 'left':
      return {
        x: usableArea.left,
        y: usableArea.top,
        width: halfW,
        height: usableArea.height,
      };
    case 'right':
      return {
        x: usableArea.left + halfW,
        y: usableArea.top,
        width: usableArea.width - halfW,
        height: usableArea.height,
      };
    case 'top-left':
      return {
        x: usableArea.left,
        y: usableArea.top,
        width: halfW,
        height: halfH,
      };
    case 'top-right':
      return {
        x: usableArea.left + halfW,
        y: usableArea.top,
        width: usableArea.width - halfW,
        height: halfH,
      };
    case 'bottom-left':
      return {
        x: usableArea.left,
        y: usableArea.top + halfH,
        width: halfW,
        height: usableArea.height - halfH,
      };
    case 'bottom-right':
      return {
        x: usableArea.left + halfW,
        y: usableArea.top + halfH,
        width: usableArea.width - halfW,
        height: usableArea.height - halfH,
      };
    default:
      return {
        x: usableArea.left + 80,
        y: usableArea.top + 40,
        width: 850,
        height: 600,
      };
  }
}

/**
 * Normalizes and compacts zIndices across open windows to prevent integer leaks.
 * Keeps existing layering order intact with the focused window strictly on top.
 */
export function normalizeZIndices(windows: WindowState[]): WindowState[] {
  if (windows.length === 0) return [];

  // Sort windows by current zIndex ascending
  const sorted = [...windows].sort((a, b) => (a.zIndex || 100) - (b.zIndex || 100));
  const baseZ = 100;

  return sorted.map((w, index) => ({
    ...w,
    zIndex: baseZ + index,
  }));
}

/**
 * Re-balances windows when the browser viewport shrinks or an external monitor disconnects,
 * pulling off-screen windows back into the visible interactable canvas.
 */
export function rebalanceOffscreenWindows(
  windows: WindowState[],
  usableArea: UsableDesktopArea
): WindowState[] {
  return windows.map(win => {
    if (win.minimized || win.maximized || win.fullscreen) {
      return win;
    }

    const { width: clampedW, height: clampedH } = clampWindowDimensions(
      win.width,
      win.height,
      usableArea
    );

    const { x: clampedX, y: clampedY } = clampWindowCoordinates(
      win.x,
      win.y,
      clampedW,
      clampedH,
      usableArea
    );

    if (clampedX === win.x && clampedY === win.y && clampedW === win.width && clampedH === win.height) {
      return win;
    }

    return {
      ...win,
      x: clampedX,
      y: clampedY,
      width: clampedW,
      height: clampedH,
    };
  });
}

/**
 * Pre-defined role-based workspace layouts for DevOps and SysAdmin workflows.
 */
export const WORKSPACE_PRESETS: Record<string, WorkspacePreset> = {
  devops: {
    id: 'devops',
    label: 'DevOps & Development',
    description: 'Split Terminal & Code Editor side-by-side for active development.',
    apps: [
      {
        appId: 'terminal',
        title: 'Terminal',
        relativeBounds: { xPercent: 0, yPercent: 0, widthPercent: 0.5, heightPercent: 1.0 },
      },
      {
        appId: 'editor',
        title: 'Code Editor',
        relativeBounds: { xPercent: 0.5, yPercent: 0, widthPercent: 0.5, heightPercent: 1.0 },
      },
    ],
  },
  sre: {
    id: 'sre',
    label: 'SRE & Monitoring Matrix',
    description: '4-way quad split with System Monitor, Logs, Processes, and Network.',
    apps: [
      {
        appId: 'monitor',
        title: 'System Monitor',
        relativeBounds: { xPercent: 0, yPercent: 0, widthPercent: 0.5, heightPercent: 0.5 },
      },
      {
        appId: 'logs',
        title: 'Log Viewer',
        relativeBounds: { xPercent: 0.5, yPercent: 0, widthPercent: 0.5, heightPercent: 0.5 },
      },
      {
        appId: 'processes',
        title: 'Process Manager',
        relativeBounds: { xPercent: 0, yPercent: 0.5, widthPercent: 0.5, heightPercent: 0.5 },
      },
      {
        appId: 'network',
        title: 'Network Manager',
        relativeBounds: { xPercent: 0.5, yPercent: 0.5, widthPercent: 0.5, heightPercent: 0.5 },
      },
    ],
  },
  data_api: {
    id: 'data_api',
    label: 'Database & API Studio',
    description: 'Dual view for database querying and HTTP/REST API inspection.',
    apps: [
      {
        appId: 'database',
        title: 'Database Client',
        relativeBounds: { xPercent: 0, yPercent: 0, widthPercent: 0.5, heightPercent: 1.0 },
      },
      {
        appId: 'api',
        title: 'API Studio',
        relativeBounds: { xPercent: 0.5, yPercent: 0, widthPercent: 0.5, heightPercent: 1.0 },
      },
    ],
  },
  secops: {
    id: 'secops',
    label: 'SecOps & Compliance',
    description: 'Security Auditor and Firewall management split layout.',
    apps: [
      {
        appId: 'security',
        title: 'Security Auditor',
        relativeBounds: { xPercent: 0, yPercent: 0, widthPercent: 0.5, heightPercent: 1.0 },
      },
      {
        appId: 'firewall',
        title: 'Firewall Manager',
        relativeBounds: { xPercent: 0.5, yPercent: 0, widthPercent: 0.5, heightPercent: 1.0 },
      },
    ],
  },
};

/**
 * Calculates pixel window geometries from a workspace preset.
 */
export function buildPresetWindowGeometries(
  preset: WorkspacePreset,
  usableArea: UsableDesktopArea
): Array<{ appId: string; title: string; x: number; y: number; width: number; height: number }> {
  return preset.apps.map(app => {
    const rawW = Math.round(usableArea.width * app.relativeBounds.widthPercent);
    const rawH = Math.round(usableArea.height * app.relativeBounds.heightPercent);
    const rawX = usableArea.left + Math.round(usableArea.width * app.relativeBounds.xPercent);
    const rawY = usableArea.top + Math.round(usableArea.height * app.relativeBounds.yPercent);

    return {
      appId: app.appId,
      title: app.title,
      x: rawX,
      y: rawY,
      width: Math.max(MIN_WINDOW_WIDTH, rawW),
      height: Math.max(MIN_WINDOW_HEIGHT, rawH),
    };
  });
}

/**
 * Validates, repairs, and sanitizes stored custom workspace layouts.
 */
export function validateWorkspaceLayoutsPayload(raw: any): Record<string, WindowLayoutItem[]> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const sanitized: Record<string, WindowLayoutItem[]> = {};

  for (const [layoutName, items] of Object.entries(raw)) {
    const safeName = String(layoutName).trim().slice(0, 40);
    if (!safeName || !Array.isArray(items)) continue;

    const validItems: WindowLayoutItem[] = [];
    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      const id = String(item.id || '').trim();
      const appId = String(item.appId || '').trim();
      if (!id || !appId) continue;

      validItems.push({
        id,
        appId,
        x: Number.isFinite(item.x) ? Number(item.x) : 80,
        y: Number.isFinite(item.y) ? Number(item.y) : 40,
        width: Math.max(MIN_WINDOW_WIDTH, Number.isFinite(item.width) ? Number(item.width) : 850),
        height: Math.max(MIN_WINDOW_HEIGHT, Number.isFinite(item.height) ? Number(item.height) : 600),
        snapState: typeof item.snapState === 'string' ? item.snapState : 'none',
        maximized: Boolean(item.maximized),
      });
    }

    if (validItems.length > 0) {
      sanitized[safeName] = validItems;
    }
  }

  return sanitized;
}

/**
 * Serializes workspace layouts to a downloadable JSON format.
 */
export function exportWorkspaceLayoutsToJson(layouts: Record<string, WindowLayoutItem[]>): string {
  return JSON.stringify({
    version: '1.0',
    exportedAt: new Date().toISOString(),
    layouts,
  }, null, 2);
}

/**
 * Imports and parses a workspace layouts JSON bundle.
 */
export function importWorkspaceLayoutsFromJson(jsonStr: string): Record<string, WindowLayoutItem[]> {
  try {
    const parsed = JSON.parse(jsonStr);
    const source = parsed.layouts || parsed;
    return validateWorkspaceLayoutsPayload(source);
  } catch {
    return {};
  }
}
