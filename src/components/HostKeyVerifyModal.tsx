import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Loader2, ShieldCheck, X } from 'lucide-react';
import { useHostKeyVerifyStore } from '../lib/host-key-verify';

export default function HostKeyVerifyModal() {
  const current = useHostKeyVerifyStore((s) => s.current);
  const isSubmitting = useHostKeyVerifyStore((s) => s.isSubmitting);
  const errorMessage = useHostKeyVerifyStore((s) => s.errorMessage);
  const trustCurrent = useHostKeyVerifyStore((s) => s.trustCurrent);
  const cancelCurrent = useHostKeyVerifyStore((s) => s.cancelCurrent);

  useEffect(() => {
    if (!current) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) {
        e.preventDefault();
        e.stopPropagation();
        cancelCurrent();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [current, isSubmitting, cancelCurrent]);

  if (!current || typeof document === 'undefined') return null;

  const { host, port, verify } = current;
  const isChanged = verify.status === 'changed';
  const canTrust =
    verify.status === 'not_found' &&
    Boolean(verify.key_type) &&
    Boolean(verify.raw_public_key_b64);

  return createPortal(
    <div
      className="fixed inset-0 z-[1000001] bg-black/75 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-labelledby="global-host-key-verify-title"
      onClick={() => {
        if (!isSubmitting) cancelCurrent();
      }}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-[#111827] border border-white/15 shadow-2xl overflow-hidden text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className={`px-5 py-4 border-b border-white/10 flex items-center justify-between ${
            isChanged ? 'bg-red-500/15' : 'bg-amber-500/10'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                isChanged
                  ? 'bg-red-500/20 text-red-400'
                  : 'bg-amber-500/20 text-amber-400'
              }`}
            >
              {isChanged ? <AlertTriangle size={18} /> : <ShieldCheck size={18} />}
            </div>
            <div className="min-w-0">
              <h3
                id="global-host-key-verify-title"
                className="text-sm font-bold text-white truncate"
              >
                {isChanged
                  ? 'SECURITY WARNING: Host Key Changed!'
                  : 'Verify Remote Host Identity'}
              </h3>
              <p className="text-[11px] text-white/60 font-mono truncate">
                {host}:{port}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={cancelCurrent}
            className="text-white/40 hover:text-white transition-colors disabled:opacity-40"
            title="Cancel"
          >
            <X size={16} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {isChanged ? (
            <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-200 leading-relaxed">
              <p className="font-bold text-red-300 mb-1">
                POSSIBLE MAN-IN-THE-MIDDLE ATTACK!
              </p>
              The remote host identification for{' '}
              <span className="font-mono font-bold text-white">{host}</span> has
              changed. If this server was recently rebuilt, remove its old entry
              from <span className="font-mono text-white">~/.ssh/known_hosts</span>{' '}
              manually before connecting.
            </div>
          ) : !canTrust ? (
            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 leading-relaxed">
              {verify.message ||
                'Host key verification requires manual inspection of known_hosts.'}
            </div>
          ) : (
            <p className="text-xs text-white/75 leading-relaxed">
              The authenticity of host{' '}
              <span className="font-mono font-bold text-white">{host}</span>{' '}
              cannot be established yet. Verify the SSH fingerprint below and
              confirm to add it to{' '}
              <span className="font-mono text-white">~/.ssh/known_hosts</span>.
            </p>
          )}

          <div className="p-3 rounded-xl bg-black/50 border border-white/10 space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-white/45 uppercase font-bold tracking-wider">
                Algorithm
              </span>
              <span className="font-mono text-cyan-300 font-semibold">
                {verify.key_type || 'Unknown'}
              </span>
            </div>
            <div>
              <div className="text-[10px] text-white/45 uppercase font-bold tracking-wider mb-1">
                {isChanged ? 'Presented SHA256 Fingerprint' : 'SHA256 Fingerprint'}
              </div>
              <div className="font-mono text-[11px] text-emerald-300 break-all bg-black/40 p-2 rounded-lg border border-white/5 select-all">
                {verify.fingerprint_sha256 || 'Unavailable'}
              </div>
            </div>
            {isChanged && verify.known_fingerprint_sha256 && (
              <div>
                <div className="text-[10px] text-red-400/80 uppercase font-bold tracking-wider mb-1">
                  Previously Known ({verify.known_key_type || 'Unknown'})
                </div>
                <div className="font-mono text-[11px] text-red-300/80 break-all bg-red-950/30 p-2 rounded-lg border border-red-500/20">
                  {verify.known_fingerprint_sha256}
                </div>
              </div>
            )}
          </div>

          {errorMessage && (
            <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/30 text-[11px] text-red-200">
              {errorMessage}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={cancelCurrent}
              className="px-4 py-2 rounded-lg text-xs font-medium text-white/70 hover:text-white hover:bg-white/10 transition-all disabled:opacity-40"
            >
              {isChanged ? 'Abort Connection' : 'Cancel'}
            </button>
            {canTrust && (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => void trustCurrent()}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-500/20 transition-all flex items-center gap-1.5 disabled:opacity-60"
              >
                {isSubmitting ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <ShieldCheck size={14} />
                )}
                {isSubmitting ? 'Saving...' : 'Trust & Connect'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
