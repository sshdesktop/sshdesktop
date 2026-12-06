import React from 'react';
import { DiffEditor } from '@monaco-editor/react';
import { X, ArrowLeftRight, AlertTriangle, Save, RotateCcw } from 'lucide-react';
import { PortalModal } from '../../../components/PortalModal';

export interface EditorDiffModalProps {
  isOpen: boolean;
  title: string;
  subtitle?: string;
  language: string;
  theme: string;
  original: string;
  modified: string;
  isConflict?: boolean;
  onClose: () => void;
  onKeepOriginal?: () => void;
  onOverwriteWithLocal?: () => void;
}

export const EditorDiffModal: React.FC<EditorDiffModalProps> = ({
  isOpen,
  title,
  subtitle,
  language,
  theme,
  original,
  modified,
  isConflict = false,
  onClose,
  onKeepOriginal,
  onOverwriteWithLocal,
}) => {
  if (!isOpen) return null;

  return (
    <PortalModal isOpen={isOpen} onClose={onClose}>
      <div className="w-[92vw] max-w-5xl h-[80vh] bg-[#181825] border border-white/15 rounded-xl shadow-2xl flex flex-col overflow-hidden text-xs">
        <div className="px-4 py-2.5 bg-[#14141e] border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2 min-w-0">
            {isConflict ? (
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            ) : (
              <ArrowLeftRight className="w-4 h-4 text-blue-400 shrink-0" />
            )}
            <div className="min-w-0">
              <div className="font-semibold text-white truncate">{title}</div>
              {subtitle && <div className="text-[11px] text-gray-400 font-mono truncate">{subtitle}</div>}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isConflict && onKeepOriginal && (
              <button
                onClick={onKeepOriginal}
                className="px-2.5 py-1 rounded bg-white/5 hover:bg-white/10 text-gray-200 border border-white/10 flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Load Server Version</span>
              </button>
            )}
            {isConflict && onOverwriteWithLocal && (
              <button
                onClick={onOverwriteWithLocal}
                className="px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Save className="w-3 h-3" />
                <span>Overwrite Server</span>
              </button>
            )}
            <button
              onClick={onClose}
              className="p-1.5 rounded text-gray-400 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="px-4 py-1 bg-[#11111b] border-b border-white/[0.06] flex justify-between text-[10px] font-mono text-gray-400">
          <span>Original (Server)</span>
          <span>Modified (Editor Buffer)</span>
        </div>

        <div className="flex-1 overflow-hidden">
          <DiffEditor
            height="100%"
            language={language || 'plaintext'}
            original={original}
            modified={modified}
            theme={theme}
            options={{
              readOnly: true,
              renderSideBySide: true,
              automaticLayout: true,
              minimap: { enabled: false },
              scrollBeyondLastLine: false,
            }}
          />
        </div>
      </div>
    </PortalModal>
  );
};
