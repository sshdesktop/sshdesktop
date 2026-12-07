import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Archive,
  Folder,
  FolderOpen,
  FileText,
  FileCode,
  Image as ImageIcon,
  FileArchive,
  Download,
  Copy,
  Check,
  Search,
  RefreshCw,
  X,
  ChevronRight,
  ArrowUp,
  SlidersHorizontal,
  PackageOpen,
  Info,
  AlertTriangle,
  Loader2,
  FileQuestion,
  CornerDownRight,
  CheckCircle2,
  Eye
} from 'lucide-react';
import { RemoteFile } from '../types';
import { PortalModal } from '../../../components/PortalModal';
import {
  ArchiveEntry,
  ArchivePreviewData,
  getArchiveFormat,
  listArchiveContents,
  previewArchiveFile,
  extractArchiveItem,
  isImageExtension,
  isCodeOrTextExtension
} from '../services/archive-viewer-service';

interface ArchiveViewerModalProps {
  isOpen: boolean;
  onClose: () => void;
  archiveFile: RemoteFile | null;
  activeConnId: string;
  currentPath: string;
  onExtractSuccess?: (name: string) => void;
  showToast: (msg: string) => void;
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

export const ArchiveViewerModal: React.FC<ArchiveViewerModalProps> = ({
  isOpen,
  onClose,
  archiveFile,
  activeConnId,
  currentPath,
  onExtractSuccess,
  showToast
}) => {
  const [entries, setEntries] = useState<ArchiveEntry[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'folder' | 'flat'>('folder');
  const [currentSubDir, setCurrentSubDir] = useState<string>('');

  const [selectedEntry, setSelectedEntry] = useState<ArchiveEntry | null>(null);
  const [previewData, setPreviewData] = useState<ArchivePreviewData | null>(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);

  const [isExtracting, setIsExtracting] = useState(false);
  const [extractMsg, setExtractMsg] = useState<string | null>(null);
  const [copiedText, setCopiedText] = useState(false);
  const [wrapText, setWrapText] = useState(true);

  const archiveFullPath = useMemo(() => {
    if (!archiveFile) return '';
    return archiveFile.fullPath || (currentPath === '/' ? `/${archiveFile.name}` : `${currentPath}/${archiveFile.name}`);
  }, [archiveFile, currentPath]);

  const archiveFormat = useMemo(() => {
    return archiveFile ? getArchiveFormat(archiveFile.name) : 'ARCHIVE';
  }, [archiveFile]);

  // Load archive contents
  const loadArchive = useCallback(async () => {
    if (!isOpen || !archiveFile || !activeConnId) return;
    setIsLoading(true);
    setLoadError(null);
    setSelectedEntry(null);
    setPreviewData(null);
    setCurrentSubDir('');
    setSearchQuery('');
    setExtractMsg(null);

    try {
      const result = await listArchiveContents(activeConnId, archiveFullPath);
      setEntries(result);
      if (result.length > 0) {
        // Auto-select first file if available
        const firstFile = result.find(e => !e.isDir);
        if (firstFile) {
          handleSelectEntry(firstFile);
        }
      }
    } catch (err: any) {
      setLoadError(String(err?.message || err));
    } finally {
      setIsLoading(false);
    }
  }, [isOpen, archiveFile, activeConnId, archiveFullPath]);

  useEffect(() => {
    if (isOpen) {
      loadArchive();
    } else {
      setEntries([]);
      setSelectedEntry(null);
      setPreviewData(null);
      setLoadError(null);
      setExtractMsg(null);
    }
  }, [isOpen, loadArchive]);

  // Handle entry selection & preview
  const handleSelectEntry = useCallback(async (entry: ArchiveEntry) => {
    setSelectedEntry(entry);
    setCopiedText(false);

    if (entry.isDir) {
      setPreviewData(null);
      return;
    }

    setIsPreviewLoading(true);
    try {
      const data = await previewArchiveFile(activeConnId, archiveFullPath, entry.path, entry.size);
      setPreviewData(data);
    } catch (err: any) {
      setPreviewData({
        type: 'error',
        content: '',
        size: entry.size,
        error: String(err?.message || err)
      });
    } finally {
      setIsPreviewLoading(false);
    }
  }, [activeConnId, archiveFullPath]);

  // Calculate totals
  const totalStats = useMemo(() => {
    let totalFiles = 0;
    let totalFolders = 0;
    let totalUncompressedSize = 0;

    for (const e of entries) {
      if (e.isDir) {
        totalFolders++;
      } else {
        totalFiles++;
        totalUncompressedSize += e.size;
      }
    }
    return { totalFiles, totalFolders, totalUncompressedSize };
  }, [entries]);

  // Filtered entries for UI
  const displayedEntries = useMemo(() => {
    if (searchQuery.trim().length > 0) {
      const q = searchQuery.toLowerCase().trim();
      return entries.filter(e => e.path.toLowerCase().includes(q) || e.name.toLowerCase().includes(q));
    }

    if (viewMode === 'flat') {
      return entries;
    }

    // Folder view: show items directly inside currentSubDir
    // Normalize currentSubDir (empty string or "folder/")
    const prefix = currentSubDir ? (currentSubDir.endsWith('/') ? currentSubDir : `${currentSubDir}/`) : '';

    const directFolders = new Map<string, ArchiveEntry>();
    const directFiles: ArchiveEntry[] = [];

    for (const e of entries) {
      if (prefix && !e.path.startsWith(prefix)) continue;
      const relative = prefix ? e.path.substring(prefix.length) : e.path;
      if (!relative) continue;

      const slashIndex = relative.indexOf('/');
      if (slashIndex === -1) {
        // Direct child
        if (e.isDir) {
          directFolders.set(e.path, e);
        } else {
          directFiles.push(e);
        }
      } else {
        // Sub-item in a folder beneath this
        const folderName = relative.substring(0, slashIndex);
        const folderPath = prefix ? `${prefix}${folderName}` : folderName;
        if (!directFolders.has(folderPath)) {
          directFolders.set(folderPath, {
            name: folderName,
            path: folderPath,
            isDir: true,
            size: 0,
            compressedSize: 0,
            mtime: e.mtime || '',
            mode: 'drwxr-xr-x'
          });
        }
      }
    }

    const sortedFolders = Array.from(directFolders.values()).sort((a, b) => a.name.localeCompare(b.name));
    const sortedFiles = directFiles.sort((a, b) => a.name.localeCompare(b.name));
    return [...sortedFolders, ...sortedFiles];
  }, [entries, searchQuery, viewMode, currentSubDir]);

  // Breadcrumbs navigation
  const breadcrumbSegments = useMemo(() => {
    if (!currentSubDir) return [];
    return currentSubDir.split('/').filter(Boolean);
  }, [currentSubDir]);

  const handleBreadcrumbClick = (index: number) => {
    if (index === -1) {
      setCurrentSubDir('');
    } else {
      const segs = breadcrumbSegments.slice(0, index + 1);
      setCurrentSubDir(segs.join('/'));
    }
  };

  const handleNavigateUp = () => {
    if (!currentSubDir) return;
    const segs = breadcrumbSegments;
    segs.pop();
    setCurrentSubDir(segs.join('/'));
  };

  // Extraction actions
  const handleExtractAll = async () => {
    if (isExtracting || !archiveFile) return;
    setIsExtracting(true);
    setExtractMsg('Extracting entire archive to remote folder...');
    try {
      const res = await extractArchiveItem(activeConnId, archiveFullPath, null, currentPath);
      if (res.success) {
        showToast(`Successfully extracted ${archiveFile.name}`);
        setExtractMsg(`Extracted all items to ${currentPath}`);
        onExtractSuccess?.(archiveFile.name);
      } else {
        setExtractMsg(`Extraction failed: ${res.error}`);
        showToast(`Extraction failed: ${res.error}`);
      }
    } catch (err: any) {
      setExtractMsg(`Error: ${err?.message || err}`);
    } finally {
      setIsExtracting(false);
    }
  };

  const handleExtractPath = async (targetPath: string, displayName: string) => {
    if (isExtracting || !archiveFile) return;
    setIsExtracting(true);
    setExtractMsg(`Extracting "${displayName}" to destination...`);
    try {
      const res = await extractArchiveItem(activeConnId, archiveFullPath, targetPath, currentPath);
      if (res.success) {
        showToast(`Extracted ${displayName} to ${currentPath}`);
        setExtractMsg(`Extracted "${displayName}" successfully.`);
        onExtractSuccess?.(displayName);
      } else {
        setExtractMsg(`Extraction failed: ${res.error}`);
        showToast(`Extraction failed: ${res.error}`);
      }
    } catch (err: any) {
      setExtractMsg(`Error: ${err?.message || err}`);
      showToast(`Error: ${err?.message || err}`);
    } finally {
      setIsExtracting(false);
    }
  };

  const handleExtractSelected = async () => {
    if (!selectedEntry) return;
    await handleExtractPath(selectedEntry.path, selectedEntry.name);
  };

  const handleCopyPreviewText = () => {
    if (previewData?.content) {
      navigator.clipboard.writeText(previewData.content);
      setCopiedText(true);
      setTimeout(() => setCopiedText(false), 2000);
      showToast('Copied content to clipboard');
    }
  };

  const renderFileIcon = (entry: ArchiveEntry) => {
    if (entry.isDir) {
      return <Folder className="w-4 h-4 text-amber-400 shrink-0" />;
    }
    if (isImageExtension(entry.name)) {
      return <ImageIcon className="w-4 h-4 text-emerald-400 shrink-0" />;
    }
    if (isCodeOrTextExtension(entry.name)) {
      return <FileCode className="w-4 h-4 text-blue-400 shrink-0" />;
    }
    return <FileText className="w-4 h-4 text-gray-400 shrink-0" />;
  };

  if (!isOpen || !archiveFile) return null;

  return (
    <PortalModal isOpen={isOpen} onClose={isExtracting ? undefined : onClose}>
      <div 
        className="bg-[#181825] border border-white/20 rounded-3xl w-[94vw] max-w-5xl h-[82vh] max-h-[820px] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200 select-none"
        onClick={e => e.stopPropagation()}
      >
        {/* Top Header Bar */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#14141e]/90 border-b border-white/10 shrink-0">
          <div className="flex items-center space-x-3 min-w-0">
            {/* macOS traffic dots */}
            <div className="flex items-center space-x-2">
              <button
                onClick={onClose}
                disabled={isExtracting}
                className="w-3.5 h-3.5 rounded-full bg-[#FF5F56] hover:brightness-110 flex items-center justify-center text-[8px] text-black font-bold transition-transform active:scale-90 disabled:opacity-50 cursor-pointer"
                title="Close (Esc)"
              >
                ✕
              </button>
              <div className="w-3.5 h-3.5 rounded-full bg-[#FFBD2E] opacity-75" />
              <div className="w-3.5 h-3.5 rounded-full bg-[#27C93F] opacity-75" />
            </div>

            <div className="flex items-center space-x-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-blue-500/15 border border-blue-500/25 flex items-center justify-center text-blue-400 shrink-0">
                <Archive className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center space-x-2">
                  <h2 className="text-sm font-bold text-white font-mono truncate max-w-md">
                    {archiveFile.name}
                  </h2>
                  <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300 border border-blue-500/30">
                    {archiveFormat}
                  </span>
                </div>
                <div className="text-[11px] text-gray-400 flex items-center space-x-2 mt-0.5">
                  <span>{totalStats.totalFiles} files, {totalStats.totalFolders} folders</span>
                  <span>•</span>
                  <span>Uncompressed: {formatBytes(totalStats.totalUncompressedSize)}</span>
                  <span>•</span>
                  <span>Archive: {archiveFile.size}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Quick Actions */}
          <div className="flex items-center space-x-2">
            <button
              onClick={handleExtractAll}
              disabled={isExtracting || isLoading}
              className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold shadow-md shadow-blue-900/30 transition-all cursor-pointer"
              title="Extract all files into current directory"
            >
              {isExtracting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PackageOpen className="w-3.5 h-3.5" />}
              <span>Extract All</span>
            </button>

            <button
              onClick={loadArchive}
              disabled={isLoading || isExtracting}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-gray-300 hover:text-white transition-colors cursor-pointer"
              title="Reload archive contents"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            </button>

            <button
              onClick={onClose}
              disabled={isExtracting}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-gray-400 hover:text-white transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Extraction status alert */}
        {extractMsg && (
          <div className="px-5 py-2 bg-blue-500/10 border-b border-blue-500/20 flex items-center justify-between text-xs text-blue-300 font-mono">
            <div className="flex items-center space-x-2">
              {isExtracting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />}
              <span>{extractMsg}</span>
            </div>
            <button onClick={() => setExtractMsg(null)} className="text-gray-400 hover:text-white">✕</button>
          </div>
        )}

        {/* Toolbar & Breadcrumbs */}
        <div className="flex items-center justify-between px-5 py-2.5 bg-[#12121c] border-b border-white/10 shrink-0 gap-3">
          {/* Breadcrumb path navigation */}
          <div className="flex items-center space-x-1 overflow-x-auto text-xs font-mono py-1">
            <button
              onClick={() => handleBreadcrumbClick(-1)}
              className={`px-2 py-1 rounded-lg transition-colors flex items-center space-x-1 cursor-pointer ${
                currentSubDir === '' ? 'bg-white/15 text-white font-bold' : 'text-gray-400 hover:text-white hover:bg-white/10'
              }`}
            >
              <Archive className="w-3.5 h-3.5 text-blue-400" />
              <span>root</span>
            </button>

            {breadcrumbSegments.map((segment, idx) => (
              <React.Fragment key={idx}>
                <ChevronRight className="w-3.5 h-3.5 text-gray-600 shrink-0" />
                <button
                  onClick={() => handleBreadcrumbClick(idx)}
                  className={`px-2 py-1 rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    idx === breadcrumbSegments.length - 1 ? 'bg-white/15 text-white font-bold' : 'text-gray-400 hover:text-white hover:bg-white/10'
                  }`}
                >
                  {segment}
                </button>
              </React.Fragment>
            ))}

            {currentSubDir && (
              <>
                <button
                  onClick={handleNavigateUp}
                  className="ml-2 px-2 py-0.5 rounded-md bg-white/5 hover:bg-white/15 text-gray-400 hover:text-white text-[10px] flex items-center space-x-1 cursor-pointer"
                  title="Go up one folder"
                >
                  <ArrowUp className="w-3 h-3" />
                  <span>Up</span>
                </button>

                <button
                  onClick={() => handleExtractPath(currentSubDir, currentSubDir.split('/').pop() || currentSubDir)}
                  disabled={isExtracting}
                  className="ml-2 px-2 py-0.5 rounded-md bg-emerald-600/70 hover:bg-emerald-500 text-white text-[10px] font-semibold flex items-center space-x-1 cursor-pointer disabled:opacity-50 shrink-0 transition-colors shadow-sm"
                  title={`Extract folder "${currentSubDir}" and all its contents`}
                >
                  <Download className="w-3 h-3" />
                  <span>Extract This Folder</span>
                </button>
              </>
            )}
          </div>

          {/* Search filter & View mode */}
          <div className="flex items-center space-x-2 shrink-0">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search archive..."
                className="bg-[#1a1a28] border border-white/10 rounded-xl pl-8 pr-3 py-1 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 w-44"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white text-xs"
                >
                  ✕
                </button>
              )}
            </div>

