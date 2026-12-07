/**
 * Enterprise Start Bar, Dock & Taskbar Shell Utilities
 * Unified application registry, dynamic running app resolution,
 * fluid magnification physics, hysteresis auto-hide calculation,
 * telemetry metric clamping, and Launchpad 2D keyboard navigation.
 */

import React from 'react';
import {
  Terminal, Folder, FileCode, Monitor, Activity, Settings,
  Container, Server, ScrollText, Globe, Package, Users,
  Clock, Database, Shield, HardDrive, Flame, StickyNote, Variable,
  KeyRound, Compass, Send, ShieldCheck, Workflow
} from 'lucide-react';

export interface ShellAppMeta {
  id: string;
  label: string;
  category: 'Core' | 'System' | 'DevOps' | 'Network' | 'Security' | 'Data' | 'Utility';
  tileBg: string;
  iconColor: string;
  icon: React.ElementType;
}

export const ALL_SHELL_APPS: ShellAppMeta[] = [
  { id: 'terminal', label: 'Terminal', category: 'Core', tileBg: 'from-[#334155] via-[#1e293b] to-[#0f172a]', iconColor: '#4ade80', icon: Terminal },
  { id: 'automation', label: 'Fleet Automation', category: 'DevOps', tileBg: 'from-[#4f46e5] via-[#3b82f6] to-[#06b6d4]', iconColor: '#ffffff', icon: Workflow },
  { id: 'files', label: 'File Manager', category: 'Core', tileBg: 'from-[#38bdf8] via-[#0284c7] to-[#0369a1]', iconColor: '#ffffff', icon: Folder },
  { id: 'ssl', label: 'SSL & Certbot', category: 'Security', tileBg: 'from-[#059669] via-[#047857] to-[#064e3b]', iconColor: '#34d399', icon: ShieldCheck },
  { id: 'editor', label: 'Code Editor', category: 'Core', tileBg: 'from-[#6366f1] via-[#4f46e5] to-[#3730a3]', iconColor: '#ffffff', icon: FileCode },
  { id: 'monitor', label: 'Activity Monitor', category: 'System', tileBg: 'from-[#06b6d4] via-[#0891b2] to-[#0e7490]', iconColor: '#ffffff', icon: Monitor },
  { id: 'processes', label: 'Process Manager', category: 'System', tileBg: 'from-[#ec4899] via-[#db2777] to-[#9d174d]', iconColor: '#ffffff', icon: Activity },
  { id: 'services', label: 'Services', category: 'System', tileBg: 'from-[#a855f7] via-[#9333ea] to-[#6b21a8]', iconColor: '#ffffff', icon: Server },
  { id: 'docker', label: 'Docker Containers', category: 'DevOps', tileBg: 'from-[#0284c7] via-[#0369a1] to-[#075985]', iconColor: '#38bdf8', icon: Container },
  { id: 'database', label: 'Database Studio', category: 'Data', tileBg: 'from-[#06b6d4] via-[#0284c7] to-[#1d4ed8]', iconColor: '#ffffff', icon: Database },
  { id: 'ssh', label: 'SSH Studio', category: 'Core', tileBg: 'from-[#0ea5e9] via-[#2563eb] to-[#1e1b4b]', iconColor: '#38bdf8', icon: KeyRound },
  { id: 'api', label: 'API Studio', category: 'Core', tileBg: 'from-[#6366f1] via-[#8b5cf6] to-[#d946ef]', iconColor: '#ffffff', icon: Send },
  { id: 'browser', label: 'Private Web Browser', category: 'Core', tileBg: 'from-[#06b6d4] via-[#0284c7] to-[#1d4ed8]', iconColor: '#38bdf8', icon: Compass },
  { id: 'env', label: 'Environment Variables', category: 'DevOps', tileBg: 'from-[#ec4899] via-[#8b5cf6] to-[#6366f1]', iconColor: '#ffffff', icon: Variable },
  { id: 'logs', label: 'Console Logs', category: 'System', tileBg: 'from-[#f97316] via-[#ea580c] to-[#c2410c]', iconColor: '#ffffff', icon: ScrollText },
  { id: 'network', label: 'Network', category: 'Network', tileBg: 'from-[#14b8a6] via-[#0d9488] to-[#0f766e]', iconColor: '#ffffff', icon: Globe },
  { id: 'firewall', label: 'Firewall', category: 'Security', tileBg: 'from-[#f97316] via-[#ea580c] to-[#dc2626]', iconColor: '#ffffff', icon: Flame },
  { id: 'disks', label: 'Disk Manager', category: 'System', tileBg: 'from-[#64748b] via-[#475569] to-[#334155]', iconColor: '#38bdf8', icon: HardDrive },
  { id: 'packages', label: 'Packages', category: 'System', tileBg: 'from-[#f43f5e] via-[#e11d48] to-[#be123c]', iconColor: '#ffffff', icon: Package },
  { id: 'users', label: 'Users & Groups', category: 'Security', tileBg: 'from-[#3b82f6] via-[#2563eb] to-[#1d4ed8]', iconColor: '#ffffff', icon: Users },
  { id: 'cron', label: 'Cron Scheduler', category: 'System', tileBg: 'from-[#f59e0b] via-[#d97706] to-[#b45309]', iconColor: '#ffffff', icon: Clock },
  { id: 'security', label: 'Security Auditor', category: 'Security', tileBg: 'from-[#10b981] via-[#059669] to-[#047857]', iconColor: '#ffffff', icon: Shield },
  { id: 'notes', label: 'Quick Notes', category: 'Utility', tileBg: 'from-[#d946ef] via-[#c026d3] to-[#9333ea]', iconColor: '#ffffff', icon: StickyNote },
  { id: 'settings', label: 'System Settings', category: 'System', tileBg: 'from-[#94a3b8] via-[#64748b] to-[#475569]', iconColor: '#ffffff', icon: Settings },
];

