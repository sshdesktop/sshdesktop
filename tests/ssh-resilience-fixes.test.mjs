import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(import.meta.dirname, '..');

test('probeSshHostKeyNative handles mid-handshake TCP drop cleanly without unhandled ssh2 Client error', async () => {
  process.env.SSHDESKTOP_LIB_ONLY = '1';
  const { probeSshHostKeyNative } = await import(pathToFileURL(path.join(ROOT, 'server.js')).href);

  // Server accepts TCP, sends partial SSH banner, then RST/destroys socket mid-handshake
  const server = net.createServer((socket) => {
    socket.write('SSH-2.0-OpenSSH_9.6\r\n');
    setTimeout(() => {
      try { socket.resetAndDestroy ? socket.resetAndDestroy() : socket.destroy(); } catch {}
    }, 20);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    await assert.rejects(
      probeSshHostKeyNative('127.0.0.1', port, 1500),
      /handshake|lost|closed|timeout|reset/i,
    );
    // Allow any deferred ssh2 events a tick to surface if unhandled
    await new Promise((r) => setTimeout(r, 50));
  } finally {
    server.close();
  }
});

test('tauri-bridge command timeout and signal cancellation do not emit false ssh-disconnected across other apps', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sshdesktop-timeout-guard-'));
  const outfile = path.join(tmpDir, 'tauri-bridge.mjs');

  await build({
    entryPoints: [path.join(ROOT, 'src/lib/tauri-bridge.ts')],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'browser',
    logLevel: 'silent',
  });

  const events = [];
  const localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  const sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };

  globalThis.window = {
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent(evt) {
      events.push(evt);
      return true;
    },
    CustomEvent: class CustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    },
  };
  globalThis.CustomEvent = globalThis.window.CustomEvent;
  globalThis.localStorage = localStorage;
  globalThis.sessionStorage = sessionStorage;
  globalThis.fetch = async (_url, init) => {
    return await new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        const err = new Error('The operation was aborted.');
        err.name = 'AbortError';
        reject(err);
      }, { once: true });
    });
  };

  try {
    const bridge = await import(pathToFileURL(outfile).href);

    assert.ok(bridge.UNIFIED_COMMAND_CONTRACT.package_upgradable.defaultTimeoutMs >= 90_000);
    assert.ok(bridge.UNIFIED_COMMAND_CONTRACT.package_list.defaultTimeoutMs >= 60_000);
    assert.ok(bridge.UNIFIED_COMMAND_CONTRACT.service_list.defaultTimeoutMs >= 45_000);
    assert.ok(bridge.UNIFIED_COMMAND_CONTRACT.docker_containers.defaultTimeoutMs >= 45_000);

    // 1. Slow command client timeout must NOT dispatch sshdesktop-ssh-disconnected
    await assert.rejects(
      bridge.safeInvoke('package_upgradable', { connId: 'conn-1' }, [], { timeoutMs: 30 }),
      /timed out after 30ms/i,
    );
    assert.equal(
      events.filter((e) => e.type === 'sshdesktop-ssh-disconnected' || e.type === 'clouddesk-ssh-disconnected').length,
      0,
      'Per-command timeout must not tear down active desktop session across other apps',
    );

    // 2. Caller AbortController cancellation (e.g., switching apps) must cancel cleanly
    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(), 15);
    await assert.rejects(
      bridge.safeInvoke('package_upgradable', { connId: 'conn-1' }, [], { signal: ctrl.signal, timeoutMs: 5000 }),
      { code: 'CANCELLED' },
    );
    assert.equal(
      events.filter((e) => e.type === 'sshdesktop-ssh-disconnected').length,
      0,
    );
  } finally {
    delete globalThis.fetch;
    delete globalThis.window;
    delete globalThis.CustomEvent;
    delete globalThis.localStorage;
    delete globalThis.sessionStorage;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('ssh_config_save_host never writes raw inline PEM keys and deduplicates/quotes host entries', async () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'sshdesktop-sshcfg-'));
  const fakeData = fs.mkdtempSync(path.join(os.tmpdir(), 'sshdesktop-cfgdata-'));

  const script = `
    process.env.SSHDESKTOP_LIB_ONLY = '1';
    import fs from 'node:fs';
    import path from 'node:path';
    const mod = await import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'server.js')).href)});
    await new Promise((r) => mod.backendServer.listen(0, '127.0.0.1', r));
    const { port } = mod.backendServer.address();
    const base = 'http://127.0.0.1:' + port;
    const credText = fs.readFileSync(path.join(${JSON.stringify(fakeData)}, 'initial-admin-credentials.txt'), 'utf8');
    const pw = credText.match(/Password:\\s*(\\S+)/i)[1];
    const login = await fetch(base + '/api/invoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'SSHDesktop' },
      body: JSON.stringify({ cmd: 'auth_login', args: { username: 'admin', password: pw } }),
    });
    const cookie = (login.headers.get('set-cookie') || '').split(';')[0];

    const invoke = async (cmd, args) => {
      const r = await fetch(base + '/api/invoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'SSHDesktop', Cookie: cookie },
        body: JSON.stringify({ cmd, args }),
      });
      return r.status;
    };

    // 1. Passing inline PEM key content must NOT emit invalid IdentityFile line
    await invoke('ssh_config_save_host', {
      host: {
        host: 'aws',
        hostname: '13.201.187.79',
        user: 'ec2-user',
        port: 22,
        identity_file: '-----BEGIN RSA PRIVATE KEY-----\\nMIIEogIBAAKCAQEA\\n-----END RSA PRIVATE KEY-----',
        identities_only: true,
      },
    });
    // 2. Saving same host with a spaced key path replaces the Host block & quotes IdentityFile
    await invoke('ssh_config_save_host', {
      host: {
        host: 'aws',
        hostname: '13.201.187.79',
        user: 'ec2-user',
        port: 22,
        identity_file: 'C:\\\\Users\\\\Sharuk\\\\My Keys\\\\aws.pem',
        identities_only: true,
      },
    });
    mod.backendServer.close();
  `;

  try {
    await execFileAsync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: ROOT,
      env: {
        ...process.env,
        HOME: fakeHome,
        USERPROFILE: fakeHome,
        SSHDESKTOP_DATA_DIR: fakeData,
      },
    });

    const cfg = fs.readFileSync(path.join(fakeHome, '.ssh', 'config'), 'utf8');
    assert.doesNotMatch(cfg, /BEGIN RSA PRIVATE KEY/);
    assert.equal((cfg.match(/^Host aws$/gm) || []).length, 1, 'Duplicate Host aws blocks should be deduplicated');
    assert.match(cfg, /IdentityFile ".*My Keys\\\\aws\.pem"/);
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true });
    fs.rmSync(fakeData, { recursive: true, force: true });
  }
});

