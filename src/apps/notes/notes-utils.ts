/**
 * Notes & Markdown Studio - Enterprise Utility Suite
 * 
 * Provides robust note schema validation, isomorphic AES-256-GCM encryption,
 * structured markdown tokenization, task checklist toggling, reading metrics,
 * folder management, and multi-format exports.
 */

export interface NoteItem {
  id: string;
  folderId: string;
  title: string;
  body: string;
  isPinned?: boolean;
  updatedAt: string; // ISO string or human timestamp
  createdAt?: string; // ISO string
  tags?: string[];
}

export interface NoteFolder {
  id: string;
  name: string;
  icon?: string;
  isSystem?: boolean;
}

export interface NoteStats {
  words: number;
  characters: number;
  charactersNoSpaces: number;
  lines: number;
  readingTimeMinutes: number;
  tasksTotal: number;
  tasksCompleted: number;
}

export type MarkdownBlockType = 
  | 'heading'
  | 'paragraph'
  | 'code_block'
  | 'task_item'
  | 'blockquote'
  | 'divider'
  | 'list_item';

export interface MarkdownBlock {
  type: MarkdownBlockType;
  lineIndex: number;
  content: string;
  level?: number;
  language?: string;
  isCompleted?: boolean;
}

export const DEFAULT_NOTE_FOLDERS: NoteFolder[] = [
  { id: 'all', name: 'All Cloud Notes', icon: 'folder', isSystem: true },
  { id: 'deployments', name: 'Deployments & CI/CD', icon: 'terminal' },
  { id: 'snippets', name: 'Server Snippets & Bash', icon: 'code' },
  { id: 'security', name: 'Security & Access Keys', icon: 'lock' },
];

export const INITIAL_DEFAULT_NOTES: NoteItem[] = [
  {
    id: 'welcome-quick-notes',
    folderId: 'snippets',
    title: 'Welcome to Cloud Notes',
    body: `# Welcome to Cloud Notes

A distraction-free, Markdown-native notebook built for engineers, sysadmins, and DevOps teams.

## Key Capabilities
- [x] AES-256-GCM client-side encrypted backup & restore
- [x] Split-pane live Markdown preview with interactive checklists
- [ ] Custom folder organization for servers and playbooks
- [ ] Export to Markdown (.md), JSON, and Plain Text (.txt)

### Quick Server Bash Snippet
\`\`\`bash
# Check memory, load, and disk usage
uptime && free -h && df -h /
\`\`\`

> *Pro tip: Use the toolbar buttons to toggle split view, format text, and securely export encrypted backups.*
`,
    isPinned: true,
    updatedAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    tags: ['welcome', 'guide']
  }
];

function getCrypto(): Crypto {
  if (typeof window !== 'undefined' && window.crypto) {
    return window.crypto;
  }
  if (typeof globalThis !== 'undefined' && globalThis.crypto) {
    return globalThis.crypto;
  }
  throw new Error('Web Crypto API is not available in this environment.');
}

export function toBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function fromBase64(base64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(base64, 'base64'));
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Extracts a clean note title from the first non-empty line of the note body.
 */
