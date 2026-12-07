import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Archive,
  PackageOpen,
  X,
  CheckCircle2,
  AlertCircle,
  Loader2,
  FileText,
  ArrowRight,
  Clock,
  Zap,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  RotateCcw
} from 'lucide-react';
import { listen } from '@tauri-apps/api/event';
import { sshExecStream, sshExec } from '../../../lib/tauri-bridge';
import { PortalModal } from '../../../components/PortalModal';

export interface LiveArchiveModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeConnId: string;
  mode: 'compress' | 'extract';
  archiveType?: 'tar.gz' | 'zip';
  currentPath: string;
  items?: string[]; // for compress
  targetArchive?: string; // for extract
  existingNames?: string[]; // to calculate 1.zip, 1(1).zip, 1(2).zip
  onSuccess: (outputName: string) => void;
}

/**
 * Generate available archive name with auto-incrementing collision handling:
 * e.g. 1.zip -> 1(1).zip -> 1(2).zip
 */
export function getAvailableArchiveName(
  stem: string,
  ext: string,
  existingNames: string[] = []
): string {
  const cleanStem = stem.trim() || 'archive';
  const initialName = `${cleanStem}${ext}`;
  if (!existingNames.includes(initialName)) {
    return initialName;
  }
  let counter = 1;
  while (existingNames.includes(`${cleanStem}(${counter})${ext}`)) {
    counter++;
  }
  return `${cleanStem}(${counter})${ext}`;
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

function parseArchiveStreamLine(line: string): { type: 'item' | 'info' | 'error'; name?: string } {
  const trimmed = line.trim();
  if (!trimmed) return { type: 'info' };

  // zip: "adding: folder/file.txt (deflated 65%)"
  if (trimmed.startsWith('adding:')) {
    const file = trimmed.replace(/^adding:\s*/, '').replace(/\s*\([^)]*\)$/, '').trim();
    return { type: 'item', name: file };
  }
  // unzip: "inflating: folder/file.txt"
  if (trimmed.startsWith('inflating:')) {
    const file = trimmed.replace(/^inflating:\s*/, '').trim();
    return { type: 'item', name: file };
  }
  // unzip creating dir: "creating: folder/"
  if (trimmed.startsWith('creating:')) {
    const dir = trimmed.replace(/^creating:\s*/, '').trim();
    return { type: 'item', name: dir };
  }
  // tar -v: "x path/to/file" or "a path/to/file"
  if (/^[xa]\s+/.test(trimmed)) {
    return { type: 'item', name: trimmed.replace(/^[xa]\s+/, '').trim() };
  }
  // tar without letter: standard file path
  if (!trimmed.includes(' ') && trimmed.includes('/')) {
    return { type: 'item', name: trimmed };
  }
  if (trimmed.toLowerCase().includes('error') || trimmed.toLowerCase().includes('cannot open')) {
    return { type: 'error', name: trimmed };
  }
  return { type: 'info', name: trimmed };
}

