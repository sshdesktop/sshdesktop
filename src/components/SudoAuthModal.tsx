import React, { useState, useEffect } from 'react';
import { ShieldCheck, X, Key, Lock, Eye, EyeOff, Loader2, AlertTriangle, Sparkles } from 'lucide-react';
import { PortalModal } from './PortalModal';
import { useUserPrivilege } from '../lib/permissions';

interface SudoAuthModalProps {
  isOpen?: boolean;
  onClose?: () => void;
  actionName?: string;
  appName?: string;
  onSuccess?: () => void;
  onCancel?: () => void;
}

export default function SudoAuthModal({
  isOpen: propsIsOpen,
  onClose: propsOnClose,
  actionName: propsActionName,
  appName: propsAppName,
  onSuccess: propsOnSuccess,
  onCancel: propsOnCancel,
}: SudoAuthModalProps = {}) {
  const { authenticateSudo, username, hasSudo, sudoType, isSudoAuthenticated, isRoot } = useUserPrivilege();

  const [isOpen, setIsOpen] = useState(Boolean(propsIsOpen));
  const [actionName, setActionName] = useState(propsActionName || 'General Administrator Operations');
  const [appName, setAppName] = useState(propsAppName || 'System Privileges');
  const [onSuccessCallback, setOnSuccessCallback] = useState<(() => void) | undefined>(propsOnSuccess);
  const [onCancelCallback, setOnCancelCallback] = useState<(() => void) | undefined>(propsOnCancel);

  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberInProfile, setRememberInProfile] = useState(true);
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [shake, setShake] = useState(false);

  // Sync with props
  useEffect(() => {
    if (propsIsOpen !== undefined) {
      setIsOpen(propsIsOpen);
    }
    if (propsActionName) setActionName(propsActionName);
    if (propsAppName) setAppName(propsAppName);
    if (propsOnSuccess) setOnSuccessCallback(() => propsOnSuccess);
    if (propsOnCancel) setOnCancelCallback(() => propsOnCancel);
  }, [propsIsOpen, propsActionName, propsAppName, propsOnSuccess, propsOnCancel]);

  // Listen to window event 'sshdesktop:open-sudo-auth'
  useEffect(() => {
    const handleOpenEvent = (e: any) => {
      const detail = e.detail || {};
      setActionName(detail.actionName || 'Administrator Operation');
      if (detail.appName) setAppName(detail.appName);
      setOnSuccessCallback(() => detail.onSuccess);
      setOnCancelCallback(() => detail.onCancel);
      setPassword('');
      setAuthError(null);
      setIsOpen(true);
    };

    window.addEventListener('sshdesktop:open-sudo-auth', handleOpenEvent);
    return () => window.removeEventListener('sshdesktop:open-sudo-auth', handleOpenEvent);
  }, []);

  const closeModalOnly = () => {
    setIsOpen(false);
    setPassword('');
    setAuthError(null);
    if (propsOnClose) {
      propsOnClose();
    }
  };

  const handleClose = () => {
    closeModalOnly();
    if (onCancelCallback) {
      onCancelCallback();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim()) return;

    setIsAuthenticating(true);
    setAuthError(null);
    try {
      await authenticateSudo(password.trim(), rememberInProfile);
      setIsAuthenticating(false);
      const cb = onSuccessCallback;
      setOnSuccessCallback(undefined);
      setOnCancelCallback(undefined);
      closeModalOnly();
      if (cb) {
        cb();
      }
    } catch (err: any) {
      setIsAuthenticating(false);
      setAuthError(err?.message || 'Incorrect sudo password. Verification failed.');
      setShake(true);
      setTimeout(() => setShake(false), 500);
    }
  };

  if (!isOpen) return null;

  return (
    <PortalModal isOpen={isOpen} onClose={handleClose}>
      <div 
        className={`w-full max-w-md overflow-hidden rounded-2xl border border-amber-500/40 bg-zinc-900 text-zinc-100 shadow-2xl animate-in zoom-in-95 duration-150 ${shake ? 'animate-shake' : ''}`}
        role="dialog"
        aria-modal="true"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-800 bg-amber-500/10 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-amber-500/20 text-amber-400 border border-amber-500/30 shadow-inner">
              <Key className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                <span>Authorize Administrator Privileges</span>
              </h3>
              <p className="text-[11px] text-zinc-400 font-mono">
                Host Account: <span className="text-amber-300 font-semibold">{username}</span>
              </p>
            </div>
          </div>
          <button
            onClick={handleClose}
            className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 space-y-4 text-xs text-zinc-300">
          <div className="rounded-xl border border-amber-500/20 bg-amber-950/20 p-3.5 flex items-start gap-3">
            <Sparkles className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <span className="font-semibold text-amber-200">
                {appName}: {actionName}
              </span>
              <p className="text-[11.5px] text-zinc-300 leading-relaxed">
                Enter your Linux account password for <strong className="text-white">{username}</strong> to grant temporary sudo privileges for root operations (services, firewall, packages, files).
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-zinc-300 flex items-center justify-between">
                <span>Password for {username}:</span>
                <span className="text-[10px] text-emerald-400 font-mono flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3" />
                  <span>Sudo -S Elevation</span>
                </span>
              </label>

              <div className="relative">
                <div className="absolute left-3 top-2.5 text-zinc-500">
                  <Lock className="w-3.5 h-3.5" />
                </div>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoFocus
                  placeholder="SSH Linux user password..."
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full bg-zinc-950/80 border border-zinc-700/80 focus:border-amber-500 rounded-xl pl-9 pr-10 py-2.5 text-xs text-white placeholder-zinc-500 font-mono focus:outline-none transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-3 text-zinc-500 hover:text-zinc-200 transition-colors cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>

              {authError && (
                <div className="p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-300 text-[11px] flex items-center space-x-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>{authError}</span>
                </div>
              )}
            </div>

            <div className="flex items-center space-x-2 pt-0.5">
              <input
                type="checkbox"
                id="remember-sudo-session-pwd"
                checked={rememberInProfile}
                onChange={(e) => setRememberInProfile(e.target.checked)}
                className="w-3.5 h-3.5 rounded border-zinc-700 bg-zinc-950 text-amber-500 focus:ring-0 cursor-pointer"
              />
              <label htmlFor="remember-sudo-session-pwd" className="text-[11px] text-zinc-400 cursor-pointer select-none">
                Remember password in server profile (encrypted in OS keychain)
              </label>
            </div>

            {/* Actions */}
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-800">
              <button
                type="button"
                onClick={handleClose}
                disabled={isAuthenticating}
                className="rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 px-4 py-2 text-xs font-medium transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isAuthenticating || !password.trim()}
                className="rounded-xl bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-zinc-950 px-4 py-2 text-xs font-semibold shadow-md flex items-center space-x-1.5 transition-all cursor-pointer disabled:opacity-50"
              >
                {isAuthenticating ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Authenticating...</span>
                  </>
                ) : (
                  <>
                    <Key className="w-3.5 h-3.5" />
                    <span>Unlock Administrator Privileges</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      </div>
    </PortalModal>
  );
}
