import React, { useState, useCallback, useMemo } from 'react';
import { Search, RefreshCw, ChevronRight, ChevronDown, FileCode, CaseSensitive, Regex } from 'lucide-react';
import { sshExec } from '../../../lib/tauri-bridge';

export interface SearchMatch {
  file: string;
  line: number;
  preview: string;
}

export interface EditorSearchPanelProps {
  connId: string;
  projectRoot: string;
  onOpenFileAtLine: (filePath: string, line: number) => void;
}

function shellEscape(val: string): string {
  return `'${val.replace(/'/g, "'\\''")}'`;
}

export const EditorSearchPanel: React.FC<EditorSearchPanelProps> = ({
  connId,
  projectRoot,
  onOpenFileAtLine,
}) => {
  const [query, setQuery] = useState('');
  const [includeGlob, setIncludeGlob] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [useRegex, setUseRegex] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [matches, setMatches] = useState<SearchMatch[]>([]);
  const [collapsedFiles, setCollapsedFiles] = useState<Set<string>>(new Set());

  const runSearch = useCallback(async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      setMatches([]);
      setSearchError(null);
      return;
    }

    setSearching(true);
    setSearchError(null);

    try {
      const root = projectRoot || '/';
      const caseFlag = matchCase ? '' : '-i ';
      const regexFlag = useRegex ? '-E ' : '-F ';
      const globPart = includeGlob.trim()
        ? `--include=${shellEscape(includeGlob.trim())} `
        : '';

      const cmd = `grep -rnI ${caseFlag}${regexFlag}${globPart}--exclude-dir=node_modules --exclude-dir=.git --exclude-dir=target --exclude-dir=dist -m 30 ${shellEscape(trimmed)} ${shellEscape(root)} 2>/dev/null | head -n 200`;
      const res = await sshExec(connId, cmd);
      const parsed: SearchMatch[] = [];

      for (const rawLine of (res.stdout || '').split('\n')) {
        if (!rawLine.trim()) continue;
        const firstColon = rawLine.indexOf(':');
        if (firstColon === -1) continue;
        const secondColon = rawLine.indexOf(':', firstColon + 1);
        if (secondColon === -1) continue;

        const file = rawLine.slice(0, firstColon);
        const lineNum = parseInt(rawLine.slice(firstColon + 1, secondColon), 10);
        const preview = rawLine.slice(secondColon + 1).trim();
        if (file && Number.isFinite(lineNum)) {
          parsed.push({ file, line: lineNum, preview: preview.slice(0, 180) });
        }
      }

      setMatches(parsed);
      setCollapsedFiles(new Set());
    } catch (err: any) {
      setSearchError(String(err?.message || err));
    } finally {
      setSearching(false);
    }
  }, [connId, projectRoot, query, includeGlob, matchCase, useRegex]);

  const grouped = useMemo(() => {
    const map = new Map<string, SearchMatch[]>();
    for (const m of matches) {
      const list = map.get(m.file) || [];
      list.push(m);
      map.set(m.file, list);
    }
    return Array.from(map.entries());
  }, [matches]);

  const toggleFileCollapse = (file: string) => {
    setCollapsedFiles(prev => {
      const next = new Set(prev);
      if (next.has(file)) next.delete(file);
      else next.add(file);
      return next;
    });
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden text-xs">
      <div className="p-3 border-b border-white/[0.08]">
        <span className="font-bold text-xs uppercase tracking-wider text-gray-300 block mb-2">
          Search in Files
        </span>
        <form onSubmit={runSearch} className="space-y-1.5">
          <div className="flex items-center bg-[#11111b] border border-white/10 rounded focus-within:border-blue-500 px-2">
            <Search className="w-3.5 h-3.5 text-gray-500 shrink-0 mr-1.5" />
            <input
              type="text"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Search text in workspace..."
              className="flex-1 bg-transparent py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none font-mono"
            />
            <button
              type="button"
              onClick={() => setMatchCase(v => !v)}
              className={`p-1 rounded transition-colors ${matchCase ? 'bg-blue-600/30 text-blue-300' : 'text-gray-500 hover:text-gray-300'}`}
              title="Match Case"
            >
              <CaseSensitive className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setUseRegex(v => !v)}
              className={`p-1 rounded transition-colors ${useRegex ? 'bg-blue-600/30 text-blue-300' : 'text-gray-500 hover:text-gray-300'}`}
              title="Use Regular Expression"
            >
              <Regex className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex gap-1.5">
            <input
              type="text"
              value={includeGlob}
              onChange={e => setIncludeGlob(e.target.value)}
              placeholder="files e.g. *.ts (optional)"
              className="flex-1 bg-[#11111b] border border-white/10 rounded px-2 py-1 text-[11px] text-gray-300 placeholder-gray-600 focus:outline-none focus:border-blue-500 font-mono"
            />
            <button
              type="submit"
              disabled={searching}
              className="px-2.5 py-1 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white rounded text-[11px] font-medium cursor-pointer flex items-center gap-1"
            >
              {searching ? <RefreshCw className="w-3 h-3 animate-spin" /> : <span>Find</span>}
            </button>
          </div>
        </form>
        <div className="mt-1.5 text-[10px] text-gray-500 font-mono truncate" title={projectRoot}>
          Scope: {projectRoot}
        </div>
      </div>

      {searchError && (
        <div className="p-2.5 bg-rose-500/10 border-b border-rose-500/20 text-rose-300 text-[11px] font-mono">
          {searchError}
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
        {!searching && matches.length === 0 ? (
          <div className="py-8 text-center text-gray-500 text-xs">
            {query.trim() ? 'No matches found (capped at 200 results).' : 'Enter a query and press Enter to search across remote files.'}
          </div>
        ) : (
          <>
            <div className="px-2 py-1 text-[10px] text-gray-400 font-mono">
              {matches.length} results in {grouped.length} files
            </div>
            {grouped.map(([file, items]) => {
              const collapsed = collapsedFiles.has(file);
              const shortName = file.startsWith(projectRoot)
                ? file.slice(projectRoot.length).replace(/^\/+/, '') || file
                : file;
              return (
                <div key={file} className="rounded bg-white/[0.02] border border-white/[0.05] overflow-hidden">
                  <button
                    onClick={() => toggleFileCollapse(file)}
                    className="w-full px-2 py-1 flex items-center justify-between hover:bg-white/5 text-left"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      {collapsed ? <ChevronRight className="w-3 h-3 text-gray-500 shrink-0" /> : <ChevronDown className="w-3 h-3 text-gray-500 shrink-0" />}
                      <FileCode className="w-3 h-3 text-blue-400 shrink-0" />
                      <span className="truncate font-mono text-[11px] text-gray-200">{shortName}</span>
                    </div>
                    <span className="px-1.5 py-0.2 rounded-full bg-white/10 text-[10px] text-gray-400 shrink-0 ml-1">
                      {items.length}
                    </span>
                  </button>
                  {!collapsed && (
                    <div className="border-t border-white/[0.04] divide-y divide-white/[0.03]">
                      {items.map((item, idx) => (
                        <button
                          key={`${item.line}-${idx}`}
                          onClick={() => onOpenFileAtLine(item.file, item.line)}
                          className="w-full px-2.5 py-1 flex items-start gap-2 hover:bg-blue-600/20 text-left font-mono text-[11px] cursor-pointer"
                        >
                          <span className="text-amber-400/80 shrink-0 w-8 text-right">{item.line}:</span>
                          <span className="text-gray-300 truncate">{item.preview}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </>
        )}
      </div>
    </div>
  );
};
