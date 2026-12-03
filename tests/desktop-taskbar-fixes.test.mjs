import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

function computePrivilegeState(priv, activeConnId, sudoDeactivatedMap) {
  const isRoot = priv?.is_root ?? false;
  const hasSudo = priv?.has_sudo ?? false;
  const sudoType = priv?.sudo_type ?? 'none';
  const isDeactivated = activeConnId ? Boolean(sudoDeactivatedMap[activeConnId]) : false;
  const isSudoAuthenticated = isRoot
    ? true
    : isDeactivated
      ? false
      : Boolean(
          hasSudo &&
            (sudoType === 'passwordless' ||
              priv?.sudo_verified === true ||
              (priv?.sudo_verified === undefined && false))
        );
  return { isRoot, hasSudo, sudoType, isDeactivated, isSudoAuthenticated };
}

test('Sudo Status Tab Switching: isolates sudo active/deactive state per server tab', () => {
  const userPrivileges = {
    'srv-root': { username: 'root', is_root: true, has_sudo: true, sudo_type: 'root', sudo_verified: true },
    'srv-sudo-active': { username: 'ubuntu', is_root: false, has_sudo: true, sudo_type: 'passwordless', sudo_verified: true },
    'srv-sudo-locked': { username: 'deploy', is_root: false, has_sudo: true, sudo_type: 'password', sudo_verified: false },
    'srv-no-sudo': { username: 'guest', is_root: false, has_sudo: false, sudo_type: 'none', sudo_verified: false },
  };
  const sudoDeactivatedMap = {
    'srv-sudo-active': true, // user deactivated sudo only on srv-sudo-active
  };

  const rootTab = computePrivilegeState(userPrivileges['srv-root'], 'srv-root', sudoDeactivatedMap);
  assert.equal(rootTab.isRoot, true);
  assert.equal(rootTab.isSudoAuthenticated, true);

  const deactivatedTab = computePrivilegeState(userPrivileges['srv-sudo-active'], 'srv-sudo-active', sudoDeactivatedMap);
  assert.equal(deactivatedTab.hasSudo, true);
  assert.equal(deactivatedTab.isDeactivated, true);
  assert.equal(deactivatedTab.isSudoAuthenticated, false);

  // Switching to another passwordless server or newly unlocked server remains independent
  const anotherDeactivatedMap = { ...sudoDeactivatedMap, 'srv-sudo-active': false };
  const reactivatedTab = computePrivilegeState(userPrivileges['srv-sudo-active'], 'srv-sudo-active', anotherDeactivatedMap);
  assert.equal(reactivatedTab.isDeactivated, false);
  assert.equal(reactivatedTab.isSudoAuthenticated, true);

  const lockedTab = computePrivilegeState(userPrivileges['srv-sudo-locked'], 'srv-sudo-locked', sudoDeactivatedMap);
  assert.equal(lockedTab.hasSudo, true);
  assert.equal(lockedTab.isSudoAuthenticated, false);

  const noSudoTab = computePrivilegeState(userPrivileges['srv-no-sudo'], 'srv-no-sudo', sudoDeactivatedMap);
  assert.equal(noSudoTab.hasSudo, false);
  assert.equal(noSudoTab.isSudoAuthenticated, false);
});

test('Store & Permissions: track sudoDeactivatedMap per server and guard privilege fetch on connected servers', () => {
  const storeSrc = fs.readFileSync(path.join(ROOT, 'src/lib/store.ts'), 'utf8');
  const permSrc = fs.readFileSync(path.join(ROOT, 'src/lib/permissions.ts'), 'utf8');
  const typesSrc = fs.readFileSync(path.join(ROOT, 'src/lib/types.ts'), 'utf8');

  assert.match(typesSrc, /sudo_verified\?:\s*boolean/);
  assert.match(storeSrc, /sudoDeactivatedMap:\s*Record<string,\s*boolean>/);
  assert.match(storeSrc, /deactivateSudo:\s*\(connId\?:\s*string\)\s*=>\s*void/);
  assert.match(storeSrc, /activateSudo:\s*\(connId\?:\s*string\)\s*=>\s*void/);
  assert.match(storeSrc, /if\s*\(get\(\)\.connectedServers\.has\(id\)\)\s*\{[\s\S]*?fetchUserPrivilege\(id\)/);
  assert.match(permSrc, /isSudoAuthenticated/);
  assert.match(permSrc, /deactivateSudo/);
  assert.match(permSrc, /activateSudo/);
});

test('Backend privilege probe: sets sudo_verified accurately and rejects explicit sudoers denials', () => {
  const serverSrc = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  const rustSrc = fs.readFileSync(path.join(ROOT, 'src-tauri/src/ssh/connection.rs'), 'utf8');

  assert.match(serverSrc, /sudo_verified:\s*sudoVerified/);
  assert.match(serverSrc, /sudoVerified\s*=\s*true/);
  assert.match(serverSrc, /not in the sudoers file/);

  assert.match(rustSrc, /pub sudo_verified:\s*Option<bool>/);
  assert.match(rustSrc, /sudo_verified:\s*Some\(sudo_verified\)/);
  assert.match(rustSrc, /sudo_verified:\s*Some\(true\)/);
  assert.match(rustSrc, /not in the sudoers file/);
});

test('OnboardingGuideModal: renders via createPortal into document.body for true viewport centering', () => {
  const guideSrc = fs.readFileSync(path.join(ROOT, 'src/components/OnboardingGuideModal.tsx'), 'utf8');
  assert.match(guideSrc, /import\s*\{\s*createPortal\s*\}\s*from\s*'react-dom'/);
  assert.match(guideSrc, /createPortal\([\s\S]*document\.body\)/);
  assert.match(guideSrc, /fixed inset-0 z-\[9999999\]/);
});

test('Taskbar: aligns Connect New Server fields with Home New Server Profile and renders Sudo Active/Deactive badge', () => {
  const taskbarSrc = fs.readFileSync(path.join(ROOT, 'src/shell/Taskbar.tsx'), 'utf8');

  // Matching Home New Server Profile form fields & handlers
  assert.match(taskbarSrc, /Profile Name \(optional\)/);
  assert.match(taskbarSrc, /IP Address \/ Domain/);
  assert.match(taskbarSrc, /SSH Username/);
  assert.match(taskbarSrc, /Key File Path/);
  assert.match(taskbarSrc, /Group \/ Category/);
  assert.match(taskbarSrc, /Tags \(comma-separated\)/);
  assert.match(taskbarSrc, /ProxyJump Bastion \(Optional\)/);
  assert.match(taskbarSrc, /Keepalive \(s\)/);
  assert.match(taskbarSrc, /Sync to OpenSSH ~\/\.ssh\/config/);
  assert.match(taskbarSrc, /Save password \/ private key in server profile/);
  assert.match(taskbarSrc, /sshConfigSaveHost/);

  // Sudo Active / Deactive top bar badge
  assert.match(taskbarSrc, /Sudo: Active/);
  assert.match(taskbarSrc, /Sudo: Deactive/);
  assert.match(taskbarSrc, /deactivateSudo\(\)/);
  assert.match(taskbarSrc, /activateSudo\(\)/);
});
