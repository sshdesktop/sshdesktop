import React, { useEffect, useRef, useCallback } from 'react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { listen } from '@tauri-apps/api/event';
import { Terminal as TerminalIcon, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import {
  terminalCreate,
  terminalWrite,
  terminalResize,
  terminalClose,
} from '../../../lib/tauri-bridge';

export interface EditorTerminalTab {
  id: string;
  title: string;
  folder: string;
}

export interface EditorTerminalInstance {
  term: XTerm;
  fitAddon: FitAddon;
  disposed: boolean;
  cleanup?: () => void;
}

export interface EditorTerminalDrawerProps {
  connId: string;
  showTerminal: boolean;
  terminals: EditorTerminalTab[];
  activeTermId: string;
  currentWorkingDir: string;
  tabInstances: React.MutableRefObject<Map<string, EditorTerminalInstance>>;
  onSelectTerminal: (id: string) => void;
  onAddTerminal: (folder?: string) => void;
  onCloseTerminal: (id: string, e?: React.MouseEvent) => void;
  onHideTerminal: () => void;
  onContextMenu: (e: React.MouseEvent, tabId: string, hasSelection: boolean) => void;
  onCopySuccess: () => void;
}

function decodePtyChunk(payload: any): string | Uint8Array | null {
  if (!payload) return null;
  if (typeof payload.text === 'string' && payload.text.length > 0) {
    return payload.text;
  }
  const raw = payload.data;
  if (!raw) return null;
  if (raw instanceof Uint8Array) return raw;
  if (Array.isArray(raw)) return new Uint8Array(raw);
  if (typeof raw === 'object' && raw.buffer && typeof raw.byteLength === 'number') {
    return new Uint8Array(raw.buffer, raw.byteOffset || 0, raw.byteLength);
  }
  return null;
}

export const EditorTerminalDrawer: React.FC<EditorTerminalDrawerProps> = ({
  connId,
  showTerminal,
  terminals,
  activeTermId,
  currentWorkingDir,
  tabInstances,
  onSelectTerminal,
  onAddTerminal,
  onCloseTerminal,
  onHideTerminal,
  onContextMenu,
  onCopySuccess,
}) => {
  const preMountBuffers = useRef<Map<string, (string | Uint8Array)[]>>(new Map());
  const mountingSet = useRef<Set<string>>(new Set());

  // Global terminal output listener with pre-mount buffering & multi-type byte decoding
  useEffect(() => {
    let isCancelled = false;
    let unlistenFn: (() => void) | undefined;

    const handlePayload = (payload: any) => {
      if (!payload || !payload.terminal_id) return;
      const chunk = decodePtyChunk(payload);
      if (!chunk) return;

      const instance = tabInstances.current.get(payload.terminal_id);
      if (instance && !instance.disposed) {
        instance.term.write(chunk);
      } else {
        const buf = preMountBuffers.current.get(payload.terminal_id) || [];
        buf.push(chunk);
        if (buf.length > 200) buf.shift();
        preMountBuffers.current.set(payload.terminal_id, buf);
      }
    };

    const handleWebTerminalOutput = (e: any) => {
      if (!isCancelled) handlePayload(e.detail || e);
    };
    window.addEventListener('terminal-output', handleWebTerminalOutput);

    listen<any>('terminal-output', (event) => {
      if (!isCancelled) handlePayload(event.payload);
    }).then(fn => {
      if (isCancelled) fn();
      else unlistenFn = fn;
    }).catch(() => {});

    return () => {
      isCancelled = true;
      window.removeEventListener('terminal-output', handleWebTerminalOutput);
      if (unlistenFn) unlistenFn();
    };
  }, [tabInstances]);

  // Fit active terminal & sync PTY size on drawer visibility or tab change
  useEffect(() => {
    if (!showTerminal) return;
    const timer = setTimeout(() => {
      const activeInst = tabInstances.current.get(activeTermId);
      if (!activeInst || activeInst.disposed) return;
      try {
        activeInst.fitAddon.fit();
        activeInst.term.focus();
        if (activeInst.term.rows && activeInst.term.cols) {
          terminalResize(activeTermId, activeInst.term.rows, activeInst.term.cols).catch(() => {});
        }
      } catch {}
    }, 60);
    return () => clearTimeout(timer);
  }, [showTerminal, activeTermId, tabInstances]);

  // Dispose all PTY instances when drawer unmounts
  useEffect(() => {
    const instances = tabInstances.current;
    return () => {
      instances.forEach((inst, id) => {
        inst.disposed = true;
        try { inst.cleanup?.(); } catch {}
        try { inst.term.dispose(); } catch {}
        terminalClose(id).catch(() => {});
      });
      instances.clear();
    };
  }, [tabInstances]);

  const mountPtyTerminal = useCallback(async (tabId: string, folder: string, el: HTMLDivElement) => {
    if (tabInstances.current.has(tabId) || mountingSet.current.has(tabId)) {
      const inst = tabInstances.current.get(tabId);
      try {
        inst?.fitAddon.fit();
        if (inst?.term.rows && inst?.term.cols) {
          terminalResize(tabId, inst.term.rows, inst.term.cols).catch(() => {});
        }
      } catch {}
      return;
    }

    mountingSet.current.add(tabId);

    const term = new XTerm({
      cursorBlink: true,
      cursorStyle: 'bar',
      fontSize: 13,
      fontFamily: "'JetBrains Mono', 'Fira Code', 'Consolas', monospace",
      theme: {
        background: '#11111b',
        foreground: '#cdd6f4',
        cursor: '#58a6ff',
        selectionBackground: 'rgba(88, 166, 255, 0.35)',
        black: '#303446',
        red: '#e78284',
        green: '#a6d189',
        yellow: '#e5c890',
        blue: '#8caaee',
        magenta: '#f4b8e4',
        cyan: '#81c8be',
        white: '#c6d0f5',
      },
      allowTransparency: true,
      convertEol: true,
    });

    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.loadAddon(new WebLinksAddon());
    term.open(el);

    const instance: EditorTerminalInstance = {
      term,
      fitAddon,
      disposed: false,
    };

    const onContextMenuHandler = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const sel = term.getSelection() || '';
      onContextMenu(e as any, tabId, Boolean(sel.trim().length > 0));
    };
    el.addEventListener('contextmenu', onContextMenuHandler);

    const ro = new ResizeObserver(() => {
      requestAnimationFrame(() => {
        if (!instance.disposed && el.clientWidth > 0 && el.clientHeight > 0) {
          try {
            fitAddon.fit();
            if (term.rows && term.cols) {
              terminalResize(tabId, term.rows, term.cols).catch(() => {});
            }
          } catch {}
        }
      });
    });
    ro.observe(el);

    instance.cleanup = () => {
      el.removeEventListener('contextmenu', onContextMenuHandler);
      ro.disconnect();
    };

    tabInstances.current.set(tabId, instance);
    mountingSet.current.delete(tabId);

    // Flush any buffered output received before mount
    const buffered = preMountBuffers.current.get(tabId);
    if (buffered && buffered.length > 0) {
      for (const chunk of buffered) term.write(chunk);
      preMountBuffers.current.delete(tabId);
    }

    setTimeout(() => {
      try {
        fitAddon.fit();
        if (term.rows && term.cols) {
          terminalResize(tabId, term.rows, term.cols).catch(() => {});
        }
      } catch {}
    }, 60);

    term.attachCustomKeyEventHandler((e: KeyboardEvent) => {
      const isCmdOrCtrl = e.ctrlKey || e.metaKey;
      if (isCmdOrCtrl && !e.shiftKey && (e.key === 'c' || e.key === 'C')) {
        const sel = term.getSelection();
        if (sel && sel.length > 0) {
          if (e.type === 'keydown') {
            navigator.clipboard.writeText(sel).then(onCopySuccess).catch(() => {});
          }
          return false;
        }
        return true;
      }
      if (isCmdOrCtrl && (e.key === 'v' || e.key === 'V')) {
        if (e.type === 'keydown') {
          navigator.clipboard.readText().then(text => {
            if (text) {
              terminalWrite(tabId, Array.from(new TextEncoder().encode(text))).catch(() => {});
            }
          }).catch(() => {});
        }
        return false;
      }
      if (isCmdOrCtrl && (e.key === 'a' || e.key === 'A')) {
        if (e.type === 'keydown') term.selectAll();
        return false;
      }
      return true;
    });

    term.onData(data => {
      terminalWrite(tabId, Array.from(new TextEncoder().encode(data))).catch(() => {});
    });

    term.onResize(({ cols, rows }) => {
      terminalResize(tabId, rows, cols).catch(() => {});
    });

    try {
      await terminalCreate(connId, term.rows || 20, term.cols || 80, tabId);
      if (term.rows && term.cols) {
        terminalResize(tabId, term.rows, term.cols).catch(() => {});
      }
      if (folder && folder !== '/') {
        const cdPayload = `cd '${folder.replace(/'/g, "'\\''")}' && clear\r\n`;
        const bytes = Array.from(new TextEncoder().encode(cdPayload));
        setTimeout(async () => {
          for (let attempt = 0; attempt < 3; attempt++) {
            try {
              await terminalWrite(tabId, bytes);
              break;
            } catch {
              await new Promise(r => setTimeout(r, 200));
            }
          }
        }, 150);
      }
    } catch (err: any) {
      term.writeln(`\r\n\x1b[31m[Failed to connect bash PTY: ${err?.message || err}]\x1b[0m\r\n`);
    }
  }, [connId, onContextMenu, onCopySuccess, tabInstances]);

  return (
    <div
      style={{ display: showTerminal ? 'flex' : 'none', height: '240px' }}
      className="bg-[#11111b] border-t border-white/10 flex-col shrink-0 z-20"
    >
      <div className="h-8 bg-[#181825] px-2 flex items-center justify-between border-b border-white/[0.08] text-xs select-none">
        <div className="flex items-center space-x-1 overflow-x-auto scrollbar-none flex-1">
          {terminals.map(term => {
            const isActive = activeTermId === term.id;
            return (
              <div
                key={term.id}
                onClick={() => {
                  onSelectTerminal(term.id);
                  const inst = tabInstances.current.get(term.id);
                  try { inst?.term.focus(); } catch {}
                }}
                className={`px-2.5 py-1 rounded text-xs font-mono flex items-center space-x-1.5 cursor-pointer transition-colors ${
                  isActive
                    ? 'bg-[#11111b] text-emerald-400 font-bold border-b border-emerald-400'
                    : 'text-gray-400 hover:bg-white/5 hover:text-white'
                }`}
              >
                <TerminalIcon className="w-3 h-3 shrink-0 text-emerald-400" />
                <span className="truncate max-w-[120px]">{term.title}</span>
                {terminals.length > 1 && (
                  <button
                    onClick={(e) => onCloseTerminal(term.id, e)}
                    className="hover:bg-white/20 p-0.5 rounded text-gray-500 hover:text-white"
                    title="Kill Terminal"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                )}
              </div>
            );
          })}

          <button
            onClick={() => onAddTerminal()}
            className="p-1 rounded text-gray-400 hover:text-white hover:bg-white/10 ml-1"
            title="New Bash Terminal in Current Folder"
          >
            <Plus className="w-3.5 h-3.5 text-emerald-400" />
          </button>
        </div>

        <div className="flex items-center space-x-2 shrink-0 ml-2">
          <span className="text-[10px] text-gray-400 font-mono bg-white/5 px-2 py-0.5 rounded truncate max-w-xs">
            📁 {currentWorkingDir}
          </span>
          <button
            onClick={() => {
              const inst = tabInstances.current.get(activeTermId);
              if (inst) {
                inst.term.clear();
                terminalWrite(activeTermId, Array.from(new TextEncoder().encode('clear\r'))).catch(() => {});
              }
            }}
            className="p-1 text-gray-400 hover:text-amber-400 hover:bg-white/5 rounded transition-colors"
            title="Clear Terminal Screen (clear)"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => onCloseTerminal(activeTermId)}
            className="p-1 text-gray-400 hover:text-rose-400 hover:bg-white/5 rounded"
            title="Kill Current Terminal"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onHideTerminal}
            className="p-1 text-gray-400 hover:text-white hover:bg-white/5 rounded"
            title="Close Terminal Panel (Ctrl+`)"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-hidden relative bg-[#11111b]">
        {terminals.map(term => {
          const isActive = term.id === activeTermId;
          return (
            <div
              key={term.id}
              style={{ display: isActive ? 'block' : 'none' }}
              className="w-full h-full p-2"
              onContextMenu={(e) => {
                const inst = tabInstances.current.get(term.id);
                const sel = inst?.term.getSelection() || '';
                onContextMenu(e, term.id, Boolean(sel.trim().length > 0));
              }}
              ref={el => {
                if (el) mountPtyTerminal(term.id, term.folder, el);
              }}
            />
          );
        })}
      </div>
    </div>
  );
};