export function extractNoteTitle(body: string, maxLength: number = 40): string {
  if (!body || typeof body !== 'string') return 'Untitled Note';
  const lines = body.split('\n');
  const firstNonEmpty = lines.find(l => l.trim().length > 0) || 'Untitled Note';
  const clean = firstNonEmpty.replace(/^[#*`>\s-]+/, '').trim();
  return clean ? clean.slice(0, maxLength) : 'Untitled Note';
}

/**
 * Extracts a plain-text preview snippet from markdown body.
 */
export function extractNoteSnippet(body: string, maxLength: number = 90): string {
  if (!body || typeof body !== 'string') return '';
  const lines = body.split('\n');
  // Skip the first title line if possible to show actual content
  const contentLines = lines.slice(1).filter(l => l.trim().length > 0);
  const target = (contentLines.length > 0 ? contentLines.join(' ') : lines.join(' '));
  const stripped = target
    .replace(/```[a-z]*\n[\s\S]*?\n```/g, ' [code block] ')
    .replace(/[#*`>\[\]_~-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return stripped.slice(0, maxLength);
}

/**
 * Calculates comprehensive word count, character count, lines, and reading time.
 */
export function calculateNoteStats(body: string = ''): NoteStats {
  const text = String(body || '');
  const lines = text.split('\n');
  const words = text.trim() ? text.trim().split(/\s+/).filter(Boolean).length : 0;
  const characters = text.length;
  const charactersNoSpaces = text.replace(/\s/g, '').length;
  const readingTimeMinutes = Math.max(1, Math.ceil(words / 200));

  let tasksTotal = 0;
  let tasksCompleted = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('- [ ]') || trimmed.startsWith('* [ ]')) {
      tasksTotal++;
    } else if (trimmed.startsWith('- [x]') || trimmed.startsWith('- [X]') || trimmed.startsWith('* [x]') || trimmed.startsWith('* [X]')) {
      tasksTotal++;
      tasksCompleted++;
    }
  }

  return {
    words,
    characters,
    charactersNoSpaces,
    lines: lines.length,
    readingTimeMinutes,
    tasksTotal,
    tasksCompleted
  };
}

/**
 * Toggles a checklist markdown task between `- [ ]` and `- [x]` at a specific line index.
 */
export function toggleTaskInMarkdown(body: string, lineIndex: number): string {
  const lines = String(body || '').split('\n');
  if (lineIndex < 0 || lineIndex >= lines.length) return body;

  const targetLine = lines[lineIndex];
  if (/^(\s*[-*]\s*\[) (\])/.test(targetLine)) {
    lines[lineIndex] = targetLine.replace(/^(\s*[-*]\s*\[) (\])/, '$1x$2');
  } else if (/^(\s*[-*]\s*\[)[xX](\])/.test(targetLine)) {
    lines[lineIndex] = targetLine.replace(/^(\s*[-*]\s*\[)[xX](\])/, '$1 $2');
  }

  return lines.join('\n');
}

/**
 * Tokenizes markdown into structured presentation blocks with full multi-line code block support.
 */
export function parseMarkdownBlocks(markdown: string = ''): MarkdownBlock[] {
  const lines = String(markdown || '').split('\n');
  const blocks: MarkdownBlock[] = [];
  let inCodeBlock = false;
  let codeBuffer: string[] = [];
  let codeLang = '';
  let codeStartLine = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed.startsWith('```')) {
      if (inCodeBlock) {
        blocks.push({
          type: 'code_block',
          lineIndex: codeStartLine,
          content: codeBuffer.join('\n'),
          language: codeLang || 'plaintext'
        });
        inCodeBlock = false;
        codeBuffer = [];
        codeLang = '';
      } else {
        inCodeBlock = true;
        codeStartLine = i;
        codeLang = trimmed.slice(3).trim();
        codeBuffer = [];
      }
      continue;
    }

    if (inCodeBlock) {
      codeBuffer.push(line);
      continue;
    }

    if (trimmed === '---' || trimmed === '***' || trimmed === '___') {
      blocks.push({ type: 'divider', lineIndex: i, content: '' });
      continue;
    }

    if (line.startsWith('# ')) {
      blocks.push({ type: 'heading', level: 1, lineIndex: i, content: line.slice(2).trim() });
    } else if (line.startsWith('## ')) {
      blocks.push({ type: 'heading', level: 2, lineIndex: i, content: line.slice(3).trim() });
    } else if (line.startsWith('### ')) {
      blocks.push({ type: 'heading', level: 3, lineIndex: i, content: line.slice(4).trim() });
    } else if (line.startsWith('#### ')) {
      blocks.push({ type: 'heading', level: 4, lineIndex: i, content: line.slice(5).trim() });
    } else if (/^\s*[-*]\s*\[ \]/.test(line)) {
      blocks.push({
        type: 'task_item',
        isCompleted: false,
        lineIndex: i,
        content: line.replace(/^\s*[-*]\s*\[ \]\s*/, '')
      });
    } else if (/^\s*[-*]\s*\[[xX]\]/.test(line)) {
      blocks.push({
        type: 'task_item',
        isCompleted: true,
        lineIndex: i,
        content: line.replace(/^\s*[-*]\s*\[[xX]\]\s*/, '')
      });
    } else if (line.startsWith('> ')) {
      blocks.push({ type: 'blockquote', lineIndex: i, content: line.slice(2) });
    } else if (/^\s*[-*]\s+/.test(line)) {
      blocks.push({ type: 'list_item', lineIndex: i, content: line.replace(/^\s*[-*]\s+/, '') });
    } else {
      blocks.push({ type: 'paragraph', lineIndex: i, content: line });
    }
  }

  if (inCodeBlock && codeBuffer.length > 0) {
    blocks.push({
      type: 'code_block',
      lineIndex: codeStartLine,
      content: codeBuffer.join('\n'),
      language: codeLang || 'plaintext'
    });
  }

  return blocks;
}

