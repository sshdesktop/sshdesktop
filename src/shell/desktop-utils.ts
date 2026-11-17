/**
 * Enterprise Desktop Shell Utilities
 * Provides deterministic grid-snapping, bounds-safe clamping, layout persistence
 * sanitization, context-menu positioning, marquee intersection, and desktop metrics.
 */

export interface DesktopPosition {
  x: number;
  y: number;
}

export interface MarginConfig {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface GridSlot {
  x: number;
  y: number;
  col: number;
  row: number;
}

export interface DesktopStats {
  totalItems: number;
  directories: number;
  files: number;
  totalSizeBytes: number;
  humanTotalSize: string;
}

export interface MarqueeBox {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
}

export interface NormalizedRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export const DEFAULT_DESKTOP_MARGINS: MarginConfig = {
  top: 40,      // Below macOS-style top menubar
  bottom: 110,  // Above bottom dock
  left: 16,     // Left screen padding
  right: 16,    // Right screen padding
};

export const DEFAULT_GRID_ORIGIN = {
  x: 24,
  y: 48,
};

/**
 * Format bytes into human-readable notation (B, KB, MB, GB, TB)
 */
export function formatBytes(bytes: number, decimals = 1): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  const safeIdx = Math.min(i, sizes.length - 1);
  return `${parseFloat((bytes / Math.pow(k, safeIdx)).toFixed(dm))} ${sizes[safeIdx]}`;
}

/**
 * Clamps icon coordinates strictly within safe visible screen boundaries,
 * preventing desktop icons from disappearing offscreen or hiding behind the dock/taskbar.
 */
export function clampIconPosition(
  x: number,
  y: number,
  viewportWidth: number,
  viewportHeight: number,
  iconWidth = 84,
  iconHeight = 86,
  margins: Partial<MarginConfig> = {}
): DesktopPosition {
  const m: MarginConfig = { ...DEFAULT_DESKTOP_MARGINS, ...margins };

  const safeVw = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1920;
  const safeVh = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 1080;

  const minX = m.left;
  const maxX = Math.max(minX, safeVw - iconWidth - m.right);

  const minY = m.top;
  const maxY = Math.max(minY, safeVh - iconHeight - m.bottom);

  const rawX = Number.isFinite(x) ? x : minX;
  const rawY = Number.isFinite(y) ? y : minY;

  return {
    x: Math.round(Math.max(minX, Math.min(maxX, rawX))),
    y: Math.round(Math.max(minY, Math.min(maxY, rawY))),
  };
}

/**
 * Snaps freeform floating coordinates to the nearest discrete desktop grid cell.
 */
export function snapToGrid(
  x: number,
  y: number,
  colSpacing = 104,
  rowSpacing = 100,
  originX = DEFAULT_GRID_ORIGIN.x,
  originY = DEFAULT_GRID_ORIGIN.y
): GridSlot {
  const safeColSpacing = Math.max(30, colSpacing);
  const safeRowSpacing = Math.max(30, rowSpacing);

  const rawX = Number.isFinite(x) ? x : originX;
  const rawY = Number.isFinite(y) ? y : originY;

  const col = Math.max(0, Math.round((rawX - originX) / safeColSpacing));
  const row = Math.max(0, Math.round((rawY - originY) / safeRowSpacing));

  return {
    x: originX + col * safeColSpacing,
    y: originY + row * safeRowSpacing,
    col,
    row,
  };
}

/**
 * Resolves icon collisions when placing or dropping an icon.
 * If the target slot is already occupied, searches sequentially for the closest free cell.
 */
