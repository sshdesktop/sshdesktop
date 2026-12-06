import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { 
  Play, Pause, RotateCcw, Download, Copy, Trash2, Search, 
  X, Check, Film, Clock, Server, HardDrive, FastForward,
  Rewind, AlertCircle, FileText, ChevronRight, Maximize2,
  Minimize2, Palette, Type, StepForward, StepBack, Monitor
} from 'lucide-react';
import { Terminal as XTerm, ITheme } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { 
  recordingsList, 
  recordingsGet, 
  recordingsDelete, 
  SessionRecordingMeta 
} from '../../../lib/tauri-bridge';
import { PortalModal } from '../../../components/PortalModal';
import { notifySuccess, notifyError } from '../../../components/alert-utils';
import { appConfirm } from '../../../lib/app-dialog';
import { useConnectionStore } from '../../../lib/store';

interface TerminalRecordingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialSelectedId?: string | null;
  connId?: string | null;
}

interface AsciicastFrame {
  time: number;
  type: string;
  data: string;
}

interface ParsedAsciicast {
  header: {
    version: number;
    width: number;
    height: number;
    title?: string;
    timestamp?: number;
  };
  frames: AsciicastFrame[];
  duration: number;
}

// Preset color themes for playback
const PLAYBACK_THEMES: Record<string, { name: string; theme: ITheme }> = {
  catppuccin: {
    name: 'Catppuccin Mocha',
    theme: {
      background: '#1e1e2e',
      foreground: '#cdd6f4',
      cursor: '#f5e0dc',
      cursorAccent: '#1e1e2e',
      selectionBackground: 'rgba(203, 166, 247, 0.35)',
      black: '#45475a',
      red: '#f38ba8',
      green: '#a6e3a1',
      yellow: '#f9e2af',
      blue: '#89b4fa',
      magenta: '#cba6f7',
      cyan: '#89dceb',
      white: '#bac2de',
      brightBlack: '#585b70',
      brightRed: '#f38ba8',
      brightGreen: '#a6e3a1',
      brightYellow: '#f9e2af',
      brightBlue: '#89b4fa',
      brightMagenta: '#cba6f7',
      brightCyan: '#89dceb',
      brightWhite: '#a6adc8',
    }
  },
  deepCarbon: {
    name: 'Deep Carbon',
    theme: {
      background: '#0c0e14',
      foreground: '#e2e8f0',
      cursor: '#38bdf8',
      cursorAccent: '#0c0e14',
      selectionBackground: 'rgba(56, 189, 248, 0.3)',
      black: '#1e293b',
      red: '#f87171',
      green: '#4ade80',
      yellow: '#facc15',
      blue: '#60a5fa',
      magenta: '#c084fc',
      cyan: '#38bdf8',
      white: '#f1f5f9',
      brightBlack: '#475569',
      brightRed: '#ef4444',
      brightGreen: '#22c55e',
      brightYellow: '#eab308',
      brightBlue: '#3b82f6',
      brightMagenta: '#a855f7',
      brightCyan: '#06b6d4',
      brightWhite: '#ffffff',
    }
  },
  tokyoNight: {
    name: 'Tokyo Night',
    theme: {
      background: '#1a1b26',
      foreground: '#a9b1d6',
      cursor: '#c0caf5',
      selectionBackground: 'rgba(122, 162, 247, 0.3)',
      black: '#32344a',
      red: '#f7768e',
      green: '#9ece6a',
      yellow: '#e0af68',
      blue: '#7aa2f7',
      magenta: '#bb9af7',
      cyan: '#7dcfff',
      white: '#c0caf5',
    }
  },
  solarizedDark: {
    name: 'Solarized Dark',
    theme: {
      background: '#002b36',
      foreground: '#839496',
      cursor: '#93a1a1',
      selectionBackground: 'rgba(7, 54, 66, 0.6)',
      black: '#073642',
      red: '#dc322f',
      green: '#859900',
      yellow: '#b58900',
      blue: '#268bd2',
      magenta: '#d33682',
      cyan: '#2aa198',
      white: '#eee8d5',
    }
  },
  monokai: {
    name: 'Monokai Pro',
    theme: {
      background: '#272822',
      foreground: '#f8f8f2',
      cursor: '#f8f8f0',
      selectionBackground: 'rgba(73, 72, 62, 0.6)',
      black: '#272822',
      red: '#f92672',
      green: '#a6e22e',
      yellow: '#f4bf75',
      blue: '#66d9ef',
      magenta: '#ae81ff',
      cyan: '#a1efe4',
      white: '#f8f8f2',
    }
  }
};

