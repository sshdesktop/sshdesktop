import { sshExec } from '../../../lib/tauri-bridge';

export interface ArchiveEntry {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  compressedSize: number;
  mtime: string;
  mode: string;
}

export interface ArchivePreviewData {
  type: 'text' | 'image' | 'binary' | 'error';
  content: string;
  mimeType?: string;
  size: number;
  error?: string;
  truncated?: boolean;
}

const sq = (str: string): string => `'${str.replace(/'/g, "'\\''")}'`;

export function isArchiveFilename(filename: string): boolean {
  const lower = filename.toLowerCase();
  return (
    lower.endsWith('.zip') ||
    lower.endsWith('.tar') ||
    lower.endsWith('.tar.gz') ||
    lower.endsWith('.tgz') ||
    lower.endsWith('.tar.bz2') ||
    lower.endsWith('.tbz2') ||
    lower.endsWith('.tar.xz') ||
    lower.endsWith('.txz') ||
    lower.endsWith('.7z') ||
    lower.endsWith('.gz') ||
    lower.endsWith('.bz2') ||
    lower.endsWith('.xz')
  );
}

export function getArchiveFormat(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.tar.gz') || lower.endsWith('.tgz')) return 'TAR.GZ';
  if (lower.endsWith('.tar.bz2') || lower.endsWith('.tbz2')) return 'TAR.BZ2';
  if (lower.endsWith('.tar.xz') || lower.endsWith('.txz')) return 'TAR.XZ';
  if (lower.endsWith('.tar')) return 'TAR';
  if (lower.endsWith('.zip')) return 'ZIP';
  if (lower.endsWith('.7z')) return '7Z';
  if (lower.endsWith('.gz')) return 'GZ';
  if (lower.endsWith('.bz2')) return 'BZ2';
  if (lower.endsWith('.xz')) return 'XZ';
  return 'ARCHIVE';
}

export function isImageExtension(filename: string): boolean {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  return ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'ico', 'bmp'].includes(ext);
}

export function isCodeOrTextExtension(filename: string): boolean {
  const ext = filename.split('.').pop()?.toLowerCase() || '';
  const textExtensions = [
    'txt', 'md', 'json', 'js', 'jsx', 'ts', 'tsx', 'html', 'css', 'scss', 'sass', 'less',
    'py', 'rs', 'go', 'c', 'cpp', 'h', 'hpp', 'java', 'kt', 'kts', 'swift', 'rb', 'php',
    'sh', 'bash', 'zsh', 'fish', 'env', 'conf', 'config', 'ini', 'toml', 'yaml', 'yml',
    'xml', 'sql', 'graphql', 'vue', 'svelte', 'dockerfile', 'makefile', 'cmake', 'log',
    'csv', 'tsv', 'lock', 'gitignore', 'gitattributes', 'editorconfig'
  ];
  return textExtensions.includes(ext) || filename.toLowerCase().startsWith('.env');
}

/**
 * List all entries in an archive via remote SSH command.
 * Uses Python 3 json script as primary engine, with POSIX CLI fallback.
 */
