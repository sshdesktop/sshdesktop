export interface TreeItem {
  name: string;
  path: string;
  isDir: boolean;
  size?: number;
  isOpen?: boolean;
  children?: TreeItem[];
  loading?: boolean;
}

export function getOpenFolderPaths(items: TreeItem[]): Set<string> {
  const openSet = new Set<string>();
  const walk = (nodes: TreeItem[]) => {
    for (const node of nodes) {
      if (node.isDir && node.isOpen) {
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