export const SHELL_APPS_MAP: Record<string, ShellAppMeta> = ALL_SHELL_APPS.reduce((acc, app) => {
  acc[app.id] = app;
  return acc;
}, {} as Record<string, ShellAppMeta>);

export const DEFAULT_DAILY_USE_APPS: string[] = [
  'terminal',
  'files',
  'editor',
  'monitor',
  'docker',
  'database',
  'ssh',
];

export const DEFAULT_PINNED_DOCK_APPS: string[] = [...DEFAULT_DAILY_USE_APPS];

export interface ResolvedDockItem {
  id: string;
  label: string;
  tileBg: string;
  iconColor: string;
  icon: React.ElementType;
  isPinned: boolean;
  isOpen: boolean;
  isActive: boolean;
  hasMinimized: boolean;
  openCount: number;
}

/**
 * Validates and sanitizes a list of pinned dock app IDs.
 */
export function validatePinnedDockApps(raw: unknown): {
  valid: boolean;
  pinned: string[];
} {
  if (!Array.isArray(raw)) {
    return { valid: false, pinned: [...DEFAULT_PINNED_DOCK_APPS] };
  }

  const validIds = new Set(ALL_SHELL_APPS.map(a => a.id));
  const seen = new Set<string>();
  const sanitized: string[] = [];

  for (const item of raw) {
    if (typeof item === 'string') {
      const clean = item.trim().toLowerCase();
      if (validIds.has(clean) && !seen.has(clean) && clean !== 'settings') {
        seen.add(clean);
        sanitized.push(clean);
      }
    }
  }

  if (sanitized.length === 0) {
    return { valid: false, pinned: [...DEFAULT_PINNED_DOCK_APPS] };
  }

  return { valid: true, pinned: sanitized };
}

/**
 * Resolves the full list of apps to render in the Dock:
 * - All pinned apps in configured order
 * - Plus any currently running apps that are NOT pinned (ephemeral running apps)
 * - Computes running window counts, active focus, and minimized states per app
 */
