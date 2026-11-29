import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { 
  Play, Pause, RotateCcw, Download, Copy, Trash2, Search, 
  X, Check, Film, Clock, Server, HardDrive, FastForward,
  Rewind, AlertCircle, FileText, ChevronRight
} from 'lucide-react';
import { Terminal as XTerm } from '@xterm/xterm';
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

interface TerminalRecordingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialSelectedId?: string | null;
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
  };
  frames: AsciicastFrame[];
  duration: number;
}

function parseAsciicast(content: string): ParsedAsciicast {
  const lines = content.split('\n');
  let header = { version: 2, width: 80, height: 24, title: 'Session Recording' };
  const frames: AsciicastFrame[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    try {
      const parsed = JSON.parse(line);
      if (i === 0 && !Array.isArray(parsed) && parsed.version) {
        header = { ...header, ...parsed };
      } else if (Array.isArray(parsed) && parsed.length >= 3) {
        frames.push({
          time: Number(parsed[0]) || 0,
          type: String(parsed[1]),
          data: String(parsed[2]),
        });
      }
    } catch {}
  }

  const duration = frames.length > 0 ? frames[frames.length - 1].time : 0;
  return { header, frames, duration };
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
}) => {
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

  const terminalContainerRef = useRef<HTMLDivElement | null>(null);
  const xtermInstance = useRef<XTerm | null>(null);
  const fitAddonInstance = useRef<FitAddon | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const lastTickRef = useRef<number>(0);
  const currentFrameIdxRef = useRef<number>(0);
  const currentTimeRef = useRef<number>(0);
  currentTimeRef.current = currentTime;

  // Fetch recordings list
  const loadRecordings = useCallback(async () => {
    setLoading(true);
    try {
      const list = await recordingsList();
      const safeList = Array.isArray(list) ? list : [];
      setRecordings(safeList);
      if (initialSelectedId) {
        const found = safeList.find(r => r.id === initialSelectedId);
        if (found) setSelectedRecording(found);
        else if (safeList.length > 0) setSelectedRecording(safeList[0]);
      } else if (safeList.length > 0 && !selectedRecording) {
        setSelectedRecording(safeList[0]);
      }
    } catch (err: any) {
      console.warn('Failed loading recordings:', err);
    } finally {
      setLoading(false);
    }
  }, [initialSelectedId]);

  useEffect(() => {
    if (isOpen) {
      loadRecordings();
    }
  }, [isOpen, loadRecordings]);

  // Load cast content when selectedRecording changes
  useEffect(() => {
    if (!selectedRecording) {
      setParsedCast(null);
      setRawContent('');
      return;
    }
    let cancelled = false;
    setLoadingCast(true);
    setIsPlaying(false);
    setCurrentTime(0);
    currentFrameIdxRef.current = 0;

    recordingsGet(selectedRecording.id)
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
  }, [selectedRecording?.id]);

  // Initialize and mount xterm player
  useEffect(() => {
    if (!terminalContainerRef.current || !parsedCast) return;

    if (xtermInstance.current) {
      xtermInstance.current.dispose();
      xtermInstance.current = null;
    }

    const term = new XTerm({
      cursorBlink: false,
      cursorStyle: 'bar',
      disableStdin: true,
      fontSize: 12,
      fontFamily: 'Menlo, Monaco, "Courier New", monospace',
      theme: {
        background: '#0c0e14',
        foreground: '#cdd6f4',
        cursor: '#f5e0dc',
        selectionBackground: 'rgba(59, 130, 246, 0.4)',
        black: '#1e1e2e',
        red: '#f38ba8',
        green: '#a6e3a1',
        yellow: '#f9e2af',
        blue: '#89b4fa',
        magenta: '#cba6f7',
        cyan: '#89dceb',
        white: '#cdd6f4',
      },
      scrollback: 1000,
    });

    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(terminalContainerRef.current);
    fitAddon.fit();

    xtermInstance.current = term;
    fitAddonInstance.current = fitAddon;

    // Reset playback
    term.reset();
    currentFrameIdxRef.current = 0;
    setCurrentTime(0);

    const handleResize = () => fitAddon.fit();
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      term.dispose();
      xtermInstance.current = null;
      fitAddonInstance.current = null;
    };
  }, [parsedCast]);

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

    if (batchData) {
      term.write(batchData);
    }

    currentFrameIdxRef.current = frameIdx;
    setCurrentTime(clamped);
  }, [parsedCast]);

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

  const handleDownload = (rec: SessionRecordingMeta) => {
    if (!rawContent) return;
    const blob = new Blob([rawContent], { type: 'application/x-asciicast' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${rec.title.replace(/[^a-zA-Z0-9_-]/g, '_')}-${rec.id.slice(0, 8)}.cast`;
    a.click();
    URL.revokeObjectURL(url);
    notifySuccess('Session recording downloaded cleanly', 'Recording Export', 'Terminal');
  };

  const handleCopyRaw = () => {
    if (!rawContent) return;
    navigator.clipboard.writeText(rawContent);
    setCopiedRaw(true);
    setTimeout(() => setCopiedRaw(false), 2000);
    notifySuccess('Raw asciicast data copied to clipboard', 'Recording Export', 'Terminal');
  };

  const handleDelete = async (rec: SessionRecordingMeta) => {
    if (!confirm(`Are you sure you want to delete session recording "${rec.title}"?`)) return;
    try {
      await recordingsDelete(rec.id);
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
        className="w-full max-w-5xl h-[85vh] bg-[#14141e]/98 backdrop-blur-2xl border border-white/15 rounded-3xl shadow-2xl flex flex-col overflow-hidden font-sans text-gray-200"
        onClick={e => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-[#181826] shrink-0">
          <div className="flex items-center space-x-3">
            <div className="w-9 h-9 rounded-2xl bg-purple-500/15 border border-purple-500/30 flex items-center justify-center text-purple-400 shadow-md">
              <Film className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h2 className="font-bold text-sm text-white">Terminal Session Audit Recordings</h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-purple-500/20 text-purple-300 border border-purple-500/30">
                  asciicast v2
                </span>
              </div>
              <p className="text-[11px] text-gray-400 mt-0.5">
                Inspect, review, and play back captured terminal commands and shell output
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2">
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
                  Loading recordings...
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
                            Total Duration: {formatDuration(parsedCast.duration)}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Top Action Buttons */}
                  <div className="flex items-center space-x-2 shrink-0">
                    <button
                      onClick={() => handleDownload(selectedRecording)}
                      className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-gray-200 hover:text-white transition-all flex items-center space-x-1.5 cursor-pointer shadow-sm active:scale-95"
                      title="Download standard asciicast v2 file (.cast)"
                    >
                      <Download className="w-3.5 h-3.5 text-blue-400" />
                      <span>Download .cast</span>
                    </button>
                    <button
                      onClick={handleCopyRaw}
                      className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-gray-200 hover:text-white transition-all flex items-center space-x-1.5 cursor-pointer shadow-sm active:scale-95"
                      title="Copy raw asciicast content"
                    >
                      {copiedRaw ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-cyan-400" />}
                      <span>{copiedRaw ? 'Copied' : 'Copy'}</span>
                    </button>
                    <button
                      onClick={() => handleDelete(selectedRecording)}
                      className="px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-xs font-semibold text-rose-300 hover:text-rose-200 transition-all flex items-center space-x-1.5 cursor-pointer shadow-sm active:scale-95"
                      title="Delete recording"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>

                {/* Live Player Viewport Container */}
                <div className="flex-1 relative overflow-hidden bg-[#0c0e14] p-3 flex flex-col justify-center">
                  {loadingCast ? (
                    <div className="flex flex-col items-center justify-center space-y-2 text-xs text-gray-400">
                      <div className="w-6 h-6 border-2 border-purple-500 border-t-transparent rounded-full animate-spin" />
                      <span>Loading asciicast session frames...</span>
                    </div>
                  ) : (
                    <div 
                      ref={terminalContainerRef} 
                      className="w-full h-full rounded-2xl overflow-hidden border border-white/10 bg-[#0c0e14]" 
                    />
                  )}
                </div>

                {/* Player Transport Controls Bar */}
                {parsedCast && (
                  <div className="px-5 py-3 border-t border-white/10 bg-[#151624] flex items-center justify-between gap-4 shrink-0">
                    {/* Play/Pause & Replay */}
                    <div className="flex items-center space-x-2 shrink-0">
                      <button
                        onClick={handleTogglePlay}
                        className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-semibold text-xs transition-all shadow-md active:scale-95 flex items-center space-x-1.5 cursor-pointer"
                        title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
                      >
                        {isPlaying ? <Pause className="w-4 h-4 fill-white" /> : <Play className="w-4 h-4 fill-white" />}
                        <span>{isPlaying ? 'Pause' : 'Play'}</span>
                      </button>

                      <button
                        onClick={handleRestart}
                        className="p-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white transition-all cursor-pointer"
                        title="Replay from start (0:00)"
                      >
                        <RotateCcw className="w-4 h-4" />
                      </button>

                      <button
                        onClick={() => seekToTime(currentTime - 5)}
                        className="p-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white transition-all cursor-pointer"
                        title="Rewind 5s"
                      >
                        <Rewind className="w-4 h-4" />
                      </button>

                      <button
                        onClick={() => seekToTime(currentTime + 5)}
                        className="p-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white transition-all cursor-pointer"
                        title="Skip 5s"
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
                          step={0.05}
                          value={currentTime}
                          onChange={e => seekToTime(parseFloat(e.target.value))}
                          className="w-full h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-purple-500 focus:outline-none"
                        />
                      </div>

                      <span className="text-xs font-mono text-gray-400 min-w-[42px]">
                        {formatDuration(parsedCast.duration)}
                      </span>
                    </div>

                    {/* Playback Speed Controls */}
                    <div className="flex items-center space-x-1 shrink-0 bg-[#101018] p-1 rounded-xl border border-white/10 text-xs font-mono">
                      {[0.5, 1, 2, 4].map(spd => (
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