export function resolveIconCollision(
  targetX: number,
  targetY: number,
  otherPositions: Record<string, DesktopPosition>,
  excludeId: string | null = null,
  viewportWidth = 1920,
  viewportHeight = 1080,
  colSpacing = 104,
  rowSpacing = 100,
  originX = DEFAULT_GRID_ORIGIN.x,
  originY = DEFAULT_GRID_ORIGIN.y,
  iconWidth = 84,
  iconHeight = 86
): DesktopPosition {
  const maxRows = Math.max(1, Math.floor((viewportHeight - originY - 110) / rowSpacing));
  const collisionRadius = Math.min(colSpacing, rowSpacing) * 0.45;

  const occupied = Object.entries(otherPositions)
    .filter(([id, pos]) => id !== excludeId && pos && Number.isFinite(pos.x) && Number.isFinite(pos.y))
    .map(([, pos]) => pos);

  const isSlotOccupied = (x: number, y: number) => {
    return occupied.some(pos => Math.hypot(x - pos.x, y - pos.y) < collisionRadius);
  };

  let candidate = clampIconPosition(targetX, targetY, viewportWidth, viewportHeight, iconWidth, iconHeight);

  if (!isSlotOccupied(candidate.x, candidate.y)) {
    return candidate;
  }

  // Find nearest discrete cell and search outwards
  const snapped = snapToGrid(candidate.x, candidate.y, colSpacing, rowSpacing, originX, originY);
  let curCol = snapped.col;
  let curRow = snapped.row;

  const maxAttempts = 150;
  let attempts = 0;

  while (attempts < maxAttempts) {
    const testX = originX + curCol * colSpacing;
    const testY = originY + curRow * rowSpacing;
    const clamped = clampIconPosition(testX, testY, viewportWidth, viewportHeight, iconWidth, iconHeight);

    if (!isSlotOccupied(clamped.x, clamped.y)) {
      return clamped;
    }

    curRow++;
    if (curRow >= maxRows) {
      curRow = 0;
      curCol++;
    }
    attempts++;
  }

  return candidate;
}

/**
 * Arranges items systematically in neat top-down, left-to-right grid columns.
 */
export function autoArrangeIcons<T extends { id: string; label: string; kind?: string; size?: number }>(
  items: T[],
  viewportWidth = 1920,
  viewportHeight = 1080,
  colSpacing = 104,
  rowSpacing = 100,
  originX = DEFAULT_GRID_ORIGIN.x,
  originY = DEFAULT_GRID_ORIGIN.y,
  sortBy: 'name' | 'kind' | 'size' | 'none' = 'none'
): Record<string, DesktopPosition> {
  const safeItems = [...items];

  if (sortBy === 'name') {
    safeItems.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' }));
  } else if (sortBy === 'kind') {
    safeItems.sort((a, b) => {
      const kindA = a.kind || 'file';
      const kindB = b.kind || 'file';
      if (kindA === kindB) return a.label.localeCompare(b.label);
      return kindA === 'folder' ? -1 : 1;
    });
  } else if (sortBy === 'size') {
    safeItems.sort((a, b) => (b.size || 0) - (a.size || 0));
  }

  const maxRows = Math.max(1, Math.floor((viewportHeight - originY - 110) / rowSpacing));
  const result: Record<string, DesktopPosition> = {};

  safeItems.forEach((item, idx) => {
    const col = Math.floor(idx / maxRows);
    const row = idx % maxRows;
    const x = originX + col * colSpacing;
    const y = originY + row * rowSpacing;

    result[item.id] = clampIconPosition(x, y, viewportWidth, viewportHeight);
  });

  return result;
}

/**
 * Validates and scrubs icon position records from localStorage or remote server files.
 * Rejects NaN, strings, negative coords, or corrupt payloads.
 */
export function validateIconPositionsPayload(
  raw: unknown,
  viewportWidth?: number,
  viewportHeight?: number,
  iconWidth = 84,
  iconHeight = 86
): {
  valid: boolean;
  sanitized: Record<string, DesktopPosition>;
  droppedCount: number;
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, sanitized: {}, droppedCount: 0 };
  }

  const sanitized: Record<string, DesktopPosition> = {};
  let droppedCount = 0;

  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof key !== 'string' || !key.trim()) {
      droppedCount++;
      continue;
    }

    if (
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      'x' in value &&
      'y' in value
    ) {
      const entry = value as { x: unknown; y: unknown };
      const numX = typeof entry.x === 'number' ? entry.x : parseFloat(String(entry.x));
      const numY = typeof entry.y === 'number' ? entry.y : parseFloat(String(entry.y));

      if (Number.isFinite(numX) && Number.isFinite(numY) && numX >= 0 && numY >= 0) {
        if (viewportWidth && viewportHeight) {
          sanitized[key] = clampIconPosition(numX, numY, viewportWidth, viewportHeight, iconWidth, iconHeight);
        } else {
          sanitized[key] = { x: Math.round(numX), y: Math.round(numY) };
        }
      } else {
        droppedCount++;
      }
    } else {
      droppedCount++;
    }
  }

  return {
    valid: true,
    sanitized,
    droppedCount,
  };
}