export function resolveDockApps(
  pinnedAppIds: string[],
  windows: Array<{ appId: string; minimized?: boolean; focused?: boolean }> = []
): ResolvedDockItem[] {
  const safePinned = (Array.isArray(pinnedAppIds) && pinnedAppIds.length > 0)
    ? pinnedAppIds
    : DEFAULT_PINNED_DOCK_APPS;

  const pinnedSet = new Set(safePinned);
  const runningAppIds = new Set(windows.map(w => w.appId));

  // Count window instances and states per appId
  const appStats = new Map<string, { count: number; active: boolean; minimized: boolean }>();
  for (const win of windows) {
    const cur = appStats.get(win.appId) || { count: 0, active: false, minimized: false };
    cur.count++;
    if (win.focused && !win.minimized) cur.active = true;
    if (win.minimized) cur.minimized = true;
    appStats.set(win.appId, cur);
  }

  const result: ResolvedDockItem[] = [];

  // 1. Pinned apps
  for (const id of safePinned) {
    const meta = SHELL_APPS_MAP[id];
    if (meta) {
      const stats = appStats.get(id);
      result.push({
        id: meta.id,
        label: meta.label,
        tileBg: meta.tileBg,
        iconColor: meta.iconColor,
        icon: meta.icon,
        isPinned: true,
        isOpen: Boolean(stats && stats.count > 0),
        isActive: Boolean(stats && stats.active),
        hasMinimized: Boolean(stats && stats.minimized),
        openCount: stats ? stats.count : 0,
      });
    }
  }

  // 2. Unpinned running apps (excluding 'settings' which has its own fixed slot)
  for (const runningId of runningAppIds) {
    if (!pinnedSet.has(runningId) && runningId !== 'settings') {
      const meta = SHELL_APPS_MAP[runningId];
      if (meta) {
        const stats = appStats.get(runningId);
        result.push({
          id: meta.id,
          label: meta.label,
          tileBg: meta.tileBg,
          iconColor: meta.iconColor,
          icon: meta.icon,
          isPinned: false,
          isOpen: true,
          isActive: Boolean(stats && stats.active),
          hasMinimized: Boolean(stats && stats.minimized),
          openCount: stats ? stats.count : 0,
        });
      }
    }
  }

  return result;
}

/**
 * Computes fluid macOS-style proximity magnification scale.
 * When an item is hovered, adjacent neighbors scale up smoothly along a cosine curve.
 *
 * @param index Item index in dock
 * @param hoveredIndex Currently hovered item index (null if none)
 * @param maxScale Max scale for the hovered item (default 1.32)
 * @param spread How many neighbor items on each side participate in magnification (default 2)
 */
export function calculateDockMagnification(
  index: number,
  hoveredIndex: number | null,
  maxScale = 1.32,
  spread = 2
): number {
  if (hoveredIndex === null || hoveredIndex === undefined || hoveredIndex < 0) {
    return 1.0;
  }

  const distance = Math.abs(index - hoveredIndex);
  if (distance > spread) {
    return 1.0;
  }

  // Cosine falloff from 1.0 at edge to maxScale at distance 0
  const normDist = distance / (spread + 1);
  const factor = (Math.cos(normDist * Math.PI) + 1) / 2;
  const scale = 1.0 + (maxScale - 1.0) * factor;

  return Math.round(scale * 1000) / 1000;
}

/**
 * Evaluates auto-hide dock visibility with hysteresis to avoid boundary flickering.
 * Requires cursor to enter the bottom trigger zone (< triggerDistance from bottom) to reveal,
 * and requires cursor to move away past exitDistance to hide.
 */
export function clampAutoHideBoundary(
  mouseY: number,
  windowHeight: number,
  isCurrentlyVisible: boolean,
  triggerDistance = 12,
  exitDistance = 120
): boolean {
  if (!Number.isFinite(mouseY) || !Number.isFinite(windowHeight) || windowHeight <= 0) {
    return false;
  }

  const distFromBottom = windowHeight - mouseY;

  if (!isCurrentlyVisible) {
    // Only reveal when within the bottom trigger strip
    return distFromBottom <= triggerDistance && distFromBottom >= 0;
  } else {
    // Stay visible until cursor leaves the dock area past exitDistance
    return distFromBottom <= exitDistance && distFromBottom >= 0;
  }
}

/**
 * Evaluates auto-hide Start Bar (Dock) visibility with hysteresis for all 4 screen edges:
 * 'bottom', 'left', 'right', and 'top' (anchored cleanly below the top taskbar).
 */
