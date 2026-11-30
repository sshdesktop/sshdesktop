import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const tempOutDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sshdesktop-userlogs-'));
const utilsOut = path.join(tempOutDir, 'user-log-utils.mjs');

await build({
  entryPoints: [path.resolve('src/apps/users/user-log-utils.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  outfile: utilsOut,
});

const utils = await import(pathToFileURL(utilsOut).href);

test('User Log Parser - parseLastOutput parses local and remote sessions accurately', () => {
  const remoteLine = 'ubuntu   pts/0   192.168.1.50   Sun Nov 29 17:30:00 2026 - Sun Nov 29 18:30:00 2026 (01:00)';
  const localLine = 'root     tty1                   Sun Nov 29 14:00:00 2026 - Sun Nov 29 15:00:00 2026 (01:00)';
  const activeLine = 'admin    pts/1   10.0.0.15     Mon Nov 30 08:00:00 2026   still logged in';
  const bootLine = 'reboot   system boot  5.15.0-89-generic Sun Nov 29 12:00:00 2026   still running';

  const section = [remoteLine, localLine, activeLine, bootLine].join('\n');
  const entries = utils.parseLastOutput(section);

  assert.equal(entries.length, 4);

  // 1. Remote session
  assert.equal(entries[0].username, 'ubuntu');
  assert.equal(entries[0].terminal, 'pts/0');
  assert.equal(entries[0].sourceIp, '192.168.1.50');
  assert.equal(entries[0].duration, '01:00');

  // 2. Local session (bug fix: ensure sourceIp is NOT "Sun")
  assert.equal(entries[1].username, 'root');
  assert.equal(entries[1].terminal, 'tty1');
  assert.equal(entries[1].sourceIp, 'local (console)');
  assert.notEqual(entries[1].sourceIp, 'Sun');
  assert.ok(entries[1].timestamp.includes('Nov'));

  // 3. Active session
  assert.equal(entries[2].username, 'admin');
  assert.equal(entries[2].status, 'success');
  assert.equal(entries[2].duration, 'still logged in');

  // 4. System boot
  assert.equal(entries[3].username, 'system');
  assert.equal(entries[3].action, 'System Boot / Restart');
});

test('User Log Parser - parseLastbOutput parses failed logins and intrusion attempts', () => {
  const sample = [
    'root     ssh:notty    203.0.113.4      Sun Nov 29 16:45:00 2026 - Sun Nov 29 16:45:00 2026  (00:00)',
    'admin    tty1                          Sun Nov 29 16:40:00 2026 - Sun Nov 29 16:40:00 2026  (00:00)'
  ].join('\n');

  const entries = utils.parseLastbOutput(sample);
  assert.equal(entries.length, 2);

  assert.equal(entries[0].username, 'root');
  assert.equal(entries[0].sourceIp, '203.0.113.4');
  assert.equal(entries[0].status, 'failed');

  assert.equal(entries[1].username, 'admin');
  assert.equal(entries[1].sourceIp, 'local (console)');
  assert.equal(entries[1].status, 'failed');
});

test('User Log Parser - parseSudoOutput handles modern journalctl and syslog with PID', () => {
  const sample = [
    '2026-11-29T17:35:10.123+00:00 host sudo[12345]:   ubuntu : TTY=pts/0 ; PWD=/home/ubuntu ; USER=root ; COMMAND=/bin/systemctl restart nginx',
    'Nov 29 17:40:00 host sudo[12346]: pam_unix(sudo:auth): authentication failure; logname=ubuntu uid=1000 euid=0 tty=/dev/pts/0 ruser=ubuntu rhost= user=ubuntu'
  ].join('\n');

  const entries = utils.parseSudoOutput(sample);
  assert.equal(entries.length, 2);

  // Command execution
  assert.equal(entries[0].username, 'ubuntu');
  assert.equal(entries[0].type, 'sudo');
  assert.equal(entries[0].targetUser, 'root');
  assert.equal(entries[0].workingDir, '/home/ubuntu');
  assert.equal(entries[0].command, '/bin/systemctl restart nginx');
  assert.equal(entries[0].status, 'warning');

  // Auth failure
  assert.equal(entries[1].username, 'ubuntu');
  assert.equal(entries[1].status, 'failed');
  assert.ok(entries[1].action.includes('Authentication Failure'));
});

test('User Log Parser - parseSshdOutput parses Accepted, Failed, and Invalid user scans', () => {
  const sample = [
    '2026-11-29T17:30:00.654+00:00 server sshd[1234]: Accepted publickey for ubuntu from 192.168.1.50 port 54321 ssh2: RSA SHA256:abcd',
    'Nov 29 16:45:00 host sshd[1200]: Failed password for invalid user admin from 203.0.113.4 port 43210 ssh2',
    'Nov 29 16:46:00 host sshd[1201]: Invalid user guest from 203.0.113.4 port 43211',
    'Nov 29 16:47:00 host sshd[1202]: Connection closed by authenticating user root 203.0.113.4 port 54321 [preauth]'
  ].join('\n');

  const entries = utils.parseSshdOutput(sample);
  assert.equal(entries.length, 4);

  // Accepted
  assert.equal(entries[0].type, 'auth');
  assert.equal(entries[0].username, 'ubuntu');
  assert.equal(entries[0].sourceIp, '192.168.1.50');
  assert.equal(entries[0].authMethod, 'publickey');
  assert.equal(entries[0].status, 'success');

  // Failed invalid user
  assert.equal(entries[1].type, 'failed_login');
  assert.equal(entries[1].username, 'admin');
  assert.equal(entries[1].sourceIp, '203.0.113.4');
  assert.equal(entries[1].status, 'failed');

  // Invalid user scan
  assert.equal(entries[2].type, 'failed_login');
  assert.equal(entries[2].username, 'guest');
  assert.equal(entries[2].sourceIp, '203.0.113.4');

  // Preauth intrusion
  assert.equal(entries[3].type, 'failed_login');
  assert.equal(entries[3].username, 'root');
  assert.equal(entries[3].sourceIp, '203.0.113.4');
});

test('User Log Parser - parseLastlogOutput handles never logged in and missing from column', () => {
  const sample = [
    'Username         Port     From             Latest',
    'root             tty1                      Sun Nov 29 14:00:00 +0000 2026',
    'ubuntu           pts/0    192.168.1.50     Sun Nov 29 17:30:00 +0000 2026',
    'daemon                                     **Never logged in**'
  ].join('\n');

  const entries = utils.parseLastlogOutput(sample);
  assert.equal(entries.length, 3);

  assert.equal(entries[0].username, 'root');
  assert.equal(entries[0].sourceIp, 'local');
  assert.equal(entries[0].terminal, 'tty1');

  assert.equal(entries[1].username, 'ubuntu');
  assert.equal(entries[1].sourceIp, '192.168.1.50');

  assert.equal(entries[2].username, 'daemon');
  assert.equal(entries[2].action, 'Never Logged In');
});

test('User Log Metrics - calculateUserLogMetrics computes attack statistics and threat IP ranking', () => {
  const raw = [
    '===LAST===',
    'ubuntu   pts/0   192.168.1.50   Sun Nov 29 17:30:00 2026 - Sun Nov 29 18:30:00 2026 (01:00)',
    '===LASTB===',
    'root     ssh:notty    203.0.113.4      Sun Nov 29 16:45:00 2026 - Sun Nov 29 16:45:00 2026  (00:00)',
    'root     ssh:notty    203.0.113.4      Sun Nov 29 16:46:00 2026 - Sun Nov 29 16:46:00 2026  (00:00)',
    'admin    ssh:notty    198.51.100.9     Sun Nov 29 16:47:00 2026 - Sun Nov 29 16:47:00 2026  (00:00)',
    '===SUDO===',
    '2026-11-29T17:35:10.123+00:00 host sudo[12345]:   ubuntu : TTY=pts/0 ; PWD=/home/ubuntu ; USER=root ; COMMAND=/bin/systemctl restart nginx'
  ].join('\n');

  const logs = utils.parseAllUserLogs(raw);
  const metrics = utils.calculateUserLogMetrics(logs);

  assert.equal(metrics.totalSessions, 1);
  assert.equal(metrics.failedAttempts, 3);
  assert.equal(metrics.sudoExecutions, 1);
  assert.equal(metrics.topAttackingIps.length, 2);
  assert.equal(metrics.topAttackingIps[0].ip, '203.0.113.4');
  assert.equal(metrics.topAttackingIps[0].count, 2);
  assert.equal(metrics.topAttackingIps[1].ip, '198.51.100.9');
  assert.equal(metrics.topAttackingIps[1].count, 1);
  assert.equal(metrics.securityAlertLevel, 'elevated');
});
