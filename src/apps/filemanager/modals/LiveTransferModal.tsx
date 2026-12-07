import React, { useState } from 'react';
import {
  Copy,
  Move,
  Upload,
  Download,
  X,
  AlertCircle,
  CheckCircle2,
  Loader2,
  ArrowRight,
  Zap,
  Clock,
  HardDrive,
  ChevronDown,
  ChevronUp,
  FileText,
  Folder,
  XCircle,
} from 'lucide-react';
import { TransferState, formatRawBytes, formatSpeed, formatEta } from '../types';
import { PortalModal } from '../../../components/PortalModal';

interface LiveTransferModalProps {
  transfer: TransferState | null;
  onCancel: () => void;
  onClose: () => void;
}

export const LiveTransferModal: React.FC<LiveTransferModalProps> = ({
  transfer,
  onCancel,
  onClose,
}) => {
  const [isQueueExpanded, setIsQueueExpanded] = useState<boolean>(true);

  if (!transfer || !transfer.isOpen) return null;

  const isRunning = transfer.status === 'running';
  const isCompleted = transfer.status === 'completed';
  const isError = transfer.status === 'error';
  const isCancelled = transfer.status === 'cancelled';

  const getIcon = () => {
    switch (transfer.type) {
      case 'move':
        return <Move className="w-5 h-5 text-blue-400" />;
      case 'copy':
        return <Copy className="w-5 h-5 text-purple-400" />;
      case 'upload':
        return <Upload className="w-5 h-5 text-cyan-400" />;
      case 'download':
        return <Download className="w-5 h-5 text-emerald-400" />;
      default:
        return <HardDrive className="w-5 h-5 text-blue-400" />;
    }
  };

  const getBadgeColor = () => {
    switch (transfer.type) {
      case 'move':
        return 'bg-blue-500/15 border-blue-500/30 text-blue-300';
      case 'copy':
        return 'bg-purple-500/15 border-purple-500/30 text-purple-300';
      case 'upload':
        return 'bg-cyan-500/15 border-cyan-500/30 text-cyan-300';
      case 'download':
        return 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300';
      default:
        return 'bg-blue-500/15 border-blue-500/30 text-blue-300';
    }
  };

  const getProgressBarColor = () => {
    if (isError) return 'bg-rose-500';
    if (isCompleted) return 'bg-emerald-500';
    if (isCancelled) return 'bg-gray-500';
    switch (transfer.type) {
      case 'move':
        return 'bg-gradient-to-r from-blue-600 to-blue-400';
      case 'copy':
        return 'bg-gradient-to-r from-purple-600 to-purple-400';
      case 'upload':
        return 'bg-gradient-to-r from-cyan-600 to-teal-400';
      case 'download':
        return 'bg-gradient-to-r from-emerald-600 to-green-400';
      default:
        return 'bg-blue-500';
    }
  };

  const overallPercent = Math.min(100, Math.max(0, Math.round(transfer.progressPercent || 0)));
  const currentFilePercent = Math.min(100, Math.max(0, Math.round(transfer.currentFilePercent || 0)));

  const totalBytes = transfer.totalBytes || 0;
  const bytesTransferred = transfer.bytesTransferred || 0;
  const speedStr = formatSpeed(transfer.speedBytesPerSec);
  const etaStr = isCompleted ? 'Completed' : isRunning ? formatEta(transfer.etaSeconds) : '--';

  const queue = transfer.queue || [];
  const completedQueueCount = queue.filter(q => q.status === 'completed').length;

  return (
    <PortalModal isOpen={Boolean(transfer && transfer.isOpen)} onClose={isRunning ? onCancel : onClose}>
      <div className="bg-[#181825] border border-white/10 rounded-2xl w-full max-w-lg sm:max-w-xl shadow-2xl overflow-hidden flex flex-col text-gray-200 select-none animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between bg-white/[0.02]">
          <div className="flex items-center space-x-3.5 min-w-0">
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center border shrink-0 ${getBadgeColor()}`}>
              {getIcon()}
            </div>
            <div className="min-w-0">
              <div className="flex items-center space-x-2">
                <h3 className="text-sm font-semibold text-white capitalize truncate">
                  {transfer.title || `${transfer.type} In Progress`}
                </h3>
                <span
                  className={`text-[10px] px-2 py-0.5 rounded-full font-medium uppercase tracking-wider ${
                    isCompleted
                      ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                      : isError
                      ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                      : isCancelled
                      ? 'bg-gray-500/20 text-gray-400 border border-gray-500/30'
                      : 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 animate-pulse'
                  }`}
                >
                  {isCompleted
                    ? 'Completed'
                    : isError
                    ? 'Failed'
                    : isCancelled
                    ? 'Cancelled'
                    : 'Active'}
                </span>
              </div>
              <p className="text-xs text-gray-400 truncate mt-0.5">
                {transfer.currentCount} of {transfer.totalCount} item{transfer.totalCount > 1 ? 's' : ''} processed
                {totalBytes > 0 ? ` (${formatRawBytes(bytesTransferred)} of ${formatRawBytes(totalBytes)})` : ''}
              </p>
            </div>
          </div>
          <button
            onClick={isRunning ? onCancel : onClose}
            className="text-gray-400 hover:text-white p-1.5 rounded-xl hover:bg-white/5 transition-colors shrink-0 ml-2"
            title={isRunning ? 'Cancel Transfer' : 'Close'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Content */}
        <div className="p-5 space-y-4 max-h-[calc(85vh-130px)] overflow-y-auto custom-scrollbar">
          {/* Telemetry Dashboard Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {/* Speed Card */}
            <div className="bg-[#11111b] border border-white/5 rounded-xl p-2.5 flex flex-col justify-between">
              <div className="flex items-center justify-between text-gray-400 mb-1">
                <span className="text-[11px] font-medium uppercase tracking-wide">Rate</span>
                <Zap className={`w-3.5 h-3.5 ${isRunning ? 'text-amber-400 animate-pulse' : 'text-gray-500'}`} />
              </div>
              <div className="font-mono text-xs font-semibold text-white truncate" title={speedStr}>
                {isRunning ? speedStr : '--'}
              </div>
            </div>

            {/* ETA Card */}
            <div className="bg-[#11111b] border border-white/5 rounded-xl p-2.5 flex flex-col justify-between">
              <div className="flex items-center justify-between text-gray-400 mb-1">
                <span className="text-[11px] font-medium uppercase tracking-wide">Time Left</span>
                <Clock className="w-3.5 h-3.5 text-cyan-400" />
              </div>
              <div className="font-mono text-xs font-semibold text-white truncate" title={etaStr}>
                {etaStr}
              </div>
            </div>

            {/* Data Stream Card */}
            <div className="bg-[#11111b] border border-white/5 rounded-xl p-2.5 flex flex-col justify-between">
              <div className="flex items-center justify-between text-gray-400 mb-1">
                <span className="text-[11px] font-medium uppercase tracking-wide">Data</span>
                <HardDrive className="w-3.5 h-3.5 text-purple-400" />
              </div>
              <div className="font-mono text-xs font-semibold text-white truncate" title={`${formatRawBytes(bytesTransferred)}`}>
                {totalBytes > 0 ? `${formatRawBytes(bytesTransferred)}` : `${transfer.currentCount}/${transfer.totalCount}`}
              </div>
            </div>

            {/* Completed Card */}
            <div className="bg-[#11111b] border border-white/5 rounded-xl p-2.5 flex flex-col justify-between">
              <div className="flex items-center justify-between text-gray-400 mb-1">
                <span className="text-[11px] font-medium uppercase tracking-wide">Finished</span>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              </div>
              <div className="font-mono text-xs font-semibold text-white truncate">
                {transfer.currentCount} / {transfer.totalCount}
              </div>
            </div>
          </div>

          {/* DUAL PROGRESS BARS */}
          <div className="bg-[#11111b]/80 border border-white/5 rounded-xl p-3.5 space-y-3.5">
            {/* 1. Overall Batch Progress Bar */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-gray-300 flex items-center space-x-1.5">
                  <span>Overall Batch Progress</span>
                  <span className="text-[11px] text-gray-500">
                    ({transfer.currentCount} of {transfer.totalCount})
                  </span>
                </span>
                <span className="font-mono text-gray-200 font-semibold">{overallPercent}%</span>
              </div>
              <div className="w-full h-2.5 bg-[#181825] rounded-full overflow-hidden border border-white/5 relative">
                <div
                  className={`h-full transition-all duration-300 rounded-full ${getProgressBarColor()}`}
                  style={{ width: `${overallPercent}%` }}
                />
              </div>
            </div>

            {/* 2. Current Item Progress Bar */}
            <div className="space-y-1.5 pt-1 border-t border-white/5">
              <div className="flex items-center justify-between text-xs min-w-0">
                <div className="flex items-center space-x-1.5 text-gray-300 min-w-0 truncate pr-2">
                  {isRunning ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400 shrink-0" />
                  ) : isCompleted ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  ) : isError ? (
                    <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 text-gray-500 shrink-0" />
                  )}
                  <span className="font-mono text-[11px] text-gray-300 truncate" title={transfer.currentItemName}>
                    {transfer.currentItemName || (isRunning ? 'Processing...' : 'Done')}
                  </span>
                </div>
                <div className="shrink-0 flex items-center space-x-2 text-right">
                  {transfer.currentFileTotalBytes && transfer.currentFileTotalBytes > 0 ? (
                    <span className="text-[11px] font-mono text-gray-400">
                      {formatRawBytes(transfer.currentFileBytes || 0)} / {formatRawBytes(transfer.currentFileTotalBytes)}
                    </span>
                  ) : null}
                  <span className="font-mono text-xs font-semibold text-cyan-300">
                    {currentFilePercent}%
                  </span>
                </div>
              </div>
              <div className="w-full h-2 bg-[#181825] rounded-full overflow-hidden border border-white/5">
                <div
                  className={`h-full transition-all duration-200 rounded-full ${
                    isError
                      ? 'bg-rose-500'
                      : isCompleted
                      ? 'bg-emerald-500'
                      : 'bg-cyan-400'
                  }`}
                  style={{ width: `${currentFilePercent}%` }}
                />
              </div>
            </div>
          </div>

          {/* Transfer Queue Section */}
          {queue.length > 0 && (
            <div className="bg-[#11111b] border border-white/5 rounded-xl overflow-hidden">
              {/* Queue Header with Collapse/Expand */}
              <button
                type="button"
                onClick={() => setIsQueueExpanded(!isQueueExpanded)}
                className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-medium text-gray-300 hover:bg-white/[0.02] transition-colors border-b border-white/5"
              >
                <div className="flex items-center space-x-2">
                  <span>Transfer Queue</span>
                  <span className="text-[11px] text-gray-500 font-mono">
                    ({completedQueueCount}/{queue.length} completed)
                  </span>
                </div>
                <div className="flex items-center space-x-1 text-gray-400">
                  <span className="text-[11px]">{isQueueExpanded ? 'Hide' : 'Show'}</span>
                  {isQueueExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </div>
              </button>

              {/* Scrollable Queue Items */}
              {isQueueExpanded && (
                <div className="max-h-48 overflow-y-auto divide-y divide-white/5 custom-scrollbar">
                  {queue.map((item, idx) => {
                    const isItemActive = item.status === 'transferring';
                    const isItemDone = item.status === 'completed';
                    const isItemErr = item.status === 'error';

                    return (
                      <div
                        key={item.id || `${item.name}-${idx}`}
                        className={`px-3.5 py-2 flex items-center justify-between text-xs transition-colors ${
                          isItemActive ? 'bg-cyan-500/[0.07]' : 'hover:bg-white/[0.01]'
                        }`}
                      >
                        <div className="flex items-center space-x-2.5 min-w-0 pr-3">
                          {isItemDone ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                          ) : isItemActive ? (
                            <Loader2 className="w-4 h-4 text-cyan-400 animate-spin shrink-0" />
                          ) : isItemErr ? (
                            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                          ) : (
                            <Clock className="w-4 h-4 text-gray-500 shrink-0" />
                          )}
                          <span
                            className={`font-mono text-[11px] truncate ${
                              isItemActive
                                ? 'text-cyan-200 font-medium'
                                : isItemDone
                                ? 'text-gray-300'
                                : isItemErr
                                ? 'text-rose-300'
                                : 'text-gray-400'
                            }`}
                            title={item.name}
                          >
                            {item.name}
                          </span>
                        </div>

                        <div className="shrink-0 flex items-center space-x-2.5 text-right font-mono text-[11px]">
                          {item.size !== undefined && (typeof item.size === 'number' ? item.size > 0 : Boolean(item.size)) && (
                            <span className="text-gray-500">
                              {item.bytesTransferred && isItemActive
                                ? `${formatRawBytes(item.bytesTransferred)} / `
                                : ''}
                              {formatRawBytes(item.size)}
                            </span>
                          )}

                          {isItemDone ? (
                            <span className="text-emerald-400 font-medium">Done</span>
                          ) : isItemActive ? (
                            <span className="text-cyan-300 font-medium">
                              {item.progressPercent !== undefined ? `${item.progressPercent}%` : 'Processing'}
                            </span>
                          ) : isItemErr ? (
                            <span className="text-rose-400 font-medium">Failed</span>
                          ) : (
                            <span className="text-gray-500">Queued</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Transfer Paths Card */}
          <div className="bg-[#11111b] border border-white/5 rounded-xl p-3 text-xs space-y-1.5">
            <div className="flex items-center justify-between text-gray-400 min-w-0">
              <span className="shrink-0 mr-2">Source:</span>
              <span className="font-mono text-gray-200 truncate text-right max-w-[280px]" title={transfer.sourcePath}>
                {transfer.sourcePath || '-'}
              </span>
            </div>
            <div className="flex items-center justify-between text-gray-400 min-w-0">
              <span className="shrink-0 mr-2">Destination:</span>
              <span className="font-mono text-gray-200 truncate text-right max-w-[280px]" title={transfer.destPath}>
                {transfer.destPath || '-'}
              </span>
            </div>
          </div>

          {/* Error Message Alert */}
          {transfer.errorMessage && (
            <div className="bg-rose-500/10 border border-rose-500/30 rounded-xl p-3 flex items-start space-x-2.5 text-rose-300 text-xs">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-rose-200">Transfer Failure</div>
                <div className="text-[11px] opacity-90 mt-0.5 break-all">{transfer.errorMessage}</div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-white/10 flex items-center justify-between bg-white/[0.02]">
          <div className="text-xs text-gray-400">
            {isRunning ? (
              <span className="flex items-center space-x-1.5">
                <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse" />
                <span>Transferring files...</span>
              </span>
            ) : isCompleted ? (
              <span className="text-emerald-400 font-medium flex items-center space-x-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>All transfers completed</span>
              </span>
            ) : isError ? (
              <span className="text-rose-400 font-medium">Operation completed with errors</span>
            ) : (
              <span>Operation cancelled</span>
            )}
          </div>

          <div className="flex items-center space-x-2.5">
            {isRunning ? (
              <button
                type="button"
                onClick={onCancel}
                className="px-4 py-2 text-xs text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 border border-rose-500/20 rounded-xl transition-colors font-medium"
              >
                Cancel Transfer
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl transition-colors shadow-lg shadow-blue-600/20"
              >
                Done
              </button>
            )}
          </div>
        </div>
      </div>
    </PortalModal>
  );
};