/**
 * Validates, repairs, and sanitizes stored note items from persistent storage or import.
 */
export function validateNotesPayload(raw: any): NoteItem[] {
  if (!Array.isArray(raw)) return [];
  const validNotes: NoteItem[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    if (!item.id && !item.body && !item.title) continue;

    const id = String(item.id || `note-${Date.now()}-${i}`).trim();
    if (seenIds.has(id)) continue;
    seenIds.add(id);

    const body = typeof item.body === 'string' ? item.body : '';
    const title = typeof item.title === 'string' && item.title.trim() 
      ? item.title.trim() 
      : extractNoteTitle(body);

    const folderId = typeof item.folderId === 'string' && item.folderId.trim()
      ? item.folderId.trim()
      : 'snippets';

    const updatedAt = typeof item.updatedAt === 'string' && item.updatedAt.trim()
      ? item.updatedAt.trim()
      : new Date().toISOString();

    const createdAt = typeof item.createdAt === 'string' && item.createdAt.trim()
      ? item.createdAt.trim()
      : updatedAt;

    validNotes.push({
      id,
      folderId,
      title,
      body,
      isPinned: Boolean(item.isPinned),
      updatedAt,
      createdAt,
      tags: Array.isArray(item.tags) ? item.tags.map(String).filter(Boolean) : []
    });
  }

  return validNotes;
}

/**
 * Validates and ensures default folders exist while preserving custom user folders.
 */
export function validateFoldersPayload(raw: any): NoteFolder[] {
  const systemMap = new Map<string, NoteFolder>(DEFAULT_NOTE_FOLDERS.map(f => [f.id, f]));
  if (!Array.isArray(raw)) return DEFAULT_NOTE_FOLDERS;

  const validFolders: NoteFolder[] = [];
  const seenIds = new Set<string>();

  // Always keep 'all' first
  validFolders.push(systemMap.get('all')!);
  seenIds.add('all');

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const id = String(item.id || '').trim();
    if (!id || seenIds.has(id)) continue;
    seenIds.add(id);

    validFolders.push({
      id,
      name: String(item.name || id).trim().slice(0, 30),
      icon: String(item.icon || 'folder'),
      isSystem: systemMap.has(id)
    });
  }

  // Ensure remaining system folders are included
  for (const sys of DEFAULT_NOTE_FOLDERS) {
    if (!seenIds.has(sys.id)) {
      validFolders.push(sys);
      seenIds.add(sys.id);
    }
  }

  return validFolders;
}

/**
 * Filters notes list by folder ID, search keyword, and optional tag.
 */
export function filterNotes(
  notes: NoteItem[],
  folderId: string,
  query: string = '',
  tag?: string
): NoteItem[] {
  const q = (query || '').toLowerCase().trim();
  const t = (tag || '').toLowerCase().trim();

  return notes.filter(n => {
    const matchesFolder = folderId === 'all' || n.folderId === folderId;
    if (!matchesFolder) return false;

    if (t) {
      const hasTag = (n.tags || []).some(item => item.toLowerCase() === t);
      if (!hasTag) return false;
    }

    if (!q) return true;
    return (
      n.title.toLowerCase().includes(q) ||
      n.body.toLowerCase().includes(q)
    );
  });
}

/**
 * Formats timestamps into human-friendly relative or calendar representations.
 */
