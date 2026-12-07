/**
 * Enterprise SSH Private Key Format Detection & Validation Utilities
 * Supports OpenSSH (id_ed25519, id_rsa, id_ecdsa, .openssh), PEM (PKCS#1, SEC1 EC, PKCS#8),
 * generic private key files (.pem, .key, .rsa, .ed25519, .ecdsa, extensionless), and PuTTY (.ppk in Desktop Mode).
 */

export const MAX_SSH_KEY_FILE_BYTES = 1024 * 1024; // 1 MiB ceiling matches Rust backend safety cap

export const SSH_KEY_TAURI_FILTERS = [
  {
    name: 'SSH Private Keys (*.pem, *.key, *.openssh, *.ppk)',
    extensions: ['pem', 'key', 'openssh', 'rsa', 'ed25519', 'ecdsa', 'dsa', 'ppk'],
  },
  {
    name: 'All Files (id_ed25519, id_rsa, extensionless)',
    extensions: ['*'],
  },
];

export type SshKeyFormatId =
  | 'openssh'
  | 'rsa-pem'
  | 'ec-pem'
  | 'dsa-pem'
  | 'pkcs8-pem'
  | 'encrypted-pkcs8-pem'
  | 'pem'
  | 'ppk'
  | 'unknown';

export interface SshKeyMetadata {
  isContent: boolean;
  isPpk: boolean;
  encrypted: boolean;
  format: SshKeyFormatId;
  label: string;
  fileName: string;
}

export type SshKeyValidationResult =
  | {
      valid: true;
      normalizedContent: string;
      metadata: SshKeyMetadata;
    }
  | {
      valid: false;
      title: string;
      error: string;
    };

export function getSupportedSshKeyFormatsLabel(mode: 'desktop' | 'web'): string {
  return mode === 'desktop'
    ? 'OpenSSH (id_ed25519, id_rsa, .openssh), .pem, .key, .ppk'
    : 'OpenSSH (id_ed25519, id_rsa, .openssh), .pem, .key';
}

export function isPublicKeyFilename(nameOrPath: string): boolean {
  const lower = String(nameOrPath || '').trim().toLowerCase();
  return lower.endsWith('.pub');
}

export function isPpkContentOrPath(value: string, fileName?: string): boolean {
  const trimmed = String(value || '').trim();
  const lowerValue = trimmed.toLowerCase();
  const lowerName = String(fileName || '').trim().toLowerCase();
  return (
    trimmed.includes('PuTTY-User-Key-File') ||
    lowerValue.endsWith('.ppk') ||
    lowerName.endsWith('.ppk')
  );
}