export const LiveArchiveModal: React.FC<LiveArchiveModalProps> = ({
  isOpen,
  onClose,
  activeConnId,
  mode,
  archiveType = 'zip',
  currentPath,
  items = [],
  targetArchive,
  existingNames = [],
  onSuccess,
}) => {
  const [archiveFormat, setArchiveFormat] = useState<'tar.gz' | 'zip'>(archiveType);
  const [archiveNameInput, setArchiveNameInput] = useState('');
  const [status, setStatus] = useState<'idle' | 'running' | 'completed' | 'error'>('idle');
  const [logLines, setLogLines] = useState<string[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Live progress metrics
  const [processedCount, setProcessedCount] = useState(0);
  const [totalFiles, setTotalFiles] = useState<number | null>(null);
  const [currentFile, setCurrentFile] = useState<string>('');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [copiedLogs, setCopiedLogs] = useState(false);
  const [showLogs, setShowLogs] = useState(true);

  const logsEndRef = useRef<HTMLDivElement>(null);
  const streamIdRef = useRef<string>('');
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startTimeRef = useRef<number>(0);

  // Calculate default auto-incremented archive name
  const computeDefaultName = useCallback(
    (format: 'tar.gz' | 'zip') => {
      const ext = format === 'tar.gz' ? '.tar.gz' : '.zip';
      const defaultStem = items.length === 1 ? items[0].replace(/\.[^/.]+$/, '') : 'archive';
      return getAvailableArchiveName(defaultStem, ext, existingNames);
    },
    [items, existingNames]
  );

  // Check if current input exists in destination directory
  const currentNameConflict = useMemo(() => {
    if (mode !== 'compress' || !archiveNameInput.trim()) return null;
    const name = archiveNameInput.trim();
    if (existingNames.includes(name)) {
      const stem = name.replace(/(\.tar\.gz|\.zip|\.tgz|\.tar)$/i, '');
      const ext = archiveFormat === 'tar.gz' ? '.tar.gz' : '.zip';
      const alternative = getAvailableArchiveName(stem, ext, existingNames);
      return { existing: name, alternative };
    }
    return null;
  }, [mode, archiveNameInput, existingNames, archiveFormat]);

  // Elapsed time stopwatch
  useEffect(() => {
    if (status === 'running') {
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

  // Reset and initialize on open
  useEffect(() => {
    if (!isOpen) {
      setStatus('idle');
      setLogLines([]);
      setErrorMessage(null);
      setProcessedCount(0);
      setTotalFiles(null);
      setCurrentFile('');
      setElapsedSeconds(0);
      return;
    }

    if (mode === 'compress') {
      const initialName = computeDefaultName(archiveFormat);
      setArchiveNameInput(initialName);
      setStatus('idle');
      setProcessedCount(0);
      setTotalFiles(null);
      setCurrentFile('');
    } else {
      // Auto-start extract
      startExtraction();
    }
  }, [isOpen, mode]);

  // When switching archive format, re-evaluate extension and auto-name
  const handleFormatChange = (newFormat: 'tar.gz' | 'zip') => {
    setArchiveFormat(newFormat);
    const stem = archiveNameInput.replace(/(\.tar\.gz|\.zip|\.tgz|\.tar)$/i, '') || 'archive';
    const ext = newFormat === 'tar.gz' ? '.tar.gz' : '.zip';
    setArchiveNameInput(getAvailableArchiveName(stem, ext, existingNames));
  };

  useEffect(() => {
    if (showLogs) {
      logsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [logLines, showLogs]);

  // Calculate live speed and ETA
  const speed = useMemo(() => {
    if (elapsedSeconds <= 0 || processedCount <= 0) return 0;
    return parseFloat((processedCount / elapsedSeconds).toFixed(1));
  }, [elapsedSeconds, processedCount]);

  const eta = useMemo(() => {
    if (!totalFiles || totalFiles <= processedCount || speed <= 0) return null;
    const remaining = totalFiles - processedCount;
    const sec = Math.ceil(remaining / speed);
    return formatDuration(sec);
  }, [totalFiles, processedCount, speed]);

  const progressPercent = useMemo(() => {
    if (status === 'completed') return 100;
    if (totalFiles && totalFiles > 0) {
      return Math.min(99, Math.max(1, Math.round((processedCount / totalFiles) * 100)));
    }
    if (processedCount > 0) {
      // Unknown total: dynamic asymptotic progress up to 95%
      return Math.min(95, Math.round(100 * (1 - Math.exp(-processedCount / 40))));
    }
    return status === 'running' ? 3 : 0;
  }, [status, totalFiles, processedCount]);

  // Copy logs handler
  const handleCopyLogs = () => {
    if (logLines.length > 0) {
      navigator.clipboard.writeText(logLines.join('\n'));
      setCopiedLogs(true);
      setTimeout(() => setCopiedLogs(false), 2000);
    }
  };

  // ─── START COMPRESSION ──────────────────────────────────────────────
  const startCompression = async () => {
    if (!archiveNameInput.trim() || items.length === 0) return;
    setStatus('running');
    setErrorMessage(null);
    setLogLines([`[INIT] Starting compression (${archiveFormat}) for ${items.length} item(s)...`]);
    setProcessedCount(0);
    setCurrentFile('');

    const cleanDir = currentPath === '/' ? '/' : currentPath.replace(/\/+$/, '');
    const escapedItems = items.map((it) => `'${it.replace(/'/g, "'\\''")}'`).join(' ');
    const escapedOutput = `'${archiveNameInput.trim().replace(/'/g, "'\\''")}'`;

    // 1. Quick background estimate of total items to archive
    const countCmd = `cd '${cleanDir.replace(/'/g, "'\\''")}' && find ${escapedItems} 2>/dev/null | wc -l`;
    sshExec(activeConnId, countCmd).then((res) => {
      const count = parseInt(res.stdout.trim(), 10);
      if (!isNaN(count) && count > 0) {
        setTotalFiles(count);
      }
    }).catch(() => {});

    const streamId = `arch-comp-${Date.now()}`;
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
                const parsed = parseArchiveStreamLine(line);
                if (parsed.type === 'item' && parsed.name) {
                  setProcessedCount((prev) => prev + 1);
                  setCurrentFile(parsed.name);
                }
              }
            }
          }
          if (chunk.is_done) {
            unlisten?.();
            unlisten = null;
            if (chunk.exit_code === 0) {
              setStatus('completed');
              setLogLines((prev) => [...prev, `[SUCCESS] Created archive: ${archiveNameInput.trim()}`]);
              setTimeout(() => {
                onSuccess(archiveNameInput.trim());
              }, 700);
            } else {
              setStatus('error');
              setErrorMessage(`Compression exited with error code ${chunk.exit_code}`);
            }
          }
        }
      });

      // Robust compression with unbuffered live progress and bulletproof fallback
      let cmd = '';
      if (archiveFormat === 'tar.gz') {
        cmd = `cd '${cleanDir.replace(/'/g, "'\\''")}' && (stdbuf -oL -eL tar -czvf ${escapedOutput} -- ${escapedItems} 2>&1 || tar -czvf ${escapedOutput} -- ${escapedItems} 2>&1)`;
      } else {
        const pyZipScript = `python3 -u -c "
import sys, os, zipfile
out = sys.argv[1]
items = sys.argv[2:]
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
    for it in items:
        if os.path.isdir(it):
            for root, dirs, files in os.walk(it):
                for f in files:
                    p = os.path.join(root, f)
                    z.write(p, p)
                    print(f'adding: {p}', flush=True)
        elif os.path.exists(it):
            z.write(it, it)
            print(f'adding: {it}', flush=True)
" ${escapedOutput} ${escapedItems}`;

        cmd = `cd '${cleanDir.replace(/'/g, "'\\''")}' && (command -v zip >/dev/null 2>&1 && stdbuf -oL -eL zip -rv ${escapedOutput} -- ${escapedItems} 2>&1 || (command -v zip >/dev/null 2>&1 && zip -rv ${escapedOutput} -- ${escapedItems} 2>&1) || ${pyZipScript})`;
      }

      await sshExecStream(activeConnId, cmd, streamId);
    } catch (err: any) {
      console.warn('Stream compression error, falling back to direct exec:', err);
      try {
        const fallbackCmd = archiveFormat === 'tar.gz'
          ? `cd '${cleanDir.replace(/'/g, "'\\''")}' && tar -czvf ${escapedOutput} -- ${escapedItems} 2>&1`
          : `cd '${cleanDir.replace(/'/g, "'\\''")}' && (command -v zip >/dev/null 2>&1 && zip -rv ${escapedOutput} -- ${escapedItems} 2>&1 || python3 -m zipfile -c ${escapedOutput} ${escapedItems})`;
        const res = await sshExec(activeConnId, fallbackCmd);
        if (res.exit_code === 0) {
          setStatus('completed');
          setLogLines((prev) => [...prev, `[SUCCESS] Created archive: ${archiveNameInput.trim()}`]);
          setTimeout(() => {
            onSuccess(archiveNameInput.trim());
          }, 700);
        } else {
          setStatus('error');
          setErrorMessage(res.stderr || res.stdout || 'Compression failed');
        }
      } catch (fallbackErr: any) {
        setStatus('error');
        setErrorMessage(String(fallbackErr?.message || fallbackErr));
      }
    }
  };

  // ─── START EXTRACTION ──────────────────────────────────────────────
  const startExtraction = async () => {
    if (!targetArchive) return;
    setStatus('running');
    setErrorMessage(null);
    setLogLines([`[INIT] Extracting archive: ${targetArchive}...`]);
    setProcessedCount(0);
    setCurrentFile('');

    const cleanDest = currentPath === '/' ? '/' : currentPath.replace(/\/+$/, '');
    const fullArchive = currentPath === '/' ? `/${targetArchive}` : `${currentPath}/${targetArchive}`;
    const escapedArch = `'${fullArchive.replace(/'/g, "'\\''")}'`;
    const escapedDest = `'${cleanDest.replace(/'/g, "'\\''")}'`;
    const lower = targetArchive.toLowerCase();

    // 1. Quick background estimate of total files inside archive
    const isZip = lower.endsWith('.zip');
    const inspectCmd = isZip
      ? `unzip -l ${escapedArch} 2>/dev/null | tail -n 1 | awk '{print $2}'`
      : `tar -tf ${escapedArch} 2>/dev/null | wc -l`;
    sshExec(activeConnId, inspectCmd).then((res) => {
      const count = parseInt(res.stdout.trim(), 10);
      if (!isNaN(count) && count > 0) {
        setTotalFiles(count);
      }
    }).catch(() => {});

    const streamId = `arch-ext-${Date.now()}`;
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
                const parsed = parseArchiveStreamLine(line);
                if (parsed.type === 'item' && parsed.name) {
                  setProcessedCount((prev) => prev + 1);
                  setCurrentFile(parsed.name);
                }
              }
            }
          }
          if (chunk.is_done) {
            unlisten?.();
            unlisten = null;
            if (chunk.exit_code === 0) {
              setStatus('completed');
              setLogLines((prev) => [...prev, `[SUCCESS] Extracted archive completely.`]);
              setTimeout(() => {
                onSuccess(targetArchive);
              }, 700);
            } else {
              setStatus('error');
              setErrorMessage(`Extraction failed with exit code ${chunk.exit_code}`);
            }
          }
        }
      });

      // Robust extraction: Forces overwrite on existing files & folders without collision failure
      let cmd = `mkdir -p ${escapedDest} && cd ${escapedDest} && `;
      if (lower.endsWith('.tar.gz') || lower.endsWith('.tgz')) {
        cmd += `(stdbuf -oL -eL tar --overwrite -xzvf ${escapedArch} -C ${escapedDest} 2>&1 || tar --overwrite -xzvf ${escapedArch} -C ${escapedDest} 2>&1 || tar -xzvf ${escapedArch} -C ${escapedDest} 2>&1 || sudo -n tar --overwrite -xzvf ${escapedArch} -C ${escapedDest} 2>&1)`;
      } else if (lower.endsWith('.tar.bz2')) {
        cmd += `(stdbuf -oL -eL tar --overwrite -xjvf ${escapedArch} -C ${escapedDest} 2>&1 || tar --overwrite -xjvf ${escapedArch} -C ${escapedDest} 2>&1 || tar -xjvf ${escapedArch} -C ${escapedDest} 2>&1 || sudo -n tar --overwrite -xjvf ${escapedArch} -C ${escapedDest} 2>&1)`;
      } else if (lower.endsWith('.tar.xz')) {
        cmd += `(stdbuf -oL -eL tar --overwrite -xJvf ${escapedArch} -C ${escapedDest} 2>&1 || tar --overwrite -xJvf ${escapedArch} -C ${escapedDest} 2>&1 || tar -xJvf ${escapedArch} -C ${escapedDest} 2>&1 || sudo -n tar --overwrite -xJvf ${escapedArch} -C ${escapedDest} 2>&1)`;
      } else if (lower.endsWith('.tar')) {
        cmd += `(stdbuf -oL -eL tar --overwrite -xvf ${escapedArch} -C ${escapedDest} 2>&1 || tar --overwrite -xvf ${escapedArch} -C ${escapedDest} 2>&1 || tar -xvf ${escapedArch} -C ${escapedDest} 2>&1 || sudo -n tar --overwrite -xvf ${escapedArch} -C ${escapedDest} 2>&1)`;
      } else if (lower.endsWith('.zip')) {
        const pyUnzipScript = `python3 -u -c "
import sys, os, zipfile, shutil
arch = sys.argv[1]
dest = os.path.abspath(sys.argv[2])
os.makedirs(dest, exist_ok=True)
with zipfile.ZipFile(arch, 'r') as z:
    for info in z.infolist():
        target = os.path.join(dest, info.filename)
        if info.is_dir() or info.filename.endswith('/'):
            os.makedirs(target, exist_ok=True)
            print(f'creating: {info.filename}', flush=True)
        else:
            os.makedirs(os.path.dirname(target), exist_ok=True)
            if os.path.exists(target):
                try: os.chmod(target, 0o666)
                except: pass
            with z.open(info) as src, open(target, 'wb') as dst:
                shutil.copyfileobj(src, dst)
            print(f'inflating: {info.filename}', flush=True)
" ${escapedArch} ${escapedDest}`;

        cmd += `(command -v unzip >/dev/null 2>&1 && stdbuf -oL -eL unzip -o ${escapedArch} -d ${escapedDest} 2>&1 || (command -v unzip >/dev/null 2>&1 && unzip -o ${escapedArch} -d ${escapedDest} 2>&1) || sudo -n unzip -o ${escapedArch} -d ${escapedDest} 2>&1 || ${pyUnzipScript})`;
      } else {
        cmd += `(tar --overwrite -xvf ${escapedArch} -C ${escapedDest} 2>&1 || tar -xvf ${escapedArch} -C ${escapedDest} 2>&1)`;
      }

      await sshExecStream(activeConnId, cmd, streamId);
    } catch (err: any) {
      console.warn('Stream extraction error, falling back to direct exec:', err);
      try {
        const fallbackCmd = lower.endsWith('.zip')
          ? `mkdir -p ${escapedDest} && (unzip -o ${escapedArch} -d ${escapedDest} 2>&1 || python3 -m zipfile -e ${escapedArch} ${escapedDest})`
          : `mkdir -p ${escapedDest} && (tar --overwrite -xvf ${escapedArch} -C ${escapedDest} 2>&1 || tar -xvf ${escapedArch} -C ${escapedDest} 2>&1)`;
        const res = await sshExec(activeConnId, fallbackCmd);
        if (res.exit_code === 0) {
          setStatus('completed');
          setLogLines((prev) => [...prev, `[SUCCESS] Extracted ${targetArchive}`]);
          setTimeout(() => {
            onSuccess(targetArchive);
          }, 700);
        } else {
          setStatus('error');
          setErrorMessage(res.stderr || res.stdout || 'Extraction failed');
        }
      } catch (fallbackErr: any) {
        setStatus('error');
        setErrorMessage(String(fallbackErr?.message || fallbackErr));
      }
    }
  };

  if (!isOpen) return null;

  return (
    <PortalModal isOpen={isOpen} onClose={status === 'running' ? undefined : onClose}>
      <div className="bg-[#181825] border border-white/15 rounded-3xl w-[94vw] max-w-xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh] animate-in zoom-in-95 duration-200 select-none">
        {/* Modal Top Header */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between bg-[#14141e]/90 shrink-0">
          <div className="flex items-center space-x-3 min-w-0">
            <div
              className={`w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 shadow-md ${
                mode === 'compress'
                  ? 'bg-blue-500/20 text-blue-400 border border-blue-500/30'
                  : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
              }`}
            >
              {mode === 'compress' ? <Archive className="w-5 h-5" /> : <PackageOpen className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-white truncate">
                {mode === 'compress' ? 'Compress to Archive' : 'Extract Archive'}
              </h3>
              <p className="text-[11px] text-gray-400 font-mono truncate max-w-md">
                {mode === 'compress'
                  ? `Archiving ${items.length} item(s) in ${currentPath}`
                  : `Extracting ${targetArchive} into ${currentPath}`}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={status === 'running'}
            className="text-gray-400 hover:text-white p-1.5 rounded-xl hover:bg-white/10 transition-colors disabled:opacity-40 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Main Body */}
        <div className="p-5 space-y-4 flex-1 overflow-y-auto">
          {mode === 'compress' && status === 'idle' && (
            <div className="space-y-4">
              {/* Format selection */}
              <div>
                <label className="text-xs font-semibold text-gray-300 block mb-2">Select Archive Format</label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => handleFormatChange('zip')}
                    className={`p-3 rounded-2xl border text-left flex items-center justify-between transition-all cursor-pointer ${
                      archiveFormat === 'zip'
                        ? 'border-blue-500 bg-blue-500/15 text-white shadow-md shadow-blue-900/20'
                        : 'border-white/10 bg-white/[0.02] text-gray-400 hover:bg-white/5 hover:text-white'
                    }`}
                  >
                    <div>
                      <div className="text-xs font-bold text-white">ZIP (.zip)</div>
                      <div className="text-[11px] text-gray-400">Cross-platform standard</div>
                    </div>
                    {archiveFormat === 'zip' && <CheckCircle2 className="w-4 h-4 text-blue-400" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleFormatChange('tar.gz')}
                    className={`p-3 rounded-2xl border text-left flex items-center justify-between transition-all cursor-pointer ${
                      archiveFormat === 'tar.gz'
                        ? 'border-blue-500 bg-blue-500/15 text-white shadow-md shadow-blue-900/20'
                        : 'border-white/10 bg-white/[0.02] text-gray-400 hover:bg-white/5 hover:text-white'
                    }`}
                  >
                    <div>
                      <div className="text-xs font-bold text-white">TAR.GZ (.tar.gz)</div>
                      <div className="text-[11px] text-gray-400">High Linux compression</div>
                    </div>
                    {archiveFormat === 'tar.gz' && <CheckCircle2 className="w-4 h-4 text-blue-400" />}
                  </button>
                </div>
              </div>

              {/* Archive Filename with Auto-Naming Collision Detection */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-gray-300">Archive Filename</label>
                  <span className="text-[10px] text-gray-500 font-mono">Destination: {currentPath}</span>
                </div>
                <input
                  type="text"
                  value={archiveNameInput}
                  onChange={(e) => setArchiveNameInput(e.target.value)}
                  placeholder={`archive.${archiveFormat}`}
                  className="w-full bg-[#11111b] border border-white/15 rounded-xl px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-blue-500 font-mono shadow-inner"
                />

                {/* Conflict Notice: e.g. 1.zip -> 1(1).zip */}
                {currentNameConflict && (
                  <div className="mt-2 p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs flex items-center justify-between gap-2 animate-in fade-in duration-150">
                    <div className="flex items-center space-x-2 min-w-0">
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                      <span className="truncate">
                        <strong>&ldquo;{currentNameConflict.existing}&rdquo;</strong> already exists.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setArchiveNameInput(currentNameConflict.alternative)}
                      className="px-2.5 py-1 rounded-lg bg-amber-500/25 hover:bg-amber-500/40 text-amber-200 text-[11px] font-semibold whitespace-nowrap transition-colors cursor-pointer shrink-0"
                    >
                      Use &ldquo;{currentNameConflict.alternative}&rdquo;
                    </button>
                  </div>
                )}
              </div>

              {/* Selected Items List */}
              <div>
                <label className="text-xs font-medium text-gray-400 block mb-1.5">
                  Items to Compress ({items.length})
                </label>
                <div className="max-h-28 overflow-y-auto bg-[#11111b] rounded-xl border border-white/5 p-2 space-y-1 font-mono text-xs">
                  {items.map((name) => (
                    <div key={name} className="flex items-center space-x-2 text-gray-300 px-1.5 py-0.5">
                      <FileText className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                      <span className="truncate">{name}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Running / Live Progress View */}
          {(status === 'running' || status === 'completed' || status === 'error' || mode === 'extract') && (
            <div className="space-y-4">
              {/* Header Status Bar */}
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-2.5">
                  {status === 'running' && <Loader2 className="w-4 h-4 text-blue-400 animate-spin" />}
                  {status === 'completed' && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
                  {status === 'error' && <AlertCircle className="w-4 h-4 text-rose-400" />}
                  <span className="text-xs font-bold text-white">
                    {status === 'running'
                      ? mode === 'compress'
                        ? 'Compressing Files Live...'
                        : 'Extracting Archive Live...'
                      : status === 'completed'
                      ? 'Operation Completed Successfully'
                      : 'Operation Failed'}
                  </span>
                </div>
                <div className="flex items-center space-x-3 text-xs font-mono text-gray-400">
                  <span className="flex items-center space-x-1">
                    <Clock className="w-3.5 h-3.5 text-blue-400" />
                    <span>{formatDuration(elapsedSeconds)}</span>
                  </span>
                  {speed > 0 && (
                    <span className="flex items-center space-x-1 text-emerald-400 font-semibold">
                      <Zap className="w-3 h-3" />
                      <span>{speed} files/s</span>
                    </span>
                  )}
                  {eta && (
                    <span className="text-gray-400">
                      ETA: {eta}
                    </span>
                  )}
                </div>
              </div>

              {/* Enterprise Animated Progress Bar */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="text-gray-400">
                    Processed:{' '}
                    <strong className="text-white">{processedCount}</strong>
                    {totalFiles ? ` / ${totalFiles} files` : ' files'}
                  </span>
                  <span className="font-bold text-blue-400">{progressPercent}%</span>
                </div>
                <div className="h-2.5 w-full bg-[#11111b] border border-white/10 rounded-full overflow-hidden p-0.5">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      status === 'completed'
                        ? 'bg-gradient-to-r from-emerald-500 to-teal-400 shadow-sm shadow-emerald-500/50'
                        : status === 'error'
                        ? 'bg-rose-500'
                        : 'bg-gradient-to-r from-blue-600 via-indigo-500 to-cyan-400 shadow-sm shadow-blue-500/50'
                    }`}
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              </div>

              {/* Active File Pill */}
              {currentFile && status === 'running' && (
                <div className="px-3 py-1.5 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center space-x-2 text-xs text-blue-300 font-mono truncate">
                  <Loader2 className="w-3.5 h-3.5 text-blue-400 animate-spin shrink-0" />
                  <span className="text-gray-400 shrink-0">Processing:</span>
                  <span className="truncate text-white font-medium">{currentFile}</span>
                </div>
              )}

              {/* Live Terminal Output Drawer */}
              <div className="border border-white/10 rounded-2xl bg-[#11111b] overflow-hidden flex flex-col">
                <div className="px-3.5 py-2 bg-white/[0.03] border-b border-white/10 flex items-center justify-between text-xs">
                  <div className="flex items-center space-x-2 text-gray-300 font-medium">
                    <span className="w-2 h-2 rounded-full bg-blue-400 animate-pulse" />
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
                              : line.startsWith('[INIT]')
                              ? 'text-blue-400 font-semibold'
                              : line.includes('error') || line.includes('Error') || line.includes('failed')
                              ? 'text-rose-400'
                              : 'text-gray-300'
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
                <div className="bg-rose-500/10 border border-rose-500/30 rounded-2xl p-3.5 flex items-start space-x-2.5 text-rose-300 text-xs animate-in fade-in">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-rose-200">Archive Operation Failed</div>
                    <div className="text-[11px] font-mono opacity-90 mt-0.5 break-words">{errorMessage}</div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Modal Bottom Actions */}
        <div className="px-5 py-3.5 border-t border-white/10 flex items-center justify-between bg-[#14141e]/90 shrink-0">
          <div className="text-[11px] text-gray-500 font-mono">
            {status === 'running' ? (
              <span className="flex items-center space-x-1.5 text-blue-400">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Streaming live archive packets...</span>
              </span>
            ) : status === 'completed' ? (
              <span className="text-emerald-400 font-medium">Done in {formatDuration(elapsedSeconds)}</span>
            ) : status === 'error' ? (
              <span className="text-rose-400">Encountered an error</span>
            ) : (
              <span>Ready to compress</span>
            )}
          </div>

          <div className="flex items-center space-x-2.5">
            {status === 'idle' && mode === 'compress' && (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-medium text-gray-400 hover:text-white rounded-xl hover:bg-white/10 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={startCompression}
                  disabled={!archiveNameInput.trim()}
                  className="px-5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl transition-all shadow-lg shadow-blue-600/30 flex items-center space-x-1.5 disabled:opacity-50 active:scale-95 cursor-pointer"
                >
                  <span>Compress Now</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </>
            )}

            {status === 'error' && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (mode === 'compress') {
                      startCompression();
                    } else {
                      startExtraction();
                    }
                  }}
                  className="px-4 py-2 text-xs font-semibold text-white bg-white/10 hover:bg-white/20 rounded-xl flex items-center space-x-1.5 cursor-pointer transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Retry</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-medium text-white bg-rose-600 hover:bg-rose-500 rounded-xl transition-colors cursor-pointer"
                >
                  Dismiss
                </button>
              </>
            )}

            {status === 'completed' && (
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-500 rounded-xl transition-all shadow-md shadow-blue-600/30 cursor-pointer"
              >
                Done
              </button>
            )}
          </div>
        </div>
      </div>
    </PortalModal>
  );
};
