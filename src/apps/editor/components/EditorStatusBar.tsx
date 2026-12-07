import React from 'react';
import {
  GitBranch,
  RefreshCw,
  Lock,
  ShieldCheck,
  Unlock,
  Zap,
  Code2,
  ChevronDown,
  Terminal as TerminalIcon,
  Sparkles,
  AlertTriangle,
} from 'lucide-react';
import { getLanguageDisplayName } from '../languages';
import type { ValidationIssue } from '../editor-suggestions';

export interface EditorStatusBarProps {
  isGitRepo: boolean;
  currentBranch: string;
  onOpenGit: () => void;
  activePath: string;
  loadingAction: string | null;
  fileSize?: number;
  eol: 'LF' | 'CRLF';
  cursorPos: { line: number; col: number; selected?: number };
  onGoToLine: () => void;
  tabSize: number;
  onCycleTabSize: () => void;
  wordWrap: 'on' | 'off';
  onToggleWordWrap: () => void;
  suggestionsEnabled: boolean;
  onToggleSuggestions: () => void;
  validationIssues: ValidationIssue[];
  onRevealIssueLine: (line: number) => void;
  activeFileState?: {
    id: string;
    isReadOnly?: boolean;
    requiresSudo?: boolean;
    isModified?: boolean;
    language?: string;
  };
  onRecheckPermissions: (tabId: string) => void;
  autoSaveEnabled: boolean;
  autoSaveStatus: 'idle' | 'saving' | 'saved' | 'error';
  onToggleAutoSave: () => void;
  onOpenLanguagePicker: () => void;
  showTerminal: boolean;
  onToggleTerminal: () => void;
  terminalCount: number;
}

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export const EditorStatusBar: React.FC<EditorStatusBarProps> = ({
  isGitRepo,
  currentBranch,
  onOpenGit,
  activePath,
  loadingAction,
  fileSize,
  eol,
  cursorPos,
  onGoToLine,
  tabSize,
  onCycleTabSize,
  wordWrap,
  onToggleWordWrap,
  suggestionsEnabled,
  onToggleSuggestions,
  validationIssues,
  onRevealIssueLine,
  activeFileState,
  onRecheckPermissions,
  autoSaveEnabled,
  autoSaveStatus,
  onToggleAutoSave,
  onOpenLanguagePicker,
  showTerminal,
  onToggleTerminal,
  terminalCount,
}) => {
  return (
    <div className="h-6 bg-[#14141e] border-t border-white/[0.08] px-3 flex items-center justify-between text-[11px] font-mono text-gray-400 shrink-0 select-none overflow-x-auto scrollbar-none">
      <div className="flex items-center space-x-3 truncate min-w-0">
        {isGitRepo ? (
          <button
            onClick={onOpenGit}
            className="flex items-center gap-1 text-blue-400 hover:underline shrink-0 cursor-pointer"
          >
            <GitBranch className="w-3 h-3" />
            <span>{currentBranch}</span>
          </button>
        ) : (
          <span className="text-gray-500 flex items-center gap-1 shrink-0">
            <GitBranch className="w-3 h-3" />
            <span>No Git Repo</span>
          </span>
        )}
        <span className="text-gray-400 truncate max-w-xs" title={activePath}>
          SFTP: {activePath}
        </span>
        {loadingAction && (
          <span className="text-blue-400 flex items-center gap-1 animate-pulse shrink-0">
            <RefreshCw className="w-2.5 h-2.5 animate-spin" />
            <span>{loadingAction}</span>
          </span>
        )}
      </div>

      <div className="flex items-center space-x-3 shrink-0 ml-2">
        {validationIssues.length > 0 && (
          <button
            onClick={() => onRevealIssueLine(validationIssues[0].line)}
            className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-sans font-semibold text-amber-300 bg-amber-500/15 border border-amber-500/30 hover:bg-amber-500/25 transition-colors cursor-pointer"
            title={`${validationIssues[0].message} (Line ${validationIssues[0].line}) — Click to jump`}
          >
            <AlertTriangle className="w-2.5 h-2.5 text-amber-400" />
            <span>{validationIssues.length} {validationIssues.length === 1 ? 'Issue' : 'Issues'}</span>
          </button>
        )}

        {fileSize !== undefined && fileSize > 0 && (
          <span title="File Size">{formatBytes(fileSize)}</span>
        )}
        <span title="Character Encoding">UTF-8</span>
        <span title="End of Line Sequence">{eol}</span>

        <button
          onClick={onGoToLine}
          className="hover:text-white transition-colors cursor-pointer"
          title="Go to Line (Ctrl+G)"
        >
          Ln {cursorPos.line}, Col {cursorPos.col}
          {cursorPos.selected ? ` (${cursorPos.selected} sel)` : ''}
        </button>

        <button
          onClick={onCycleTabSize}
          className="hover:text-white transition-colors cursor-pointer"
          title="Cycle Tab Indentation (2 / 4 / 8 spaces)"
        >
          Spaces: {tabSize}
        </button>

        <button
          onClick={onToggleWordWrap}
          className="hover:text-white transition-colors cursor-pointer"
          title="Toggle Word Wrap (Alt+Z)"
        >
          Wrap: {wordWrap.toUpperCase()}
        </button>

        <button
          onClick={onToggleSuggestions}
          className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-sans transition-all cursor-pointer border ${
            suggestionsEnabled
              ? 'text-indigo-300 bg-indigo-500/15 border-indigo-500/30 hover:bg-indigo-500/25'
              : 'text-gray-500 bg-white/5 border-white/10 hover:text-gray-300'
          }`}
          title="Toggle Smart IntelliSense & Code Suggestions across all languages"
        >
          <Sparkles className="w-2.5 h-2.5" />
          <span>{suggestionsEnabled ? 'Suggest: ON' : 'Suggest: OFF'}</span>
        </button>

        {activeFileState && (
          activeFileState.isReadOnly ? (
            <button
              onClick={() => onRecheckPermissions(activeFileState.id)}
              className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-sans font-semibold text-amber-400 bg-amber-500/10 border border-amber-500/30 hover:bg-amber-500/20 transition-all cursor-pointer"
              title="File is Read-Only (no write permission). Click to re-check write permissions."
            >
              <Lock className="w-2.5 h-2.5" />
              <span>Read-Only</span>
            </button>
          ) : activeFileState.requiresSudo ? (
            <button
              onClick={() => onRecheckPermissions(activeFileState.id)}
              className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-sans font-semibold text-indigo-300 bg-indigo-500/15 border border-indigo-500/30 hover:bg-indigo-500/25 transition-all cursor-pointer"
              title="System file editable with sudo privileges. Click to re-check permissions."
            >
              <ShieldCheck className="w-2.5 h-2.5 text-indigo-400" />
              <span>Writable (Sudo)</span>
            </button>
          ) : (
            <span className="flex items-center gap-1 text-[10px] text-gray-400 font-sans" title="File is writable">
              <Unlock className="w-2.5 h-2.5 text-emerald-400" />
              <span>Writable</span>
            </span>
          )
        )}

        <button
          onClick={onToggleAutoSave}
          className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-sans transition-all cursor-pointer ${
            autoSaveEnabled
              ? autoSaveStatus === 'saving'
                ? 'text-cyan-400 bg-cyan-500/15 border border-cyan-500/30 font-medium'
                : autoSaveStatus === 'saved'
                ? 'text-emerald-400 bg-emerald-500/15 border border-emerald-500/30 font-medium'
                : 'text-emerald-400 hover:bg-white/5 border border-emerald-500/20'
              : 'text-gray-500 hover:text-gray-300 hover:bg-white/5 border border-transparent'
          }`}
          title={autoSaveEnabled ? 'Auto-Save is ON. Click to toggle.' : 'Auto-Save is OFF. Click to toggle.'}
        >
          {autoSaveStatus === 'saving' ? (
            <RefreshCw className="w-2.5 h-2.5 animate-spin text-cyan-400" />
          ) : (
            <Zap className={`w-2.5 h-2.5 ${autoSaveEnabled ? 'text-amber-400 fill-amber-400' : 'text-gray-500'}`} />
          )}
          <span>
            {autoSaveStatus === 'saving'
              ? 'Auto-saving...'
              : autoSaveStatus === 'saved'
              ? 'Auto-saved'
              : autoSaveEnabled
              ? 'Auto-Save: ON'
              : 'Auto-Save: OFF'}
          </span>
        </button>

        <button
          onClick={onOpenLanguagePicker}
          className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-sans font-medium text-blue-400 hover:text-white hover:bg-blue-600/25 transition-all border border-blue-500/20 hover:border-blue-400/50 cursor-pointer shadow-sm group select-none"
          title="Select Language Mode (Change syntax highlighting) [Ctrl+K M]"
        >
          <Code2 className="w-3 h-3 text-blue-400 group-hover:scale-110 transition-transform" />
          <span className="truncate max-w-[140px]">
            {getLanguageDisplayName(activeFileState?.language || 'plaintext')}
          </span>
          <ChevronDown className="w-2.5 h-2.5 text-blue-400/60 group-hover:text-blue-300 transition-colors" />
        </button>

        <span className={activeFileState?.isModified ? 'text-amber-400 font-semibold' : 'text-emerald-400'}>
          {activeFileState?.isModified ? '● Modified' : '✓ Clean'}
        </span>

        <button
          onClick={onToggleTerminal}
          className={`flex items-center gap-1 cursor-pointer transition-colors ${showTerminal ? 'text-emerald-400' : 'text-gray-400 hover:text-white'}`}
        >
          <TerminalIcon className="w-3 h-3" />
          <span>Terminal ({terminalCount})</span>
        </button>
      </div>
    </div>
  );
};
