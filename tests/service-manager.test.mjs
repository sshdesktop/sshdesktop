import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const tempOutDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sshdesktop-services-'));
const utilsOut = path.join(tempOutDir, 'service-utils.mjs');

await build({
  entryPoints: [path.resolve('src/apps/services/service-utils.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  outfile: utilsOut,
});

const svcUtils = await import(pathToFileURL(utilsOut).href);

test('Service Templates: All 7 templates have colorful metadata and generate valid INI units', () => {
  const keys = Object.keys(svcUtils.SERVICE_TEMPLATES);
  assert.deepEqual(keys, ['node', 'python', 'binary', 'worker', 'docker', 'oneshot', 'custom']);

  for (const key of keys) {
    const tmpl = svcUtils.SERVICE_TEMPLATES[key];
    assert.ok(tmpl.badgeColor && tmpl.gradientClass, `Template ${key} missing colorful styling metadata`);
    const unit = tmpl.generateUnitContent({
      serviceName: 'api.service',
      description: 'Test API Service',
      user: 'www-data',
      workingDir: '/var/www/api',
      execStart: '/usr/bin/node index.js',
      restartPolicy: 'always',
      envVars: 'PORT=4000\nNODE_ENV=production',
      hardening: true,
    });
    assert.match(unit, /\[Unit\]/);
    assert.match(unit, /\[Service\]/);
    assert.match(unit, /\[Install\]/);
    assert.match(unit, /WantedBy=multi-user\.target/);
  }
});

test('Systemd INI Parser & Section Editor: Parses, updates directives cleanly, and inserts suggestions into right section', () => {
  const sampleUnit = `[Unit]
Description=Old Description
After=network.target

[Service]
Type=simple
User=www-data
ExecStart=/usr/bin/node app.js
Restart=on-failure

[Install]
WantedBy=multi-user.target
`;

  const parsed = svcUtils.parseSystemdUnit(sampleUnit);
  assert.equal(parsed.description, 'Old Description');
  assert.equal(parsed.user, 'www-data');
  assert.equal(parsed.restart, 'on-failure');
  assert.equal(parsed.wantedBy, 'multi-user.target');

  let updated = svcUtils.upsertUnitDirective(sampleUnit, 'Service', 'User', 'ubuntu');
  updated = svcUtils.upsertUnitDirective(updated, 'Service', 'MemoryMax', '1G');
  updated = svcUtils.insertSnippetInSection(updated, 'Service', 'NoNewPrivileges=true\nPrivateTmp=true');
  updated = svcUtils.insertSnippetInSection(updated, 'Service', 'Environment="NODE_ENV=production"');

  const reParsed = svcUtils.parseSystemdUnit(updated);
  assert.equal(reParsed.user, 'ubuntu');
  assert.equal(reParsed.memoryMax, '1G');
  assert.equal(reParsed.noNewPrivileges, true);
  assert.equal(reParsed.privateTmp, true);
  assert.deepEqual(reParsed.environmentLines, ['"NODE_ENV=production"']);
  // Ensure directive stays above [Install] section
  assert.ok(updated.indexOf('MemoryMax=1G') < updated.indexOf('[Install]'));
});

test('EditServiceModal stays strictly inside Service Manager and fixes Monaco Unit Code sizing', () => {
  const editSrc = fs.readFileSync(path.resolve('src/apps/services/modals/EditServiceModal.tsx'), 'utf8');
  assert.doesNotMatch(editSrc, /openFileInEditor|openApp\(['"]editor['"]\)|Open in Code Editor/, 'EditServiceModal must NOT redirect to Code Editor');
  assert.match(editSrc, /sftpWriteTextFile/, 'EditServiceModal must save via elevated sftpWriteTextFile');
  assert.match(editSrc, /serviceAction\(.*daemon-reload/, 'EditServiceModal must reload daemon via privileged serviceAction');
  assert.match(editSrc, /onRequestDelete/, 'EditServiceModal must expose service removal trigger');
  assert.match(editSrc, /contentClassName=/, 'EditServiceModal must pass explicit dimensions via PortalModal contentClassName so Monaco does not collapse to 0px');
  assert.match(editSrc, /min-h-\[280px\]/, 'EditServiceModal Monaco container must enforce a minimum height');
  assert.match(editSrc, /ResizeObserver/, 'EditServiceModal must call editor.layout() via ResizeObserver on tab switch / resize');
});

test('ServiceManager exposes Remove Service actions and uses privileged serviceAction APIs', () => {
  const mgrSrc = fs.readFileSync(path.resolve('src/apps/services/ServiceManager.tsx'), 'utf8');
  assert.match(mgrSrc, /requestDeleteService\(/, 'ServiceManager must expose direct Remove Service buttons');
  assert.match(mgrSrc, /sftpDelete\(activeConnId/, 'ServiceManager must delete unit files via elevated sftpDelete');
  assert.match(mgrSrc, /serviceAction\(activeConnId,\s*'systemd',\s*'daemon-reload'\)/, 'ServiceManager daemon-reload must use privileged serviceAction');
});

test('Rust service.rs and Node server.js support daemon-reload, kill, and terminate in service_action', () => {
  const serverJs = fs.readFileSync(path.resolve('server.js'), 'utf8');
  const rustService = fs.readFileSync(path.resolve('src-tauri/src/system/service.rs'), 'utf8');

  for (const action of ['daemon-reload', 'kill', 'terminate']) {
    assert.ok(serverJs.includes(`'${action}'`), `server.js service_action missing ${action}`);
    assert.ok(rustService.includes(`"${action}"`), `service.rs service_action missing ${action}`);
  }
});