/**
 * Universal Asciicast Parser
 * Supports asciicast v2 line-delimited JSON, asciicast v1 JSON, and raw text fallback.
 */
function parseAsciicast(content: string): ParsedAsciicast {
  if (!content || !content.trim()) {
    return { header: { version: 2, width: 80, height: 24, title: 'Empty Recording' }, frames: [], duration: 0 };
  }

  const trimmed = content.trim();

  // 1. Asciicast v1 format (single JSON object with stdout array)
  if (trimmed.startsWith('{') && trimmed.includes('"stdout":')) {
    try {
      const v1 = JSON.parse(trimmed);
      const frames: AsciicastFrame[] = [];
      if (Array.isArray(v1.stdout)) {
        for (const item of v1.stdout) {
          if (Array.isArray(item) && item.length >= 2) {
            frames.push({
              time: Number(item[0]) || 0,
              type: 'o',
              data: String(item[1]),
            });
          }
        }
      }
      const duration = Number(v1.duration) || (frames.length > 0 ? frames[frames.length - 1].time : 0);
      return {
        header: {
          version: 1,
          width: v1.width || 80,
          height: v1.height || 24,
          title: v1.title || 'Session Recording',
        },
        frames,
        duration,
      };
    } catch {}
  }

  // 2. Asciicast v2 format (line-delimited JSON)
  const lines = content.split('\n');
  let header = { version: 2, width: 80, height: 24, title: 'Session Recording' };
  const frames: AsciicastFrame[] = [];
  let headerParsed = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    try {
      const normalizedLine = line.replace(/\\x([0-9a-fA-F]{2})/g, '\\u00$1');
      const parsed = JSON.parse(normalizedLine);
      if (!headerParsed && !Array.isArray(parsed) && (parsed.version !== undefined || parsed.width !== undefined)) {
        header = { ...header, ...parsed };
        headerParsed = true;
      } else if (Array.isArray(parsed) && parsed.length >= 3) {
        frames.push({
          time: Number(parsed[0]) || 0,
          type: String(parsed[1]),
          data: String(parsed[2]),
        });
      } else if (Array.isArray(parsed) && parsed.length === 2) {
        frames.push({
          time: Number(parsed[0]) || 0,
          type: 'o',
          data: String(parsed[1]),
        });
      }
    } catch {}
  }

  // 3. Fallback: if no JSON frames were parsed, treat content as raw text
  if (frames.length === 0 && trimmed.length > 0) {
    frames.push({ time: 0, type: 'o', data: content });
  }

  const duration = frames.length > 0 ? frames[frames.length - 1].time : 0;
  return { header, frames, duration };
}

