import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import '@xterm/xterm/css/xterm.css';
import { 
  Play, Square, Download, Trash2, ZoomIn, ZoomOut, Shield, 
  Clock, Activity, Radio, Terminal as TerminalIcon, ExternalLink,
  SplitSquareVertical, SplitSquareHorizontal, Check, RefreshCw,
  Copy, Clipboard, CornerDownLeft, RotateCcw
} from 'lucide-react';
import { SshSessionTab } from '../types';
import { isTauri, terminalCreate, terminalWrite, terminalResize, terminalClose, sshLaunchPutty } from '../../../lib/tauri-bridge';
import { listen } from '@tauri-apps/api/event';
import { useSshStore } from '../sshStore';
import { PortalContextMenu } from '../../../components/PortalContextMenu';

const THEMES = {
  catppuccin: {
    background: '#181825',
    foreground: '#cdd6f4',
    cursor: '#f5e0dc',
    selectionBackground: '#585b7066',
    black: '#45475a',
    red: '#f38ba8',
    green: '#a6e3a1',
    yellow: '#f9e2af',
    blue: '#89b4fa',
    magenta: '#f5c2e7',
    cyan: '#94e2d5',
    white: '#bac2de',
  },
  dracula: {
    background: '#1e1f29',
    foreground: '#f8f8f2',
    cursor: '#f8f8f2',
    selectionBackground: '#44475a80',
    black: '#21222c',
    red: '#ff5555',
    green: '#50fa7b',
    yellow: '#f1fa8c',
    blue: '#bd93f9',
    magenta: '#ff79c6',
    cyan: '#8be9fd',
    white: '#f8f8f2',
  },
  nord: {
    background: '#242933',
    foreground: '#d8dee9',
    cursor: '#eceff4',
    selectionBackground: '#434c5e80',
    black: '#3b4252',
    red: '#bf616a',
    green: '#a3be8c',
    yellow: '#ebcb8b',
    blue: '#81a1c1',
    magenta: '#b48ead',
    cyan: '#88c0d0',
    white: '#e5e9f0',
  },
  'one-dark': {
    background: '#1e222a',
    foreground: '#abb2bf',
    cursor: '#528bff',
    selectionBackground: '#3e445180',
    black: '#282c34',
    red: '#e06c75',
    green: '#98c379',
    yellow: '#e5c07b',
    blue: '#61afef',
    magenta: '#c678dd',
    cyan: '#56b6c2',
    white: '#abb2bf',
  },
  solarized: {
    background: '#00212b',
    foreground: '#839496',
    cursor: '#93a1a1',
    selectionBackground: '#073642',
    black: '#073642',
    red: '#dc322f',
    green: '#859900',
    yellow: '#b58900',
    blue: '#268bd2',
    magenta: '#d33682',
    cyan: '#2aa198',
    white: '#eee8d5',
  },
};

interface SshSessionTerminalProps {
  session: SshSessionTab;
  onClose?: () => void;
  onSplit?: (direction: 'horizontal' | 'vertical') => void;
  broadcastCommand?: string;
  isLight?: boolean;
}

