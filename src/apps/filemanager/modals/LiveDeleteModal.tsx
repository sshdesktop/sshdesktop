import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  Trash2, AlertTriangle, X, CheckCircle2, AlertCircle, Loader2, 
  Clock, Zap, Copy, Check, ChevronDown, ChevronUp, FileText, Folder
} from 'lucide-react';
import { listen } from '@tauri-apps/api/event';
import { sshExecStream, sftpDelete } from '../../../lib/tauri-bridge';
import { PortalModal } from '../../../components/PortalModal';

interface LiveDeleteModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeConnId: string;
  currentPath: string;
  items: string[];
  onSuccess: () => void;
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

function parseDeleteStreamLine(line: string): { type: 'item' | 'error' | 'info'; name?: string } {
  const trimmed = line.trim();
  if (!trimmed) return { type: 'info' };

  if (
    trimmed.includes('cannot remove') || 
    trimmed.includes('Permission denied') || 
    trimmed.toLowerCase().includes('error:')
  ) {
    return { type: 'error', name: trimmed };
  }

  // GNU rm -rfv output: "removed 'filename'" or "removed directory 'dirname'"
  const gnuMatch = trimmed.match(/^removed (?:directory )?'([^']+)'/);
  if (gnuMatch) {
    const full = gnuMatch[1];
    const base = full.split('/').filter(Boolean).pop() || full;
    return { type: 'item', name: base };
  }

  // Fallback: line starts with "removed " without quotes
  if (trimmed.startsWith('removed ')) {
    const rest = trimmed.replace(/^removed (?:directory )?/, '').replace(/^['"]|['"]$/g, '');
    const base = rest.split('/').filter(Boolean).pop() || rest;
    return { type: 'item', name: base };
  }

  return { type: 'info', name: trimmed };
}

export const LiveDeleteModal: React.FC<LiveDeleteModalProps> = ({
  isOpen,
  onClose,
  activeConnId,
  currentPath,
  items,
  onSuccess,
}) => {
  const [status, setStatus] = useState<'confirm' | 'deleting' | 'completed' | 'error'>('confirm');
  const [logLines, setLogLines] = useState<string[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [processedCount, setProcessedCount] = useState(0);
  const [currentDeletingItem, setCurrentDeletingItem] = useState<string | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [copiedLogs, setCopiedLogs] = useState(false);
  const [showLogs, setShowLogs] = useState(true);

  const logsEndRef = useRef<HTMLDivElement>(null);
  const streamIdRef = useRef<string>('');
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startTimeRef = useRef<number>(0);

  // Reset modal state when opened/closed
  useEffect(() => {
    if (!isOpen) {
      setStatus('confirm');
      setLogLines([]);
      setErrorMessage(null);
      setProcessedCount(0);
      setCurrentDeletingItem(null);
      setElapsedSeconds(0);
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }
    setStatus('confirm');
    setLogLines([]);
    setErrorMessage(null);
    setProcessedCount(0);
    setCurrentDeletingItem(null);
    setElapsedSeconds(0);
  }, [isOpen]);

  // Elapsed stopwatch timer
  useEffect(() => {
    if (status === 'deleting') {
      startTimeRef.current = Date.now();
      setElapsedSeconds(0);
      timerRef.current = setInterval(() => {
        setElapsedSeconds(Math.floor((Date.now() - startTimeRef.current) / 1000));
      }, 1000);
    } else {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    }
    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [status]);

  // Auto-scroll logs
  useEffect(() => {
    logsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logLines]);

  // Speed calculation (items/s)
  const speed = useMemo(() => {
    if (elapsedSeconds <= 0 || processedCount <= 0) return 0;
    return Math.max(1, Math.round(processedCount / elapsedSeconds));
  }, [elapsedSeconds, processedCount]);

  // Real-time progress percentage
  const displayTotal = Math.max(items.length, processedCount);
  const progressPercent = useMemo(() => {
    if (status === 'completed') return 100;
    if (status !== 'deleting') return 0;
    if (displayTotal === 0) return 10;
    // Keep between 5% and 95% while deleting, snaps to 100% on done
    return Math.min(95, Math.max(5, Math.round((processedCount / displayTotal) * 100)));
  }, [status, processedCount, displayTotal]);

  const handleCopyLogs = async () => {
    try {
      await navigator.clipboard.writeText(logLines.join('\n'));
      setCopiedLogs(true);
      setTimeout(() => setCopiedLogs(false), 2000);
    } catch {
      // Clipboard fallback
    }
  };

  const startLiveDeletion = async () => {
    if (items.length === 0) return;
    setStatus('deleting');
    setErrorMessage(null);
    setLogLines([`[START] Initiating live removal for ${items.length} item(s)...`]);
    setProcessedCount(0);
    setCurrentDeletingItem(items[0] || null);

    const streamId = `del-stream-${Date.now()}`;
    streamIdRef.current = streamId;

    let unlisten: (() => void) | null = null;
    try {
      unlisten = await listen<any>('exec-output', (event) => {
        const chunk = event.payload;
        if (chunk && chunk.stream_id === streamId) {
          if (chunk.data) {
            const rawLines = chunk.data.split(/\r?\n/).filter((l: string) => l.trim().length > 0);
            if (rawLines.length > 0) {
              setLogLines((prev) => [...prev, ...rawLines]);
              for (const line of rawLines) {
                const parsed = parseDeleteStreamLine(line);
                if (parsed.type === 'item' && parsed.name) {
                  setProcessedCount((prev) => prev + 1);
                  setCurrentDeletingItem(parsed.name);
                } else if (parsed.type === 'error') {
                  setErrorMessage(parsed.name || line);
                }
              }
            }
          }
          if (chunk.is_done) {
            unlisten?.();
            unlisten = null;
            if (chunk.exit_code === 0) {
              setStatus('completed');
              setProcessedCount(Math.max(items.length, processedCount));
              setLogLines((prev) => [...prev, `[SUCCESS] Successfully removed all ${items.length} item(s).`]);
              setTimeout(() => {
                onSuccess();
              }, 700);
            } else {
              setStatus('error');
              setErrorMessage(`Delete process finished with exit code ${chunk.exit_code}`);
            }
          }
        }
      });

      const cleanDir = currentPath === '/' ? '/' : currentPath.replace(/\/+$/, '');
      const escapedItems = items.map((it) => `'${it.replace(/'/g, "'\\''")}'`).join(' ');
      // Line-buffered streaming output with fallback to elevated sudo privilege if normal user lacks write permission
      const cmd = `cd '${cleanDir.replace(/'/g, "'\\''")}' && (stdbuf -oL -eL rm -rfv -- ${escapedItems} 2>&1 || rm -rfv -- ${escapedItems} 2>&1 || sudo -n rm -rfv -- ${escapedItems} 2>&1)`;

      await sshExecStream(activeConnId, cmd, streamId);
    } catch (err: any) {
      console.warn('Stream delete error, falling back to sftpDelete:', err);
      try {
        for (const name of items) {
          const targetPath = name.startsWith('/') 
            ? name 
            : (currentPath === '/' ? `/${name}` : `${currentPath}/${name}`);
          const baseName = name.split('/').filter(Boolean).pop() || name;
          setCurrentDeletingItem(baseName);
          setLogLines((prev) => [...prev, `Deleting: ${targetPath}`]);
          await sftpDelete(activeConnId, targetPath);
          setProcessedCount((prev) => prev + 1);
        }
        setStatus('completed');
        setLogLines((prev) => [...prev, `[SUCCESS] Deleted ${items.length} item(s).`]);
        setTimeout(() => {
          onSuccess();
        }, 700);
      } catch (fallbackErr: any) {
        setStatus('error');
        setErrorMessage(String(fallbackErr?.message || fallbackErr));
      }
    }
  };

  if (!isOpen) return null;

  return (
    <PortalModal isOpen={isOpen} onClose={status === 'deleting' ? undefined : onClose}>
      <div className="bg-[#181825] border border-white/15 rounded-3xl w-[94vw] max-w-xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh] animate-in zoom-in-95 duration-200 select-none">
        {/* Modal Top Header */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between bg-[#14141e]/90 shrink-0">
          <div className="flex items-center space-x-3 min-w-0">
            <div className="w-9 h-9 rounded-2xl bg-rose-500/20 text-rose-400 border border-rose-500/30 flex items-center justify-center shrink-0 shadow-md">
              <Trash2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-white tracking-wide truncate">
                {status === 'confirm'
                  ? 'Permanently Delete Items'
                  : status === 'deleting'
                  ? 'Deleting Items Live'
                  : status === 'completed'
                  ? 'Deletion Complete'
                  : 'Deletion Stopped'}
              </h3>
              <p className="text-xs text-gray-400 font-mono truncate">
                {items.length} {items.length === 1 ? 'item' : 'items'} in {currentPath}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={status === 'deleting'}
            className="text-gray-400 hover:text-white p-1.5 rounded-xl hover:bg-white/5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 space-y-4 flex-1 overflow-y-auto">
          {/* Confirmation Step */}
          {status === 'confirm' && (
            <div className="space-y-4">
              <div className="bg-rose-500/10 border border-rose-500/25 rounded-2xl p-4 flex items-start space-x-3 text-xs text-rose-200 shadow-inner">
                <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-bold text-rose-100 text-sm">Irreversible Action Warning</div>
                  <div className="text-[11px] text-rose-200/90 leading-relaxed">
                    This will permanently delete the following <strong className="text-white underline">{items.length} item(s)</strong> from the remote server. 
                    This action cannot be undone. Are you sure you want to proceed?
                  </div>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-gray-300">Target Items to Remove:</label>
                  <span className="text-[11px] font-mono text-gray-400 bg-white/5 px-2 py-0.5 rounded-md">
                    {items.length} selected
                  </span>
                </div>
                <div className="max-h-44 overflow-y-auto bg-[#11111b] rounded-2xl border border-white/10 p-2.5 space-y-1 font-mono text-xs scrollbar-thin">
                  {items.map((rawPath) => {
                    const baseName = rawPath.split('/').filter(Boolean).pop() || rawPath;
                    const isDir = !rawPath.includes('.');
                    return (
                      <div
                        key={rawPath}
                        className="flex items-center space-x-2 text-gray-300 px-2 py-1 rounded-lg hover:bg-white/5 transition-colors"
                      >
                        {isDir ? (
                          <Folder className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                        ) : (
                          <FileText className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                        )}
                        <span className="truncate flex-1 font-medium">{baseName}</span>
                        {rawPath.includes('/') && (
                          <span className="text-[10px] text-gray-500 truncate max-w-[140px] hidden sm:inline">
                            {rawPath}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Running / Live Progress View */}
          {(status === 'deleting' || status === 'completed' || status === 'error') && (
            <div className="space-y-4">
              {/* Status & Live Metrics Header */}
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-2.5">
                  {status === 'deleting' && <Loader2 className="w-4 h-4 text-rose-400 animate-spin" />}
                  {status === 'completed' && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
                  {status === 'error' && <AlertCircle className="w-4 h-4 text-rose-400" />}
                  <span className="text-xs font-bold text-white">
                    {status === 'deleting'
                      ? 'Deleting files & directories live...'
                      : status === 'completed'
                      ? 'All items deleted successfully'
                      : 'Deletion encountered errors'}
                  </span>
                </div>
                <div className="flex items-center space-x-3 text-xs font-mono text-gray-400">
                  <span className="flex items-center space-x-1" title="Elapsed Time">
                    <Clock className="w-3.5 h-3.5 text-rose-400" />
                    <span>{formatDuration(elapsedSeconds)}</span>
                  </span>
                  {speed > 0 && (
                    <span className="flex items-center space-x-1 text-amber-400 font-semibold" title="Deletion Speed">
                      <Zap className="w-3 h-3" />
                      <span>{speed} items/s</span>
                    </span>
                  )}
                </div>
              </div>

              {/* Enterprise Animated Progress Bar */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="text-gray-400">
                    Deleted: <strong className="text-white">{processedCount}</strong>
                    {displayTotal ? ` / ${displayTotal} items` : ' items'}
                  </span>
                  <span className={`font-bold ${status === 'completed' ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {progressPercent}%
                  </span>
                </div>
                <div className="h-2.5 w-full bg-[#11111b] border border-white/10 rounded-full overflow-hidden p-0.5">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      status === 'completed'
                        ? 'bg-gradient-to-r from-emerald-500 to-teal-400 shadow-sm shadow-emerald-500/50'
                        : status === 'error'
                        ? 'bg-rose-500'
                        : 'bg-gradient-to-r from-rose-600 via-red-500 to-amber-500 shadow-sm shadow-rose-500/50 animate-pulse'
                    }`}
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              </div>

              {/* Active Deleting Item Pill */}
              {currentDeletingItem && status === 'deleting' && (
                <div className="px-3 py-1.5 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center space-x-2 text-xs text-rose-300 font-mono truncate">
                  <Loader2 className="w-3.5 h-3.5 text-rose-400 animate-spin shrink-0" />
                  <span className="text-gray-400 shrink-0">Deleting:</span>
                  <span className="truncate text-white font-medium">{currentDeletingItem}</span>
                </div>
              )}

              {/* Real-time Stream Console */}
              <div className="border border-white/10 rounded-2xl bg-[#11111b] overflow-hidden flex flex-col">
                <div className="px-3.5 py-2 bg-white/[0.03] border-b border-white/10 flex items-center justify-between text-xs">
                  <div className="flex items-center space-x-2 text-gray-300 font-medium">
                    <span className={`w-2 h-2 rounded-full ${status === 'deleting' ? 'bg-rose-400 animate-pulse' : 'bg-emerald-400'}`} />
                    <span>Real-time Stream Console</span>
                    <span className="text-[10px] text-gray-500 font-mono">({logLines.length} lines)</span>
                  </div>
                  <div className="flex items-center space-x-1.5">
                    <button
                      type="button"
                      onClick={handleCopyLogs}
                      className="px-2 py-0.5 rounded-md bg-white/5 hover:bg-white/15 text-gray-300 text-[11px] font-mono flex items-center space-x-1 cursor-pointer transition-colors"
                      title="Copy stream logs"
                    >
                      {copiedLogs ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedLogs ? 'Copied' : 'Copy'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowLogs((v) => !v)}
                      className="p-1 rounded-md bg-white/5 hover:bg-white/15 text-gray-400 hover:text-white cursor-pointer transition-colors"
                      title={showLogs ? 'Collapse console' : 'Expand console'}
                    >
                      {showLogs ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                {showLogs && (
                  <div className="p-3 font-mono text-[11px] text-gray-300 max-h-48 overflow-y-auto flex flex-col space-y-1 select-text scrollbar-thin">
                    {logLines.length === 0 ? (
                      <div className="text-gray-500 italic py-2">Awaiting stream execution...</div>
                    ) : (
                      logLines.map((line, idx) => (
                        <div
                          key={idx}
                          className={`break-all ${
                            line.startsWith('[SUCCESS]')
                              ? 'text-emerald-400 font-bold'
                              : line.startsWith('[START]')
                              ? 'text-blue-400 font-medium'
                              : line.toLowerCase().includes('error') || line.includes('cannot remove') || line.includes('Permission denied')
                              ? 'text-rose-400 font-medium'
                              : line.startsWith('removed ')
                              ? 'text-gray-300'
                              : 'text-gray-400'
                          }`}
                        >
                          {line}
                        </div>
                      ))
                    )}
                    <div ref={logsEndRef} />
                  </div>
                )}
              </div>

              {/* Error Banner */}
              {errorMessage && (
                <div className="bg-rose-500/10 border border-rose-500/30 rounded-2xl p-3 flex items-start space-x-2.5 text-rose-300 text-xs shadow-inner">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                  <div>
                    <div className="font-semibold text-rose-200">Deletion Notice</div>
                    <div className="text-[11px] opacity-90 mt-0.5">{errorMessage}</div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-5 py-3.5 border-t border-white/10 flex items-center justify-end space-x-2.5 bg-[#14141e]/90 shrink-0">
          {status === 'confirm' && (
            <>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs text-gray-400 hover:text-white rounded-xl hover:bg-white/5 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={startLiveDeletion}
                className="px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-500 rounded-xl transition-colors shadow-lg shadow-rose-600/30 flex items-center space-x-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Permanently</span>
              </button>
            </>
          )}

          {status === 'deleting' && (
            <div className="text-xs text-gray-400 italic flex items-center space-x-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-400" />
              <span>Deleting in progress...</span>
            </div>
          )}

          {(status === 'completed' || status === 'error') && (
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-white bg-white/10 hover:bg-white/15 rounded-xl transition-colors cursor-pointer"
            >
              Close
            </button>
          )}
        </div>
      </div>
    </PortalModal>
  );
};