function decodeBase64Prefix(b64: string): Uint8Array | null {
  try {
    const clean = b64.replace(/\s+/g, '').slice(0, 256);
    const paddedLen = Math.floor(clean.length / 4) * 4;
    if (paddedLen < 4) return null;
    const chunk = clean.slice(0, paddedLen);

    if (typeof atob === 'function') {
      const bin = atob(chunk);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) {
        out[i] = bin.charCodeAt(i);
      }
      return out;
    }

    if (typeof Buffer !== 'undefined') {
      return Uint8Array.from(Buffer.from(chunk, 'base64'));
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Inspects an OpenSSH v1 private key binary header to determine whether a cipher
 * (passphrase encryption such as aes256-ctr / aes256-gcm) is active.
 */
export function isOpenSshKeyEncrypted(pemText: string): boolean {
  const match = pemText.match(
    /-----BEGIN OPENSSH PRIVATE KEY-----([\s\S]+?)-----END OPENSSH PRIVATE KEY-----/
  );
  if (!match) return false;
  const bytes = decodeBase64Prefix(match[1]);
  if (!bytes || bytes.length < 24) return false;

  // Binary layout: "openssh-key-v1\0" (15 bytes) + uint32BE ciphernameLen + ciphername
  const magic = 'openssh-key-v1\0';
  for (let i = 0; i < magic.length; i += 1) {
    if (bytes[i] !== magic.charCodeAt(i)) return false;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const cipherLen = view.getUint32(15, false);
  if (cipherLen <= 0 || 19 + cipherLen > bytes.length) return false;

  let cipherName = '';
  for (let i = 0; i < cipherLen; i += 1) {
    cipherName += String.fromCharCode(bytes[19 + i]);
  }
  return cipherName !== 'none';
}

export function detectSshKeyMetadata(pathOrContent: string, fileName?: string): SshKeyMetadata {
  const trimmed = String(pathOrContent || '').trim();
  const isContent =
    trimmed.includes('-----BEGIN') ||
    trimmed.includes('PuTTY-User-Key-File') ||
    trimmed.includes('\n');

  const resolvedName =
    fileName?.trim() ||
    (isContent
      ? 'Uploaded Private Key'
      : trimmed.split(/[\\/]/).pop() || trimmed || 'SSH Private Key');

  if (trimmed.includes('PuTTY-User-Key-File') || (!isContent && trimmed.toLowerCase().endsWith('.ppk'))) {
    const encMatch = trimmed.match(/^Encryption:\s*(.+)$/im);
    const encrypted = Boolean(encMatch && encMatch[1].trim().toLowerCase() !== 'none');
    return {
      isContent,
      isPpk: true,
      encrypted,
      format: 'ppk',
      label: 'PuTTY Private Key (.ppk)',
      fileName: resolvedName,
    };
  }

  if (trimmed.includes('OPENSSH PRIVATE KEY')) {
    return {
      isContent,
      isPpk: false,
      encrypted: isOpenSshKeyEncrypted(trimmed),
      format: 'openssh',
      label: 'OpenSSH Private Key',
      fileName: resolvedName,
    };
  }

  if (trimmed.includes('RSA PRIVATE KEY')) {
    return {
      isContent,
      isPpk: false,
      encrypted: trimmed.includes('Proc-Type: 4,ENCRYPTED') || trimmed.includes('DEK-Info:'),
      format: 'rsa-pem',
      label: 'RSA Private Key (PEM)',
      fileName: resolvedName,
    };
  }

  if (trimmed.includes('EC PRIVATE KEY')) {
    return {
      isContent,
      isPpk: false,
      encrypted: trimmed.includes('Proc-Type: 4,ENCRYPTED') || trimmed.includes('DEK-Info:'),
      format: 'ec-pem',
      label: 'ECDSA Private Key (PEM)',
      fileName: resolvedName,
    };
  }

  if (trimmed.includes('DSA PRIVATE KEY')) {
    return {
      isContent,
      isPpk: false,
      encrypted: trimmed.includes('Proc-Type: 4,ENCRYPTED') || trimmed.includes('DEK-Info:'),
      format: 'dsa-pem',
      label: 'DSA Private Key (PEM)',
      fileName: resolvedName,
    };
  }

  if (trimmed.includes('ENCRYPTED PRIVATE KEY')) {
    return {
      isContent,
      isPpk: false,
      encrypted: true,
      format: 'encrypted-pkcs8-pem',
      label: 'Encrypted Private Key (PKCS#8)',
      fileName: resolvedName,
    };
  }

  if (trimmed.includes('-----BEGIN PRIVATE KEY-----')) {
    return {
      isContent,
      isPpk: false,
      encrypted: false,
      format: 'pkcs8-pem',
      label: 'Private Key (PKCS#8 PEM)',
      fileName: resolvedName,
    };
  }

  if (trimmed.includes('PRIVATE KEY')) {
    return {
      isContent,
      isPpk: false,
      encrypted: trimmed.includes('ENCRYPTED'),
      format: 'pem',
      label: 'PEM Private Key',
      fileName: resolvedName,
    };
  }

  // Local path metadata inference when only a filesystem path is available
  const lowerName = resolvedName.toLowerCase();
  if (lowerName.endsWith('.ppk')) {
    return {
      isContent: false,
      isPpk: true,
      encrypted: false,
      format: 'ppk',
      label: 'PuTTY Private Key (.ppk)',
      fileName: resolvedName,
    };
  }
  if (lowerName.includes('ed25519') || lowerName.endsWith('.openssh')) {
    return {
      isContent: false,
      isPpk: false,
      encrypted: false,
      format: 'openssh',
      label: 'OpenSSH Private Key',
      fileName: resolvedName,
    };
  }
  if (lowerName.includes('id_rsa') || lowerName.endsWith('.rsa')) {
    return {
      isContent: false,
      isPpk: false,
      encrypted: false,
      format: 'rsa-pem',
      label: 'RSA Private Key',
      fileName: resolvedName,
    };
  }
  if (lowerName.includes('ecdsa') || lowerName.endsWith('.ecdsa')) {
    return {
      isContent: false,
      isPpk: false,
      encrypted: false,
      format: 'ec-pem',
      label: 'ECDSA Private Key',
      fileName: resolvedName,
    };
  }
  if (lowerName.endsWith('.pem') || lowerName.endsWith('.key')) {
    return {
      isContent: false,
      isPpk: false,
      encrypted: false,
      format: 'pem',
      label: `SSH Private Key (${lowerName.endsWith('.key') ? '.key' : '.pem'})`,
      fileName: resolvedName,
    };
  }

  return {
    isContent,
    isPpk: false,
    encrypted: false,
    format: 'unknown',
    label: 'SSH Private Key',
    fileName: resolvedName,
  };
}

function isPublicKeyContent(trimmed: string): boolean {
  if (
    /^(ssh-(ed25519|rsa|dss)|ecdsa-sha2-nistp\d+|sk-(ssh-ed25519|ecdsa-sha2-nistp256)@openssh\.com|(ssh-(ed25519|rsa|dss)|ecdsa-sha2-nistp\d+)-cert-v01@openssh\.com)\s+/i.test(
      trimmed
    )
  ) {
    return true;
  }
  return (
    trimmed.includes('---- BEGIN SSH2 PUBLIC KEY ----') ||
    trimmed.includes('-----BEGIN PUBLIC KEY-----') ||
    trimmed.includes('-----BEGIN RSA PUBLIC KEY-----')
  );
}

/**
 * Strictly validates an uploaded SSH private key by size, text encoding, and header structure.
 */
export function validateSshKeyUpload(
  fileName: string,
  content: string,
  options: { mode: 'desktop' | 'web'; fileSizeBytes?: number }
): SshKeyValidationResult {
  const safeName = fileName || 'selected file';

  if (typeof options.fileSizeBytes === 'number') {
    if (options.fileSizeBytes <= 0) {
      return {
        valid: false,
        title: 'Empty Key File',
        error: `"${safeName}" is empty. Please select a valid SSH private key file.`,
      };
    }
    if (options.fileSizeBytes > MAX_SSH_KEY_FILE_BYTES) {
      return {
        valid: false,
        title: 'Key File Too Large',
        error: `"${safeName}" exceeds the 1 MB SSH key limit. Select a valid SSH private key file.`,
      };
    }
  }

  if (content.includes('\u0000')) {
    return {
      valid: false,
      title: 'Binary File Not Supported',
      error: `"${safeName}" appears to be binary. SSH keys must be text-encoded OpenSSH, PEM (.pem / .key), or PuTTY (.ppk) files.`,
    };
  }

  const normalized = content.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return {
      valid: false,
      title: 'Empty Key File',
      error: `"${safeName}" does not contain key data.`,
    };
  }

  if (isPublicKeyFilename(safeName) || isPublicKeyContent(normalized)) {
    return {
      valid: false,
      title: 'Public Key Selected',
      error: `"${safeName}" is a public key (.pub / certificate), not a private key. Select the matching private key file (e.g. id_ed25519, id_rsa, *.pem, or *.key).`,
    };
  }

  if (
    normalized.includes('-----BEGIN CERTIFICATE-----') ||
    normalized.includes('-----BEGIN CERTIFICATE REQUEST-----') ||
    normalized.includes('-----BEGIN NEW CERTIFICATE REQUEST-----')
  ) {
    return {
      valid: false,
      title: 'X.509 Certificate Selected',
      error: `"${safeName}" is an X.509 SSL/TLS certificate or CSR, not an SSH private key.`,
    };
  }

  // PuTTY PPK format
  if (normalized.includes('PuTTY-User-Key-File') || safeName.toLowerCase().endsWith('.ppk')) {
    if (!/^PuTTY-User-Key-File-[23]:/m.test(normalized) || !normalized.includes('Private-Lines:')) {
      return {
        valid: false,
        title: 'Invalid PuTTY Key (.ppk)',
        error: `"${safeName}" is not a complete PuTTY v2/v3 private key file.`,
      };
    }
    if (options.mode === 'web') {
      return {
        valid: false,
        title: 'PuTTY .ppk Not Supported in Web Mode',
        error: `"${safeName}" is a PuTTY (.ppk) key. Web Mode requires OpenSSH/PEM format — export it in PuTTYgen (Conversions -> Export OpenSSH key) or switch to Desktop Mode.`,
      };
    }
    return {
      valid: true,
      normalizedContent: normalized,
      metadata: detectSshKeyMetadata(normalized, safeName),
    };
  }

  // PEM / OpenSSH private key block
  const beginMatch = normalized.match(/-----BEGIN ([A-Z0-9 ]*PRIVATE KEY)-----/);
  if (!beginMatch) {
    return {
      valid: false,
      title: 'Invalid Key Format',
      error: `"${safeName}" does not contain a valid SSH private key header. Supported formats: ${getSupportedSshKeyFormatsLabel(options.mode)}.`,
    };
  }

  const endMarker = `-----END ${beginMatch[1]}-----`;
  if (!normalized.includes(endMarker)) {
    return {
      valid: false,
      title: 'Truncated Private Key',
      error: `"${safeName}" is missing the closing "${endMarker}" footer.`,
    };
  }

  return {
    valid: true,
    normalizedContent: normalized,
    metadata: detectSshKeyMetadata(normalized, safeName),
  };
}

/**
 * Reads an uploaded browser/webview File object and applies enterprise SSH private key validation.
 */
export function readAndValidateUploadedSshKeyFile(
  file: File,
  options: { mode: 'desktop' | 'web' }
): Promise<
  | { valid: true; value: string; sizeLabel: string; metadata: SshKeyMetadata }
  | { valid: false; title: string; error: string }
> {
  return new Promise((resolve) => {
    if (isPublicKeyFilename(file.name)) {
      resolve({
        valid: false,
        title: 'Public Key Selected',
        error: `"${file.name}" is a public key (.pub). Select the matching private key file (e.g. id_ed25519, id_rsa, *.pem, or *.key).`,
      });
      return;
    }

    if (file.size <= 0 || file.size > MAX_SSH_KEY_FILE_BYTES) {
      const sizeCheck = validateSshKeyUpload(file.name, '', {
        mode: options.mode,
        fileSizeBytes: file.size,
      });
      if (!sizeCheck.valid) {
        resolve(sizeCheck);
        return;
      }
    }

    const nativePath = (file as unknown as { path?: string }).path;
    const reader = new FileReader();

    reader.onload = (e) => {
      const text = typeof e.target?.result === 'string' ? e.target.result : '';
      const result = validateSshKeyUpload(file.name, text, {
        mode: options.mode,
        fileSizeBytes: file.size,
      });
      if (!result.valid) {
        resolve(result);
        return;
      }

      const sizeLabel = `${(file.size / 1024).toFixed(1)} KB`;
      resolve({
        valid: true,
        // Desktop Mode prefers the local file path when available so keys stay off persisted stores
        value: options.mode === 'desktop' && nativePath ? nativePath : result.normalizedContent,
        sizeLabel,
        metadata: {
          ...result.metadata,
          isContent: !(options.mode === 'desktop' && nativePath),
        },
      });
    };

    reader.onerror = () => {
      resolve({
        valid: false,
        title: 'Failed to Read Key File',
        error: `Could not read "${file.name}". Check file permissions and try again.`,
      });
    };

    reader.readAsText(file);
  });
}