/**
 * Calculates bounds-safe top/left coordinates for right-click context menus,
 * ensuring they never overflow beyond the bottom or right edges of the screen.
 */
export function clampContextMenuPosition(
  clickX: number,
  clickY: number,
  menuWidth = 260,
  menuHeight = 520,
  viewportWidth = 1920,
  viewportHeight = 1080,
  padding = 12
): { x: number; y: number } {
  const safeVw = Math.max(100, viewportWidth);
  const safeVh = Math.max(100, viewportHeight);

  // If menu is larger than viewport, clamp to padding
  const effectiveMenuW = Math.min(menuWidth, safeVw - padding * 2);
  const effectiveMenuH = Math.min(menuHeight, safeVh - padding * 2);

  let x = clickX;
  let y = clickY;

  // Flip or clamp horizontal
  if (x + effectiveMenuW > safeVw - padding) {
    x = Math.max(padding, safeVw - effectiveMenuW - padding);
  }

  // Flip or clamp vertical
  if (y + effectiveMenuH > safeVh - padding) {
    x = Math.max(padding, x);
    y = Math.max(padding, safeVh - effectiveMenuH - padding);
  }

  return {
    x: Math.round(Math.max(padding, x)),
    y: Math.round(Math.max(padding, y)),
  };
}

/**
 * Normalizes marquee selection box coordinates into standard AABB rect.
 */
export function normalizeMarqueeBox(box: MarqueeBox): NormalizedRect {
  const left = Math.min(box.startX, box.currentX);
  const top = Math.min(box.startY, box.currentY);
  const right = Math.max(box.startX, box.currentX);
  const bottom = Math.max(box.startY, box.currentY);

  return {
    left,
    top,
    right,
    bottom,
    width: right - left,
    height: bottom - top,
  };
}

/**
 * Checks whether an icon tile intersects with the marquee selection box (AABB collision).
 */
export function isItemIntersectingMarquee(
  itemPos: DesktopPosition,
  itemWidth: number,
  itemHeight: number,
  marquee: NormalizedRect
): boolean {
  const itemLeft = itemPos.x;
  const itemTop = itemPos.y;
  const itemRight = itemPos.x + itemWidth;
  const itemBottom = itemPos.y + itemHeight;

  return !(
    itemRight < marquee.left ||
    itemLeft > marquee.right ||
    itemBottom < marquee.top ||
    itemTop > marquee.bottom
  );
}

/**
 * Sanitizes wallpaper inputs, preventing CSS injection or dangerous URL schemes.
 */
export function sanitizeWallpaperUrl(
  input: string | null | undefined,
  fallbackUrl = 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?auto=format&fit=crop&w=3840&q=95'
): string {
  if (!input || typeof input !== 'string') return fallbackUrl;

  const trimmed = input.trim();
  if (!trimmed) return fallbackUrl;

  // Disallow javascript:, vbscript:, or file: protocol vectors
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('data:text/') ||
    lower.startsWith('data:application/')
  ) {
    return fallbackUrl;
  }

  // Disallow CSS breakout characters like quotes, parens, or angle brackets
  if (/['"()<>]/.test(trimmed)) {
    return fallbackUrl;
  }

  // If it's a data:image URI, validate strict base64 image MIME format
  if (lower.startsWith('data:image/')) {
    if (/^data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
      return trimmed;
    }
    return fallbackUrl;
  }

  // For standard web URLs, disallow semicolon as well to prevent CSS rule breakout
  if (/;/.test(trimmed)) {
    return fallbackUrl;
  }

  // Allow standard web URLs and blob URLs
  if (
    lower.startsWith('http://') ||
    lower.startsWith('https://') ||
    lower.startsWith('blob:')
  ) {
    return trimmed;
  }

  return fallbackUrl;
}

/**
 * Computes enterprise desktop audit statistics.
 */
export function calculateDesktopStats(
  items: Array<{ is_dir?: boolean; size?: number }>
): DesktopStats {
  let directories = 0;
  let files = 0;
  let totalSizeBytes = 0;

  for (const item of items) {
    if (item.is_dir) {
      directories++;
    } else {
      files++;
      if (typeof item.size === 'number' && Number.isFinite(item.size) && item.size > 0) {
        totalSizeBytes += item.size;
      }
    }
  }

  return {
    totalItems: directories + files,
    directories,
    files,
    totalSizeBytes,
    humanTotalSize: formatBytes(totalSizeBytes),
  };
}