export async function listArchiveContents(connId: string, archiveFullPath: string): Promise<ArchiveEntry[]> {
  const escaped = sq(archiveFullPath);
  const lower = archiveFullPath.toLowerCase();
  const isZip = lower.endsWith('.zip');

  // Primary: Python 3 script that outputs structured JSON
  const pyScript = `python3 -c "
import sys, json, os, datetime
path = sys.argv[1]
entries = []
p_lower = path.lower()
try:
    if p_lower.endswith('.zip'):
        import zipfile
        with zipfile.ZipFile(path, 'r') as z:
            for info in z.infolist():
                p = info.filename.replace('\\\\\\\\', '/').rstrip('/')
                is_dir = info.is_dir() or info.filename.endswith('/')
                if not p:
                    continue
                name = os.path.basename(p)
                mtime = ''
                try:
                    dt = datetime.datetime(*info.date_time)
                    mtime = dt.strftime('%Y-%m-%d %H:%M:%S')
                except Exception:
                    pass
                entries.append({
                    'name': name,
                    'path': p,
                    'isDir': is_dir,
                    'size': int(info.file_size),
                    'compressedSize': int(info.compress_size),
                    'mtime': mtime,
                    'mode': oct(info.external_attr >> 16) if info.external_attr else ''
                })
    else:
        import tarfile
        with tarfile.open(path, 'r:*') as t:
            for m in t.getmembers():
                p = m.name.replace('\\\\\\\\', '/').rstrip('/')
                if p.startswith('./'):
                    p = p[2:]
                if not p:
                    continue
                name = os.path.basename(p)
                mtime = ''
                try:
                    mtime = datetime.datetime.fromtimestamp(m.mtime).strftime('%Y-%m-%d %H:%M:%S')
                except Exception:
                    pass
                mode_str = oct(m.mode)[-4:] if m.mode else ''
                entries.append({
                    'name': name,
                    'path': p,
                    'isDir': m.isdir(),
                    'size': int(m.size),
                    'compressedSize': 0,
                    'mtime': mtime,
                    'mode': mode_str
                })
    print('__ARCH_JSON_START__' + json.dumps(entries) + '__ARCH_JSON_END__')
except Exception as e:
    sys.stderr.write(str(e))
    sys.exit(1)
" ${escaped}`;

  const res = await sshExec(connId, pyScript);
  if (res.exit_code === 0 && res.stdout.includes('__ARCH_JSON_START__')) {
    try {
      const jsonStart = res.stdout.indexOf('__ARCH_JSON_START__') + '__ARCH_JSON_START__'.length;
      const jsonEnd = res.stdout.indexOf('__ARCH_JSON_END__');
      if (jsonEnd > jsonStart) {
        const jsonStr = res.stdout.substring(jsonStart, jsonEnd);
        const parsed: ArchiveEntry[] = JSON.parse(jsonStr);
        return normalizeAndSortEntries(parsed);
      }
    } catch (parseErr) {
      console.warn('Failed to parse Python archive JSON output, falling back to CLI:', parseErr);
    }
  }

  // Fallback: POSIX CLI commands
  if (isZip) {
    const cliCmd = `(unzip -l ${escaped} 2>/dev/null || zipinfo -1 ${escaped} 2>/dev/null)`;
    const cliRes = await sshExec(connId, cliCmd);
    if (cliRes.exit_code === 0 && cliRes.stdout.trim()) {
      return parseZipCliOutput(cliRes.stdout);
    }
  } else {
    const cliCmd = `tar -tvf ${escaped} 2>/dev/null`;
    const cliRes = await sshExec(connId, cliCmd);
    if (cliRes.exit_code === 0 && cliRes.stdout.trim()) {
      return parseTarCliOutput(cliRes.stdout);
    }
  }

  // If both failed, throw error
  throw new Error(res.stderr || res.stdout || 'Failed to list archive contents on remote host.');
}

function parseZipCliOutput(output: string): ArchiveEntry[] {
  const entries: ArchiveEntry[] = [];
  const lines = output.split(/\r?\n/);
  // Example unzip -l format:
  //   Length      Date    Time    Name
  // ---------  ---------- -----   ----
  //      1234  2026-11-20 12:00   src/index.ts
  const lineRegex = /^\s*(\d+)\s+([\d-]+)\s+([\d:]+)\s+(.+)$/;
  for (const line of lines) {
    const match = line.match(lineRegex);
    if (match) {
      const size = parseInt(match[1], 10);
      const date = match[2];
      const time = match[3];
      let p = match[4].replace(/\\/g, '/').trim();
      const isDir = p.endsWith('/');
      p = p.replace(/\/+$/, '');
      if (!p || p === 'Name' || line.includes('---------')) continue;
      const name = p.split('/').pop() || p;
      entries.push({
        name,
        path: p,
        isDir,
        size,
        compressedSize: 0,
        mtime: `${date} ${time}`,
        mode: isDir ? 'drwxr-xr-x' : '-rw-r--r--',
      });
    }
  }
  return normalizeAndSortEntries(entries);
}

