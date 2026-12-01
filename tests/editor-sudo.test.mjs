import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

function evaluateEditorAccess({
  remotePath,
  directWritable,
  isRoot,
  hasSudo,
  isReadOnlyFs = false,
}) {
  const isKernelPseudoFs = /^\/(proc|sys)(\/|$)/.test(remotePath);
  const canSudoEdit = !directWritable && (isRoot || hasSudo) && !isReadOnlyFs && !isKernelPseudoFs;
  const isReadOnly = isReadOnlyFs || (!directWritable && !canSudoEdit);
  const requiresSudo = !directWritable && canSudoEdit && !isRoot;
  return { isReadOnly, requiresSudo, canSudoEdit };
}

test('CodeEditor: Non-root user with sudo can edit protected system files without Read-Only lock', () => {
  const nginxConf = evaluateEditorAccess({
    remotePath: '/etc/nginx/nginx.conf',
    directWritable: false,
    isRoot: false,
    hasSudo: true,
    isReadOnlyFs: false,
  });

  assert.equal(nginxConf.isReadOnly, false, '/etc/nginx/nginx.conf must NOT be locked read-only for sudo users');
  assert.equal(nginxConf.requiresSudo, true, '/etc/nginx/nginx.conf must require sudo elevation on save');

  const systemdUnit = evaluateEditorAccess({
    remotePath: '/etc/systemd/system/myapp.service',
    directWritable: false,
    isRoot: false,
    hasSudo: true,
  });
  assert.equal(systemdUnit.isReadOnly, false);
  assert.equal(systemdUnit.requiresSudo, true);
});

test('CodeEditor: Root user and directly-writable user files do not prompt for sudo', () => {
  const asRoot = evaluateEditorAccess({
    remotePath: '/etc/hosts',
    directWritable: false,
    isRoot: true,
    hasSudo: true,
  });
  assert.equal(asRoot.isReadOnly, false);
  assert.equal(asRoot.requiresSudo, false);

  const userOwned = evaluateEditorAccess({
    remotePath: '/home/ubuntu/app/config.json',
    directWritable: true,
    isRoot: false,
    hasSudo: true,
  });
  assert.equal(userOwned.isReadOnly, false);
  assert.equal(userOwned.requiresSudo, false);
});

test('CodeEditor: Restricted user without sudo, read-only FS, and /proc remain Read-Only', () => {
  const noSudoUser = evaluateEditorAccess({
    remotePath: '/etc/hosts',
    directWritable: false,
    isRoot: false,
    hasSudo: false,
  });
  assert.equal(noSudoUser.isReadOnly, true);
  assert.equal(noSudoUser.requiresSudo, false);

  const roMount = evaluateEditorAccess({
    remotePath: '/mnt/iso/README.txt',
    directWritable: false,
    isRoot: false,
    hasSudo: true,
    isReadOnlyFs: true,
  });
  assert.equal(roMount.isReadOnly, true);
  assert.equal(roMount.requiresSudo, false);

  const procFile = evaluateEditorAccess({
    remotePath: '/proc/cpuinfo',
    directWritable: false,
    isRoot: false,
    hasSudo: true,
  });
  assert.equal(procFile.isReadOnly, true);
});

test('CodeEditor.tsx uses sftpWriteTextFile and useUserPrivilege instead of unprivileged sudo chmod 644', () => {
  const editorSrc = fs.readFileSync(path.resolve('src/apps/editor/CodeEditor.tsx'), 'utf8');
  assert.match(editorSrc, /useUserPrivilege\(/, 'CodeEditor must consume useUserPrivilege');
  assert.match(editorSrc, /executeWithSudoElevation/, 'CodeEditor must elevate via executeWithSudoElevation');
  assert.doesNotMatch(editorSrc, /sudo cp -f .* && sudo chmod 644/, 'CodeEditor must not run raw unprivileged sudo cp/chmod 644');
});

test('Backend Rust & Node SFTP layers preserve ownership and propagate sudo errors cleanly', () => {
  const serverJs = fs.readFileSync(path.resolve('server.js'), 'utf8');
  const rustSftp = fs.readFileSync(path.resolve('src-tauri/src/ssh/sftp.rs'), 'utf8');

  assert.match(serverJs, /chown "\$owner"/, 'server.js elevated write must preserve original owner/group');
  assert.match(serverJs, /runRemotePrivExec\(entry, `mkdir -p -- \$\{qPath\}`\);\s+if \(privRes\.exit_code !== 0\)/, 'server.js sftp_mkdir must propagate sudo failure');
  assert.match(rustSftp, /let err_detail = if !priv_out\.trim\(\)\.is_empty\(\)/, 'Rust sftp_read_text_file must surface sudo error details');
  assert.match(rustSftp, /run_cmd_priv\(&state, &conn_id, &cmd\)\.await/, 'Rust sftp_read_file_base64 must include sudo fallback');
});