export function formatNoteTimestamp(isoStr: string): string {
  if (!isoStr) return '—';
  const date = new Date(isoStr);
  if (isNaN(date.getTime())) return isoStr;

  const now = new Date();
  const diffSec = Math.floor((now.getTime() - date.getTime()) / 1000);

  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400 && now.getDate() === date.getDate()) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  if (diffSec < 172800) return 'Yesterday';
  if (now.getFullYear() === date.getFullYear()) {
    return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
  }
  return date.toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
}

/**
 * Cryptographic key derivation via PBKDF2-SHA256 (200,000 iterations).
 */
export async function deriveNotesAesKey(
  passphrase: string,
  salt: Uint8Array,
  usage: KeyUsage[]
): Promise<CryptoKey> {
  const crypto = getCrypto();
  const enc = new TextEncoder();
  const keyMat = await crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations: 200000,
      hash: 'SHA-256'
    },
    keyMat,
    { name: 'AES-GCM', length: 256 },
    false,
    usage
  );
}

/**
 * Encrypts notes array into an authenticated AES-256-GCM backup bundle.
 */
export async function encryptNotesBackup(
  notes: NoteItem[],
  passphrase: string
): Promise<string> {
  if (!passphrase || passphrase.length < 8) {
    throw new Error('Encryption passphrase must be at least 8 characters long.');
  }

  const crypto = getCrypto();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveNotesAesKey(passphrase, salt, ['encrypt']);

  const payload = {
    schema: 'sshdesktop-notes-v2',
    exportedAt: new Date().toISOString(),
    notesCount: notes.length,
    notes
  };

  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: iv as unknown as BufferSource },
      key,
      plaintext
    )
  );

  const bundle = {
    schema: 'sshdesktop-notes-aes256gcm-v2',
    salt: toBase64(salt),
    iv: toBase64(iv),
    data: toBase64(ciphertext)
  };

  return JSON.stringify(bundle, null, 2);
}

/**
 * Decrypts an authenticated AES-256-GCM backup bundle and validates note schema.
 */
export async function decryptNotesBackup(
  encryptedJson: string,
  passphrase: string
): Promise<NoteItem[]> {
  if (!passphrase) {
    throw new Error('Passphrase is required to decrypt notes backup.');
  }

  let bundle: any;
  try {
    bundle = JSON.parse(encryptedJson);
  } catch {
    throw new Error('Invalid JSON in encrypted notes backup file.');
  }

  if (
    bundle?.schema !== 'sshdesktop-notes-aes256gcm-v2' &&
    bundle?.schema !== 'sshdesktop-notes-aes256gcm-v1'
  ) {
    throw new Error('Unsupported or invalid encrypted notes backup schema.');
  }

  const salt = fromBase64(bundle.salt);
  const iv = fromBase64(bundle.iv);
  const ciphertext = fromBase64(bundle.data);

  const crypto = getCrypto();
  const key = await deriveNotesAesKey(passphrase, salt, ['decrypt']);

  let decryptedBuffer: ArrayBuffer;
  try {
    decryptedBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as unknown as BufferSource },
      key,
      ciphertext as unknown as BufferSource
    );
  } catch {
    throw new Error('Decryption failed: Incorrect passphrase or corrupted backup.');
  }

  const decodedStr = new TextDecoder().decode(decryptedBuffer);
  const payload = JSON.parse(decodedStr);
  return validateNotesPayload(payload.notes || payload);
}

/**
 * Exports a single note to standard Markdown (.md) format.
 */
export function exportNoteToMarkdown(note: NoteItem): string {
  const header = `---
title: ${JSON.stringify(note.title)}
updatedAt: ${note.updatedAt}
folderId: ${note.folderId}
---

`;
  return header + note.body;
}

/**
 * Exports all notes into a single composite Markdown compilation.
 */
export function exportNotesToCombinedMarkdown(notes: NoteItem[]): string {
  const sections = notes.map(n => {
    return `# ${n.title}\n*Last Updated: ${n.updatedAt}*\n\n${n.body}\n\n---\n`;
  });
  return sections.join('\n');
}

/**
 * Exports notes inventory to formatted JSON.
 */
export function exportNotesToJson(notes: NoteItem[]): string {
  const payload = {
    schema: 'sshdesktop-notes-json-v1',
    exportedAt: new Date().toISOString(),
    count: notes.length,
    notes
  };
  return JSON.stringify(payload, null, 2);
}