test('ssh_verify_host_key falls back safely when host is already trusted and TCP reachable, and fails closed otherwise', async () => {
  const fakeData = fs.mkdtempSync(path.join(os.tmpdir(), 'sshdesktop-khfallback-'));
  const silentTcpServer = net.createServer((sock) => {
    // Keep socket open without sending SSH banner to force pre-probe timeout
    sock.on('error', () => {});
  });
  await new Promise((resolve) => silentTcpServer.listen(0, '127.0.0.1', resolve));
  const { port: sshPort } = silentTcpServer.address();

  const script = `
    process.env.SSHDESKTOP_LIB_ONLY = '1';
    import fs from 'node:fs';
    import path from 'node:path';
    const mod = await import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'server.js')).href)});
    await new Promise((r) => mod.backendServer.listen(0, '127.0.0.1', r));
    const { port } = mod.backendServer.address();
    const base = 'http://127.0.0.1:' + port;
    const credText = fs.readFileSync(path.join(${JSON.stringify(fakeData)}, 'initial-admin-credentials.txt'), 'utf8');
    const pw = credText.match(/Password:\\s*(\\S+)/i)[1];
    const login = await fetch(base + '/api/invoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'SSHDesktop' },
      body: JSON.stringify({ cmd: 'auth_login', args: { username: 'admin', password: pw } }),
    });
    const cookie = (login.headers.get('set-cookie') || '').split(';')[0];

    const invoke = async (cmd, args) => {
      const r = await fetch(base + '/api/invoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'SSHDesktop', Cookie: cookie },
        body: JSON.stringify({ cmd, args }),
      });
      return r.json();
    };

    // 1. Untrusted port with timed-out/silent banner must still fail closed
    //    (test with unreachable port to return fast)
    const closedRes = await invoke('ssh_verify_host_key', { host: '127.0.0.1', port: 1 });
    if (closedRes.result?.status !== 'failed') throw new Error('Expected failed for closed untrusted port');

    // 2. Pin known_hosts entry for our silent TCP listener and verify ssh_verify_host_key
    await invoke('ssh_trust_host_key', {
      host: '127.0.0.1',
      port: ${sshPort},
      keyType: 'ssh-ed25519',
      publicKeyB64: 'AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl',
    });

    // Test direct helper behavior + reachable silent listener fallback via known_hosts
    const probeTimedOut = await mod.probeSshHostKeyNative('127.0.0.1', ${sshPort}, 150).catch((e) => e.message);
    if (!/timed out/i.test(probeTimedOut)) throw new Error('Expected native probe timeout on silent listener');

    // Verify ssh_verify_host_key fails closed if pinned port is NOT reachable
    await invoke('ssh_trust_host_key', {
      host: '127.0.0.1',
      port: 1,
      keyType: 'ssh-ed25519',
      publicKeyB64: 'AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl',
    });
    const offlineTrustedRes = await invoke('ssh_verify_host_key', { host: '127.0.0.1', port: 1 });
    if (offlineTrustedRes.result?.status !== 'failed') throw new Error('Expected failed when pinned host TCP port is unreachable');

    // Verify ssh_verify_host_key succeeds cleanly for reachable pinned host even if banner times out
    const onlineTrustedRes = await invoke('ssh_verify_host_key', { host: '127.0.0.1', port: ${sshPort} });
    if (onlineTrustedRes.result?.status !== 'trusted') {
      throw new Error('Expected trusted fallback for reachable pinned host, got: ' + JSON.stringify(onlineTrustedRes));
    }

    mod.backendServer.close();
  `;

  try {
    await execFileAsync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: ROOT,
      env: {
        ...process.env,
        SSHDESKTOP_DATA_DIR: fakeData,
      },
    });
  } finally {
    silentTcpServer.close();
    fs.rmSync(fakeData, { recursive: true, force: true });
  }
});