function stripAnsi(text: string): string {
  return text
    .replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '')
    .replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, '');
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const remS = s % 60;
  return `${m.toString().padStart(2, '0')}:${remS.toString().padStart(2, '0')}`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const TerminalRecordingsModal: React.FC<TerminalRecordingsModalProps> = ({
  isOpen,
  onClose,
  initialSelectedId,
  connId,
}) => {
  const storeActiveConnectionId = useConnectionStore((s) => s.activeConnectionId);
  const connections = useConnectionStore((s) => s.connections);
  const effectiveConnId = connId || storeActiveConnectionId || undefined;
  const activeServer = connections.find((c) => c.id === effectiveConnId);
  const remoteStoragePath = `/home/${activeServer?.username || '$USER'}/.sshdesktop/recordings`;
  const displayRemotePath = activeServer?.username === 'root'
    ? '/root/.sshdesktop/recordings'
    : remoteStoragePath;

  const [recordings, setRecordings] = useState<SessionRecordingMeta[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedRecording, setSelectedRecording] = useState<SessionRecordingMeta | null>(null);

  // Playback state
  const [parsedCast, setParsedCast] = useState<ParsedAsciicast | null>(null);
  const [loadingCast, setLoadingCast] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [copiedRaw, setCopiedRaw] = useState(false);
  const [rawContent, setRawContent] = useState<string>('');

  // UI preferences
  const [currentThemeKey, setCurrentThemeKey] = useState<string>('catppuccin');
  const [fontSize, setFontSize] = useState<number>(13);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const terminalContainerRef = useRef<HTMLDivElement | null>(null);
  const xtermInstance = useRef<XTerm | null>(null);
  const fitAddonInstance = useRef<FitAddon | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const lastTickRef = useRef<number>(0);
  const currentFrameIdxRef = useRef<number>(0);
  const currentTimeRef = useRef<number>(0);
  currentTimeRef.current = currentTime;

  // Fetch recordings list stored on the currently active server only
  const loadRecordings = useCallback(async () => {
    if (!effectiveConnId) {
      setRecordings([]);
      setSelectedRecording(null);
      return;
    }
    setLoading(true);
    try {
      const list = await recordingsList(effectiveConnId);
      const safeList = Array.isArray(list) ? list : [];
      setRecordings(safeList);
      if (initialSelectedId) {
        const found = safeList.find(r => r.id === initialSelectedId);
        setSelectedRecording(found || safeList[0] || null);
      } else {
        setSelectedRecording((prev) => {
          if (prev && safeList.some((r) => r.id === prev.id)) return prev;
          return safeList[0] || null;
        });
      }
    } catch (err: any) {
      console.warn('Failed loading recordings:', err);
      setRecordings([]);
      setSelectedRecording(null);
    } finally {
      setLoading(false);
    }
  }, [effectiveConnId, initialSelectedId]);

  useEffect(() => {
    setRecordings([]);
    setSelectedRecording(null);
    setParsedCast(null);
    setRawContent('');
    if (isOpen) {
      loadRecordings();
    }
  }, [isOpen, effectiveConnId, loadRecordings]);

  // Load cast content when selectedRecording changes
  useEffect(() => {
    if (!selectedRecording || !effectiveConnId) {
      setParsedCast(null);
      setRawContent('');
      return;
    }
    let cancelled = false;
    setLoadingCast(true);
    setIsPlaying(false);
    setCurrentTime(0);
    currentFrameIdxRef.current = 0;

    recordingsGet(selectedRecording.id, effectiveConnId)
      .then(content => {
        if (cancelled) return;
        setRawContent(content || '');
        const parsed = parseAsciicast(content || '');
        setParsedCast(parsed);
      })
      .catch(err => {
        if (cancelled) return;
        notifyError(err?.message || 'Failed loading recording', 'Recording Player', 'Terminal');
        setParsedCast(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingCast(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedRecording?.id, effectiveConnId]);

  // Seek playback to specific timestamp
  const seekToTime = useCallback((targetSec: number) => {
    if (!parsedCast || !xtermInstance.current) return;
    const term = xtermInstance.current;
    term.reset();

    const clamped = Math.max(0, Math.min(parsedCast.duration, targetSec));
    let frameIdx = 0;
    let batchData = '';

    for (let i = 0; i < parsedCast.frames.length; i++) {
      const f = parsedCast.frames[i];
      if (f.time <= clamped) {
        batchData += f.data;
        frameIdx = i + 1;
      } else {
        break;
      }
    }

    // If seeking to start and batchData is empty, render the first frame so user sees terminal prompt
    if (clamped === 0 && !batchData && parsedCast.frames.length > 0) {
      batchData = parsedCast.frames[0].data;
      frameIdx = 1;
    }

    if (batchData) {
      term.write(batchData);
    }

    currentFrameIdxRef.current = frameIdx;
    setCurrentTime(clamped);
  }, [parsedCast]);

  // Initialize and mount xterm player whenever parsedCast or styling changes
  useEffect(() => {
    const container = terminalContainerRef.current;
    if (!container || !parsedCast) return;

    if (xtermInstance.current) {
      xtermInstance.current.dispose();
      xtermInstance.current = null;
    }

    const selectedTheme = PLAYBACK_THEMES[currentThemeKey]?.theme || PLAYBACK_THEMES.catppuccin.theme;

    const term = new XTerm({
      cursorBlink: true,
      cursorStyle: 'block',
      disableStdin: true,
      fontSize,
      fontFamily: 'Menlo, Monaco, "Courier New", monospace',
      cols: parsedCast.header.width || 80,
      rows: parsedCast.header.height || 24,
      theme: selectedTheme,
      scrollback: 5000,
      convertEol: true,
    });

    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(container);

    const safeFit = () => {
      if (container && container.offsetWidth > 0 && container.offsetHeight > 0) {
        try {
          fitAddon.fit();
        } catch {}
      }
    };

    safeFit();
    const rafId = requestAnimationFrame(safeFit);
    const timerId = setTimeout(safeFit, 100);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        safeFit();
      });
      ro.observe(container);
    }

    xtermInstance.current = term;
    fitAddonInstance.current = fitAddon;

    // Immediately render first frame preview upon mounting
    seekToTime(0);

    return () => {
      cancelAnimationFrame(rafId);
      clearTimeout(timerId);
      if (ro) ro.disconnect();
      term.dispose();
      xtermInstance.current = null;
      fitAddonInstance.current = null;
    };
  }, [parsedCast, currentThemeKey, fontSize, seekToTime]);

  // Playback loop
  useEffect(() => {
    if (!isPlaying || !parsedCast || !xtermInstance.current) {
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
      }
      return;
    }

    lastTickRef.current = performance.now();

    const tick = (now: number) => {
      const deltaSec = ((now - lastTickRef.current) / 1000) * playbackSpeed;
      lastTickRef.current = now;

      const nextTime = currentTimeRef.current + deltaSec;

      if (parsedCast && xtermInstance.current) {
        let frameIdx = currentFrameIdxRef.current;
        let batch = '';

        while (frameIdx < parsedCast.frames.length && parsedCast.frames[frameIdx].time <= nextTime) {
          batch += parsedCast.frames[frameIdx].data;
          frameIdx++;
        }

        if (batch) {
          xtermInstance.current.write(batch);
        }
        currentFrameIdxRef.current = frameIdx;

        if (nextTime >= parsedCast.duration) {
          setCurrentTime(parsedCast.duration);
          setIsPlaying(false);
          return;
        } else {
          setCurrentTime(nextTime);
        }
      }

      animFrameRef.current = requestAnimationFrame(tick);
    };

    animFrameRef.current = requestAnimationFrame(tick);

    return () => {
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
      }
    };
  }, [isPlaying, parsedCast, playbackSpeed]);

  // Keyboard navigation
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore if user is typing in search input
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;

      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        seekToTime(currentTime - (e.shiftKey ? 1 : 5));
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        seekToTime(currentTime + (e.shiftKey ? 1 : 5));
      } else if (e.code === 'Home' || e.code === 'Digit0') {
        e.preventDefault();
        handleRestart();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isPlaying, parsedCast, currentTime, seekToTime]);

  const handleTogglePlay = () => {
    if (!parsedCast) return;
    if (currentTime >= parsedCast.duration && parsedCast.duration > 0) {
      seekToTime(0);
      setIsPlaying(true);
    } else {
      setIsPlaying(!isPlaying);
    }
  };

  const handleRestart = () => {
    seekToTime(0);
    setIsPlaying(true);
  };

  const handleStep = (deltaSec: number) => {
    if (!parsedCast) return;
    setIsPlaying(false);
    seekToTime(currentTime + deltaSec);
  };

  const handleDownloadCast = (rec: SessionRecordingMeta) => {
    if (!rawContent) return;
    const blob = new Blob([rawContent], { type: 'application/x-asciicast' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${rec.title.replace(/[^a-zA-Z0-9_-]/g, '_')}-${rec.id.slice(0, 8)}.cast`;
    a.click();
    URL.revokeObjectURL(url);
    notifySuccess('Downloaded asciicast v2 file (.cast)', 'Recording Export', 'Terminal');
  };

  const handleDownloadText = (rec: SessionRecordingMeta) => {
    if (!parsedCast) return;
    const allText = parsedCast.frames.map(f => f.data).join('');
    const cleanText = stripAnsi(allText);
    const blob = new Blob([cleanText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${rec.title.replace(/[^a-zA-Z0-9_-]/g, '_')}-${rec.id.slice(0, 8)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    notifySuccess('Downloaded plain text session transcript', 'Recording Export', 'Terminal');
  };

  const handleCopyRaw = () => {
    if (!rawContent) return;
    navigator.clipboard.writeText(rawContent);
    setCopiedRaw(true);
    setTimeout(() => setCopiedRaw(false), 2000);
    notifySuccess('Raw asciicast data copied to clipboard', 'Recording Export', 'Terminal');
  };

  const handleDelete = async (rec: SessionRecordingMeta) => {
    const confirmed = await appConfirm(
      `Are you sure you want to delete session recording "${rec.title}"?`,
      { title: 'Delete Session Recording', confirmText: 'Delete', variant: 'danger' }
    );
    if (!confirmed) return;
    try {
      await recordingsDelete(rec.id, effectiveConnId);
      notifySuccess('Session recording deleted', 'Recordings', 'Terminal');
      const nextList = recordings.filter(r => r.id !== rec.id);
      setRecordings(nextList);
      if (selectedRecording?.id === rec.id) {
        setSelectedRecording(nextList.length > 0 ? nextList[0] : null);
      }
    } catch (err: any) {
      notifyError(err?.message || 'Failed deleting recording', 'Recordings Error', 'Terminal');
    }
  };

  const filteredRecordings = useMemo(() => {
    if (!search.trim()) return recordings;
    const q = search.toLowerCase();
    return recordings.filter(r => 
      r.title.toLowerCase().includes(q) || 
      r.host.toLowerCase().includes(q) ||
      (r.created_at && r.created_at.toLowerCase().includes(q))
    );
  }, [recordings, search]);

  if (!isOpen) return null;

  return (
    <PortalModal isOpen={isOpen} onClose={onClose}>
      <div 
        className={`w-full transition-all duration-300 bg-[#14141e]/98 backdrop-blur-2xl border border-white/15 rounded-3xl shadow-2xl flex flex-col overflow-hidden font-sans text-gray-200 ${
          isFullscreen ? 'fixed inset-4 w-auto h-auto z-50 rounded-2xl' : 'max-w-5xl h-[85vh]'
        }`}
        onClick={e => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="flex items-center justify-between px-6 py-3.5 border-b border-white/10 bg-[#181826] shrink-0">
          <div className="flex items-center space-x-3">
            <div className="w-9 h-9 rounded-2xl bg-purple-500/15 border border-purple-500/30 flex items-center justify-center text-purple-400 shadow-md">
              <Film className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h2 className="font-bold text-sm text-white">Terminal Session Audit Player</h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-purple-500/20 text-purple-300 border border-purple-500/30">
                  asciicast v2
                </span>
                {parsedCast && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-blue-500/15 text-blue-300 border border-blue-500/30">
                    {parsedCast.header.width}x{parsedCast.header.height}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-gray-400 mt-0.5 font-mono">
                Server: <span className="text-purple-300">{activeServer?.name || activeServer?.host || 'Disconnected'}</span> · Stored in <span className="text-gray-300">{displayRemotePath}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            {/* Fullscreen toggle */}
            <button
              onClick={() => setIsFullscreen(!isFullscreen)}
              className="p-1.5 rounded-xl hover:bg-white/10 text-gray-400 hover:text-white transition-colors cursor-pointer"
              title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen Player'}
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>

            {/* Close modal */}
            <button
              onClick={onClose}
              className="p-1.5 rounded-xl hover:bg-white/10 text-gray-400 hover:text-white transition-colors cursor-pointer"
              title="Close Player"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Body: 2-Column Master-Detail Layout */}
        <div className="flex-1 flex overflow-hidden">
          {/* Left Sidebar: Recordings List */}
          <div className="w-80 border-r border-white/10 bg-[#12121b] flex flex-col shrink-0">
            {/* Search filter */}
            <div className="p-3 border-b border-white/[0.08]">
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  placeholder="Filter recordings..."
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  className="w-full bg-[#1b1c2b] border border-white/10 rounded-xl pl-8 pr-3 py-1.5 text-xs text-white focus:outline-none focus:border-purple-500 transition-all font-mono"
                />
              </div>
            </div>

            {/* List View */}
            <div className="flex-1 overflow-y-auto divide-y divide-white/[0.06] scrollbar-thin">
              {loading ? (
                <div className="flex items-center justify-center p-8 text-xs text-gray-500">
                  <Clock className="w-4 h-4 animate-spin mr-2 text-purple-400" />
                  <span>Loading recordings...</span>
                </div>
              ) : filteredRecordings.length === 0 ? (
                <div className="flex flex-col items-center justify-center p-8 text-center text-gray-500 space-y-2">
                  <Film className="w-8 h-8 opacity-40" />
                  <p className="text-xs">No session recordings found.</p>
                  <p className="text-[11px] text-gray-600">
                    Click "Record" in the Terminal toolbar to capture a session.
                  </p>
                </div>
              ) : (
                filteredRecordings.map(rec => {
                  const isSelected = selectedRecording?.id === rec.id;
                  return (
                    <div
                      key={rec.id}
                      onClick={() => setSelectedRecording(rec)}
                      className={`p-3.5 transition-all cursor-pointer group flex items-start justify-between space-x-2 ${
                        isSelected
                          ? 'bg-purple-600/20 border-l-4 border-purple-500 text-white'
                          : 'hover:bg-white/5 text-gray-300'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold truncate flex items-center space-x-1.5">
                          <span className="truncate">{rec.title}</span>
                        </div>
                        <div className="flex items-center space-x-2 text-[10px] text-gray-400 font-mono mt-1">
                          <span className="flex items-center space-x-1 truncate">
                            <Server className="w-3 h-3 text-purple-400 shrink-0" />
                            <span className="truncate">{rec.host}</span>
                          </span>
                          <span>•</span>
                          <span>{formatBytes(rec.bytes)}</span>
                        </div>
                        <div className="text-[10px] text-gray-500 font-mono mt-0.5">
                          {rec.created_at ? new Date(rec.created_at).toLocaleString() : ''}
                        </div>
                      </div>

                      <ChevronRight className={`w-4 h-4 shrink-0 transition-transform ${isSelected ? 'text-purple-400 translate-x-0.5' : 'text-gray-600 group-hover:text-gray-400'}`} />
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Main Pane: Asciicast Live Player */}
          <div className="flex-1 flex flex-col bg-[#0f1018] overflow-hidden">
            {selectedRecording ? (
              <>
                {/* Active Recording Details & Action Toolbar */}
                <div className="px-5 py-3 border-b border-white/10 bg-[#151624] flex items-center justify-between shrink-0">
                  <div className="min-w-0">
                    <h3 className="font-bold text-xs text-white truncate flex items-center space-x-2">
                      <span>{selectedRecording.title}</span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-white/5 text-gray-400 border border-white/10">
                        {formatBytes(selectedRecording.bytes)}
                      </span>
                    </h3>
                    <div className="flex items-center space-x-3 text-[11px] text-gray-400 font-mono mt-0.5">
                      <span className="text-purple-300 font-semibold">{selectedRecording.host}</span>
                      <span>•</span>
                      <span>{selectedRecording.created_at ? new Date(selectedRecording.created_at).toLocaleString() : ''}</span>
                      {parsedCast && (
                        <>
                          <span>•</span>
                          <span className="text-emerald-400 font-semibold">
                            Duration: {formatDuration(parsedCast.duration)}
                          </span>
                          <span>•</span>
                          <span className="text-gray-400">
                            {parsedCast.frames.length} frames
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Top Action Buttons */}
                  <div className="flex items-center space-x-2 shrink-0">
                    {/* Theme selector */}
                    <div className="relative flex items-center space-x-1 bg-white/5 border border-white/10 rounded-xl px-2 py-1 text-xs">
                      <Palette className="w-3.5 h-3.5 text-purple-400" />
                      <select
                        value={currentThemeKey}
                        onChange={e => setCurrentThemeKey(e.target.value)}
                        className="bg-transparent text-gray-200 text-xs focus:outline-none cursor-pointer"
                        title="Change terminal color theme"
                      >
                        {Object.entries(PLAYBACK_THEMES).map(([k, v]) => (
                          <option key={k} value={k} className="bg-[#181826] text-white">
                            {v.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Font size adjuster */}
                    <div className="flex items-center space-x-1 bg-white/5 border border-white/10 rounded-xl px-2 py-1 text-xs font-mono">
                      <button
                        onClick={() => setFontSize(s => Math.max(10, s - 1))}
                        className="hover:text-white text-gray-400 px-1 cursor-pointer"
                        title="Decrease font size"
                      >
                        -
                      </button>
                      <span className="text-[11px] text-gray-300">{fontSize}px</span>
                      <button
                        onClick={() => setFontSize(s => Math.min(20, s + 1))}
                        className="hover:text-white text-gray-400 px-1 cursor-pointer"
                        title="Increase font size"
                      >
                        +
                      </button>
                    </div>

                    {/* Export .cast */}
                    <button
                      onClick={() => handleDownloadCast(selectedRecording)}
                      className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-gray-200 hover:text-white transition-all flex items-center space-x-1.5 cursor-pointer shadow-sm active:scale-95"
                      title="Download standard asciicast v2 file (.cast)"
                    >
                      <Download className="w-3.5 h-3.5 text-blue-400" />
                      <span>.cast</span>
                    </button>

                    {/* Export plain text */}
                    <button
                      onClick={() => handleDownloadText(selectedRecording)}
                      className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-gray-200 hover:text-white transition-all flex items-center space-x-1.5 cursor-pointer shadow-sm active:scale-95"
                      title="Export clean text transcript without ANSI codes"
                    >
                      <FileText className="w-3.5 h-3.5 text-emerald-400" />
                      <span>.txt</span>
                    </button>

                    {/* Copy raw */}
                    <button
                      onClick={handleCopyRaw}
                      className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-gray-200 hover:text-white transition-all flex items-center space-x-1.5 cursor-pointer shadow-sm active:scale-95"
                      title="Copy raw asciicast content"
                    >
                      {copiedRaw ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-cyan-400" />}
                      <span>{copiedRaw ? 'Copied' : 'Copy'}</span>
                    </button>

                    {/* Delete */}
                    <button
                      onClick={() => handleDelete(selectedRecording)}
                      className="px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-xs font-semibold text-rose-300 hover:text-rose-200 transition-all flex items-center space-x-1.5 cursor-pointer shadow-sm active:scale-95"
                      title="Delete recording"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Live Player Viewport Container (ALWAYS rendered in DOM to guarantee ref presence) */}
                <div className="flex-1 relative overflow-hidden bg-[#0c0e14] p-3 flex flex-col justify-center">
                  <div 
                    ref={terminalContainerRef} 
                    className="w-full h-full rounded-2xl overflow-hidden border border-white/10 bg-[#0c0e14] relative shadow-inner" 
                  >
                    {/* Loading Overlay */}
                    {loadingCast && (
                      <div className="absolute inset-0 z-20 bg-[#0c0e14]/90 backdrop-blur-sm flex flex-col items-center justify-center space-y-2 text-xs text-gray-400">
                        <div className="w-6 h-6 border-2 border-purple-500 border-t-transparent rounded-full animate-spin" />
                        <span>Loading asciicast session frames...</span>
                      </div>
                    )}

                    {/* Empty Content Alert Overlay */}
                    {!loadingCast && parsedCast && parsedCast.frames.length === 0 && (
                      <div className="absolute inset-0 z-20 flex flex-col items-center justify-center text-xs text-gray-500 space-y-2">
                        <AlertCircle className="w-6 h-6 text-amber-400" />
                        <span>Empty Recording (No shell output captured)</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Player Transport Controls Bar */}
                {parsedCast && (
                  <div className="px-5 py-3 border-t border-white/10 bg-[#151624] flex items-center justify-between gap-4 shrink-0 select-none">
                    {/* Play/Pause, Step & Replay */}
                    <div className="flex items-center space-x-2 shrink-0">
                      <button
                        onClick={handleTogglePlay}
                        className="px-3.5 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-semibold text-xs transition-all shadow-md active:scale-95 flex items-center space-x-1.5 cursor-pointer"
                        title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
                      >
                        {isPlaying ? <Pause className="w-4 h-4 fill-white" /> : <Play className="w-4 h-4 fill-white" />}
                        <span>{isPlaying ? 'Pause' : 'Play'}</span>
                      </button>

                      <button
                        onClick={handleRestart}
                        className="p-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white transition-all cursor-pointer"
                        title="Replay from start (Home / 0)"
                      >
                        <RotateCcw className="w-4 h-4" />
                      </button>

                      <button
                        onClick={() => handleStep(-1)}
                        className="p-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white transition-all cursor-pointer"
                        title="Step back 1 second (Shift+Left)"
                      >
                        <StepBack className="w-4 h-4" />
                      </button>

                      <button
                        onClick={() => handleStep(1)}
                        className="p-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white transition-all cursor-pointer"
                        title="Step forward 1 second (Shift+Right)"
                      >
                        <StepForward className="w-4 h-4" />
                      </button>

                      <button
                        onClick={() => handleStep(-5)}
                        className="p-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white transition-all cursor-pointer"
                        title="Rewind 5s (Left Arrow)"
                      >
                        <Rewind className="w-4 h-4" />
                      </button>

                      <button
                        onClick={() => handleStep(5)}
                        className="p-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white transition-all cursor-pointer"
                        title="Skip forward 5s (Right Arrow)"
                      >
                        <FastForward className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Timeline Scrubber */}
                    <div className="flex-1 flex items-center space-x-3">
                      <span className="text-xs font-mono font-semibold text-purple-300 min-w-[42px] text-right">
                        {formatDuration(currentTime)}
                      </span>

                      <div className="flex-1 relative flex items-center">
                        <input
                          type="range"
                          min={0}
                          max={parsedCast.duration || 1}
                          step={0.02}
                          value={currentTime}
                          onChange={e => seekToTime(parseFloat(e.target.value))}
                          className="w-full h-2 bg-white/10 rounded-lg appearance-none cursor-pointer accent-purple-500 focus:outline-none"
                        />
                      </div>

                      <span className="text-xs font-mono text-gray-400 min-w-[42px]">
                        {formatDuration(parsedCast.duration)}
                      </span>
                    </div>

                    {/* Playback Speed Controls */}
                    <div className="flex items-center space-x-1 shrink-0 bg-[#101018] p-1 rounded-xl border border-white/10 text-xs font-mono">
                      {[0.5, 1, 1.5, 2, 4].map(spd => (
                        <button
                          key={spd}
                          onClick={() => setPlaybackSpeed(spd)}
                          className={`px-2 py-0.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                            playbackSpeed === spd
                              ? 'bg-purple-600 text-white shadow-sm'
                              : 'text-gray-400 hover:text-white'
                          }`}
                        >
                          {spd}x
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-gray-500 space-y-3">
                <div className="w-16 h-16 rounded-3xl bg-purple-500/10 border border-purple-500/20 text-purple-400 flex items-center justify-center shadow-lg">
                  <Film className="w-8 h-8" />
                </div>
                <h4 className="text-base font-bold text-white">Select a Terminal Recording</h4>
                <p className="text-xs text-gray-400 max-w-sm leading-relaxed">
                  Choose any captured session from the sidebar to play back terminal commands, ANSI colors, and shell output in real time.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </PortalModal>
  );
};

export default TerminalRecordingsModal;