export function clampEdgeAutoHideBoundary(
  mouseX: number,
  mouseY: number,
  viewportWidth: number,
  viewportHeight: number,
  dockPosition: 'bottom' | 'left' | 'right' | 'top',
  isCurrentlyVisible: boolean,
  topBarHeight = 32,
  triggerDistance = 14,
  exitDistance = 110
): boolean {
  if (
    !Number.isFinite(mouseX) ||
    !Number.isFinite(mouseY) ||
    !Number.isFinite(viewportWidth) ||
    !Number.isFinite(viewportHeight) ||
    viewportWidth <= 0 ||
    viewportHeight <= 0
  ) {
    return false;
  }

  let distFromEdge = 0;
  if (dockPosition === 'bottom') {
    distFromEdge = viewportHeight - mouseY;
  } else if (dockPosition === 'top') {
    distFromEdge = mouseY - topBarHeight;
  } else if (dockPosition === 'left') {
    distFromEdge = mouseX;
  } else if (dockPosition === 'right') {
    distFromEdge = viewportWidth - mouseX;
  }

  const threshold = isCurrentlyVisible ? exitDistance : triggerDistance;
  return distFromEdge >= 0 && distFromEdge <= threshold;
}

/**
 * Clamps and formats live CPU / Memory telemetry percentages safely.
 * Replaces NaN or invalid numbers with 0, and bounds between 0 and 100.
 */
export function clampTelemetryMetric(val: unknown): number {
  if (typeof val === 'number') {
    if (!Number.isFinite(val) || isNaN(val)) return 0;
    return Math.max(0, Math.min(100, Math.round(val)));
  }
  if (typeof val === 'string') {
    const parsed = parseFloat(val);
    if (!Number.isFinite(parsed) || isNaN(parsed)) return 0;
    return Math.max(0, Math.min(100, Math.round(parsed)));
  }
  return 0;
}

/**
 * Filters Launchpad apps by search query and category.
 */
export function filterLauncherApps(
  apps: ShellAppMeta[],
  query: string,
  category: string
): ShellAppMeta[] {
  if (!Array.isArray(apps)) return [];

  const cleanQuery = typeof query === 'string' ? query.trim().toLowerCase() : '';
  const cleanCat = typeof category === 'string' ? category.trim() : 'All';

  return apps.filter(app => {
    const matchesCategory = cleanCat === 'All' || app.category === cleanCat;
    if (!cleanQuery) return matchesCategory;

    const matchesLabel = app.label.toLowerCase().includes(cleanQuery);
    const matchesId = app.id.toLowerCase().includes(cleanQuery);
    const matchesCat = app.category.toLowerCase().includes(cleanQuery);

    return matchesCategory && (matchesLabel || matchesId || matchesCat);
  });
}

/**
 * Calculates 2D arrow-key grid navigation index for Launchpad / Start Menu items.
 */
export function getAdjacentNavIndex(
  currentIndex: number,
  direction: 'up' | 'down' | 'left' | 'right',
  totalItems: number,
  columns = 6
): number {
  if (totalItems <= 0) return 0;
  if (currentIndex < 0 || currentIndex >= totalItems) {
    return 0;
  }

  const cols = Math.max(1, columns);
  const rows = Math.ceil(totalItems / cols);
  const currentRow = Math.floor(currentIndex / cols);
  const currentCol = currentIndex % cols;

  let targetRow = currentRow;
  let targetCol = currentCol;

  switch (direction) {
    case 'left':
      targetCol = currentCol > 0 ? currentCol - 1 : (currentRow > 0 ? cols - 1 : currentCol);
      if (currentCol === 0 && currentRow > 0) targetRow = currentRow - 1;
      break;
    case 'right':
      if (currentIndex + 1 < totalItems) {
        return currentIndex + 1;
      }
      return currentIndex;
    case 'up':
      if (currentRow > 0) {
        targetRow = currentRow - 1;
      }
      break;
    case 'down':
      if (currentRow + 1 < rows) {
        targetRow = currentRow + 1;
      }
      break;
  }

  const targetIndex = targetRow * cols + targetCol;
  if (targetIndex >= totalItems) {
    return totalItems - 1;
  }

  return Math.max(0, targetIndex);
}