function parseTarCliOutput(output: string): ArchiveEntry[] {
  const entries: ArchiveEntry[] = [];
  const lines = output.split(/\r?\n/);
  // Example tar -tvf format:
  // -rw-r--r-- 0/0 1234 2026-11-20 12:00 ./src/index.ts
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(/\s+/);
    if (parts.length >= 6) {
      const mode = parts[0];
      const isDir = mode.startsWith('d');
      const size = parseInt(parts[2], 10) || 0;
      const mtime = `${parts[3]} ${parts[4]}`;
      let p = parts.slice(5).join(' ').replace(/\\/g, '/');
      if (p.startsWith('./')) p = p.substring(2);
      p = p.replace(/\/+$/, '');
      if (!p) continue;
      const name = p.split('/').pop() || p;
      entries.push({
        name,
        path: p,
        isDir,
        size,
        compressedSize: 0,
        mtime,
        mode,
      });
    }
  }
  return normalizeAndSortEntries(entries);
}

function normalizeAndSortEntries(entries: ArchiveEntry[]): ArchiveEntry[] {
  // Deduplicate and sort: directories first, then alphabetical by path
  const seen = new Set<string>();
  const unique: ArchiveEntry[] = [];
  for (const e of entries) {
    const key = `${e.path}::${e.isDir}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(e);
    }
  }

  return unique.sort((a, b) => {
    if (a.isDir !== b.isDir) {
      return a.isDir ? -1 : 1;
    }
    return a.path.localeCompare(b.path);
  });
}

/**
 * Preview a single file from inside an archive without extracting everything to disk.
 * Supports syntax-ready text/code and base64 images.
 */
export async function previewArchiveFile(
  connId: string,
  archiveFullPath: string,
  entryPath: string,
  size: number
): Promise<ArchivePreviewData> {
  const escapedArch = sq(archiveFullPath);
  const escapedEntry = sq(entryPath);
  const lowerArch = archiveFullPath.toLowerCase();
  const isZip = lowerArch.endsWith('.zip');
  const isImage = isImageExtension(entryPath);

  // If file is > 10MB, return size warning to protect frontend memory
  if (size > 10 * 1024 * 1024) {
    return {
      type: 'binary',
      content: '',
      size,
      truncated: true,
      error: `File is large (${(size / (1024 * 1024)).toFixed(1)} MB). Click 'Extract This Item' to view it locally.`
    };
  }

  if (isImage) {
    // Extract image as base64 data (handles nested paths and leading './')
    const pyReadImage = isZip
      ? `python3 -c "import zipfile, sys; z=zipfile.ZipFile(sys.argv[1]); e=sys.argv[2].replace(chr(92),'/').lstrip('./').rstrip('/'); target=next((n for n in z.namelist() if n.replace(chr(92),'/').lstrip('./').rstrip('/')==e), sys.argv[2]); sys.stdout.buffer.write(z.read(target))" ${escapedArch} ${escapedEntry}`
      : `python3 -c "import tarfile, sys; t=tarfile.open(sys.argv[1]); e=sys.argv[2].replace(chr(92),'/').lstrip('./').rstrip('/'); m=next((x for x in t.getmembers() if x.name.replace(chr(92),'/').lstrip('./').rstrip('/')==e), None); sys.stdout.buffer.write(t.extractfile(m).read() if m else b'')" ${escapedArch} ${escapedEntry}`;

    const cleanEntryRel = entryPath.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
    const cmd = isZip
      ? `(unzip -p ${escapedArch} ${escapedEntry} 2>/dev/null || unzip -p ${escapedArch} './${cleanEntryRel}' 2>/dev/null || ${pyReadImage}) | head -c 5242880 | base64 -w 0`
      : `(tar -xOf ${escapedArch} ${escapedEntry} 2>/dev/null || tar -xOf ${escapedArch} './${cleanEntryRel}' 2>/dev/null || ${pyReadImage}) | head -c 5242880 | base64 -w 0`;

    const res = await sshExec(connId, cmd);
    if (res.exit_code === 0 && res.stdout.trim()) {
      const ext = entryPath.split('.').pop()?.toLowerCase() || 'png';
      const mime = ext === 'svg' ? 'image/svg+xml' : `image/${ext === 'jpg' ? 'jpeg' : ext}`;
      return {
        type: 'image',
        content: `data:${mime};base64,${res.stdout.trim()}`,
        mimeType: mime,
        size
      };
    } else {
      return {
        type: 'error',
        content: '',
        size,
        error: res.stderr || 'Failed to extract image preview.'
      };
    }
  }

  // Text/Code Preview: read up to 500 KB (handles nested paths and leading './')
  const cleanEntryRel = entryPath.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
  const pyReadText = isZip
    ? `python3 -c "import zipfile, sys; z=zipfile.ZipFile(sys.argv[1]); e=sys.argv[2].replace(chr(92),'/').lstrip('./').rstrip('/'); target=next((n for n in z.namelist() if n.replace(chr(92),'/').lstrip('./').rstrip('/')==e), sys.argv[2]); sys.stdout.buffer.write(z.read(target)[:500000])" ${escapedArch} ${escapedEntry}`
    : `python3 -c "import tarfile, sys; t=tarfile.open(sys.argv[1]); e=sys.argv[2].replace(chr(92),'/').lstrip('./').rstrip('/'); m=next((x for x in t.getmembers() if x.name.replace(chr(92),'/').lstrip('./').rstrip('/')==e), None); sys.stdout.buffer.write(t.extractfile(m).read(500000) if m else b'')" ${escapedArch} ${escapedEntry}`;

  const textCmd = isZip
    ? `(unzip -p ${escapedArch} ${escapedEntry} 2>/dev/null || unzip -p ${escapedArch} './${cleanEntryRel}' 2>/dev/null || ${pyReadText}) | head -c 500000`
    : `(tar -xOf ${escapedArch} ${escapedEntry} 2>/dev/null || tar -xOf ${escapedArch} './${cleanEntryRel}' 2>/dev/null || ${pyReadText}) | head -c 500000`;

  const res = await sshExec(connId, textCmd);
  if (res.exit_code === 0) {
    const raw = res.stdout;
    // Simple null byte check to detect binary files
    if (raw.slice(0, 1024).includes('\0')) {
      return {
        type: 'binary',
        content: '',
        size,
        error: 'Binary file detected. Direct text preview is unavailable for compiled or binary data.'
      };
    }
    return {
      type: 'text',
      content: raw,
      size,
      truncated: size > 500000
    };
  } else {
    return {
      type: 'error',
      content: '',
      size,
      error: res.stderr || 'Failed to read file preview.'
    };
  }
}

/**
 * Extract either a single entry (file or folder and all its contents) or the entire archive into a destination directory.
 */
export async function extractArchiveItem(
  connId: string,
  archiveFullPath: string,
  entryPath: string | null,
  targetDir: string
): Promise<{ success: boolean; error?: string }> {
  const escapedArch = sq(archiveFullPath);
  const escapedDest = sq(targetDir);
  const lower = archiveFullPath.toLowerCase();
  const isZip = lower.endsWith('.zip');

  let cmd = `mkdir -p ${escapedDest} && cd ${escapedDest} && `;
  if (entryPath) {
    const cleanEntry = entryPath.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
    const escapedEntry = sq(cleanEntry);

    // Bulletproof Python extractor that extracts individual files as well as folders and all nested children
    const pyExtractScript = `python3 -c "
import sys, os
archive = sys.argv[1]
raw_entry = sys.argv[2]
dest = os.path.abspath(sys.argv[3])
os.makedirs(dest, exist_ok=True)

entry = raw_entry.replace(chr(92), '/').lstrip('./').rstrip('/')
entry_prefix = entry + '/'
lower_arch = archive.lower()

if lower_arch.endswith('.zip'):
    import zipfile
    with zipfile.ZipFile(archive, 'r') as z:
        names = z.namelist()
        matched = []
        for n in names:
            norm = n.replace(chr(92), '/').lstrip('./').rstrip('/')
            norm_full = n.replace(chr(92), '/').lstrip('./')
            if norm == entry or norm_full.startswith(entry_prefix):
                matched.append(n)
        if not matched:
            for n in names:
                norm = n.replace(chr(92), '/').rstrip('/')
                if norm.lower() == entry.lower() or norm.lower().startswith(entry_prefix.lower()):
                    matched.append(n)
        if not matched:
            sys.stderr.write(f'Item \"{entry}\" not found in archive')
            sys.exit(1)
        for m in matched:
            z.extract(m, dest)
else:
    import tarfile
    with tarfile.open(archive, 'r:*') as t:
        members = t.getmembers()
        matched = []
        for m in members:
            norm = m.name.replace(chr(92), '/').lstrip('./').rstrip('/')
            norm_full = m.name.replace(chr(92), '/').lstrip('./')
            if norm == entry or norm_full.startswith(entry_prefix):
                matched.append(m)
        if not matched:
            for m in members:
                norm = m.name.replace(chr(92), '/').rstrip('/')
                if norm.lower() == entry.lower() or norm.lower().startswith(entry_prefix.lower()):
                    matched.append(n)
        if not matched:
            sys.stderr.write(f'Item \"{entry}\" not found in archive')
            sys.exit(1)
        try:
            t.extractall(dest, members=matched, filter='fully_trusted')
        except (TypeError, AttributeError):
            try:
                t.extractall(dest, members=matched, filter='data')
            except (TypeError, AttributeError):
                t.extractall(dest, members=matched)
" ${escapedArch} ${escapedEntry} ${escapedDest}`;

    if (isZip) {
      cmd += `(unzip -o ${escapedArch} ${escapedEntry} '${cleanEntry}/*' './${cleanEntry}' './${cleanEntry}/*' -d ${escapedDest} 2>/dev/null || ${pyExtractScript})`;
    } else {
      cmd += `(tar --overwrite -xf ${escapedArch} -C ${escapedDest} ${escapedEntry} './${cleanEntry}' '${cleanEntry}/*' './${cleanEntry}/*' 2>/dev/null || tar -xf ${escapedArch} -C ${escapedDest} ${escapedEntry} './${cleanEntry}' '${cleanEntry}/*' './${cleanEntry}/*' 2>/dev/null || ${pyExtractScript})`;
    }
  } else {
    // Extract all
    if (isZip) {
      cmd += `(unzip -o ${escapedArch} -d ${escapedDest} || python3 -m zipfile -e ${escapedArch} ${escapedDest})`;
    } else if (lower.endsWith('.tar.gz') || lower.endsWith('.tgz')) {
      cmd += `(tar --overwrite -xzvf ${escapedArch} -C ${escapedDest} 2>/dev/null || tar -xzvf ${escapedArch} -C ${escapedDest})`;
    } else if (lower.endsWith('.tar.bz2') || lower.endsWith('.tbz2')) {
      cmd += `(tar --overwrite -xjvf ${escapedArch} -C ${escapedDest} 2>/dev/null || tar -xjvf ${escapedArch} -C ${escapedDest})`;
    } else if (lower.endsWith('.tar.xz') || lower.endsWith('.txz')) {
      cmd += `(tar --overwrite -xJvf ${escapedArch} -C ${escapedDest} 2>/dev/null || tar -xJvf ${escapedArch} -C ${escapedDest})`;
    } else {
      cmd += `(tar --overwrite -xvf ${escapedArch} -C ${escapedDest} 2>/dev/null || tar -xvf ${escapedArch} -C ${escapedDest})`;
    }
  }

  const res = await sshExec(connId, cmd);
  if (res.exit_code === 0) {
    return { success: true };
  } else {
    // If standard execution failed with permission denied, retry with sudo privileges
    const isPermErr = String(res.stderr || res.stdout).toLowerCase().includes('permission denied');
    if (isPermErr) {
      const sudoCmd = `sudo -n sh -c ${sq(cmd)}`;
      const sudoRes = await sshExec(connId, sudoCmd);
      if (sudoRes.exit_code === 0) {
        return { success: true };
      }
    }
    return {
      success: false,
      error: res.stderr || res.stdout || `Extraction exited with code ${res.exit_code}`
    };
  }
}
