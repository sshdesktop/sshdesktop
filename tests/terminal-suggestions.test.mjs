import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const ROOT = path.resolve(import.meta.dirname, '..');

function createStorageMock() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(String(k), String(v)); },
    removeItem: (k) => { m.delete(String(k)); },
    clear: () => { m.clear(); },
  };
}

globalThis.localStorage = createStorageMock();

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sshdesktop-term-sug-'));
const outFile = path.join(tempDir, 'terminal-suggestions.mjs');
await build({
  entryPoints: [path.join(ROOT, 'src/apps/terminal/terminal-suggestions.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  outfile: outFile,
});

const sug = await import(pathToFileURL(outFile).href);

test('Command placeholders: extracts {{param}} cleanly and ignores Go-template {{.Names}}', () => {
  assert.deepEqual(
    sug.extractCommandPlaceholders('sudo systemctl restart {{service}} && sudo systemctl status {{service}}'),
    ['service']
  );
  assert.deepEqual(
    sug.extractCommandPlaceholders('docker ps -a --format "table {{.Names}}\\t{{.Status}}"'),
    []
  );
  assert.equal(
    sug.fillCommandPlaceholders('docker logs -f --tail 100 {{container}}', { container: 'nginx-proxy' }),
    'docker logs -f --tail 100 nginx-proxy'
  );
});

test('Command risk classifier: flags destructive, elevated, and safe commands accurately', () => {
  assert.equal(sug.classifyCommandRisk('ls -la'), 'safe');
  assert.equal(sug.classifyCommandRisk('systemctl --failed --no-pager'), 'safe');
  assert.equal(sug.classifyCommandRisk('sudo systemctl restart nginx'), 'elevated');
  assert.equal(sug.classifyCommandRisk('sudo ufw status verbose'), 'elevated');
  assert.equal(sug.classifyCommandRisk('rm -rf /'), 'destructive');
  assert.equal(sug.classifyCommandRisk('mkfs.ext4 /dev/nvme1n1p1'), 'destructive');
  assert.equal(sug.classifyCommandRisk('dd if=/dev/zero of=/dev/sda bs=1M'), 'destructive');
  assert.equal(sug.classifyCommandRisk('docker system prune -af'), 'destructive');
});

test('Per-server command history redacts secrets and orders most recent first', () => {
  localStorage.clear();
  sug.recordServerHistory('srv-1', 'PASS=supersecret123 ./deploy.sh');
  sug.recordServerHistory('srv-1', 'curl -H "Authorization: Bearer abcdef12345" https://example.com');
  sug.recordServerHistory('srv-1', 'systemctl status nginx');
  sug.recordServerHistory('srv-1', 'docker ps -a');

  const hist1 = sug.loadServerHistory('srv-1');
  assert.equal(hist1.length, 2);
  assert.equal(hist1[0].command, 'docker ps -a');
  assert.equal(hist1[1].command, 'systemctl status nginx');

  // Server isolation check
  assert.equal(sug.loadServerHistory('srv-2').length, 0);
});

test('Suggestion ranking & custom snippets: prioritizes exact prefix matches, custom snippets, and category filters', () => {
  localStorage.clear();
  const custom = sug.saveCustomSnippet({
    title: 'Check Nginx Access Errors',
    command: 'tail -n 50 /var/log/nginx/error.log',
    description: 'Quick nginx error log inspection',
  });
  const history = sug.recordServerHistory('srv-a', 'ss -tulpn');

  const topPorts = sug.rankTerminalSuggestions('ports', history, custom, 'All', 5);
  assert.ok(topPorts.some((item) => item.command.includes('ss -tulpn')));

  const topCustom = sug.rankTerminalSuggestions('nginx', history, custom, 'Custom', 5);
  assert.equal(topCustom.length, 1);
  assert.equal(topCustom[0].source, 'custom');
});

test('Prompt line-buffer & alternate screen tracker: handles editing keys and suppresses inside TUI apps', () => {
  let buf = '';
  let res = sug.applyTerminalLineBuffer(buf, 'systemc');
  buf = res.nextBuffer;
  assert.equal(buf, 'systemc');
  assert.equal(res.committedCommand, null);

  // Backspace + finish + Enter
  res = sug.applyTerminalLineBuffer(buf, '\x7ftl status');
  buf = res.nextBuffer;
  assert.equal(buf, 'systemtl status');

  // Escape arrow key ignored cleanly
  res = sug.applyTerminalLineBuffer(buf, '\x1b[A');
  assert.equal(res.nextBuffer, 'systemtl status');

  // Enter commits and resets buffer
  res = sug.applyTerminalLineBuffer(buf, '\r');
  assert.equal(res.committedCommand, 'systemtl status');
  assert.equal(res.nextBuffer, '');

  // Ctrl+C resets buffer cleanly
  res = sug.applyTerminalLineBuffer('rm -rf ', '\x03');
  assert.equal(res.nextBuffer, '');

  // Alternate screen transitions (vim/top/nano)
  assert.equal(sug.detectAlternateScreenTransition('opening...\x1b[?1049h', false), true);
  assert.equal(sug.detectAlternateScreenTransition('\x1b[?1049luser@host:~$ ', true), false);
});

test('Terminal component integration: wires shortcuts, safe clear, early buffer, and non-blocking alerts', () => {
  const termSrc = fs.readFileSync(path.join(ROOT, 'src/apps/terminal/Terminal.tsx'), 'utf8');
  const barSrc = fs.readFileSync(path.join(ROOT, 'src/apps/terminal/components/TerminalSuggestionBar.tsx'), 'utf8');
  const drawerSrc = fs.readFileSync(path.join(ROOT, 'src/apps/terminal/components/TerminalSuggestionsDrawer.tsx'), 'utf8');

  assert.match(termSrc, /TerminalSuggestionBar/);
  assert.match(termSrc, /TerminalSuggestionsDrawer/);
  assert.match(termSrc, /earlyOutputBufferRef/);
  assert.match(termSrc, /MAX_RECORDING_BYTES/);
  assert.match(termSrc, /handleClearBuffer/);
  assert.match(termSrc, /fitAndResizeTab/);
  assert.equal(/\balert\(/.test(termSrc), false, 'Terminal.tsx must not use blocking native alert()');

  assert.match(barSrc, /Shift\+Click: Run/);
  assert.match(drawerSrc, /Confirm Multi-Tab Broadcast/);
  assert.match(drawerSrc, /Destructive Command Warning/);
});
