import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const tempOutDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sshdesktop-key-test-'));
const utilsOut = path.join(tempOutDir, 'ssh-key-utils.mjs');

await build({
  entryPoints: [path.resolve('src/lib/ssh-key-utils.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  outfile: utilsOut,
});

const keyUtils = await import(pathToFileURL(utilsOut).href);

test.after(() => {
  try {
    fs.rmSync(tempOutDir, { recursive: true, force: true });
  } catch {
    // ignore cleanup issues in temp dir
  }
});

function buildFakeOpenSshKey(cipherName) {
  const magic = Buffer.from('openssh-key-v1\0', 'ascii');
  const cipher = Buffer.from(cipherName, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(cipher.length, 0);
  const tail = Buffer.from('\0\0\0\x04none\0\0\0\0\0\0\0\x01', 'binary');
  const b64 = Buffer.concat([magic, lenBuf, cipher, tail]).toString('base64');
  return [
    '-----BEGIN OPENSSH PRIVATE KEY-----',
    b64,
    '-----END OPENSSH PRIVATE KEY-----',
  ].join('\n');
}

test('validateSshKeyUpload accepts extensionless OpenSSH, .pem, .key, .openssh, PKCS#1, and PKCS#8 keys', () => {
  const openSshPlain = buildFakeOpenSshKey('none');
  const resEd = keyUtils.validateSshKeyUpload('id_ed25519', openSshPlain, { mode: 'web', fileSizeBytes: 512 });
  assert.equal(resEd.valid, true);
  assert.equal(resEd.metadata.format, 'openssh');
  assert.equal(resEd.metadata.encrypted, false);

  const openSshEnc = buildFakeOpenSshKey('aes256-ctr');
  const resEnc = keyUtils.validateSshKeyUpload('deploy.openssh', openSshEnc, { mode: 'web', fileSizeBytes: 600 });
  assert.equal(resEnc.valid, true);
  assert.equal(resEnc.metadata.format, 'openssh');
  assert.equal(resEnc.metadata.encrypted, true);

  const rsaPem = [
    '-----BEGIN RSA PRIVATE KEY-----',
    'Proc-Type: 4,ENCRYPTED',
    'DEK-Info: AES-128-CBC,0123456789ABCDEF0123456789ABCDEF',
    'AAAA',
    '-----END RSA PRIVATE KEY-----',
  ].join('\n');
  const resRsa = keyUtils.validateSshKeyUpload('aws-prod.pem', rsaPem, { mode: 'web', fileSizeBytes: 1600 });
  assert.equal(resRsa.valid, true);
  assert.equal(resRsa.metadata.format, 'rsa-pem');
  assert.equal(resRsa.metadata.encrypted, true);

  const pkcs8Key = '-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0B\n-----END PRIVATE KEY-----';
  const resKey = keyUtils.validateSshKeyUpload('bastion.key', pkcs8Key, { mode: 'web', fileSizeBytes: 1200 });
  assert.equal(resKey.valid, true);
  assert.equal(resKey.metadata.format, 'pkcs8-pem');
  assert.equal(resKey.metadata.encrypted, false);

  const ecKey = '-----BEGIN EC PRIVATE KEY-----\nMHcCAQEEI\n-----END EC PRIVATE KEY-----';
  const resEc = keyUtils.validateSshKeyUpload('id_ecdsa', ecKey, { mode: 'desktop', fileSizeBytes: 400 });
  assert.equal(resEc.valid, true);
  assert.equal(resEc.metadata.format, 'ec-pem');
});

test('validateSshKeyUpload accepts PuTTY .ppk in Desktop Mode and rejects it cleanly in Web Mode', () => {
  const ppkSample = [
    'PuTTY-User-Key-File-3: ssh-ed25519',
    'Encryption: aes256-cbc',
    'Comment: enterprise-prod',
    'Public-Lines: 2',
    'AAAAC3NzaC1lZDI1NTE5',
    'Private-Lines: 1',
    'AAAA',
    'Private-MAC: deadbeef',
  ].join('\n');

  const desktopRes = keyUtils.validateSshKeyUpload('prod.ppk', ppkSample, { mode: 'desktop', fileSizeBytes: 512 });
  assert.equal(desktopRes.valid, true);
  assert.equal(desktopRes.metadata.isPpk, true);
  assert.equal(desktopRes.metadata.encrypted, true);

  const webRes = keyUtils.validateSshKeyUpload('prod.ppk', ppkSample, { mode: 'web', fileSizeBytes: 512 });
  assert.equal(webRes.valid, false);
  assert.match(webRes.title, /PuTTY \.ppk Not Supported in Web Mode/);
});

test('validateSshKeyUpload rejects public keys, X.509 certificates, binary files, truncated keys, and oversize files', () => {
  const pubRes = keyUtils.validateSshKeyUpload(
    'id_ed25519.pub',
    'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI user@host',
    { mode: 'web', fileSizeBytes: 90 }
  );
  assert.equal(pubRes.valid, false);
  assert.equal(pubRes.title, 'Public Key Selected');

  const certRes = keyUtils.validateSshKeyUpload(
    'server.pem',
    '-----BEGIN CERTIFICATE-----\nMIIBIjANBgkq\n-----END CERTIFICATE-----',
    { mode: 'desktop', fileSizeBytes: 800 }
  );
  assert.equal(certRes.valid, false);
  assert.equal(certRes.title, 'X.509 Certificate Selected');

  const binRes = keyUtils.validateSshKeyUpload('bad.key', 'foo\u0000bar', { mode: 'web', fileSizeBytes: 128 });
  assert.equal(binRes.valid, false);
  assert.equal(binRes.title, 'Binary File Not Supported');

  const truncRes = keyUtils.validateSshKeyUpload(
    'id_rsa',
    '-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEA',
    { mode: 'web', fileSizeBytes: 256 }
  );
  assert.equal(truncRes.valid, false);
  assert.equal(truncRes.title, 'Truncated Private Key');

  const hugeRes = keyUtils.validateSshKeyUpload(
    'huge.pem',
    '-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----',
    { mode: 'web', fileSizeBytes: keyUtils.MAX_SSH_KEY_FILE_BYTES + 1 }
  );
  assert.equal(hugeRes.valid, false);
  assert.equal(hugeRes.title, 'Key File Too Large');
});

test('UI and server contracts support enterprise SSH key formats without .pem-only lock', () => {
  assert.ok(
    keyUtils.SSH_KEY_TAURI_FILTERS.some(f => f.extensions.includes('*')),
    'Tauri filters must include wildcard for extensionless id_ed25519 / id_rsa files'
  );
  assert.ok(
    keyUtils.SSH_KEY_TAURI_FILTERS[0].extensions.includes('openssh') &&
      keyUtils.SSH_KEY_TAURI_FILTERS[0].extensions.includes('key') &&
      keyUtils.SSH_KEY_TAURI_FILTERS[0].extensions.includes('ppk'),
    'Primary filter should include pem, key, openssh, and ppk'
  );

  const bridgeSrc = fs.readFileSync(path.resolve('src/lib/tauri-bridge.ts'), 'utf8');
  assert.equal(bridgeSrc.includes("input.accept = '.pem'"), false, 'Web picker should not hide extensionless keys');
  assert.equal(bridgeSrc.includes('Only .pem private key files are supported'), false, 'Should validate headers instead of .pem extension');

  const connSrc = fs.readFileSync(path.resolve('src/pages/ConnectionScreen.tsx'), 'utf8');
  assert.ok(connSrc.includes('handleModalKeyDrop'), 'Add/Edit Server modal should support drag-and-drop key uploads');
  assert.ok(connSrc.includes('Key Passphrase'), 'Add/Edit Server modal should allow passphrase entry for encrypted keys');

  const serverSrc = fs.readFileSync(path.resolve('server.js'), 'utf8');
  assert.ok(serverSrc.includes('function expandSshKeyPath'), 'server.js should expand ~/ identity paths');
  assert.ok(
    serverSrc.includes('PuTTY (.ppk) keys are not supported in Web Mode'),
    'server.js should give actionable guidance when .ppk is used in Web Mode'
  );
});
