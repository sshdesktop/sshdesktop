import React from 'react';
import { Sparkles, Play, CornerDownLeft, X, ShieldAlert, Terminal as TerminalIcon } from 'lucide-react';
import {
  TerminalCommandSuggestion,
  extractCommandPlaceholders,
} from '../terminal-suggestions';

interface TerminalSuggestionBarProps {
  promptBuffer: string;
  suggestions: TerminalCommandSuggestion[];
  inAltScreen: boolean;
  onInsertSuggestion: (item: TerminalCommandSuggestion) => void;
  onRunSuggestion: (item: TerminalCommandSuggestion) => void;
  onOpenDrawer: () => void;
  onDismiss: () => void;
}

export function TerminalSuggestionBar({
  promptBuffer,
  suggestions,
  inAltScreen,
  onInsertSuggestion,
  onRunSuggestion,
  onOpenDrawer,
  onDismiss,
}: TerminalSuggestionBarProps) {
  if (inAltScreen || suggestions.length === 0) {
    return null;
  }

  const trimmedPrompt = promptBuffer.trim();

  return (
    <div
      className="h-8 min-h-[32px] bg-[#10111c]/95 border-t border-white/[0.08] px-2.5 flex items-center justify-between gap-2 text-[11px] font-mono select-none overflow-hidden shrink-0"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center space-x-1.5 min-w-0 flex-1 overflow-x-auto no-scrollbar">
        <button
          type="button"
          onClick={onOpenDrawer}
          className="flex items-center space-x-1 px-1.5 py-0.5 rounded bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 text-blue-300 shrink-0 transition-colors cursor-pointer"
          title="Open Command Suggestions & Snippets (Ctrl+K)"
        >
          <Sparkles className="w-3 h-3 text-blue-400" />
          <span className="text-[10px] font-sans font-semibold">
            {trimmedPrompt ? `Match "${trimmedPrompt.slice(0, 14)}${trimmedPrompt.length > 14 ? '...' : ''}"` : 'Suggestions'}
          </span>
        </button>

        {suggestions.slice(0, 4).map((item) => {
          const hasPlaceholders = extractCommandPlaceholders(item.command).length > 0;
          const dotColor =
            item.riskLevel === 'destructive'
              ? 'bg-rose-400'
              : item.riskLevel === 'elevated'
              ? 'bg-amber-400'
              : item.source === 'history'
              ? 'bg-cyan-400'
              : 'bg-emerald-400';

          return (
            <div
              key={item.id}
              className="group flex items-center bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 hover:border-blue-500/40 rounded-lg transition-all shrink-0 max-w-[260px]"
            >
              <button
                type="button"
                onClick={(e) => {
                  if (e.shiftKey) {
                    onRunSuggestion(item);
                  } else {
                    onInsertSuggestion(item);
                  }
                }}
                className="flex items-center space-x-1.5 px-2 py-0.5 text-left min-w-0 cursor-pointer"
                title={`${item.title}\n${item.command}\n\nClick: Insert${hasPlaceholders ? ' / Fill Parameters' : ''} | Shift+Click: Run`}
              >
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColor}`} />
                <span className="text-gray-200 truncate text-[10px]">{item.title}</span>
                {hasPlaceholders && (
                  <span className="text-[9px] text-amber-300/90 px-1 rounded bg-amber-500/15 shrink-0">
                    vars
                  </span>
                )}
                {item.riskLevel === 'destructive' && (
                  <ShieldAlert className="w-3 h-3 text-rose-400 shrink-0" />
                )}
              </button>

              {!hasPlaceholders && (
                <button
                  type="button"
                  onClick={() => onRunSuggestion(item)}
                  className="pr-1.5 pl-0.5 py-0.5 text-gray-400 hover:text-emerald-400 transition-colors cursor-pointer shrink-0"
                  title={`Run immediately: ${item.command}`}
                >
                  <Play className="w-2.5 h-2.5 fill-current" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex items-center space-x-1.5 shrink-0">
        <button
          type="button"
          onClick={onOpenDrawer}
          className="hidden md:flex items-center space-x-1 px-2 py-0.5 rounded bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white border border-white/10 text-[10px] font-sans cursor-pointer transition-colors"
          title="Browse All Command Suggestions & Snippets (Ctrl+K)"
        >
          <TerminalIcon className="w-2.5 h-2.5 text-cyan-400" />
          <span>Ctrl+K</span>
          <CornerDownLeft className="w-2.5 h-2.5 text-gray-400" />
        </button>

        <button
          type="button"
          onClick={onDismiss}
          className="p-0.5 rounded text-gray-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          title="Hide Suggestion Bar"
        >
          <X className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
}
