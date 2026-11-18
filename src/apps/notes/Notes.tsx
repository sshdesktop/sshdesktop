import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  StickyNote,
  Plus,
  Trash2,
  Copy,
  Check,
  FileText,
  Pin,
  Folder,
  FolderOpen,
  FolderPlus,
  Search,
  Code2,
  Eye,
  Terminal,
  CheckSquare,
  Square,
  Heading,
  Bold,
  Italic,
  Lock,
  Download,
  Upload,
  X,
  AlertCircle,
  CheckCircle2,
  Clock,
  Sparkles
} from 'lucide-react';
import {
  NoteItem,
  NoteFolder,
  DEFAULT_NOTE_FOLDERS,
  INITIAL_DEFAULT_NOTES,
  extractNoteTitle,
  extractNoteSnippet,
  calculateNoteStats,
  parseMarkdownBlocks,
  toggleTaskInMarkdown,
  validateNotesPayload,
  validateFoldersPayload,
  filterNotes,
  formatNoteTimestamp,
  encryptNotesBackup,
  decryptNotesBackup,
  exportNoteToMarkdown,
  exportNotesToCombinedMarkdown,
  exportNotesToJson
} from './notes-utils';
import { notifySuccess, notifyError } from '../../components/alert-utils';

export default function Notes() {
  // Folders state with persistence
  const [folders, setFolders] = useState<NoteFolder[]>(() => {
    try {
      const saved = localStorage.getItem('sshdesktop_note_folders_v1');
      return saved ? validateFoldersPayload(JSON.parse(saved)) : DEFAULT_NOTE_FOLDERS;
    } catch {
      return DEFAULT_NOTE_FOLDERS;
    }
  });

  const [activeFolderId, setActiveFolderId] = useState<string>('all');

  // Notes state with persistence
  const [notes, setNotes] = useState<NoteItem[]>(() => {
    try {
      const saved = localStorage.getItem('sshdesktop_notes_studio_v2') || localStorage.getItem('clouddesk_notes_studio_v2');
      if (saved) {
        const validated = validateNotesPayload(JSON.parse(saved));
        if (validated.length > 0) return validated;
      }
      return INITIAL_DEFAULT_NOTES;
    } catch {
      return INITIAL_DEFAULT_NOTES;
    }
  });

  const [activeNoteId, setActiveNoteId] = useState<string>(() => notes[0]?.id || '');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'split' | 'edit' | 'preview'>('split');
  const [copied, setCopied] = useState(false);
  const [actionNotice, setActionNoticeRaw] = useState<{ text: string; isError: boolean } | null>(null);
  const setActionNotice = useCallback((val: { text: string; isError: boolean } | null) => {
    setActionNoticeRaw(val);
    if (val) {
      if (val.isError) {
        notifyError(val.text, 'Notes Error', 'Notes');
      } else {
        notifySuccess(val.text, 'Quick Notes', 'Notes');
      }
    }
  }, []);

  // Modals state
  const [showDeleteConfirm, setShowDeleteConfirm] = useState<string | null>(null);
  const [showFolderModal, setShowFolderModal] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [showExportModal, setShowExportModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [passphraseConfirm, setPassphraseConfirm] = useState('');
  const [pendingImportFile, setPendingImportFile] = useState<File | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [isProcessingCrypto, setIsProcessingCrypto] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const editorTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  // Persist notes
  useEffect(() => {
    try {
      localStorage.setItem('sshdesktop_notes_studio_v2', JSON.stringify(notes));
    } catch (err) {
      console.warn('Failed to save notes to localStorage:', err);
    }
  }, [notes]);

  // Persist folders
  useEffect(() => {
    try {
      localStorage.setItem('sshdesktop_note_folders_v1', JSON.stringify(folders));
    } catch (err) {
      console.warn('Failed to save folders to localStorage:', err);
    }
  }, [folders]);

  // Ensure active note exists
  const activeNote = useMemo(() => {
    const found = notes.find(n => n.id === activeNoteId);
    return found || notes[0] || null;
  }, [notes, activeNoteId]);

  // Auto-dismiss notice toast
  useEffect(() => {
    if (!actionNotice) return;
    const timer = setTimeout(() => setActionNotice(null), 3500);
    return () => clearTimeout(timer);
  }, [actionNotice]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isCmd = e.ctrlKey || e.metaKey;
      if (isCmd && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        createNote();
      } else if (isCmd && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (isCmd && e.key.toLowerCase() === 's') {
        e.preventDefault();
        setActionNotice({ text: 'All notes auto-saved to secure local vault.', isError: false });
      } else if (e.key === 'Escape') {
        setShowDeleteConfirm(null);
        setShowFolderModal(false);
        setShowExportModal(false);
        setShowImportModal(false);
        setShowExportMenu(false);
      }
    };

    const handleOutsideClick = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setShowExportMenu(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('mousedown', handleOutsideClick);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('mousedown', handleOutsideClick);
    };
  }, [notes]);

  // Update note body
  const updateBody = (newBody: string) => {
    if (!activeNote) return;
    const title = extractNoteTitle(newBody);
    const nowIso = new Date().toISOString();

    setNotes(prev =>
      prev.map(n =>
        n.id === activeNote.id
          ? {
              ...n,
              body: newBody,
              title,
              updatedAt: nowIso
            }
          : n
      )
    );
  };

  // Create new note
  const createNote = () => {
    const targetFolder = activeFolderId === 'all' ? 'snippets' : activeFolderId;
    const nowIso = new Date().toISOString();
    const newNote: NoteItem = {
      id: `note-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      folderId: targetFolder,
      title: 'New Note',
      body: '# New Note\n\nStart typing your markdown notes here...',
      isPinned: false,
      updatedAt: nowIso,
      createdAt: nowIso
    };
    setNotes(prev => [newNote, ...prev]);
    setActiveNoteId(newNote.id);
    setViewMode('split');
    setTimeout(() => editorTextareaRef.current?.focus(), 50);
  };

  // Toggle note pin
  const togglePin = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setNotes(prev =>
      prev.map(n => (n.id === id ? { ...n, isPinned: !n.isPinned } : n))
    );
  };

  // Delete note
  const handleConfirmDelete = (id: string) => {
    setShowDeleteConfirm(null);
    const remaining = notes.filter(n => n.id !== id);
    setNotes(remaining);
    if (activeNoteId === id) {
      setActiveNoteId(remaining[0]?.id || '');
    }
    setActionNotice({ text: 'Note deleted successfully.', isError: false });
  };

  // Create custom folder
  const handleCreateFolder = () => {
    const name = newFolderName.trim();
    if (!name) return;
    const folderId = `folder-${Date.now()}`;
    const newFolder: NoteFolder = {
      id: folderId,
      name: name.slice(0, 30),
      icon: 'folder',
      isSystem: false
    };
    setFolders(prev => [...prev, newFolder]);
    setActiveFolderId(folderId);
    setNewFolderName('');
    setShowFolderModal(false);
    setActionNotice({ text: `Folder '${name}' created.`, isError: false });
  };

  // Delete custom folder
  const handleDeleteFolder = (folderId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const folder = folders.find(f => f.id === folderId);
    if (!folder || folder.isSystem) return;

    // Migrate notes to snippets
    setNotes(prev =>
      prev.map(n => n.folderId === folderId ? { ...n, folderId: 'snippets' } : n)
    );
    setFolders(prev => prev.filter(f => f.id !== folderId));
    if (activeFolderId === folderId) {
      setActiveFolderId('all');
    }
    setActionNotice({ text: `Folder '${folder.name}' removed. Notes moved to Snippets.`, isError: false });
  };

  // Copy note body
  const copyToClipboard = () => {
    if (activeNote) {
      navigator.clipboard.writeText(activeNote.body);
      setCopied(true);
      setActionNotice({ text: 'Note copied to clipboard.', isError: false });
      setTimeout(() => setCopied(false), 2000);
    }
  };

  // Insert formatting into active note
  const insertFormatting = (prefix: string, suffix: string = '') => {
    if (!activeNote) return;
    const textarea = editorTextareaRef.current;
    if (!textarea) {
      updateBody(activeNote.body + `\n${prefix}text${suffix}`);
      return;
    }

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const selectedText = activeNote.body.substring(start, end) || 'text';
    const replacement = `${prefix}${selectedText}${suffix}`;
    const nextBody = activeNote.body.substring(0, start) + replacement + activeNote.body.substring(end);
    updateBody(nextBody);

    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + prefix.length, start + prefix.length + selectedText.length);
    }, 0);
  };

  // Interactive task toggle in preview
  const handleToggleTask = (lineIndex: number) => {
    if (!activeNote) return;
    const updated = toggleTaskInMarkdown(activeNote.body, lineIndex);
    updateBody(updated);
  };

  // Export encrypted backup
  const handleExportEncrypted = async () => {
    if (!passphrase || passphrase.length < 8) {
      setModalError('Passphrase must be at least 8 characters long.');
      return;
    }
    if (passphrase !== passphraseConfirm) {
      setModalError('Passphrases do not match.');
      return;
    }

    setIsProcessingCrypto(true);
    setModalError(null);
    try {
      const encryptedJson = await encryptNotesBackup(notes, passphrase);
      const blob = new Blob([encryptedJson], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `sshdesktop-notes-backup-${new Date().toISOString().slice(0, 10)}.sshnotes.enc`;
      a.click();
      URL.revokeObjectURL(url);

      setShowExportModal(false);
      setPassphrase('');
      setPassphraseConfirm('');
      setActionNotice({ text: 'AES-256-GCM encrypted notes exported successfully!', isError: false });
    } catch (err: any) {
      setModalError(err?.message || 'Encryption failed.');
    } finally {
      setIsProcessingCrypto(false);
    }
  };

  // Import encrypted backup
  const handleImportEncrypted = async () => {
    if (!pendingImportFile || !passphrase) {
      setModalError('Please provide a file and your decryption passphrase.');
      return;
    }

    setIsProcessingCrypto(true);
    setModalError(null);
    try {
      const fileText = await pendingImportFile.text();
      const restored = await decryptNotesBackup(fileText, passphrase);

      setNotes(prev => {
        const existingIds = new Set(prev.map(n => n.id));
        const merged = [...prev];
        let addedCount = 0;
        for (const item of restored) {
          if (!existingIds.has(item.id)) {
            merged.push(item);
            addedCount++;
          }
        }
        setActionNotice({ text: `Successfully restored ${addedCount} notes from encrypted backup!`, isError: false });
        return merged;
      });

      setShowImportModal(false);
      setPassphrase('');
      setPendingImportFile(null);
    } catch (err: any) {
      setModalError(err?.message || 'Decryption failed. Please check your passphrase.');
    } finally {
      setIsProcessingCrypto(false);
    }
  };

  // Download plain file helper
  const triggerDownload = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    setActionNotice({ text: `Exported ${filename} successfully.`, isError: false });
  };

  // Single note Markdown export
  const handleExportSingleMarkdown = () => {
    if (!activeNote) return;
    const md = exportNoteToMarkdown(activeNote);
    const safeTitle = activeNote.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30) || 'note';
    triggerDownload(md, `${safeTitle}.md`, 'text/markdown');
    setShowExportMenu(false);
  };

  // Combined Markdown export
  const handleExportCombinedMarkdown = () => {
    const md = exportNotesToCombinedMarkdown(notes);
    triggerDownload(md, `all-notes-${new Date().toISOString().slice(0, 10)}.md`, 'text/markdown');
    setShowExportMenu(false);
  };

  // Raw JSON export
  const handleExportJson = () => {
    const json = exportNotesToJson(notes);
    triggerDownload(json, `notes-export-${new Date().toISOString().slice(0, 10)}.json`, 'application/json');
    setShowExportMenu(false);
  };

  // Filter notes
  const filteredNotes = useMemo(() => {
    return filterNotes(notes, activeFolderId, searchQuery);
  }, [notes, activeFolderId, searchQuery]);

  const pinnedNotes = useMemo(() => filteredNotes.filter(n => n.isPinned), [filteredNotes]);
  const unpinnedNotes = useMemo(() => filteredNotes.filter(n => !n.isPinned), [filteredNotes]);

  // Active note stats & blocks
  const noteStats = useMemo(() => calculateNoteStats(activeNote?.body || ''), [activeNote?.body]);
  const markdownBlocks = useMemo(() => parseMarkdownBlocks(activeNote?.body || ''), [activeNote?.body]);

  return (
    <div className="flex h-full bg-[#181825] text-[#cdd6f4] font-sans antialiased overflow-hidden select-none relative">
      {/* Toast Notice Banner */}
      {actionNotice && (
        <div className={`absolute top-2 right-4 z-50 px-3 py-2 rounded-xl text-xs flex items-center space-x-2 shadow-2xl animate-in fade-in slide-in-from-top-1 ${
          actionNotice.isError ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40' : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
        }`}>
          {actionNotice.isError ? <AlertCircle className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
          <span className="font-sans">{actionNotice.text}</span>
          <button onClick={() => setActionNotice(null)} className="text-gray-400 hover:text-white ml-1 cursor-pointer">
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Pane 1: Apple Sidebar Folders */}
      <div className="w-52 bg-[#14141e]/95 backdrop-blur-xl border-r border-white/[0.08] flex flex-col shrink-0">
        <div className="p-3 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <div className="w-6 h-6 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center">
              <StickyNote className="w-3.5 h-3.5" />
            </div>
            <span className="font-bold text-xs text-white">Apple Notes</span>
          </div>
          <div className="flex items-center space-x-1">
            <button
              onClick={() => { setNewFolderName(''); setShowFolderModal(true); }}
              title="New Folder"
              className="p-1 rounded-md text-gray-400 hover:text-amber-300 hover:bg-white/10 transition-colors cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={createNote}
              title="Create Note (Ctrl+N)"
              className="p-1 rounded-md text-amber-400 hover:text-amber-300 hover:bg-white/10 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Folders List */}
        <div className="flex-1 overflow-y-auto p-2 space-y-0.5 text-xs">
          <div className="px-2 py-1 text-[10px] font-bold text-gray-500 uppercase tracking-wider">
            iCloud Server Notes
          </div>
          {folders.map(f => {
            const count = f.id === 'all' ? notes.length : notes.filter(n => n.folderId === f.id).length;
            const isSelected = activeFolderId === f.id;
            return (
              <div
                key={f.id}
                onClick={() => setActiveFolderId(f.id)}
                className={`group w-full text-left px-2.5 py-1.5 rounded-lg flex items-center justify-between transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-amber-500/20 text-amber-300 font-medium'
                    : 'text-gray-400 hover:text-white hover:bg-white/5'
                }`}
              >
                <div className="flex items-center space-x-2 truncate">
                  {isSelected ? (
                    <FolderOpen className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  ) : (
                    <Folder className="w-3.5 h-3.5 text-gray-500 shrink-0" />
                  )}
                  <span className="truncate">{f.name}</span>
                </div>
                <div className="flex items-center space-x-1 shrink-0">
                  <span className="text-[10px] text-gray-500 font-mono">{count}</span>
                  {!f.isSystem && (
                    <button
                      onClick={e => handleDeleteFolder(f.id, e)}
                      title="Delete Folder"
                      className="opacity-0 group-hover:opacity-100 hover:text-rose-400 p-0.5"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Pane 2: Notes List with Search */}
      <div className="w-64 bg-[#181825] border-r border-white/[0.08] flex flex-col shrink-0">
        {/* Search Header */}
        <div className="p-2.5 border-b border-white/[0.08] bg-[#11111b]/50">
          <div className="relative">
            <Search className="w-3 h-3 text-gray-500 absolute left-2.5 top-2" />
            <input
              ref={searchInputRef}
              type="text"
              placeholder="Search all notes (Ctrl+F)..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full bg-[#11111b] border border-white/10 rounded-lg pl-7 pr-7 py-1 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-amber-500/80"
            />
            {searchQuery && (
              <button onClick={() => setSearchQuery('')} className="absolute right-2 top-1.5 text-gray-500 hover:text-white">
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        {/* Notes Items List */}
        <div className="flex-1 overflow-y-auto p-2 space-y-3">
          {filteredNotes.length === 0 ? (
            <div className="py-16 text-center text-gray-500 text-xs px-4">
              <StickyNote className="w-8 h-8 mx-auto text-amber-500/40 mb-2" />
              <p className="font-semibold text-gray-300">No Notes Found</p>
              <p className="text-[11px] text-gray-600 mt-1">
                {searchQuery ? 'Try a different search query' : 'Click + to create your first note.'}
              </p>
            </div>
          ) : (
            <>
              {/* Pinned Section */}
              {pinnedNotes.length > 0 && (
                <div className="space-y-1">
                  <div className="px-2 text-[10px] font-bold text-amber-400/90 uppercase tracking-wider flex items-center gap-1">
                    <Pin className="w-2.5 h-2.5 fill-current" /> Pinned Notes
                  </div>
                  {pinnedNotes.map(note => (
                    <div
                      key={note.id}
                      onClick={() => setActiveNoteId(note.id)}
                      className={`p-2.5 rounded-xl cursor-pointer transition-all group relative border ${
                        activeNote?.id === note.id
                          ? 'bg-amber-500/15 border-amber-500/30 text-white shadow-sm'
                          : 'border-white/[0.03] hover:bg-white/5 text-gray-300'
                      }`}
                    >
                      <div className="flex items-start justify-between">
                        <h4 className="font-semibold text-xs truncate flex-1 text-white pr-2">{note.title}</h4>
                        <button
                          onClick={e => togglePin(note.id, e)}
                          title="Unpin Note"
                          className="text-amber-400 hover:text-amber-300 cursor-pointer"
                        >
                          <Pin className="w-3 h-3 fill-current" />
                        </button>
                      </div>
                      <div className="text-[11px] text-gray-400 line-clamp-2 mt-1 font-sans">
                        {extractNoteSnippet(note.body)}
                      </div>
                      <div className="flex items-center justify-between mt-2 text-[10px] text-gray-500 font-mono">
                        <span>{formatNoteTimestamp(note.updatedAt)}</span>
                        <button
                          onClick={e => { e.stopPropagation(); setShowDeleteConfirm(note.id); }}
                          className="opacity-0 group-hover:opacity-100 hover:text-rose-400 transition-opacity p-0.5 cursor-pointer"
                          title="Delete Note"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Standard Notes */}
              <div className="space-y-1">
                {pinnedNotes.length > 0 && (
                  <div className="px-2 text-[10px] font-bold text-gray-500 uppercase tracking-wider">
                    Notes
                  </div>
                )}
                {unpinnedNotes.map(note => (
                  <div
                    key={note.id}
                    onClick={() => setActiveNoteId(note.id)}
                    className={`p-2.5 rounded-xl cursor-pointer transition-all group relative border ${
                      activeNote?.id === note.id
                        ? 'bg-amber-500/15 border-amber-500/30 text-white shadow-sm'
                        : 'border-white/[0.03] hover:bg-white/5 text-gray-300'
                    }`}
                  >
                    <div className="flex items-start justify-between">
                      <h4 className="font-semibold text-xs truncate flex-1 text-white pr-2">{note.title}</h4>
                      <button
                        onClick={e => togglePin(note.id, e)}
                        title="Pin Note"
                        className="opacity-0 group-hover:opacity-100 text-gray-500 hover:text-amber-400 transition-opacity cursor-pointer"
                      >
                        <Pin className="w-3 h-3" />
                      </button>
                    </div>
                    <div className="text-[11px] text-gray-400 line-clamp-2 mt-1 font-sans">
                      {extractNoteSnippet(note.body)}
                    </div>
                    <div className="flex items-center justify-between mt-2 text-[10px] text-gray-500 font-mono">
                      <span>{formatNoteTimestamp(note.updatedAt)}</span>
                      <button
                        onClick={e => { e.stopPropagation(); setShowDeleteConfirm(note.id); }}
                        className="opacity-0 group-hover:opacity-100 hover:text-rose-400 transition-opacity p-0.5 cursor-pointer"
                        title="Delete Note"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Pane 3: Note Editor & Split Markdown */}
      <div className="flex-1 flex flex-col overflow-hidden bg-[#181825]">
        {/* Top Formatting Toolbar */}
        <div className="h-10 bg-[#1e1e2e]/90 backdrop-blur-md border-b border-white/[0.08] px-3.5 flex items-center justify-between shrink-0 overflow-x-auto no-scrollbar gap-2">
          {/* Format Quick Controls */}
          <div className="flex items-center space-x-1 shrink-0">
            <button
              onClick={() => insertFormatting('# ')}
              title="Heading 1"
              className="p-1.5 rounded hover:bg-white/10 text-gray-400 hover:text-white transition-colors cursor-pointer"
            >
              <Heading className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => insertFormatting('**', '**')}
              title="Bold"
              className="p-1.5 rounded hover:bg-white/10 text-gray-400 hover:text-white transition-colors cursor-pointer"
            >
              <Bold className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => insertFormatting('*', '*')}
              title="Italic"
              className="p-1.5 rounded hover:bg-white/10 text-gray-400 hover:text-white transition-colors cursor-pointer"
            >
              <Italic className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => insertFormatting('- [ ] ')}
              title="Checklist Item"
              className="p-1.5 rounded hover:bg-white/10 text-gray-400 hover:text-white transition-colors cursor-pointer"
            >
              <CheckSquare className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => insertFormatting('```bash\n', '\n```')}
              title="Code Block"
              className="p-1.5 rounded hover:bg-white/10 text-gray-400 hover:text-white transition-colors cursor-pointer"
            >
              <Code2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* View Toggles & Actions */}
          <div className="flex items-center space-x-2 shrink-0">
            {/* View Mode Switcher */}
            <div className="bg-[#11111b] p-0.5 rounded-lg border border-white/10 flex items-center">
              <button
                onClick={() => setViewMode('edit')}
                className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                  viewMode === 'edit' ? 'bg-amber-500/20 text-amber-300' : 'text-gray-400 hover:text-white'
                }`}
              >
                Edit
              </button>
              <button
                onClick={() => setViewMode('split')}
                className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                  viewMode === 'split' ? 'bg-amber-500/20 text-amber-300' : 'text-gray-400 hover:text-white'
                }`}
              >
                Split
              </button>
              <button
                onClick={() => setViewMode('preview')}
                className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                  viewMode === 'preview' ? 'bg-amber-500/20 text-amber-300' : 'text-gray-400 hover:text-white'
                }`}
              >
                Preview
              </button>
            </div>

            {/* Export Dropdown Menu */}
            <div className="relative" ref={exportMenuRef}>
              <button
                onClick={() => setShowExportMenu(!showExportMenu)}
                className="flex items-center space-x-1 text-xs px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white transition-colors border border-white/10 cursor-pointer"
                title="Export or Backup Notes"
              >
                <Download className="w-3 h-3 text-blue-400" />
                <span>Export</span>
              </button>

              {showExportMenu && (
                <div className="absolute right-0 mt-1 w-56 bg-[#1e2030] border border-white/15 rounded-2xl shadow-2xl py-1.5 z-40 text-xs font-sans">
                  <button
                    onClick={handleExportSingleMarkdown}
                    className="w-full text-left px-3 py-2 hover:bg-blue-600/20 text-gray-200 hover:text-white flex items-center space-x-2 cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5 text-blue-400" />
                    <span>Export Active Note (.md)</span>
                  </button>
                  <button
                    onClick={handleExportCombinedMarkdown}
                    className="w-full text-left px-3 py-2 hover:bg-blue-600/20 text-gray-200 hover:text-white flex items-center space-x-2 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-purple-400" />
                    <span>Export All Notes (.md)</span>
                  </button>
                  <button
                    onClick={handleExportJson}
                    className="w-full text-left px-3 py-2 hover:bg-blue-600/20 text-gray-200 hover:text-white flex items-center space-x-2 cursor-pointer"
                  >
                    <Code2 className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Export Inventory (.json)</span>
                  </button>
                  <div className="my-1 border-t border-white/10" />
                  <button
                    onClick={() => {
                      setShowExportMenu(false);
                      setPassphrase('');
                      setPassphraseConfirm('');
                      setModalError(null);
                      setShowExportModal(true);
                    }}
                    className="w-full text-left px-3 py-2 hover:bg-emerald-600/20 text-emerald-300 hover:text-emerald-200 flex items-center space-x-2 cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Export AES-256 Encrypted</span>
                  </button>
                </div>
              )}
            </div>

            {/* Restore Action */}
            <label
              className="flex items-center space-x-1 text-xs px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white transition-colors border border-white/10 cursor-pointer"
              title="Import AES-256-GCM encrypted notes backup"
            >
              <Upload className="w-3 h-3 text-amber-400" />
              <span>Restore</span>
              <input
                type="file"
                accept=".enc,.json"
                onChange={e => {
                  const file = e.target.files?.[0];
                  if (file) {
                    setPendingImportFile(file);
                    setPassphrase('');
                    setModalError(null);
                    setShowImportModal(true);
                  }
                  e.target.value = '';
                }}
                className="hidden"
              />
            </label>

            <button
              onClick={copyToClipboard}
              className="flex items-center space-x-1.5 text-xs px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white transition-colors border border-white/10 cursor-pointer"
              title="Copy active note body"
            >
              {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        </div>

        {/* Note Body Canvas */}
        {!activeNote ? (
          <div className="flex-1 flex flex-col items-center justify-center text-gray-500 text-xs space-y-2 select-none">
            <StickyNote className="w-10 h-10 text-gray-600/50" />
            <p className="text-gray-400 font-medium">No note selected</p>
            <p className="text-gray-600 text-[11px]">Click the + button above to create a new note.</p>
          </div>
        ) : (
          <div className="flex-1 flex overflow-hidden">
            {/* Markdown Textarea */}
            {(viewMode === 'edit' || viewMode === 'split') && (
              <div className="flex-1 flex flex-col bg-[#14141e]/50 overflow-hidden border-r border-white/[0.05]">
                <textarea
                  ref={editorTextareaRef}
                  value={activeNote.body}
                  onChange={e => updateBody(e.target.value)}
                  placeholder="Start typing your markdown notes..."
                  spellCheck={false}
                  className="flex-1 bg-transparent p-5 font-mono text-xs text-[#cdd6f4] border-none outline-none resize-none placeholder-gray-600 leading-relaxed overflow-y-auto"
                />
              </div>
            )}

            {/* Live Rendered Markdown Preview */}
            {(viewMode === 'preview' || viewMode === 'split') && (
              <div className="flex-1 overflow-y-auto p-6 bg-[#181825] max-w-none text-xs leading-relaxed scrollbar-thin">
                <div className="text-gray-200 space-y-2 font-sans">
                  {markdownBlocks.map((block, idx) => {
                    switch (block.type) {
                      case 'heading': {
                        if (block.level === 1) {
                          return (
                            <h1 key={idx} className="text-lg font-bold text-white pb-1.5 mb-2 border-b border-white/10">
                              {block.content}
                            </h1>
                          );
                        }
                        if (block.level === 2) {
                          return (
                            <h2 key={idx} className="text-base font-semibold text-amber-300 mt-4 mb-1">
                              {block.content}
                            </h2>
                          );
                        }
                        if (block.level === 3) {
                          return (
                            <h3 key={idx} className="text-sm font-semibold text-blue-300 mt-3 mb-1">
                              {block.content}
                            </h3>
                          );
                        }
                        return (
                          <h4 key={idx} className="text-xs font-semibold text-purple-300 mt-2 mb-1">
                            {block.content}
                          </h4>
                        );
                      }

                      case 'code_block':
                        return (
                          <div key={idx} className="my-2 rounded-xl bg-[#0e101a] border border-white/10 overflow-hidden">
                            <div className="px-3 py-1 bg-white/5 border-b border-white/5 flex items-center justify-between text-[10px] font-mono text-gray-400">
                              <span>{block.language || 'code'}</span>
                              <button
                                onClick={() => {
                                  navigator.clipboard.writeText(block.content);
                                  setActionNotice({ text: 'Code snippet copied to clipboard', isError: false });
                                }}
                                className="hover:text-white flex items-center space-x-1 cursor-pointer"
                              >
                                <Copy className="w-2.5 h-2.5" />
                                <span>Copy</span>
                              </button>
                            </div>
                            <pre className="p-3 font-mono text-[11px] text-gray-300 overflow-x-auto whitespace-pre leading-relaxed">
                              {block.content}
                            </pre>
                          </div>
                        );

                      case 'task_item':
                        return (
                          <div
                            key={idx}
                            onClick={() => handleToggleTask(block.lineIndex)}
                            className="flex items-center space-x-2 py-0.5 cursor-pointer hover:bg-white/[0.03] rounded px-1 transition-colors group"
                          >
                            {block.isCompleted ? (
                              <CheckSquare className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            ) : (
                              <Square className="w-3.5 h-3.5 text-gray-500 group-hover:text-amber-400 shrink-0" />
                            )}
                            <span className={`text-xs ${block.isCompleted ? 'line-through text-gray-500' : 'text-gray-200'}`}>
                              {block.content}
                            </span>
                          </div>
                        );

                      case 'blockquote':
                        return (
                          <blockquote key={idx} className="border-l-2 border-amber-400 pl-3 italic text-gray-400 my-2">
                            {block.content}
                          </blockquote>
                        );

                      case 'divider':
                        return <hr key={idx} className="border-white/10 my-3" />;

                      case 'list_item':
                        return (
                          <div key={idx} className="flex items-start space-x-2 my-0.5 text-gray-300 pl-2">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-400/80 mt-1.5 shrink-0" />
                            <span>{block.content}</span>
                          </div>
                        );

                      case 'paragraph':
                      default:
                        if (!block.content.trim()) return <div key={idx} className="h-2" />;
                        return <p key={idx} className="my-1 text-gray-300 leading-relaxed">{block.content}</p>;
                    }
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Footer Status Bar with Rich Reading Metrics */}
        <div className="h-6 bg-[#11111b] border-t border-white/[0.08] px-4 flex items-center justify-between text-[11px] font-mono text-gray-500 shrink-0">
          <span className="flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" /> Auto-saved to Cloud Vault
          </span>
          <div className="flex items-center space-x-3">
            <span>{noteStats.words} words</span>
            <span>•</span>
            <span>{noteStats.characters} chars</span>
            <span>•</span>
            <span>{noteStats.lines} lines</span>
            <span>•</span>
            <span className="flex items-center space-x-1">
              <Clock className="w-3 h-3 text-gray-400 inline" />
              <span>{noteStats.readingTimeMinutes}m read</span>
            </span>
            {noteStats.tasksTotal > 0 && (
              <>
                <span>•</span>
                <span className="text-amber-300">
                  {noteStats.tasksCompleted}/{noteStats.tasksTotal} tasks
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* ──────────────────────────────────────────────────────────────────────────── */}
      {/* MODAL 1: NON-BLOCKING CONFIRM DELETE                                         */}
      {/* ──────────────────────────────────────────────────────────────────────────── */}
      {showDeleteConfirm && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-md z-50 flex items-center justify-center p-6 animate-in fade-in duration-150">
          <div className="bg-[#181a2c] border border-rose-500/30 rounded-3xl w-full max-w-sm p-6 shadow-2xl space-y-4 font-sans">
            <div className="flex items-center space-x-3 pb-3 border-b border-white/10">
              <div className="w-10 h-10 rounded-2xl bg-rose-600/20 border border-rose-500/30 flex items-center justify-center text-rose-400 shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-sm text-white">Delete Note</h3>
                <span className="text-xs text-gray-400">Move note to trash</span>
              </div>
            </div>

            <p className="text-xs text-gray-300 leading-relaxed">
              Are you sure you want to delete this note? This action cannot be undone.
            </p>

            <div className="flex justify-end space-x-2 pt-2 border-t border-white/10">
              <button
                onClick={() => setShowDeleteConfirm(null)}
                className="px-4 py-2 rounded-xl text-xs bg-white/10 hover:bg-white/15 text-gray-300 hover:text-white font-semibold transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => handleConfirmDelete(showDeleteConfirm)}
                className="px-4 py-2 rounded-xl text-xs bg-rose-600 hover:bg-rose-500 text-white font-semibold shadow-md transition-all active:scale-95 cursor-pointer"
              >
                Delete Note
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ──────────────────────────────────────────────────────────────────────────── */}
      {/* MODAL 2: CREATE NEW FOLDER                                                   */}
      {/* ──────────────────────────────────────────────────────────────────────────── */}
      {showFolderModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-md z-50 flex items-center justify-center p-6 animate-in fade-in duration-150">
          <form
            onSubmit={e => {
              e.preventDefault();
              handleCreateFolder();
            }}
            className="bg-[#181a2c] border border-white/15 rounded-3xl w-full max-w-sm p-6 shadow-2xl space-y-4 font-sans"
          >
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div className="flex items-center space-x-2 text-white font-bold text-sm">
                <FolderPlus className="w-4 h-4 text-amber-400" />
                <span>Create New Folder</span>
              </div>
              <button type="button" onClick={() => setShowFolderModal(false)} className="text-gray-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="text-xs text-gray-300 block mb-1 font-medium">Folder Name</label>
              <input
                type="text"
                autoFocus
                required
                maxLength={30}
                value={newFolderName}
                onChange={e => setNewFolderName(e.target.value)}
                placeholder="e.g. Kubernetes, Ansible, Database"
                className="w-full bg-[#101018] border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
              />
            </div>

            <div className="flex justify-end space-x-2 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => setShowFolderModal(false)}
                className="px-4 py-2 rounded-xl text-xs bg-white/10 hover:bg-white/15 text-gray-300 hover:text-white font-semibold transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!newFolderName.trim()}
                className="px-4 py-2 rounded-xl text-xs bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-semibold shadow-md transition-all active:scale-95 cursor-pointer"
              >
                Create Folder
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ──────────────────────────────────────────────────────────────────────────── */}
      {/* MODAL 3: EXPORT ENCRYPTED BACKUP (AES-256-GCM)                               */}
      {/* ──────────────────────────────────────────────────────────────────────────── */}
      {showExportModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-md z-50 flex items-center justify-center p-6 animate-in fade-in duration-150">
          <form
            onSubmit={e => {
              e.preventDefault();
              void handleExportEncrypted();
            }}
            className="bg-[#181a2c] border border-white/15 rounded-3xl w-full max-w-md p-6 shadow-2xl space-y-4 font-sans"
          >
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div className="flex items-center space-x-2 text-white font-bold text-sm">
                <Lock className="w-4 h-4 text-emerald-400" />
                <span>Export AES-256-GCM Encrypted Notes</span>
              </div>
              <button type="button" onClick={() => setShowExportModal(false)} className="text-gray-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-gray-300 leading-relaxed">
              Your notes will be securely encrypted client-side using PBKDF2-SHA256 key derivation and AES-256-GCM.
            </p>

            <div className="space-y-3">
              <div>
                <label className="text-xs text-gray-300 block mb-1 font-medium">Encryption Passphrase (min 8 chars)</label>
                <input
                  type="password"
                  autoFocus
                  required
                  value={passphrase}
                  onChange={e => setPassphrase(e.target.value)}
                  placeholder="Enter strong passphrase..."
                  className="w-full bg-[#101018] border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="text-xs text-gray-300 block mb-1 font-medium">Confirm Passphrase</label>
                <input
                  type="password"
                  required
                  value={passphraseConfirm}
                  onChange={e => setPassphraseConfirm(e.target.value)}
                  placeholder="Re-enter passphrase..."
                  className="w-full bg-[#101018] border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              {modalError && (
                <div className="text-[11px] text-rose-400 flex items-center space-x-1.5 bg-rose-500/10 p-2.5 rounded-xl border border-rose-500/20">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{modalError}</span>
                </div>
              )}
            </div>

            <div className="flex justify-end space-x-2 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => setShowExportModal(false)}
                className="px-4 py-2 rounded-xl text-xs bg-white/10 hover:bg-white/15 text-gray-300 hover:text-white font-semibold transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isProcessingCrypto || !passphrase}
                className="px-4 py-2 rounded-xl text-xs bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold shadow-md transition-all active:scale-95 cursor-pointer flex items-center space-x-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{isProcessingCrypto ? 'Encrypting...' : 'Export Encrypted File'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ──────────────────────────────────────────────────────────────────────────── */}
      {/* MODAL 4: RESTORE ENCRYPTED BACKUP (AES-256-GCM)                               */}
      {/* ──────────────────────────────────────────────────────────────────────────── */}
      {showImportModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-md z-50 flex items-center justify-center p-6 animate-in fade-in duration-150">
          <form
            onSubmit={e => {
              e.preventDefault();
              void handleImportEncrypted();
            }}
            className="bg-[#181a2c] border border-white/15 rounded-3xl w-full max-w-md p-6 shadow-2xl space-y-4 font-sans"
          >
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div className="flex items-center space-x-2 text-white font-bold text-sm">
                <Lock className="w-4 h-4 text-amber-400" />
                <span>Decrypt & Restore Notes Backup</span>
              </div>
              <button type="button" onClick={() => setShowImportModal(false)} className="text-gray-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-gray-300 leading-relaxed">
              Enter the passphrase used when generating <strong className="text-white font-mono">{pendingImportFile?.name}</strong>.
            </p>

            <div className="space-y-3">
              <div>
                <label className="text-xs text-gray-300 block mb-1 font-medium">Backup Decryption Passphrase</label>
                <input
                  type="password"
                  autoFocus
                  required
                  value={passphrase}
                  onChange={e => setPassphrase(e.target.value)}
                  placeholder="Enter decryption passphrase..."
                  className="w-full bg-[#101018] border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
                />
              </div>

              {modalError && (
                <div className="text-[11px] text-rose-400 flex items-center space-x-1.5 bg-rose-500/10 p-2.5 rounded-xl border border-rose-500/20">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{modalError}</span>
                </div>
              )}
            </div>

            <div className="flex justify-end space-x-2 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="px-4 py-2 rounded-xl text-xs bg-white/10 hover:bg-white/15 text-gray-300 hover:text-white font-semibold transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isProcessingCrypto || !passphrase}
                className="px-4 py-2 rounded-xl text-xs bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-semibold shadow-md transition-all active:scale-95 cursor-pointer flex items-center space-x-1.5"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{isProcessingCrypto ? 'Decrypting...' : 'Restore Notes'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
