import React, { useState, useEffect, useRef } from 'react';
import { 
  CheckCircle2, ShieldAlert, AlertTriangle, Info, X, ExternalLink
} from 'lucide-react';
import { useNotificationStore, useSettingsStore } from '../lib/store';
import { deriveActiveToasts, AlertNotificationItem } from './alert-utils';

interface ToastItemProps {
  toast: AlertNotificationItem;
  onDismiss: (id: string) => void;
  isLight: boolean;
}

function ToastCard({ toast, onDismiss, isLight }: ToastItemProps) {
  const [isHovered, setIsHovered] = useState(false);
  const [progress, setProgress] = useState(100);
  const duration = toast.duration || 5000;
  const startTimeRef = useRef(Date.now());
  const remainingTimeRef = useRef(duration);
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (duration <= 0) return;

    if (isHovered) {
      if (timerRef.current) clearInterval(timerRef.current);
      return;
    }

    startTimeRef.current = Date.now();
    const intervalMs = 50;

    timerRef.current = setInterval(() => {
      const elapsed = Date.now() - startTimeRef.current;
      const timeLeft = Math.max(0, remainingTimeRef.current - elapsed);
      const pct = (timeLeft / duration) * 100;
      setProgress(pct);

      if (timeLeft <= 0) {
        if (timerRef.current) clearInterval(timerRef.current);
        onDismiss(toast.id);
      }
    }, intervalMs);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      const elapsed = Date.now() - startTimeRef.current;
      remainingTimeRef.current = Math.max(0, remainingTimeRef.current - elapsed);
    };
  }, [isHovered, duration, onDismiss, toast.id]);

  const handleActionClick = () => {
    if (toast.actionId) {
      window.dispatchEvent(new CustomEvent('sshdesktop:toast-action', { detail: { actionId: toast.actionId, toastId: toast.id } }));
    }
    onDismiss(toast.id);
  };

  const getSeverityStyles = () => {
    switch (toast.type) {
      case 'error':
        return {
          border: 'border-rose-500/40',
          bg: isLight ? 'bg-rose-50/95 text-rose-950' : 'bg-[#2a131b]/98 text-rose-100',
          icon: <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />,
          progress: 'bg-rose-500',
          shadow: 'shadow-[0_15px_40px_rgba(244,63,94,0.25)]',
        };
      case 'warning':
        return {
          border: 'border-amber-500/40',
          bg: isLight ? 'bg-amber-50/95 text-amber-950' : 'bg-[#291e10]/98 text-amber-100',
          icon: <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />,
          progress: 'bg-amber-500',
          shadow: 'shadow-[0_15px_40px_rgba(245,158,11,0.25)]',
        };
      case 'success':
        return {
          border: 'border-emerald-500/40',
          bg: isLight ? 'bg-emerald-50/95 text-emerald-950' : 'bg-[#0f291e]/98 text-emerald-100',
          icon: <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />,
          progress: 'bg-emerald-500',
          shadow: 'shadow-[0_15px_40px_rgba(16,185,129,0.25)]',
        };
      default:
        return {
          border: 'border-blue-500/30',
          bg: isLight ? 'bg-slate-50/95 text-slate-900' : 'bg-[#181828]/98 text-gray-100',
          icon: <Info className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />,
          progress: 'bg-blue-500',
          shadow: 'shadow-[0_15px_40px_rgba(0,0,0,0.6)]',
        };
    }
  };

  const style = getSeverityStyles();

  return (
    <div
      role="alert"
      aria-live="polite"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className={`relative w-84 max-w-[calc(100vw-32px)] overflow-hidden rounded-2xl border backdrop-blur-2xl p-3.5 shadow-2xl transition-all duration-200 animate-in slide-in-from-right-4 fade-in ${style.border} ${style.bg} ${style.shadow}`}
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          {style.icon}
          <div className="min-w-0 flex-1 space-y-0.5">
            <h4 className="text-xs font-semibold tracking-tight truncate leading-tight">
              {toast.title}
            </h4>
            <p className="text-[11px] opacity-85 leading-relaxed line-clamp-3 select-text font-sans">
              {toast.message}
            </p>
            {toast.actionLabel && (
              <div className="pt-1.5">
                <button
                  type="button"
                  onClick={handleActionClick}
                  className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] font-semibold tracking-wide flex items-center space-x-1.5 transition-colors cursor-pointer border border-white/15"
                >
                  <span>{toast.actionLabel}</span>
                  <ExternalLink className="w-2.5 h-2.5" />
                </button>
              </div>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => onDismiss(toast.id)}
          className="text-gray-400 hover:text-white p-1 rounded-lg hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          title="Dismiss Alert"
          aria-label="Dismiss alert"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Ephemeral Progress Lifespan Indicator */}
      {duration > 0 && (
        <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-black/20 overflow-hidden">
          <div
            className={`h-full transition-all duration-75 ${style.progress}`}
            style={{ width: `${progress}%` }}
          />
        </div>
      )}
    </div>
  );
}

export default function AlertToastContainer() {
  const notifications = useNotificationStore(s => s.notifications);
  const dismissedToastIds = useNotificationStore(s => s.dismissedToastIds);
  const dismissToast = useNotificationStore(s => s.dismissToast);
  const theme = useSettingsStore(s => s.theme);
  const isLight = theme === 'light';

  const activeToasts = deriveActiveToasts(notifications, dismissedToastIds, 5);

  if (activeToasts.length === 0) return null;

  return (
    <div 
      aria-label="Notifications"
      className="fixed bottom-24 right-6 z-[9999999] flex flex-col space-y-2.5 pointer-events-auto select-none"
    >
      {activeToasts.map(toast => (
        <ToastCard
          key={toast.id}
          toast={toast}
          onDismiss={dismissToast}
          isLight={isLight}
        />
      ))}
    </div>
  );
}
