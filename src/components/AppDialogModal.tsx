import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  ShieldAlert,
  HelpCircle,
  X,
} from 'lucide-react';
import { useAppDialogStore } from '../lib/app-dialog';
import { useSettingsStore } from '../lib/store';

export default function AppDialogModal() {
  const current = useAppDialogStore((s) => s.current);
  const closeCurrent = useAppDialogStore((s) => s.closeCurrent);
  const theme = useSettingsStore((s) => s.theme);
  const [inputValue, setInputValue] = useState('');
  const confirmBtnRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const isLight =
    theme === 'light' ||
    (theme === 'auto' &&
      typeof window !== 'undefined' &&
      !window.matchMedia('(prefers-color-scheme: dark)').matches);

  useEffect(() => {
    if (!current) return;
    setInputValue(current.defaultValue || '');
    const timer = setTimeout(() => {
      if (current.kind === 'prompt' && inputRef.current) {
        inputRef.current.focus();
        inputRef.current.select();
      } else {
        confirmBtnRef.current?.focus();
      }
    }, 10);
    return () => clearTimeout(timer);
  }, [current]);

  useEffect(() => {
    if (!current) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeCurrent(current.kind === 'confirm' ? false : null);
      } else if (e.key === 'Enter' && current.kind !== 'prompt') {
        e.preventDefault();
        e.stopPropagation();
        closeCurrent(current.kind === 'confirm' ? true : undefined);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [current, closeCurrent]);

  if (!current || typeof document === 'undefined') return null;

  const cancelValue = current.kind === 'confirm' ? false : null;

  const handleConfirm = () => {
    if (current.kind === 'prompt') {
      closeCurrent(inputValue);
    } else if (current.kind === 'confirm') {
      closeCurrent(true);
    } else {
      closeCurrent(undefined);
    }
  };

  const renderIcon = () => {
    switch (current.variant) {
      case 'error':
      case 'danger':
        return (
          <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5 text-rose-400" />
          </div>
        );
      case 'warning':
        return (
          <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5 text-amber-400" />
          </div>
        );
      case 'success':
        return (
          <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5 text-emerald-400" />
          </div>
        );
      default:
        return (
          <div className="w-10 h-10 rounded-xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center shrink-0">
            {current.kind === 'confirm' || current.kind === 'prompt' ? (
              <HelpCircle className="w-5 h-5 text-blue-400" />
            ) : (
              <Info className="w-5 h-5 text-blue-400" />
            )}
          </div>
        );
    }
  };

  const confirmBtnStyle =
    current.variant === 'error' || current.variant === 'danger'
      ? 'bg-rose-600 hover:bg-rose-500 text-white shadow-rose-500/20'
      : current.variant === 'warning'
      ? 'bg-amber-600 hover:bg-amber-500 text-white shadow-amber-500/20'
      : current.variant === 'success'
      ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-500/20'
      : 'bg-blue-600 hover:bg-blue-500 text-white shadow-blue-500/20';

  return createPortal(
    <div
      className="fixed inset-0 z-[1000001] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-150"
      onClick={() => closeCurrent(cancelValue)}
      role="dialog"
      aria-modal="true"
      aria-labelledby="sshdesktop-app-dialog-title"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-md rounded-2xl border shadow-2xl overflow-hidden transition-all ${
          isLight
            ? 'bg-white border-slate-200 text-slate-900'
            : 'bg-[#181825] border-white/15 text-gray-100'
        }`}
      >
        <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3">
          <div className="flex items-start gap-3.5 min-w-0">
            {renderIcon()}
            <div className="min-w-0">
              <h3
                id="sshdesktop-app-dialog-title"
                className="text-sm font-semibold tracking-tight leading-snug"
              >
                {current.title}
              </h3>
              <p
                className={`mt-1.5 text-xs leading-relaxed whitespace-pre-wrap break-words select-text ${
                  isLight ? 'text-slate-600' : 'text-gray-300'
                }`}
              >
                {current.message}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => closeCurrent(cancelValue)}
            className={`p-1 rounded-lg transition-colors cursor-pointer shrink-0 ${
              isLight ? 'text-slate-400 hover:text-slate-700 hover:bg-slate-100' : 'text-gray-400 hover:text-white hover:bg-white/10'
            }`}
            aria-label="Close dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {current.kind === 'prompt' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleConfirm();
            }}
            className="px-5 pt-1 pb-2"
          >
            <input
              ref={inputRef}
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder={current.placeholder}
              className={`w-full px-3 py-2 text-xs rounded-xl border outline-none transition-all font-mono ${
                isLight
                  ? 'bg-slate-50 border-slate-300 text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20'
                  : 'bg-[#11111b] border-white/15 text-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20'
              }`}
            />
          </form>
        )}

        <div
          className={`flex items-center justify-end gap-2.5 px-5 py-3.5 mt-2 border-t ${
            isLight ? 'bg-slate-50 border-slate-200/80' : 'bg-[#11111b]/70 border-white/10'
          }`}
        >
          {current.kind !== 'alert' && (
            <button
              type="button"
              onClick={() => closeCurrent(cancelValue)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                isLight
                  ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                  : 'bg-white/5 border-white/10 text-gray-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              {current.cancelText}
            </button>
          )}
          <button
            ref={confirmBtnRef}
            type="button"
            onClick={handleConfirm}
            className={`px-4 py-1.5 rounded-xl text-xs font-semibold shadow-md transition-all cursor-pointer ${confirmBtnStyle}`}
          >
            {current.confirmText}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