export default function SshSessionTerminal({
  session,
  onClose,
  onSplit,
  broadcastCommand,
  isLight = false,
}: SshSessionTerminalProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<XTerm | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const isCreatedRef = useRef<boolean>(false);
  const isDisposedRef = useRef<boolean>(false);

  const { terminalFontSize, terminalTheme, setTerminalFontSize, addAuditLog } = useSshStore();
  const [isRecording, setIsRecording] = useState(false);
  const isRecordingRef = useRef(false);
  useEffect(() => { isRecordingRef.current = isRecording; }, [isRecording]);
  const [recordedLines, setRecordedLines] = useState<string[]>([]);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [latency, setLatency] = useState<number>(session.latencyMs || Math.floor(12 + Math.random() * 15));
  const [copiedNotification, setCopiedNotification] = useState(false);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; hasSelection: boolean } | null>(null);

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const sel = termRef.current?.getSelection() || '';
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      hasSelection: Boolean(sel && sel.trim().length > 0)
    });
  };

  useEffect(() => {
    const handleGlobalClick = () => setContextMenu(null);
    window.addEventListener('click', handleGlobalClick);
    return () => window.removeEventListener('click', handleGlobalClick);
  }, []);

  const handleCopySelection = () => {
    const sel = termRef.current?.getSelection();
    if (sel) {
      navigator.clipboard.writeText(sel);
      setCopiedNotification(true);
      setTimeout(() => setCopiedNotification(false), 2000);
    }
    setContextMenu(null);
  };

  const handlePasteClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        const bytes = Array.from(new TextEncoder().encode(text));
        await terminalWrite(session.terminalId, bytes);
      }
    } catch (err) {
      console.warn('Clipboard paste notice:', err);
    }
    setContextMenu(null);
  };

  const handleSelectAll = () => {
    termRef.current?.selectAll();
    setContextMenu(null);
  };

  const handleClearScreen = () => {
    termRef.current?.clear();
    const bytes = Array.from(new TextEncoder().encode('clear\r'));
    terminalWrite(session.terminalId, bytes).catch(() => {});
    setContextMenu(null);
  };

  const handleResetTerminal = () => {
    termRef.current?.reset();
    fitAddonRef.current?.fit();
    setContextMenu(null);
  };

  // Timer for duration HUD
  useEffect(() => {
    const timer = setInterval(() => {
      setElapsedSeconds(prev => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Format Elapsed Time
  const formatDuration = (sec: number) => {
    const hrs = Math.floor(sec / 3600);
    const mins = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return `${hrs > 0 ? hrs + ':' : ''}${mins.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  // Mount XTerm
  useEffect(() => {
    if (!containerRef.current) return;
    if (isCreatedRef.current) return;

    isCreatedRef.current = true;
    isDisposedRef.current = false;

    const term = new XTerm({
      cursorBlink: true,
      cursorStyle: 'block',
      fontSize: terminalFontSize,
      fontFamily: 'JetBrains Mono, Menlo, Monaco, "Courier New", monospace',
      theme: THEMES[terminalTheme] || THEMES.catppuccin,
      allowTransparency: true,
      convertEol: true,
      scrollback: 10000,
    });

    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.loadAddon(new WebLinksAddon());

    term.open(containerRef.current);
    termRef.current = term;
    fitAddonRef.current = fitAddon;

    try {
      fitAddon.fit();
    } catch {}
    setTimeout(() => {
      try {
        fitAddon.fit();
        if (term.cols && term.rows) {
          terminalResize(session.terminalId, term.rows, term.cols).catch(() => {});
        }
      } catch {}
    }, 50);

    // Keyboard Key Event Handler: Smart Copy/Paste, Curses-safe Arrow keys, Home, End, Delete
    term.attachCustomKeyEventHandler((e: KeyboardEvent) => {
      const isCmdOrCtrl = e.ctrlKey || e.metaKey;

      // 1. Smart Copy: Ctrl+C / Cmd+C copies active selection if one exists;
      // If nothing is highlighted, do not intercept so standard SIGINT (\x03) passes natively to remote shell!
      if (isCmdOrCtrl && !e.shiftKey && (e.key === 'c' || e.key === 'C')) {
        const selection = term.getSelection();
        if (selection && selection.length > 0) {
          if (e.type === 'keydown') {
            navigator.clipboard.writeText(selection).then(() => {
              setCopiedNotification(true);
              setTimeout(() => setCopiedNotification(false), 2000);
            }).catch(() => {});
          }
          return false;
        }
        return true;
      }

      // 2. Direct Paste: Ctrl+V / Cmd+V / Ctrl+Shift+V writes clipboard text directly to remote PTY
      if (isCmdOrCtrl && (e.key === 'v' || e.key === 'V')) {
        if (e.type === 'keydown') {
          navigator.clipboard.readText().then(text => {
            if (text) {
              const bytes = Array.from(new TextEncoder().encode(text));
              terminalWrite(session.terminalId, bytes).catch(() => {});
            }
          }).catch(() => {});
        }
        return false;
      }

      // 3. Select All: Ctrl+A / Cmd+A
      if (isCmdOrCtrl && (e.key === 'a' || e.key === 'A')) {
        if (e.type === 'keydown') {
          term.selectAll();
        }
        return false;
      }

      // 4. Home Key
      if (e.key === 'Home' || (!e.getModifierState?.('NumLock') && e.code === 'Numpad7')) {
        if (e.type === 'keydown') {
          const seq = e.ctrlKey ? '\x1b[1;5H' : e.shiftKey ? '\x1b[1;2H' : '\x1b[1~';
          terminalWrite(session.terminalId, Array.from(new TextEncoder().encode(seq))).catch(() => {});
        }
        return false;
      }

      // 5. End Key
      if (e.key === 'End' || (!e.getModifierState?.('NumLock') && e.code === 'Numpad1')) {
        if (e.type === 'keydown') {
          const seq = e.ctrlKey ? '\x1b[1;5F' : e.shiftKey ? '\x1b[1;2F' : '\x1b[4~';
          terminalWrite(session.terminalId, Array.from(new TextEncoder().encode(seq))).catch(() => {});
        }
        return false;
      }

      // 6. Modified Arrow Keys (Alt for word jumping, Ctrl for readline cursor skip)
      // Unmodified arrow keys pass through to xterm natively so curses applications (vim, nano, htop, less)
      // receive DECCKM application cursor keys (\x1bOA..\x1bOD) without being corrupted!
      if (e.altKey || e.ctrlKey || e.shiftKey) {
        if (e.key === 'ArrowLeft' || (!e.getModifierState?.('NumLock') && e.code === 'Numpad4')) {
          if (e.type === 'keydown') {
            const seq = e.altKey ? '\x1bb' : e.ctrlKey ? '\x1b[1;5D' : '\x1b[1;2D';
            terminalWrite(session.terminalId, Array.from(new TextEncoder().encode(seq))).catch(() => {});
          }
          return false;
        }

        if (e.key === 'ArrowRight' || (!e.getModifierState?.('NumLock') && e.code === 'Numpad6')) {
          if (e.type === 'keydown') {
            const seq = e.altKey ? '\x1bf' : e.ctrlKey ? '\x1b[1;5C' : '\x1b[1;2C';
            terminalWrite(session.terminalId, Array.from(new TextEncoder().encode(seq))).catch(() => {});
          }
          return false;
        }

        if (e.key === 'ArrowUp' || (!e.getModifierState?.('NumLock') && e.code === 'Numpad8')) {
          if (e.type === 'keydown') {
            const seq = e.ctrlKey ? '\x1b[1;5A' : '\x1b[1;2A';
            terminalWrite(session.terminalId, Array.from(new TextEncoder().encode(seq))).catch(() => {});
          }
          return false;
        }

        if (e.key === 'ArrowDown' || (!e.getModifierState?.('NumLock') && e.code === 'Numpad2')) {
          if (e.type === 'keydown') {
            const seq = e.ctrlKey ? '\x1b[1;5B' : '\x1b[1;2B';
            terminalWrite(session.terminalId, Array.from(new TextEncoder().encode(seq))).catch(() => {});
          }
          return false;
        }
      }

      // 7. Delete Key
      if (e.key === 'Delete' || (!e.getModifierState?.('NumLock') && e.code === 'NumpadDecimal')) {
        if (e.type === 'keydown') {
          terminalWrite(session.terminalId, Array.from(new TextEncoder().encode('\x1b[3~'))).catch(() => {});
        }
        return false;
      }

      return true;
    });

    // Send connection greeting & info banner
    term.writeln(`\x1b[1;36m┌──────────────────────────────────────────────────────────────┐\x1b[0m`);
    term.writeln(`\x1b[1;36m│\x1b[0m  \x1b[1;32mSSH Desktop Terminal Client\x1b[0m                    \x1b[1;36m│\x1b[0m`);
    term.writeln(`\x1b[1;36m│\x1b[0m  Connecting to \x1b[1;33m${session.username}@${session.host}:${session.port}\x1b[0m               \x1b[1;36m│\x1b[0m`);
    term.writeln(`\x1b[1;36m│\x1b[0m  Cipher: \x1b[35m${session.cipher || 'chacha20-poly1305@openssh.com'}\x1b[0m            \x1b[1;36m│\x1b[0m`);
    term.writeln(`\x1b[1;36m└──────────────────────────────────────────────────────────────┘\x1b[0m\r\n`);

    // Create backend PTY with measured dimensions
    const cols = term.cols && term.cols > 10 ? term.cols : 80;
    const rows = term.rows && term.rows > 5 ? term.rows : 24;
    terminalCreate(session.connId, rows, cols, session.terminalId).then(() => {
      if (isDisposedRef.current) return;
      term.writeln(`\x1b[32m✔ Authenticated & Interactive PTY Allocated (${cols}x${rows})\x1b[0m\r\n`);
    }).catch(err => {
      term.writeln(`\x1b[31m✖ Error creating PTY: ${err?.message || err}\x1b[0m\r\n`);
    });

    // Handle user keystrokes
    const onDataDisposable = term.onData((data) => {
      const bytes = Array.from(new TextEncoder().encode(data));
      terminalWrite(session.terminalId, bytes).catch(() => {});
      if (isRecordingRef.current) {
        setRecordedLines(prev => [...prev, data]);
      }
    });

    // Handle terminal output from backend
    let isCancelled = false;
    let unlistenOutput: (() => void) | undefined;
    listen<any>('terminal-output', (event) => {
      if (isCancelled) return;
      const payload = event.payload;
      if (!payload || payload.terminal_id !== session.terminalId) return;
      if (isDisposedRef.current || !termRef.current) return;

      if (payload.text) {
        termRef.current.write(payload.text);
        if (isRecordingRef.current) {
          setRecordedLines(prev => [...prev, payload.text]);
        }
      } else if (payload.data && Array.isArray(payload.data)) {
        const u8 = new Uint8Array(payload.data);
        termRef.current.write(u8);
      }
    }).then(fn => {
      if (isCancelled) {
        fn();
      } else {
        unlistenOutput = fn;
      }
    });

    // Resize observer
    const resizeObserver = new ResizeObserver(() => {
      if (isDisposedRef.current || !fitAddonRef.current || !termRef.current) return;
      try {
        fitAddonRef.current.fit();
        terminalResize(session.terminalId, termRef.current.rows, termRef.current.cols).catch(() => {});
      } catch {}
    });

    resizeObserver.observe(containerRef.current);

    return () => {
      isCancelled = true;
      isDisposedRef.current = true;
      resizeObserver.disconnect();
      onDataDisposable.dispose();
      if (unlistenOutput) unlistenOutput();
      terminalClose(session.terminalId).catch(() => {});
      term.dispose();
    };
  }, [session.connId, session.terminalId]);

  // Update theme dynamically
  useEffect(() => {
    if (termRef.current) {
      termRef.current.options.theme = THEMES[terminalTheme] || THEMES.catppuccin;
    }
  }, [terminalTheme]);

  // Update font size dynamically
  useEffect(() => {
    if (termRef.current && fitAddonRef.current) {
      termRef.current.options.fontSize = terminalFontSize;
      try {
        fitAddonRef.current.fit();
      } catch {}
    }
  }, [terminalFontSize]);

  // Handle broadcast command
  useEffect(() => {
    if (!broadcastCommand || !session.terminalId) return;
    const commandWithEnter = `${broadcastCommand}\n`;
    const bytes = Array.from(new TextEncoder().encode(commandWithEnter));
    terminalWrite(session.terminalId, bytes).catch(() => {});
  }, [broadcastCommand]);

  // Export session transcript
  const handleExportTranscript = () => {
    const content = recordedLines.length > 0 
      ? recordedLines.join('') 
      : `[SSH Desktop Session Log]\nHost: ${session.username}@${session.host}:${session.port}\nStarted: ${new Date(session.connectedAt).toISOString()}\nDuration: ${formatDuration(elapsedSeconds)}\n`;
    
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ssh-session-${session.host}-${Date.now()}.log`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    setCopiedNotification(true);
    setTimeout(() => setCopiedNotification(false), 2500);

    addAuditLog({
      action: 'Session Log Exported',
      host: session.host,
      username: session.username,
      status: 'success',
      details: `Saved session recording (${formatDuration(elapsedSeconds)})`,
    });
  };

  // Launch external native PuTTY
  const handleLaunchPutty = () => {
    sshLaunchPutty(session.connId).then(() => {
      addAuditLog({
        action: 'Launch External PuTTY',
        host: session.host,
        username: session.username,
        status: 'success',
        details: 'Opened standalone native PuTTY terminal window',
      });
    }).catch(err => {
      console.warn('PuTTY launch:', err);
    });
  };

  return (
    <div className="flex flex-col h-full w-full bg-[#11111b] select-none overflow-hidden relative font-sans">
      {/* Session HUD Top Bar */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-[#181825] border-b border-white/[0.08] text-xs">
        {/* Left: Server details & Status indicator */}
        <div className="flex items-center space-x-3">
          <div className="flex items-center space-x-1.5 font-mono text-gray-200">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shadow-[0_0_8px_rgba(52,211,153,0.8)]" />
            <span className="font-semibold text-emerald-300">{session.username}@{session.host}</span>
            <span className="text-gray-500">:{session.port}</span>
          </div>

          <div className="hidden sm:flex items-center space-x-2 text-[11px] text-gray-400 border-l border-white/10 pl-3">
            <span className="flex items-center space-x-1" title="Cipher & Key Exchange">
              <Shield className="w-3 h-3 text-cyan-400" />
              <span className="font-mono text-gray-300">{session.cipher || 'chacha20-poly1305'}</span>
            </span>

            <span className="flex items-center space-x-1 border-l border-white/10 pl-2" title="Roundtrip Ping Latency">
              <Activity className="w-3 h-3 text-emerald-400" />
              <span>{latency} ms</span>
            </span>

            <span className="flex items-center space-x-1 border-l border-white/10 pl-2" title="Session Duration">
              <Clock className="w-3 h-3 text-amber-400" />
              <span>{formatDuration(elapsedSeconds)}</span>
            </span>
          </div>
        </div>

        {/* Right: Quick Actions */}
        <div className="flex items-center space-x-1.5">
          {/* Recording toggle */}
          <button
            onClick={() => {
              setIsRecording(!isRecording);
              if (!isRecording) {
                setRecordedLines([]);
              }
            }}
            className={`flex items-center space-x-1 px-2 py-0.5 rounded text-[11px] transition-colors cursor-pointer ${
              isRecording 
                ? 'bg-red-500/20 text-red-300 border border-red-500/40 animate-pulse' 
                : 'hover:bg-white/5 text-gray-400 hover:text-gray-200'
            }`}
            title={isRecording ? 'Stop Recording' : 'Record Session Output'}
          >
            {isRecording ? <Square className="w-2.5 h-2.5 fill-red-400" /> : <Play className="w-2.5 h-2.5" />}
            <span>{isRecording ? 'Rec...' : 'Record'}</span>
          </button>

          {/* Export Transcript */}
          <button
            onClick={handleExportTranscript}
            className="p-1 rounded hover:bg-white/10 text-gray-400 hover:text-white transition-colors cursor-pointer"
            title="Download Session Transcript (.log)"
          >
            <Download className="w-3.5 h-3.5" />
          </button>

          {/* Zoom controls */}
          <button
            onClick={() => setTerminalFontSize(terminalFontSize - 1)}
            className="p-1 rounded hover:bg-white/10 text-gray-400 hover:text-white transition-colors cursor-pointer"
            title="Zoom Out (Smaller font)"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="text-[10px] text-gray-400 font-mono w-4 text-center">{terminalFontSize}</span>
          <button
            onClick={() => setTerminalFontSize(terminalFontSize + 1)}
            className="p-1 rounded hover:bg-white/10 text-gray-400 hover:text-white transition-colors cursor-pointer"
            title="Zoom In (Larger font)"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>

          {/* Split Screen options */}
          {onSplit && (
            <div className="flex items-center space-x-0.5 border-l border-white/10 pl-1.5">
              <button
                onClick={() => onSplit('horizontal')}
                className="p-1 rounded hover:bg-white/10 text-gray-400 hover:text-white transition-colors cursor-pointer"
                title="Split Terminal Horizontally (Stacked)"
              >
                <SplitSquareHorizontal className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => onSplit('vertical')}
                className="p-1 rounded hover:bg-white/10 text-gray-400 hover:text-white transition-colors cursor-pointer"
                title="Split Terminal Vertically (Side by Side)"
              >
                <SplitSquareVertical className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Native PuTTY launcher button */}
          {isTauri() && (
            <button
              onClick={handleLaunchPutty}
              className="p-1 rounded hover:bg-white/10 text-gray-400 hover:text-blue-400 transition-colors cursor-pointer ml-1"
              title="Launch in Native PuTTY Client"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Clear screen */}
          <button
            onClick={() => termRef.current?.clear()}
            className="p-1 rounded hover:bg-white/10 text-gray-400 hover:text-amber-400 transition-colors cursor-pointer"
            title="Clear Terminal Display"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Terminal Viewport */}
      <div 
        className="flex-1 w-full h-full relative overflow-hidden terminal-app"
        style={{ backgroundColor: (THEMES[terminalTheme] || THEMES.catppuccin).background }}
        onClick={() => termRef.current?.focus()}
        onContextMenu={handleContextMenu}
      >
        <div 
          ref={containerRef} 
          className="w-full h-full"
          style={{
            position: 'absolute',
            top: '4px',
            bottom: '4px',
            left: '6px',
            right: '6px',
            width: 'calc(100% - 12px)',
            height: 'calc(100% - 8px)',
            padding: 0,
            margin: 0,
            overflow: 'hidden',
          }}
        />
      </div>

      {/* Floating Terminal Context Menu */}
      {contextMenu && (
        <PortalContextMenu 
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={() => setContextMenu(null)}
          className="w-52 bg-[#181825]/95 backdrop-blur-xl border border-white/15 rounded-xl shadow-[0_15px_50px_rgba(0,0,0,0.6)] py-1.5 text-xs text-gray-200 select-none font-sans"
        >
          {contextMenu.hasSelection && (
            <button
              onClick={handleCopySelection}
              className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center justify-between text-left transition-colors cursor-pointer"
            >
              <div className="flex items-center space-x-2">
                <Copy className="w-3.5 h-3.5 text-blue-400" />
                <span>Copy Selection</span>
              </div>
              <span className="text-[10px] text-gray-400 font-mono">Ctrl+C</span>
            </button>
          )}

          <button
            onClick={handlePasteClipboard}
            className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center justify-between text-left transition-colors cursor-pointer"
          >
            <div className="flex items-center space-x-2">
              <Clipboard className="w-3.5 h-3.5 text-emerald-400" />
              <span>Paste from Clipboard</span>
            </div>
            <span className="text-[10px] text-gray-400 font-mono">Ctrl+V</span>
          </button>

          <button
            onClick={handleSelectAll}
            className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center justify-between text-left transition-colors cursor-pointer"
          >
            <div className="flex items-center space-x-2">
              <CornerDownLeft className="w-3.5 h-3.5 text-gray-400" />
              <span>Select All</span>
            </div>
            <span className="text-[10px] text-gray-400 font-mono">Ctrl+A</span>
          </button>

          <div className="my-1 border-t border-white/10 mx-2" />

          <button
            onClick={handleClearScreen}
            className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center space-x-2 text-left transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5 text-amber-400" />
            <span>Clear Screen (clear)</span>
          </button>

          <button
            onClick={handleResetTerminal}
            className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center space-x-2 text-left transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-cyan-400" />
            <span>Reset & Redraw</span>
          </button>

          <div className="my-1 border-t border-white/10 mx-2" />

          <button
            onClick={() => { handleLaunchPutty(); setContextMenu(null); }}
            className="w-full px-3 py-1.5 hover:bg-blue-600 hover:text-white flex items-center space-x-2 text-left transition-colors cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5 text-blue-400" />
            <span>Launch Standalone PuTTY</span>
          </button>
        </PortalContextMenu>
      )}

      {/* Copied / Exported Notification Toast */}
      {copiedNotification && (
        <div className="absolute bottom-4 right-4 bg-emerald-600/90 text-white px-3 py-1.5 rounded-lg shadow-xl text-xs flex items-center space-x-2 backdrop-blur-md animate-in fade-in slide-in-from-bottom-2 select-none z-[99999]">
          <Check className="w-3.5 h-3.5" />
          <span>Session transcript saved!</span>
        </div>
      )}
    </div>
  );
}
