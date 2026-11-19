import React, { useEffect } from 'react';
import { AlertTriangle, Copy, ArrowRight, X, FileCheck, CheckCircle2 } from 'lucide-react';

export interface UploadConflictModalProps {
  isOpen: boolean;
  conflictingNames: string[];
  totalFilesCount: number;
  onOverwrite: () => void;
  onKeepBoth: () => void;
  onSkip: () => void;
  onCancel: () => void;
}

export const UploadConflictModal: React.FC<UploadConflictModalProps> = ({
  isOpen,
  conflictingNames,
  totalFilesCount,
  onOverwrite,
  onKeepBoth,
  onSkip,
  onCancel,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onCancel]);

  if (!isOpen || conflictingNames.length === 0) return null;

  return (
    <div 
      className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in duration-150"
      onClick={onCancel}
    >
      <div 
        className="bg-[#1e1e2e]/98 border border-white/20 rounded-3xl w-full max-w-md p-6 shadow-2xl flex flex-col space-y-4 text-xs font-sans"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-2 border-b border-white/10">
          <div className="flex items-center space-x-2 text-amber-400 font-bold text-sm">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <span>File Already Exists</span>
          </div>
          <button 
            onClick={onCancel} 
            className="text-gray-400 hover:text-white p-1 rounded-lg hover:bg-white/10 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-gray-300">
          {conflictingNames.length === 1 ? (
            <>
              A file named <span className="font-mono font-semibold text-white bg-white/10 px-1.5 py-0.5 rounded">{conflictingNames[0]}</span> already exists in this folder.
            </>
          ) : (
            <>
              <span className="font-semibold text-white">{conflictingNames.length}</span> of the {totalFilesCount} files you are uploading already exist in this folder.
            </>
          )}
        </p>

        {conflictingNames.length > 1 && (
          <div className="max-h-28 overflow-y-auto space-y-1 bg-[#11111b] p-2.5 rounded-xl border border-white/5 font-mono text-[11px] text-gray-400">
            {conflictingNames.map(name => (
              <div key={name} className="truncate">• {name}</div>
            ))}
          </div>
        )}

        <p className="text-[11px] text-gray-400">
          Choose how you want to handle the conflicting file{conflictingNames.length > 1 ? 's' : ''}:
        </p>

        <div className="space-y-2 pt-1">
          {/* Option 1: Overwrite */}
          <button
            onClick={onOverwrite}
            className="w-full flex items-center justify-between px-3.5 py-2.5 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-200 rounded-xl transition-all cursor-pointer group text-left"
          >
            <div className="flex items-center space-x-2">
              <FileCheck className="w-4 h-4 text-amber-400 shrink-0" />
              <div>
                <div className="font-semibold text-white">Overwrite / Replace</div>
                <div className="text-[10px] text-gray-400">Replace existing destination file with the incoming file</div>
              </div>
            </div>
            <ArrowRight className="w-3.5 h-3.5 opacity-60 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all" />
          </button>

          {/* Option 2: Keep Both (Auto-Rename) */}
          <button
            onClick={onKeepBoth}
            className="w-full flex items-center justify-between px-3.5 py-2.5 bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 text-blue-200 rounded-xl transition-all cursor-pointer group text-left"
          >
            <div className="flex items-center space-x-2">
              <Copy className="w-4 h-4 text-blue-400 shrink-0" />
              <div>
                <div className="font-semibold text-white">Keep Both (Auto-Rename)</div>
                <div className="text-[10px] text-gray-400">Rename incoming file (e.g. &quot;filename (1).ext&quot;)</div>
              </div>
            </div>
            <ArrowRight className="w-3.5 h-3.5 opacity-60 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all" />
          </button>

          {/* Option 3: Skip */}
          <button
            onClick={onSkip}
            className="w-full flex items-center justify-between px-3.5 py-2.5 bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 rounded-xl transition-all cursor-pointer group text-left"
          >
            <div className="flex items-center space-x-2">
              <CheckCircle2 className="w-4 h-4 text-gray-400 shrink-0" />
              <div>
                <div className="font-semibold text-white">Skip Conflicting File{conflictingNames.length > 1 ? 's' : ''}</div>
                <div className="text-[10px] text-gray-400">Do not overwrite; upload remaining files only</div>
              </div>
            </div>
            <ArrowRight className="w-3.5 h-3.5 opacity-60 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all" />
          </button>
        </div>

        <div className="flex justify-end pt-2">
          <button
            onClick={onCancel}
            className="px-4 py-1.5 bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white rounded-xl text-xs transition-colors"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
};
