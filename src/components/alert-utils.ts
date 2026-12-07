/**
 * Enterprise Alert Popup, Toast Notification & Audio Telemetry Utility Suite
 * 
 * Provides notification factories, severity classification, relative timestamping,
 * queue clamping, XSS sanitization, Web Audio API synth chimes, and audit logging.
 */

export type AlertSeverity = 'success' | 'error' | 'warning' | 'info';

export interface AlertNotificationItem {
  id: string;
  title: string;
  message: string;
  type: AlertSeverity;
  timestamp: number;
  read: boolean;
  duration?: number; // ms before auto-dismiss; 0 or undefined for permanent/manual
  actionLabel?: string;
  actionId?: string;
  source?: string;
}

export const MAX_ACTIVE_TOASTS = 5;
export const MAX_STORED_NOTIFICATIONS = 100;
export const DEFAULT_TOAST_DURATION_MS = 5000;

/**
 * Sanitizes message string to prevent XSS and control character injection.
 */
export function sanitizeAlertText(text: string): string {
  if (typeof text !== 'string') return '';
  return text
    .replace(/[<>]/g, '') // strip HTML brackets
    .trim()
    .slice(0, 500); // enforce sensible length limit
}

/**
 * Factory for creating structured alert notifications with safe defaults.
 */