test('package_install shell commands never wrap subshells into bash arithmetic "((" syntax', () => {
  const serverJs = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  const packageRs = fs.readFileSync(path.join(ROOT, 'src-tauri/src/system/package.rs'), 'utf8');
  const dockerTsx = fs.readFileSync(path.join(ROOT, 'src/apps/docker/DockerManager.tsx'), 'utf8');

  assert.doesNotMatch(serverJs, /\(\$\{post\}\)/);
  assert.doesNotMatch(packageRs, /&& \(\{\}\)/);
  assert.doesNotMatch(serverJs, /\(\(command -v/);
  assert.doesNotMatch(packageRs, /\(\(command -v/);
  assert.doesNotMatch(dockerTsx, /\(\(command -v/);
});

test('Browser SSH gateway fails closed when SSH tunnel missing and routes localhost apps cleanly', async () => {
  const fakeData = fs.mkdtempSync(path.join(os.tmpdir(), 'sshdesktop-bw-'));

  const script = `
    process.env.SSHDESKTOP_LIB_ONLY = '1';
    import fs from 'node:fs';
    import path from 'node:path';
    const mod = await import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'server.js')).href)});
    await new Promise((r) => mod.backendServer.listen(0, '127.0.0.1', r));
    const { port } = mod.backendServer.address();
    const base = 'http://127.0.0.1:' + port;
    const credText = fs.readFileSync(path.join(${JSON.stringify(fakeData)}, 'initial-admin-credentials.txt'), 'utf8');
    const pw = credText.match(/Password:\\s*(\\S+)/i)[1];
    const login = await fetch(base + '/api/invoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'SSHDesktop' },
      body: JSON.stringify({ cmd: 'auth_login', args: { username: 'admin', password: pw } }),
    });
    const cookie = (login.headers.get('set-cookie') || '').split(';')[0];

    // 1. Browser proxy targeting localhost with connId='conn-missing' or 'default' when SSH offline must 502 (not hit PC)
    const missingTunnel = await fetch(
      base + '/api/browser/proxy?url=' + encodeURIComponent('http://localhost:' + port + '/api/health') + '&connId=conn-missing',
      { redirect: 'manual', headers: { Cookie: cookie } },
    );
    if (missingTunnel.status !== 502) {
      throw new Error('Expected 502 when SSH tunnel is inactive, got ' + missingTunnel.status);
    }

    const legacyMissing = await fetch(
      base + '/api/browser/gateway/conn-missing/http/localhost:' + port + '/api/health',
      { redirect: 'manual', headers: { Cookie: cookie } },
    );
    if (legacyMissing.status !== 502) {
      throw new Error('Expected 502 on legacy gateway route when SSH tunnel inactive, got ' + legacyMissing.status);
    }

    mod.backendServer.close();
  `;

  try {
    await execFileAsync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: ROOT,
      env: {
        ...process.env,
        SSHDESKTOP_DATA_DIR: fakeData,
      },
    });
  } finally {
    fs.rmSync(fakeData, { recursive: true, force: true });
  }
});

test('app-dialog store queues alert, confirm, and prompt cleanly and src/ has zero native browser dialogs', async () => {
  // 1. Verify no native alert()/confirm()/prompt() calls remain in src/
  const walk = (dir) => {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walk(full));
      else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
    }
    return out;
  };
  const nativeDialogPattern = /(^|[^a-zA-Z0-9_$.])(window\.)?(alert|confirm|prompt)\(/;
  const offenders = [];
  for (const file of walk(path.join(ROOT, 'src'))) {
    const text = fs.readFileSync(file, 'utf8');
    if (nativeDialogPattern.test(text)) {
      offenders.push(path.relative(ROOT, file));
    }
  }
  assert.deepEqual(offenders, [], `Found leftover native browser dialogs in: ${offenders.join(', ')}`);

  // 2. Test appAlert, appConfirm, appPrompt FIFO queueing and resolution
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sshdesktop-dialog-'));
  const outfile = path.join(tmpDir, 'app-dialog.mjs');
  await build({
    entryPoints: [path.join(ROOT, 'src/lib/app-dialog.ts')],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'browser',
    logLevel: 'silent',
  });

  try {
    const mod = await import(pathToFileURL(outfile).href);
    const p1 = mod.appAlert('Delete Error: permission denied');
    const p2 = mod.appConfirm('Discard changes?', { title: 'Confirm Close', variant: 'danger' });
    const p3 = mod.appPrompt('Rename table:', 'users');

    assert.equal(mod.useAppDialogStore.getState().current?.kind, 'alert');
    assert.equal(mod.useAppDialogStore.getState().current?.variant, 'error');
    assert.equal(mod.useAppDialogStore.getState().queue.length, 2);

    mod.useAppDialogStore.getState().closeCurrent(undefined);
    await p1;

    assert.equal(mod.useAppDialogStore.getState().current?.kind, 'confirm');
    mod.useAppDialogStore.getState().closeCurrent(true);
    assert.equal(await p2, true);

    assert.equal(mod.useAppDialogStore.getState().current?.kind, 'prompt');
    assert.equal(mod.useAppDialogStore.getState().current?.defaultValue, 'users');
    mod.useAppDialogStore.getState().closeCurrent('accounts');
    assert.equal(await p3, 'accounts');
    assert.equal(mod.useAppDialogStore.getState().current, null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('ensureHostKeyVerified prompts and trusts unknown host keys across Taskbar connect flows', async () => {
  // 1. Verify Taskbar invokes ensureHostKeyVerified on all connect flows and App mounts HostKeyVerifyModal
  const taskbarSrc = fs.readFileSync(path.join(ROOT, 'src/shell/Taskbar.tsx'), 'utf8');
  const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
  const verifyCalls = taskbarSrc.match(/await ensureHostKeyVerified\(/g) || [];
  assert.ok(verifyCalls.length >= 4, `Expected >= 4 ensureHostKeyVerified calls in Taskbar.tsx, found ${verifyCalls.length}`);
  assert.match(appSrc, /<HostKeyVerifyModal\s*\/>/);

  // 2. Bundle and exercise ensureHostKeyVerified state machine
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sshdesktop-hk-verify-'));
  const outfile = path.join(tmpDir, 'host-key-verify.mjs');
  await build({
    entryPoints: [path.join(ROOT, 'src/lib/host-key-verify.ts')],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'browser',
    logLevel: 'silent',
  });

  try {
    const mod = await import(pathToFileURL(outfile).href);

    // Already trusted -> returns true without prompt
    const trustedOk = await mod.ensureHostKeyVerified('10.0.0.1', 22, 'prod', {
      verify: async () => ({ status: 'trusted', message: 'ok' }),
      trust: async () => {
        throw new Error('should not trust already-trusted host');
      },
    });
    assert.equal(trustedOk, true);
    assert.equal(mod.useHostKeyVerifyStore.getState().current, null);

    // Unreachable / failed -> fails closed with contextual error
    await assert.rejects(
      mod.ensureHostKeyVerified('10.0.0.2', 22, 'offline', {
        verify: async () => ({ status: 'failed', message: 'Connection refused' }),
        trust: async () => {},
      }),
      /is inactive or unreachable: Connection refused/,
    );

    // Unknown host key -> queues modal, Trust & Connect calls trustFn and resolves true
    let trustedPayload = null;
    const unknownPromise = mod.ensureHostKeyVerified('13.201.187.79', 22, 'aws', {
      verify: async () => ({
        status: 'not_found',
        key_type: 'ssh-ed25519',
        fingerprint_sha256: 'SHA256:abc123',
        raw_public_key_b64: 'AAAA_KEY_B64',
        message: 'Host key not found',
      }),
      trust: async (host, port, keyType, b64) => {
        trustedPayload = { host, port, keyType, b64 };
      },
    });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(mod.useHostKeyVerifyStore.getState().current?.host, '13.201.187.79');
    const trustRes = await mod.useHostKeyVerifyStore.getState().trustCurrent();
    assert.equal(trustRes, true);
    assert.equal(await unknownPromise, true);
    assert.deepEqual(trustedPayload, {
      host: '13.201.187.79',
      port: 22,
      keyType: 'ssh-ed25519',
      b64: 'AAAA_KEY_B64',
    });

    // Unknown host key cancelled -> resolves false without trusting
    let trustCalled = false;
    const cancelPromise = mod.ensureHostKeyVerified('10.0.0.3', 2222, 'staging', {
      verify: async () => ({
        status: 'not_found',
        key_type: 'ssh-ed25519',
        fingerprint_sha256: 'SHA256:def456',
        raw_public_key_b64: 'AAAA_KEY_2',
        message: 'Host key not found',
      }),
      trust: async () => {
        trustCalled = true;
      },
    });
    await new Promise((r) => setTimeout(r, 10));
    mod.useHostKeyVerifyStore.getState().cancelCurrent();
    assert.equal(await cancelPromise, false);
    assert.equal(trustCalled, false);

    // Changed host key -> must refuse trustCurrent() and resolve false on cancel
    const changedPromise = mod.ensureHostKeyVerified('10.0.0.4', 22, 'mitm', {
      verify: async () => ({
        status: 'changed',
        key_type: 'ssh-ed25519',
        fingerprint_sha256: 'SHA256:new',
        known_key_type: 'ssh-ed25519',
        known_fingerprint_sha256: 'SHA256:old',
        raw_public_key_b64: 'AAAA_KEY_NEW',
        message: 'Host key changed',
      }),
      trust: async () => {
        trustCalled = true;
      },
    });
    await new Promise((r) => setTimeout(r, 10));
    const blockedTrust = await mod.useHostKeyVerifyStore.getState().trustCurrent();
    assert.equal(blockedTrust, false);
    assert.equal(trustCalled, false);
    mod.useHostKeyVerifyStore.getState().cancelCurrent();
    assert.equal(await changedPromise, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('terminal recordings save to remote ~/.sshdesktop/recordings and isolate list/get/delete per server', async () => {
  const fakeData = fs.mkdtempSync(path.join(os.tmpdir(), 'sshdesktop-rec-'));
  const script = `
    process.env.SSHDESKTOP_LIB_ONLY = '1';
    import assert from 'node:assert/strict';
    import { EventEmitter } from 'node:events';
    const mod = await import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'server.js')).href)});

    function createMockRemoteClient(homeDir) {
      const files = new Map();
      return {
        files,
        exec(command, cb) {
          const stream = new EventEmitter();
          stream.stderr = new EventEmitter();
          let stdinBuf = '';
          const runCommandNow = () => {
            const isCastWrite = /CAST_FILE="\\$REC_DIR\\/([a-zA-Z0-9-]+)\\.cast"/.exec(command) && /TMP_CAST=/.test(command);
            const isIndexWrite = /mv -f -- "\\$TMP_IDX" "\\$REC_DIR\\/index\\.json"/.test(command);
            const isIndexRead = /if \\[ -f "\\$REC_DIR\\/index\\.json" \\]/.test(command);
            const isCastRead = /if \\[ ! -f "\\$CAST_FILE" \\]; then exit 2; fi; cat -- "\\$CAST_FILE"/.exec(command);
            const isCastDelete = /rm -f -- "\\$REC_DIR\\/([a-zA-Z0-9-]+)\\.cast"/.exec(command);

            if (isCastWrite) {
              const idMatch = /CAST_FILE="\\$REC_DIR\\/([a-zA-Z0-9-]+)\\.cast"/.exec(command);
              const filePath = homeDir + '/.sshdesktop/recordings/' + idMatch[1] + '.cast';
              files.set(filePath, Buffer.from(stdinBuf.replace(/\\s+/g, ''), 'base64').toString('utf8'));
              stream.emit('data', Buffer.from(filePath + '\\n', 'utf8'));
              stream.emit('close', 0);
              return;
            }
            if (isIndexWrite) {
              const filePath = homeDir + '/.sshdesktop/recordings/index.json';
              files.set(filePath, Buffer.from(stdinBuf.replace(/\\s+/g, ''), 'base64').toString('utf8'));
              stream.emit('close', 0);
              return;
            }
            if (isIndexRead) {
              const filePath = homeDir + '/.sshdesktop/recordings/index.json';
              const content = files.has(filePath) ? files.get(filePath) : '[]';
              stream.emit('data', Buffer.from(content, 'utf8'));
              stream.emit('close', 0);
              return;
            }
            if (isCastRead) {
              const idMatch = /CAST_FILE="\\$REC_DIR\\/([a-zA-Z0-9-]+)\\.cast"/.exec(command);
              const filePath = homeDir + '/.sshdesktop/recordings/' + idMatch[1] + '.cast';
              if (!files.has(filePath)) {
                stream.emit('close', 2);
                return;
              }
              stream.emit('data', Buffer.from(files.get(filePath), 'utf8'));
              stream.emit('close', 0);
              return;
            }
            if (isCastDelete) {
              const filePath = homeDir + '/.sshdesktop/recordings/' + isCastDelete[1] + '.cast';
              files.delete(filePath);
              stream.emit('close', 0);
              return;
            }
            stream.emit('close', 1);
          };
          const needsStdin = /TMP_CAST=|TMP_IDX=/.test(command);
          stream.write = (chunk) => { stdinBuf += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk); };
          stream.end = () => { if (needsStdin) queueMicrotask(runCommandNow); };
          cb(null, stream);
          if (!needsStdin) queueMicrotask(runCommandNow);
        },
      };
    }

    const clientA = createMockRemoteClient('/home/ubuntu');
    const clientB = createMockRemoteClient('/home/ec2-user');
    mod.activeConnections.set('srv-a', { client: clientA, config: { host: '10.0.0.10', name: 'srv-a' } });
    mod.activeConnections.set('srv-b', { client: clientB, config: { host: '10.0.0.20', name: 'srv-b' } });

    const castPayload = '{"version":2,"width":80,"height":24}\\n[0.1,"o","whoami\\r\\n"]\\n';
    const savedA = await mod.handleInvokeCommand(
      'recordings_save',
      { connId: 'srv-a', title: 'Server A Session', host: 'srv-a', contentCast: castPayload },
      { username: 'admin', role: 'admin' },
    );
    assert.equal(savedA.storage_path, '/home/ubuntu/.sshdesktop/recordings/' + savedA.id + '.cast');
    assert.equal(clientA.files.get(savedA.storage_path), castPayload);

    // Server A sees only Server A's recording; Server B sees none
    const listA = await mod.handleInvokeCommand('recordings_list', { connId: 'srv-a' }, { username: 'admin', role: 'admin' });
    const listB = await mod.handleInvokeCommand('recordings_list', { connId: 'srv-b' }, { username: 'admin', role: 'admin' });
    assert.equal(listA.length, 1);
    assert.equal(listA[0].id, savedA.id);
    assert.deepEqual(listB, []);

    // Disconnected / unknown server returns empty list
    const listNone = await mod.handleInvokeCommand('recordings_list', { connId: 'srv-missing' }, { username: 'admin', role: 'admin' });
    assert.deepEqual(listNone, []);

    // Reading across servers fails closed; reading on Server A returns exact cast
    await assert.rejects(
      mod.handleInvokeCommand('recordings_get', { connId: 'srv-b', id: savedA.id }, { username: 'admin', role: 'admin' }),
      /not found/i,
    );
    const loadedA = await mod.handleInvokeCommand('recordings_get', { connId: 'srv-a', id: savedA.id }, { username: 'admin', role: 'admin' });
    assert.equal(loadedA, castPayload);

    // Delete on Server A cleans up remote .cast + index.json
    const delRes = await mod.handleInvokeCommand('recordings_delete', { connId: 'srv-a', id: savedA.id }, { username: 'admin', role: 'admin' });
    assert.equal(delRes.success, true);
    assert.equal(clientA.files.has(savedA.storage_path), false);
    const listAfterDel = await mod.handleInvokeCommand('recordings_list', { connId: 'srv-a' }, { username: 'admin', role: 'admin' });
    assert.deepEqual(listAfterDel, []);
  `;

  try {
    await execFileAsync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: ROOT,
      env: { ...process.env, SSHDESKTOP_DATA_DIR: fakeData },
    });
  } finally {
    fs.rmSync(fakeData, { recursive: true, force: true });
  }
});

test('multi-server Terminal windows keep unique PTY tab IDs, server ownership, and isolated output', async () => {
  const termSrc = fs.readFileSync(path.join(ROOT, 'src/apps/terminal/Terminal.tsx'), 'utf8');
  const winCtxSrc = fs.readFileSync(path.join(ROOT, 'src/shell/WindowContext.tsx'), 'utf8');
  const winSrc = fs.readFileSync(path.join(ROOT, 'src/shell/Window.tsx'), 'utf8');

  // 1. WindowContext & Window pass owning serverId and active server visibility
  assert.match(winCtxSrc, /serverId\?:\s*string;/);
  assert.match(winCtxSrc, /isServerActive\?:\s*boolean;/);
  assert.match(winSrc, /serverId:\s*win\.serverId/);
  assert.match(winSrc, /isServerActive:\s*Boolean\(isServerActive\)/);

  // 2. Terminal uses unique initial tab IDs (never shared 'tab-1') and scopes window to its server
  assert.doesNotMatch(termSrc, /'tab-1'/);
  assert.match(termSrc, /createUniqueTabId/);
  assert.match(termSrc, /const activeConnectionId = windowServerId \|\| storeActiveConnectionId;/);
  assert.match(termSrc, /if \(!tabsRef\.current\.some\(\(t\) => t\.id === termId\)\) return;/);
  assert.match(termSrc, /if \(!pendingTerminalDir \|\| !isWindowServerActive\) return;/);
  assert.match(termSrc, /if \(!pendingTerminalCommand \|\| !isWindowServerActive\) return;/);
  assert.match(termSrc, /if \(!pendingDockerTerminal \|\| !isWindowServerActive\) return;/);

  // 3. Verify two concurrent SSH servers get separate PTY sessions in server.js without overwriting
  const fakeData = fs.mkdtempSync(path.join(os.tmpdir(), 'sshdesktop-pty-iso-'));
  const script = `
    process.env.SSHDESKTOP_LIB_ONLY = '1';
    import assert from 'node:assert/strict';
    import { EventEmitter } from 'node:events';
    const mod = await import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'server.js')).href)});

    function makeShellClient(tag) {
      const streams = [];
      return {
        streams,
        shell(_opts, cb) {
          const stream = new EventEmitter();
          stream.written = [];
          stream.write = (buf) => { stream.written.push(Buffer.from(buf).toString('utf8')); return true; };
          stream.setWindow = () => {};
          stream.end = () => { stream.emit('close'); };
          streams.push(stream);
          cb(null, stream);
        },
      };
    }

    const clientA = makeShellClient('srv-a');
    const clientB = makeShellClient('srv-b');
    mod.activeConnections.set('srv-a', { client: clientA, config: { host: '10.0.0.10' } });
    mod.activeConnections.set('srv-b', { client: clientB, config: { host: '10.0.0.20' } });

    const tabA = await mod.handleInvokeCommand('terminal_create', { connId: 'srv-a', rows: 24, cols: 80, terminalId: 'tab-win-a-1' });
    const tabB = await mod.handleInvokeCommand('terminal_create', { connId: 'srv-b', rows: 24, cols: 80, terminalId: 'tab-win-b-1' });
    assert.equal(tabA, 'tab-win-a-1');
    assert.equal(tabB, 'tab-win-b-1');

    await mod.handleInvokeCommand('terminal_write', { terminalId: tabA, data: Array.from(Buffer.from('hostname\\n')) });
    await mod.handleInvokeCommand('terminal_write', { terminalId: tabB, data: Array.from(Buffer.from('uptime\\n')) });

    assert.deepEqual(clientA.streams[0].written, ['hostname\\n']);
    assert.deepEqual(clientB.streams[0].written, ['uptime\\n']);
  `;

  try {
    await execFileAsync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: ROOT,
      env: { ...process.env, SSHDESKTOP_DATA_DIR: fakeData },
    });
  } finally {
    fs.rmSync(fakeData, { recursive: true, force: true });
  }
});
