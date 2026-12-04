import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Search, X, Sparkles, Play, CornerDownLeft, ShieldAlert, Shield,
  Plus, Trash2, Radio, Clock, BookmarkPlus, CheckCircle2, AlertTriangle
} from 'lucide-react';
import {
  TERMINAL_SUGGESTION_CATEGORIES,
  TerminalCommandSuggestion,
  TerminalSuggestionCategory,
  CustomSnippet,
  extractCommandPlaceholders,
  fillCommandPlaceholders,
  classifyCommandRisk,
  rankTerminalSuggestions,
} from '../terminal-suggestions';

interface TerminalSuggestionsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  initialQuery?: string;
  history: TerminalCommandSuggestion[];
  customSnippets: CustomSnippet[];
  tabCount: number;
  activeTabTitle: string;
  onInsertCommand: (cmd: string) => void;
  onExecuteCommand: (cmd: string, broadcastAll?: boolean) => void;
  onSaveCustomSnippet: (input: {
    title: string;
    command: string;
    description?: string;
    category?: TerminalSuggestionCategory;
  }) => void;
  onDeleteCustomSnippet: (id: string) => void;
  onClearHistory: () => void;
}

export function TerminalSuggestionsDrawer({
  isOpen,
  onClose,
  initialQuery = '',
  history,
  customSnippets,
  tabCount,
  activeTabTitle,
  onInsertCommand,
  onExecuteCommand,
  onSaveCustomSnippet,
  onDeleteCustomSnippet,
  onClearHistory,
}: TerminalSuggestionsDrawerProps) {
  const [query, setQuery] = useState(initialQuery);
  const [selectedCategory, setSelectedCategory] = useState<TerminalSuggestionCategory | 'All'>('All');
  const [selectedItem, setSelectedItem] = useState<TerminalCommandSuggestion | null>(null);
  const [placeholderValues, setPlaceholderValues] = useState<Record<string, string>>({});
  const [showNewSnippetForm, setShowNewSnippetForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCmd, setNewCmd] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [confirmAction, setConfirmAction] = useState<{
    cmd: string;
    broadcastAll: boolean;
    reason: string;
  } | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery(initialQuery);
      setConfirmAction(null);
      setTimeout(() => searchInputRef.current?.focus(), 40);
    }
  }, [isOpen, initialQuery]);

  const ranked = useMemo(
    () => rankTerminalSuggestions(query, history, customSnippets, selectedCategory, 40),
    [query, history, customSnippets, selectedCategory]
  );

  useEffect(() => {
    if (selectedItem) {
      const stillPresent = ranked.find((r) => r.id === selectedItem.id);
      if (!stillPresent) {
        setSelectedItem(ranked[0] || null);
      }
    } else if (ranked.length > 0) {
      setSelectedItem(ranked[0]);
    }
  }, [ranked, selectedItem]);

  useEffect(() => {
    setPlaceholderValues({});
  }, [selectedItem?.id]);

  if (!isOpen) return null;

  const activePlaceholders = selectedItem ? extractCommandPlaceholders(selectedItem.command) : [];
  const resolvedPreview = selectedItem
    ? fillCommandPlaceholders(selectedItem.command, placeholderValues)
    : '';
  const hasUnfilled = extractCommandPlaceholders(resolvedPreview).length > 0;
  const effectiveRisk = selectedItem ? classifyCommandRisk(resolvedPreview) : 'safe';

  const handleDispatchExecute = (item: TerminalCommandSuggestion, cmdString: string, broadcastAll = false) => {
    const risk = classifyCommandRisk(cmdString);
    if (risk === 'destructive' || (broadcastAll && tabCount > 1)) {
      setConfirmAction({
        cmd: cmdString,
        broadcastAll,
        reason:
          risk === 'destructive'
            ? 'This command performs destructive system modifications and cannot be undone.'
            : `This command will execute simultaneously across all ${tabCount} open terminal tabs.`,
      });
      return;
    }
    onExecuteCommand(cmdString, broadcastAll);
    onClose();
  };

  const handleCreateSnippet = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCmd.trim()) return;
    onSaveCustomSnippet({
      title: newTitle.trim() || newCmd.trim().slice(0, 32),
      command: newCmd.trim(),
      description: newDesc.trim() || 'Custom user command snippet',
      category: 'Custom',
    });
    setNewTitle('');
    setNewCmd('');
    setNewDesc('');
    setShowNewSnippetForm(false);
    setSelectedCategory('Custom');
  };

  return (
    <div
      className="absolute inset-0 z-40 bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 select-none animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl h-[85%] max-h-[620px] bg-[#141522]/98 border border-white/15 rounded-2xl shadow-[0_24px_80px_rgba(0,0,0,0.85)] flex flex-col overflow-hidden text-xs text-gray-200 font-sans"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header + Search */}
        <div className="px-4 py-3 border-b border-white/10 bg-[#10111b] flex flex-col gap-2.5 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center space-x-2">
              <div className="w-7 h-7 rounded-lg bg-blue-600/20 border border-blue-500/30 flex items-center justify-center">
                <Sparkles className="w-4 h-4 text-blue-400" />
              </div>
              <div>
                <h3 className="font-bold text-sm text-white leading-tight">
                  Command Suggestions &amp; Enterprise Snippets
                </h3>
                <p className="text-[11px] text-gray-400">
                  Target tab: <span className="text-cyan-300 font-mono">{activeTabTitle}</span>
                </p>
              </div>
            </div>

            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={() => setShowNewSnippetForm((v) => !v)}
                className="px-2.5 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 text-[11px] font-medium flex items-center space-x-1 cursor-pointer transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{showNewSnippetForm ? 'Close Form' : 'New Snippet'}</span>
              </button>

              {selectedCategory === 'History' && history.length > 0 && (
                <button
                  type="button"
                  onClick={onClearHistory}
                  className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 text-[11px] font-medium flex items-center space-x-1 cursor-pointer transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear History</span>
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg hover:bg-white/10 text-gray-400 hover:text-white cursor-pointer"
                title="Close (Esc)"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  onClose();
                } else if (e.key === 'Enter' && selectedItem && !showNewSnippetForm && !hasUnfilled) {
                  e.preventDefault();
                  handleDispatchExecute(selectedItem, resolvedPreview, false);
                }
              }}
              placeholder="Search commands, flags, services, docker, nginx, ss, df, journalctl..."
              className="w-full bg-[#181929] border border-white/15 focus:border-blue-500 rounded-xl pl-9 pr-8 py-2 text-xs text-white placeholder-gray-500 outline-none font-mono"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-2.5 top-2.5 text-gray-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Category Strip */}
          <div className="flex items-center space-x-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {TERMINAL_SUGGESTION_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-2.5 py-1 rounded-lg text-[11px] whitespace-nowrap transition-colors cursor-pointer border ${
                  selectedCategory === cat
                    ? 'bg-blue-600 text-white border-blue-500 font-semibold shadow-sm'
                    : 'bg-white/[0.04] text-gray-300 border-white/10 hover:bg-white/10'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Optional Custom Snippet Form */}
        {showNewSnippetForm && (
          <form
            onSubmit={handleCreateSnippet}
            className="p-3.5 bg-[#191b2d] border-b border-white/10 grid grid-cols-1 sm:grid-cols-3 gap-2.5 shrink-0"
          >
            <input
              type="text"
              placeholder="Snippet Title (e.g. Tail Nginx Errors)"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              className="bg-[#10111b] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-blue-500"
            />
            <input
              type="text"
              required
              placeholder="Command (supports {{var}} placeholders)"
              value={newCmd}
              onChange={(e) => setNewCmd(e.target.value)}
              className="bg-[#10111b] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono outline-none focus:border-blue-500"
            />
            <div className="flex items-center gap-2">
              <input
                type="text"
                placeholder="Description (optional)"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                className="flex-1 bg-[#10111b] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-blue-500"
              />
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center space-x-1 shrink-0 cursor-pointer"
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                <span>Save</span>
              </button>
            </div>
          </form>
        )}

        {/* Split Body: Left Suggestion List / Right Inspector & Runner */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
          {/* Left Results List */}
          <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5 border-b md:border-b-0 md:border-r border-white/10">
            {ranked.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-gray-400 p-6 text-center space-y-2">
                <Search className="w-7 h-7 text-gray-500" />
                <p className="text-xs">No matching commands found in {selectedCategory}.</p>
              </div>
            ) : (
              ranked.map((item) => {
                const isSelected = selectedItem?.id === item.id;
                return (
                  <div
                    key={item.id}
                    onClick={() => setSelectedItem(item)}
                    className={`p-2.5 rounded-xl border transition-all cursor-pointer flex items-start justify-between gap-2 ${
                      isSelected
                        ? 'bg-blue-600/15 border-blue-500/50 shadow-sm'
                        : 'bg-white/[0.03] border-white/[0.06] hover:bg-white/[0.07] hover:border-white/15'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center space-x-2">
                        {item.source === 'history' && <Clock className="w-3 h-3 text-cyan-400 shrink-0" />}
                        <span className="font-semibold text-white truncate">{item.title}</span>
                        <RiskPill risk={item.riskLevel} />
                      </div>
                      <div className="font-mono text-[11px] text-blue-300/90 truncate">{item.command}</div>
                    </div>

                    {item.source === 'custom' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteCustomSnippet(item.id);
                        }}
                        className="p-1 rounded hover:bg-rose-500/20 text-gray-400 hover:text-rose-400 shrink-0 cursor-pointer"
                        title="Delete custom snippet"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Right Command Inspector, Placeholder Form & Execution Controls */}
          <div className="w-full md:w-[340px] shrink-0 bg-[#10111b]/80 p-3.5 flex flex-col justify-between gap-3 overflow-y-auto">
            {selectedItem ? (
              <>
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-white/10 text-[10px] font-medium text-gray-300">
                      {selectedItem.category}
                    </span>
                    <RiskPill risk={effectiveRisk} />
                  </div>

                  <div>
                    <h4 className="font-bold text-sm text-white">{selectedItem.title}</h4>
                    <p className="text-[11px] text-gray-400 mt-1 leading-relaxed">
                      {selectedItem.description}
                    </p>
                  </div>

                  {/* Interactive Parameters */}
                  {activePlaceholders.length > 0 && (
                    <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 space-y-2">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                        Command Parameters
                      </div>
                      {activePlaceholders.map((param) => (
                        <div key={param} className="space-y-1">
                          <label className="text-[10px] font-mono text-gray-300 block">{`{{${param}}}`}</label>
                          <input
                            type="text"
                            placeholder={`Enter ${param}...`}
                            value={placeholderValues[param] || ''}
                            onChange={(e) =>
                              setPlaceholderValues((prev) => ({ ...prev, [param]: e.target.value }))
                            }
                            className="w-full bg-[#141522] border border-white/15 focus:border-blue-500 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono outline-none"
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Command Preview */}
                  <div className="space-y-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">
                      Command Preview
                    </div>
                    <pre className="p-2.5 rounded-xl bg-black/50 border border-white/10 text-[11px] font-mono text-emerald-300 whitespace-pre-wrap break-all select-text">
                      {resolvedPreview}
                    </pre>
                  </div>
                </div>

                {/* Actions */}
                <div className="space-y-2 pt-2 border-t border-white/10">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onInsertCommand(resolvedPreview);
                        onClose();
                      }}
                      className="py-2 px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-medium flex items-center justify-center space-x-1.5 cursor-pointer transition-colors"
                      title="Paste into prompt without pressing Enter"
                    >
                      <CornerDownLeft className="w-3.5 h-3.5 text-cyan-400" />
                      <span>Insert</span>
                    </button>

                    <button
                      type="button"
                      disabled={hasUnfilled}
                      onClick={() => handleDispatchExecute(selectedItem, resolvedPreview, false)}
                      className={`py-2 px-3 rounded-xl font-semibold flex items-center justify-center space-x-1.5 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                        effectiveRisk === 'destructive'
                          ? 'bg-rose-600 hover:bg-rose-500 text-white'
                          : 'bg-blue-600 hover:bg-blue-500 text-white'
                      }`}
                      title={hasUnfilled ? 'Fill required parameters above first' : 'Execute in active tab'}
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>Run Now</span>
                    </button>
                  </div>

                  {tabCount > 1 && (
                    <button
                      type="button"
                      disabled={hasUnfilled}
                      onClick={() => handleDispatchExecute(selectedItem, resolvedPreview, true)}
                      className="w-full py-1.5 px-3 rounded-xl bg-purple-600/20 hover:bg-purple-600/30 border border-purple-500/30 text-purple-200 font-medium flex items-center justify-center space-x-1.5 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                      title={`Run this command across all ${tabCount} open terminal tabs`}
                    >
                      <Radio className="w-3.5 h-3.5 text-purple-400" />
                      <span>Broadcast to All {tabCount} Tabs</span>
                    </button>
                  )}
                </div>
              </>
            ) : (
              <div className="h-full flex items-center justify-center text-gray-500 text-xs">
                Select a command to inspect details.
              </div>
            )}
          </div>
        </div>

        {/* Destructive / Broadcast Confirmation Overlay */}
        {confirmAction && (
          <div className="absolute inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-[#181a2c] border border-rose-500/40 rounded-2xl max-w-md w-full p-5 space-y-3.5 shadow-2xl">
              <div className="flex items-center space-x-2.5 text-rose-300">
                <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0" />
                <h4 className="font-bold text-sm text-white">
                  {confirmAction.broadcastAll ? 'Confirm Multi-Tab Broadcast' : 'Destructive Command Warning'}
                </h4>
              </div>
              <p className="text-xs text-gray-300 leading-relaxed">{confirmAction.reason}</p>
              <pre className="p-2.5 rounded-xl bg-black/60 border border-white/10 font-mono text-[11px] text-rose-300 whitespace-pre-wrap break-all">
                {confirmAction.cmd}
              </pre>
              <div className="flex justify-end space-x-2 pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setConfirmAction(null)}
                  className="px-4 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-gray-200 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onExecuteCommand(confirmAction.cmd, confirmAction.broadcastAll);
                    setConfirmAction(null);
                    onClose();
                  }}
                  className="px-4 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-semibold cursor-pointer"
                >
                  Confirm &amp; Execute
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function RiskPill({ risk }: { risk: 'safe' | 'elevated' | 'destructive' }) {
  if (risk === 'destructive') {
    return (
      <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-rose-500/20 text-rose-300 border border-rose-500/30 flex items-center space-x-1 shrink-0">
        <ShieldAlert className="w-2.5 h-2.5" />
        <span>Destructive</span>
      </span>
    );
  }
  if (risk === 'elevated') {
    return (
      <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-amber-500/20 text-amber-300 border border-amber-500/30 flex items-center space-x-1 shrink-0">
        <Shield className="w-2.5 h-2.5" />
        <span>Sudo</span>
      </span>
    );
  }
  return (
    <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-emerald-500/15 text-emerald-300 border border-emerald-500/25 flex items-center space-x-1 shrink-0">
      <CheckCircle2 className="w-2.5 h-2.5" />
      <span>Safe</span>
    </span>
  );
}
