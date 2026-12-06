import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Eye,
  FileCode,
  Lock,
  Save,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';

export interface OpenEditorItem {
  id: string;
  name: string;
  remotePath: string;
  isModified?: boolean;
  isReadOnly?: boolean;
  requiresSudo?: boolean;
  isMedia?: boolean;
}

export interface OpenEditorsMenuProps {
  files: OpenEditorItem[];
  activeFileId: string;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tabId: string, e?: React.MouseEvent) => void;
  onCloseSavedTabs: () => void;
  onCloseAllTabs: () => void;
  onSaveAll: () => void;
}

/**
 * VS Code-style "Open Editors" searchable dropdown menu for switching cleanly
 * between many opened files without hunting along a horizontally scrolling tab bar.
 */
export const OpenEditorsMenu: React.FC<OpenEditorsMenuProps> = ({
  files,
  activeFileId,
  onSelectTab,
  onCloseTab,
  onCloseSavedTabs,
  onCloseAllTabs,
  onSaveAll,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleEsc);
    const timer = setTimeout(() => inputRef.current?.focus(), 20);
    return () => {
      window.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleEsc);
      clearTimeout(timer);
    };
  }, [isOpen]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return files;
    return files.filter(
      f => f.name.toLowerCase().includes(q) || f.remotePath.toLowerCase().includes(q)
    );
  }, [files, query]);

  const dirtyCount = useMemo(
    () => files.filter(f => f.isModified && !f.isMedia && !f.isReadOnly).length,
    [files]
  );

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => {
          setQuery('');
          setIsOpen(prev => !prev);
        }}
        title={`Open Editors (${files.length}) — Switch, filter, or manage open files`}
        aria-label={`Open Editors (${files.length})`}
        className={`h-7 px-1.5 rounded-md text-[11px] font-mono flex items-center gap-1 transition-colors cursor-pointer ${
          isOpen
            ? 'bg-blue-600/25 text-blue-300 border border-blue-500/40'
            : 'bg-white/5 hover:bg-white/10 text-gray-300 border border-white/10'
        }`}
      >
        <span className="font-semibold">{files.length}</span>
        <ChevronDown className="w-3 h-3 text-gray-400" />
      </button>

      {isOpen && (
        <div className="absolute right-0 top-8 z-[120] w-80 max-w-[90vw] bg-[#181825] border border-white/15 rounded-xl shadow-2xl overflow-hidden backdrop-blur-xl animate-in fade-in zoom-in-95 duration-100">
          {/* Header + Search */}
          <div className="p-2 border-b border-white/10 bg-[#14141e]">
            <div className="flex items-center justify-between mb-1.5 px-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                Open Editors ({files.length})
              </span>
              <div className="flex items-center gap-1">
                {dirtyCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      onSaveAll();
                      setIsOpen(false);
                    }}
                    title="Save All Modified Files"
                    className="p-1 rounded hover:bg-white/10 text-indigo-400 hover:text-indigo-300 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onCloseSavedTabs();
                    setIsOpen(false);
                  }}
                  title="Close Saved (Unmodified) Tabs"
                  className="p-1 rounded hover:bg-white/10 text-gray-400 hover:text-emerald-300 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onCloseAllTabs();
                    setIsOpen(false);
                  }}
                  title="Close All Tabs"
                  className="p-1 rounded hover:bg-rose-500/20 text-gray-400 hover:text-rose-300 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="relative flex items-center">
              <Search className="w-3.5 h-3.5 text-gray-500 absolute left-2 pointer-events-none" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Filter opened files..."
                className="w-full bg-[#11111b] border border-white/10 rounded-lg pl-7 pr-2 py-1 text-xs text-white font-mono focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {/* Open Tabs List */}
          <div className="max-h-72 overflow-y-auto py-1 divide-y divide-white/[0.03]">
            {filtered.length === 0 ? (
              <div className="py-5 text-center text-xs text-gray-500 font-mono">
                No open files match &quot;{query}&quot;
              </div>
            ) : (
              filtered.map(file => {
                const isActive = file.id === activeFileId;
                const parentDir = file.remotePath.includes('/')
                  ? file.remotePath.slice(0, file.remotePath.lastIndexOf('/')) || '/'
                  : '';
                return (
                  <div
                    key={file.id}
                    onClick={() => {
                      onSelectTab(file.id);
                      setIsOpen(false);
                    }}
                    className={`px-2.5 py-1.5 flex items-center justify-between gap-2 cursor-pointer group transition-colors ${
                      isActive
                        ? 'bg-blue-600/20 text-blue-300 border-l-2 border-blue-500'
                        : 'text-gray-300 hover:bg-white/5'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      {file.isReadOnly ? (
                        <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      ) : file.requiresSudo ? (
                        <ShieldCheck className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                      ) : file.isMedia ? (
                        <Eye className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      ) : (
                        <FileCode className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-mono truncate font-medium">
                          {file.name}
                        </div>
                        {parentDir && (
                          <div className="text-[10px] font-mono text-gray-500 truncate">
                            {parentDir}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {file.isModified && !file.isReadOnly && (
                        <span
                          className="w-2 h-2 rounded-full bg-amber-400"
                          title="Unsaved changes"
                        />
                      )}
                      {file.isReadOnly && (
                        <span className="text-[9px] px-1 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/25 font-sans">
                          RO
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          onCloseTab(file.id, e);
                        }}
                        title={`Close ${file.name}`}
                        className="p-0.5 rounded hover:bg-white/15 text-gray-400 hover:text-white cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