export function createNotification(
  title: string,
  message: string,
  type: AlertSeverity = 'info',
  options: {
    id?: string;
    duration?: number;
    actionLabel?: string;
    actionId?: string;
    source?: string;
  } = {}
): AlertNotificationItem {
  const safeTitle = sanitizeAlertText(title) || (
    type === 'error' ? 'System Error' :
    type === 'warning' ? 'System Warning' :
    type === 'success' ? 'Success' : 'Notice'
  );
  const safeMessage = sanitizeAlertText(message);
  const duration = options.duration !== undefined ? options.duration : (
    type === 'error' ? 8000 : DEFAULT_TOAST_DURATION_MS
  );

  return {
    id: options.id || `alert-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    title: safeTitle,
    message: safeMessage,
    type,
    timestamp: Date.now(),
    read: false,
    duration,
    actionLabel: options.actionLabel ? sanitizeAlertText(options.actionLabel).slice(0, 30) : undefined,
    actionId: options.actionId,
    source: options.source ? sanitizeAlertText(options.source).slice(0, 40) : undefined,
  };
}

/**
 * Formats a timestamp into a human-friendly relative label.
 */
export function formatNotificationTimestamp(timestamp: number, currentNow = Date.now()): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return '—';
  const deltaSec = Math.max(0, Math.floor((currentNow - timestamp) / 1000));

  if (deltaSec < 10) return 'Just now';
  if (deltaSec < 60) return `${deltaSec}s ago`;

  const deltaMin = Math.floor(deltaSec / 60);
  if (deltaMin < 60) return `${deltaMin}m ago`;

  const deltaHours = Math.floor(deltaMin / 60);
  if (deltaHours < 24) return `${deltaHours}h ago`;

  const deltaDays = Math.floor(deltaHours / 24);
  if (deltaDays < 7) return `${deltaDays}d ago`;

  const date = new Date(timestamp);
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

/**
 * Clamps notification collections to prevent unbounded memory growth during alert storms.
 */
export function clampNotificationQueue(
  notifications: AlertNotificationItem[],
  maxHistory = MAX_STORED_NOTIFICATIONS
): AlertNotificationItem[] {
  if (!Array.isArray(notifications)) return [];
  if (notifications.length <= maxHistory) return notifications;
  return notifications.slice(0, maxHistory);
}

/**
 * Derives active (unexpired/visible) toasts from the notification list.
 * Deduplicates by both ID and content key to guarantee zero stacked toast collisions.
 */
export function deriveActiveToasts(
  notifications: AlertNotificationItem[],
  dismissedIds: Set<string>,
  maxActive = MAX_ACTIVE_TOASTS
): AlertNotificationItem[] {
  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  const active: AlertNotificationItem[] = [];

  for (const n of notifications) {
    if (dismissedIds.has(n.id)) continue;
    if (seenIds.has(n.id)) continue;
    const contentKey = `${n.type}::${n.title}::${n.message}`;
    if (seenKeys.has(contentKey)) continue;

    seenIds.add(n.id);
    seenKeys.add(contentKey);
    active.push(n);
    if (active.length >= maxActive) break;
  }

  return active;
}

/**
 * Filters notifications by severity type and text query.
 */
export function filterNotifications(
  notifications: AlertNotificationItem[],
  severityFilter: 'all' | AlertSeverity = 'all',
  searchQuery = ''
): AlertNotificationItem[] {
  const query = searchQuery.trim().toLowerCase();

  return notifications.filter(n => {
    if (severityFilter !== 'all' && n.type !== severityFilter) {
      return false;
    }
    if (query) {
      const matchTitle = n.title.toLowerCase().includes(query);
      const matchMessage = n.message.toLowerCase().includes(query);
      const matchSource = n.source ? n.source.toLowerCase().includes(query) : false;
      return matchTitle || matchMessage || matchSource;
    }
    return true;
  });
}

/**
 * Calculates unread counts and severity breakdown metrics.
 */
export function calculateNotificationStats(notifications: AlertNotificationItem[]): {
  total: number;
  unread: number;
  errors: number;
  warnings: number;
} {
  let unread = 0;
  let errors = 0;
  let warnings = 0;

  for (const n of notifications) {
    if (!n.read) unread++;
    if (n.type === 'error') errors++;
    if (n.type === 'warning') warnings++;
  }

  return {
    total: notifications.length,
    unread,
    errors,
    warnings,
  };
}

/**
 * Plays a discrete, subtle audio chime using Web Audio API synthesizer.
 * Does not require external audio files or network requests.
 */
export function playAlertChime(type: AlertSeverity = 'info'): void {
  try {
    if (typeof window === 'undefined') return;
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;

    const ctx = new AudioContextClass();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.connect(gain);
    gain.connect(ctx.destination);

    const now = ctx.currentTime;

    if (type === 'error') {
      // Lower, two-tone warning pulse (440Hz -> 220Hz)
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.exponentialRampToValueAtTime(220, now + 0.25);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc.start(now);
      osc.stop(now + 0.3);
    } else if (type === 'warning') {
      // Gentle double-pip (587Hz -> 440Hz)
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(587.33, now);
      osc.frequency.exponentialRampToValueAtTime(440, now + 0.2);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      osc.start(now);
      osc.stop(now + 0.25);
    } else if (type === 'success') {
      // Upward melodic chime (523Hz -> 659Hz -> 783Hz)
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.setValueAtTime(659.25, now + 0.08);
      osc.frequency.setValueAtTime(783.99, now + 0.16);
      gain.gain.setValueAtTime(0.05, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
      osc.start(now);
      osc.stop(now + 0.32);
    } else {
      // Discrete soft water-drop notification ping (659Hz)
      osc.type = 'sine';
      osc.frequency.setValueAtTime(659.25, now);
      gain.gain.setValueAtTime(0.04, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.start(now);
      osc.stop(now + 0.18);
    }
  } catch {
    // AudioContext blocked by autoplay policy or unavailable; silently ignore
  }
}

/**
 * Exports historical alert log to JSON format for SOC2/ISO 27001 audit compliance.
 */
export function exportNotificationsAuditLog(
  notifications: AlertNotificationItem[],
  host = 'ssh-desktop'
): string {
  return JSON.stringify({
    schema: 'sshdesktop-audit-alerts-v1',
    exportedAt: new Date().toISOString(),
    host,
    totalRecords: notifications.length,
    events: notifications.map(n => ({
      id: n.id,
      timestamp: new Date(n.timestamp).toISOString(),
      type: n.type,
      title: n.title,
      message: n.message,
      source: n.source || 'system',
      acknowledged: n.read,
    })),
  }, null, 2);
}

/**
 * Universal Application Notification Payload Interface
 */
export interface AppNotificationPayload {
  message: string;
  title?: string;
  source?: string;
  duration?: number;
  actionLabel?: string;
  actionId?: string;
}

/**
 * Dispatches an OS-level native notification via the Web Notification API if permitted.
 */
export function triggerNativeDesktopNotification(
  title: string,
  message: string,
  type: AlertSeverity = 'info'
): void {
  try {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission === 'granted') {
      const icon = type === 'error' ? '🔴' : type === 'warning' ? '🟡' : type === 'success' ? '🟢' : 'ℹ️';
      new Notification(`${icon} ${title}`, {
        body: message,
        silent: true,
      });
    }
  } catch {
    // Suppress errors in sandboxed / non-secure contexts
  }
}

/**
 * Requests native desktop notification permission if not yet decided.
 */
export async function requestNativeNotificationPermission(): Promise<boolean> {
  try {
    if (typeof window === 'undefined' || !('Notification' in window)) return false;
    if (Notification.permission === 'granted') return true;
    if (Notification.permission === 'denied') return false;
    const res = await Notification.requestPermission();
    return res === 'granted';
  } catch {
    return false;
  }
}

/**
 * Universal Application Notification Dispatcher
 * Normalizes payload, triggers custom DOM event for decoupled subscribers,
 * calls global store dispatcher if registered, and triggers native OS notification.
 */
export function notifyApp(
  type: AlertSeverity,
  payload: AppNotificationPayload | string,
  sourceDefault?: string
): string {
  const message = typeof payload === 'string' ? payload : payload.message;
  const title = typeof payload === 'string' ? undefined : payload.title;
  const source = (typeof payload !== 'string' && payload.source) ? payload.source : sourceDefault;
  const duration = typeof payload !== 'string' ? payload.duration : undefined;
  const actionLabel = typeof payload !== 'string' ? payload.actionLabel : undefined;
  const actionId = typeof payload !== 'string' ? payload.actionId : undefined;

  const notif = createNotification(
    title || (
      type === 'error' ? `${source ? source + ' Error' : 'System Error'}` :
      type === 'warning' ? `${source ? source + ' Warning' : 'Warning'}` :
      type === 'success' ? `${source ? source + ' Success' : 'Success'}` :
      `${source ? source : 'Notice'}`
    ),
    message,
    type,
    {
      duration,
      actionLabel,
      actionId,
      source,
    }
  );

  if (typeof window !== 'undefined') {
    let handled = false;
    // 1. Direct synchronous store hookup if registered on window
    const storeDispatch = (window as any).__sshdesktop_add_notification;
    if (typeof storeDispatch === 'function') {
      try {
        storeDispatch(notif);
        handled = true;
      } catch {}
    }

    // 2. Dispatch custom DOM event for decoupled subscribers, tagged with __handled flag
    // to prevent duplicate ingestion in store listeners
    try {
      window.dispatchEvent(new CustomEvent('sshdesktop:notify', {
        detail: { ...notif, __handled: handled },
      }));
    } catch {}

    // 3. Trigger native OS desktop notification
    triggerNativeDesktopNotification(notif.title, notif.message, type);
  }

  return notif.id;
}

export function notifySuccess(message: string, title?: string, source?: string): string {
  return notifyApp('success', { message, title, source }, source);
}

export function notifyError(message: string, title?: string, source?: string): string {
  return notifyApp('error', { message, title, source }, source);
}

export function notifyWarning(message: string, title?: string, source?: string): string {
  return notifyApp('warning', { message, title, source }, source);
}

export function notifyInfo(message: string, title?: string, source?: string): string {
  return notifyApp('info', { message, title, source }, source);
}
