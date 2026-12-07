export interface TreeItem {
  name: string;
  path: string;
  isDir: boolean;
  size?: number;
  isOpen?: boolean;
  children?: TreeItem[];
  loading?: boolean;
}

export function getOpenFolderPaths(items?: TreeItem[]): Set<string> {
  const openSet = new Set<string>();
  if (!items || !Array.isArray(items)) return openSet;
  const walk = (nodes: TreeItem[]) => {
    for (const node of nodes) {
      if (node.isDir && node.isOpen) {
        const norm = node.path.length > 1 ? node.path.replace(/\/+$/, '') : node.path;
        openSet.add(norm);
        openSet.add(node.path);
        if (node.children && node.children.length > 0) {
          walk(node.children);
        }
      }
    }
  };
  walk(items);
  return openSet;
}

export function getAncestorFolderPaths(folderPath: string, rootPath?: string): string[] {
  const ancestors: string[] = [];
  if (!folderPath) return ancestors;
  let curr = folderPath.replace(/\/+$/, '');
  const root = rootPath ? rootPath.replace(/\/+$/, '') : '';
  while (curr && curr !== '/' && curr !== root) {
    ancestors.push(curr);
    const lastSlash = curr.lastIndexOf('/');
    curr = lastSlash > 0 ? curr.substring(0, lastSlash) : (lastSlash === 0 ? '/' : '');
  }
  if (root) ancestors.push(root);
  return ancestors;
}

export function parseOwnerGroup(ownerStr?: string): { user: string; group: string } {
  if (!ownerStr || typeof ownerStr !== 'string') return { user: '', group: '' };
  const parts = ownerStr.trim().split(/[:\s]+/);
  return {
    user: parts[0] || '',
    group: parts[1] || parts[0] || '',
  };
}

export function getNextAvailableUploadName(fileName: string, existingNames: Set<string>): string {
  if (!existingNames.has(fileName)) return fileName;
  const lastDot = fileName.lastIndexOf('.');
  const baseName = lastDot > 0 ? fileName.substring(0, lastDot) : fileName;
  const ext = lastDot > 0 ? fileName.substring(lastDot) : '';
  let counter = 1;
  while (counter < 1000) {
    const candidate = `${baseName} (${counter})${ext}`;
    if (!existingNames.has(candidate)) {
      existingNames.add(candidate);
      return candidate;
    }
    counter++;
  }
  return `${baseName}_copy_${Date.now()}${ext}`;
}