            <div className="flex items-center bg-[#1a1a28] border border-white/10 rounded-xl p-0.5">
              <button
                onClick={() => setViewMode('folder')}
                className={`px-2 py-1 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                  viewMode === 'folder' ? 'bg-blue-600 text-white' : 'text-gray-400 hover:text-white'
                }`}
                title="Folder Tree Browsing"
              >
                Folders
              </button>
              <button
                onClick={() => setViewMode('flat')}
                className={`px-2 py-1 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                  viewMode === 'flat' ? 'bg-blue-600 text-white' : 'text-gray-400 hover:text-white'
                }`}
                title="Flat All Files List"
              >
                Flat List
              </button>
            </div>
          </div>
        </div>

        {/* Main Body: Dual-Pane Layout */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Left Pane: Archive Files & Folders List */}
          <div className="w-1/2 md:w-5/12 border-r border-white/10 flex flex-col bg-[#14141e]/50">
            {isLoading ? (
              <div className="flex-1 flex flex-col items-center justify-center space-y-3 p-6 text-gray-400">
                <Loader2 className="w-8 h-8 text-blue-400 animate-spin" />
                <span className="text-xs font-mono">Reading archive directory tree...</span>
              </div>
            ) : loadError ? (
              <div className="flex-1 flex flex-col items-center justify-center p-6 text-rose-300 space-y-3 text-center">
                <AlertTriangle className="w-10 h-10 text-rose-400" />
                <div className="text-xs font-semibold">Failed to inspect archive</div>
                <div className="text-[11px] font-mono text-gray-400 max-w-sm bg-black/40 p-3 rounded-xl border border-rose-500/20 break-words">
                  {loadError}
                </div>
                <button
                  onClick={loadArchive}
                  className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs cursor-pointer"
                >
                  Retry Inspection
                </button>
              </div>
            ) : displayedEntries.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center p-6 text-gray-500 space-y-2">
                <FileQuestion className="w-8 h-8 text-gray-600" />
                <div className="text-xs">
                  {searchQuery ? `No files matching "${searchQuery}"` : 'This folder is empty.'}
                </div>
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto divide-y divide-white/5 font-mono text-xs select-none">
                {displayedEntries.map(entry => {
                  const isSelected = selectedEntry?.path === entry.path;
                  return (
                    <div
                      key={entry.path}
                      onClick={() => {
                        if (entry.isDir && viewMode === 'folder' && !searchQuery) {
                          setCurrentSubDir(entry.path);
                        } else {
                          handleSelectEntry(entry);
                        }
                      }}
                      className={`flex items-center justify-between px-3.5 py-2.5 transition-colors cursor-pointer group ${
                        isSelected
                          ? 'bg-blue-600/30 text-white border-l-2 border-blue-400'
                          : 'hover:bg-white/5 text-gray-300'
                      }`}
                    >
                      <div className="flex items-center space-x-2.5 min-w-0 flex-1 pr-2">
                        {renderFileIcon(entry)}
                        <span className="truncate font-medium group-hover:text-white">
                          {entry.name}
                        </span>
                        {viewMode === 'flat' && (
                          <span className="text-[10px] text-gray-500 truncate max-w-[120px]">
                            {entry.path}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center space-x-2 shrink-0 text-[11px] text-gray-400">
                        <span>{entry.isDir ? 'Folder' : formatBytes(entry.size)}</span>
                        {entry.isDir && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleExtractPath(entry.path, entry.name);
                            }}
                            disabled={isExtracting}
                            className="p-1 rounded-md bg-white/5 hover:bg-emerald-600/30 hover:text-emerald-300 text-gray-400 transition-all opacity-0 group-hover:opacity-100 cursor-pointer disabled:opacity-50"
                            title={`Extract folder "${entry.name}" and contents`}
                          >
                            <Download className="w-3 h-3" />
                          </button>
                        )}
                        {entry.isDir && viewMode === 'folder' && !searchQuery && (
                          <ChevronRight className="w-3.5 h-3.5 text-gray-500 group-hover:text-white" />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Left Pane Footer */}
            <div className="px-4 py-2 bg-[#101018] border-t border-white/10 text-[11px] text-gray-400 flex items-center justify-between font-mono">
              <span>{displayedEntries.length} items shown</span>
              {selectedEntry && (
                <button
                  onClick={handleExtractSelected}
                  disabled={isExtracting}
                  className="text-blue-400 hover:text-blue-300 flex items-center space-x-1 cursor-pointer disabled:opacity-50"
                  title="Extract only this item"
                >
                  <Download className="w-3 h-3" />
                  <span>Extract Selected</span>
                </button>
              )}
            </div>
          </div>

          {/* Right Pane: Live File Preview */}
          <div className="flex-1 flex flex-col bg-[#0f0f18] min-w-0">
            {selectedEntry ? (
              <>
                {/* Preview Header */}
                <div className="flex items-center justify-between px-4 py-2.5 bg-[#14141e] border-b border-white/10 shrink-0">
                  <div className="flex items-center space-x-2 min-w-0">
                    {renderFileIcon(selectedEntry)}
                    <span className="text-xs font-mono font-bold text-white truncate max-w-xs">
                      {selectedEntry.name}
                    </span>
                    <span className="text-[10px] text-gray-400">
                      ({formatBytes(selectedEntry.size)})
                    </span>
                  </div>

                  <div className="flex items-center space-x-2">
                    {previewData?.type === 'text' && (
                      <>
                        <button
                          onClick={() => setWrapText(w => !w)}
                          className={`px-2 py-1 rounded-lg text-[10px] font-mono cursor-pointer transition-colors ${
                            wrapText ? 'bg-white/15 text-white' : 'text-gray-400 hover:text-white'
                          }`}
                          title="Toggle word wrap"
                        >
                          Wrap: {wrapText ? 'ON' : 'OFF'}
                        </button>
                        <button
                          onClick={handleCopyPreviewText}
                          className="px-2.5 py-1 bg-white/10 hover:bg-white/20 text-gray-200 rounded-lg text-xs font-medium flex items-center space-x-1 cursor-pointer"
                        >
                          {copiedText ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{copiedText ? 'Copied' : 'Copy'}</span>
                        </button>
                      </>
                    )}

                    <button
                      onClick={handleExtractSelected}
                      disabled={isExtracting}
                      className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-lg text-xs font-semibold flex items-center space-x-1 shadow-md cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Extract This Item</span>
                    </button>
                  </div>
                </div>

                {/* Preview Content Area */}
                <div className="flex-1 overflow-auto p-4 flex flex-col">
                  {isPreviewLoading ? (
                    <div className="flex-1 flex flex-col items-center justify-center space-y-3 text-gray-400">
                      <Loader2 className="w-7 h-7 text-blue-400 animate-spin" />
                      <span className="text-xs font-mono">Loading file preview from archive...</span>
                    </div>
                  ) : selectedEntry.isDir ? (
                    <div className="flex-1 flex flex-col items-center justify-center p-6 text-gray-400 space-y-3 text-center">
                      <FolderOpen className="w-12 h-12 text-amber-400/80" />
                      <div className="text-sm font-semibold text-white">{selectedEntry.name}</div>
                      <div className="text-xs text-gray-400 font-mono">Directory inside archive: {selectedEntry.path}</div>
                      <div className="text-[11px] text-gray-500">
                        Extract this folder and all contained files and subfolders directly to the current directory.
                      </div>
                      <button
                        onClick={handleExtractSelected}
                        disabled={isExtracting}
                        className="mt-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-xl text-xs font-semibold flex items-center space-x-1.5 shadow-md cursor-pointer transition-colors"
                      >
                        <Download className="w-4 h-4" />
                        <span>Extract Folder &ldquo;{selectedEntry.name}&rdquo;</span>
                      </button>
                    </div>
                  ) : previewData?.type === 'image' ? (
                    <div className="flex-1 flex flex-col items-center justify-center p-4 overflow-auto">
                      <div className="p-3 bg-black/60 rounded-2xl border border-white/10 shadow-2xl max-w-full max-h-full flex items-center justify-center">
                        <img
                          src={previewData.content}
                          alt={selectedEntry.name}
                          className="max-h-[480px] max-w-full object-contain rounded-lg"
                        />
                      </div>
                      <div className="text-[11px] font-mono text-gray-400 pt-2">
                        {previewData.mimeType} • {formatBytes(selectedEntry.size)}
                      </div>
                    </div>
                  ) : previewData?.type === 'text' ? (
                    <div className="flex-1 flex flex-col min-h-0 bg-[#0a0a10] rounded-xl border border-white/5 overflow-hidden">
                      {previewData.truncated && (
                        <div className="bg-amber-500/10 border-b border-amber-500/20 px-3 py-1.5 text-[11px] text-amber-300 font-mono">
                          Note: Large file preview truncated to first 500 KB. Extract file for complete content.
                        </div>
                      )}
                      <div className="flex-1 overflow-auto p-3 font-mono text-xs text-gray-300 select-text leading-relaxed">
                        <pre className={wrapText ? 'whitespace-pre-wrap break-all' : 'whitespace-pre'}>
                          {previewData.content}
                        </pre>
                      </div>
                    </div>
                  ) : previewData?.type === 'binary' ? (
                    <div className="flex-1 flex flex-col items-center justify-center p-6 text-gray-400 space-y-3 text-center">
                      <FileArchive className="w-12 h-12 text-purple-400/80" />
                      <div className="text-sm font-semibold text-white">{selectedEntry.name}</div>
                      <div className="text-xs text-gray-400 max-w-md">
                        {previewData.error || 'Binary content detected. Direct text rendering is not supported for binary or executable files.'}
                      </div>
                      <button
                        onClick={handleExtractSelected}
                        disabled={isExtracting}
                        className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-md flex items-center space-x-1.5 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Extract File to View</span>
                      </button>
                    </div>
                  ) : previewData?.type === 'error' ? (
                    <div className="flex-1 flex flex-col items-center justify-center p-6 text-rose-300 space-y-2 text-center">
                      <AlertTriangle className="w-8 h-8 text-rose-400" />
                      <div className="text-xs font-semibold">Unable to preview file</div>
                      <div className="text-[11px] text-gray-400 font-mono max-w-sm bg-black/40 p-2.5 rounded-xl border border-rose-500/20">
                        {previewData.error}
                      </div>
                    </div>
                  ) : (
                    <div className="flex-1 flex items-center justify-center text-xs text-gray-500">
                      Select a file to preview
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-6 text-gray-500 space-y-2 text-center">
                <Eye className="w-10 h-10 text-gray-600" />
                <div className="text-xs font-medium text-gray-400">Select any file from the archive to preview</div>
                <div className="text-[11px] text-gray-600 max-w-xs">
                  Supports instant text preview for code, JSON, logs, markdown, and visual preview for images.
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </PortalModal>
  );
};
