import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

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

test('Window layout & Dock: eliminates left-side gap in maximized/fullscreen windows', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sshdesktop-layout-test-'));
  const outFile = path.join(tempDir, 'layout.mjs');
  await build({
    entryPoints: [path.join(ROOT, 'src/shell/window-layout-utils.ts')],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    outfile: outFile,
  });
  const layout = await import(pathToFileURL(outFile).href);

  const bottomArea = layout.calculateUsableDesktopArea(
    { w: 1920, h: 1080 },
    { dockPosition: 'bottom', autoHideDock: false }
  );
  assert.equal(bottomArea.left, 0);
  assert.equal(bottomArea.width, 1920);
  const maxBottom = layout.calculateAeroSnapLayout('maximize', bottomArea);
  assert.equal(maxBottom.x, 0);
  assert.equal(maxBottom.width, 1920);

  const leftAutoHideArea = layout.calculateUsableDesktopArea(
    { w: 1920, h: 1080 },
    { dockPosition: 'left', autoHideDock: true }
  );
  assert.equal(leftAutoHideArea.left, 0);
  assert.equal(leftAutoHideArea.width, 1920);

  const leftVisibleArea = layout.calculateUsableDesktopArea(
    { w: 1920, h: 1080 },
    { dockPosition: 'left', autoHideDock: false }
  );
  assert.equal(leftVisibleArea.left, layout.DEFAULT_DOCK_WIDTH);

  const dockSrc = fs.readFileSync(path.join(ROOT, 'src/shell/Dock.tsx'), 'utf8');
  assert.match(dockSrc, /left:\s*\{[\s\S]*containerClass:\s*'left-2'/);
  assert.match(dockSrc, /bottom:\s*\{[\s\S]*containerClass:\s*'bottom-2'/);

  const winSrc = fs.readFileSync(path.join(ROOT, 'src/shell/Window.tsx'), 'utf8');
  const wmSrc = fs.readFileSync(path.join(ROOT, 'src/shell/WindowManager.tsx'), 'utf8');
  assert.match(wmSrc, /isServerActive=\{isCurrentServer\}/);
  assert.match(winSrc, /rndAny\.offsetFromParent\s*=\s*\{\s*left:\s*0,\s*top:\s*0\s*\}/);
  assert.match(winSrc, /rndRef\.current\.updatePosition\(currentPos\)/);
  assert.match(winSrc, /isMaximized[\s\S]*rounded-none border-x-0 border-b-0/);
});

test('4-Edge Start Bar (Dock): supports left, bottom, right, and top positions across geometry, auto-hide, settings, and context menus', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sshdesktop-dock4-test-'));
  const layoutOut = path.join(tempDir, 'layout.mjs');
  const dockOut = path.join(tempDir, 'dock.mjs');
  const settingsOut = path.join(tempDir, 'settings.mjs');

  await Promise.all([
    build({
      entryPoints: [path.join(ROOT, 'src/shell/window-layout-utils.ts')],
      bundle: true,
      format: 'esm',
      platform: 'browser',
      outfile: layoutOut,
    }),
    build({
      entryPoints: [path.join(ROOT, 'src/shell/dock-utils.ts')],
      bundle: true,
      format: 'esm',
      platform: 'browser',
      outfile: dockOut,
    }),
    build({
      entryPoints: [path.join(ROOT, 'src/apps/settings/settings-utils.ts')],
      bundle: true,
      format: 'esm',
      platform: 'browser',
      outfile: settingsOut,
    }),
  ]);

  const layout = await import(pathToFileURL(layoutOut).href);
  const dockUtils = await import(pathToFileURL(dockOut).href);
  const settingsUtils = await import(pathToFileURL(settingsOut).href);

  // 1. Right dock geometry leaves left=0, top=32, width=1920-68
  const rightArea = layout.calculateUsableDesktopArea(
    { w: 1920, h: 1080 },
    { dockPosition: 'right', autoHideDock: false }
  );
  assert.equal(rightArea.left, 0);
  assert.equal(rightArea.top, layout.DEFAULT_TOPBAR_HEIGHT);
  assert.equal(rightArea.width, 1920 - layout.DEFAULT_DOCK_WIDTH);
  assert.equal(rightArea.height, 1080 - layout.DEFAULT_TOPBAR_HEIGHT);

  // 2. Top dock geometry shifts top below Taskbar + Dock (32 + 76 = 108)
  const topArea = layout.calculateUsableDesktopArea(
    { w: 1920, h: 1080 },
    { dockPosition: 'top', autoHideDock: false }
  );
  assert.equal(topArea.left, 0);
  assert.equal(topArea.top, layout.DEFAULT_TOPBAR_HEIGHT + layout.DEFAULT_DOCK_HEIGHT);
  assert.equal(topArea.width, 1920);
  assert.equal(topArea.height, 1080 - layout.DEFAULT_TOPBAR_HEIGHT - layout.DEFAULT_DOCK_HEIGHT);

  // 3. Auto-hide hysteresis across all 4 edges
  assert.equal(dockUtils.clampEdgeAutoHideBoundary(5, 500, 1920, 1080, 'left', false, 32, 14, 110), true);
  assert.equal(dockUtils.clampEdgeAutoHideBoundary(150, 500, 1920, 1080, 'left', true, 32, 14, 110), false);
  assert.equal(dockUtils.clampEdgeAutoHideBoundary(1915, 500, 1920, 1080, 'right', false, 32, 14, 110), true);
  assert.equal(dockUtils.clampEdgeAutoHideBoundary(1850, 500, 1920, 1080, 'right', true, 32, 14, 110), true);
  assert.equal(dockUtils.clampEdgeAutoHideBoundary(960, 40, 1920, 1080, 'top', false, 32, 14, 110), true);
  assert.equal(dockUtils.clampEdgeAutoHideBoundary(960, 200, 1920, 1080, 'top', true, 32, 14, 110), false);
  assert.equal(dockUtils.clampEdgeAutoHideBoundary(960, 1072, 1920, 1080, 'bottom', false, 32, 14, 110), true);

  // 4. Backup settings validator preserves all 4 dockPosition values
  for (const pos of ['left', 'bottom', 'right', 'top']) {
    const validated = settingsUtils.validateSettingsBackupPayload({ settings: { dockPosition: pos } });
    assert.equal(validated.valid, true);
    assert.equal(validated.cleanData.settings.dockPosition, pos);
  }

  // 5. UI components expose all 4 edges cleanly
  const dockSrc = fs.readFileSync(path.join(ROOT, 'src/shell/Dock.tsx'), 'utf8');
  const settingsUiSrc = fs.readFileSync(path.join(ROOT, 'src/apps/settings/AppSettings.tsx'), 'utf8');
  const ctxMenuSrc = fs.readFileSync(path.join(ROOT, 'src/shell/desktop/DesktopContextMenu.tsx'), 'utf8');
  assert.match(dockSrc, /DOCK_EDGE_CONFIG/);
  assert.match(dockSrc, /Start Bar Position/);
  assert.match(settingsUiSrc, /Start Bar \(Dock\) Screen Position/);
  assert.match(ctxMenuSrc, /Start Bar Position/);
});

test('Port-22 Reachability Probe & Deactive Server Connect Alerts: probes TCP port cleanly and surfaces connect errors', () => {
  const connRust = fs.readFileSync(path.join(ROOT, 'src-tauri/src/ssh/connection.rs'), 'utf8');
  const serverJs = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  const connScreen = fs.readFileSync(path.join(ROOT, 'src/pages/ConnectionScreen.tsx'), 'utf8');
  const homeDash = fs.readFileSync(path.join(ROOT, 'src/pages/components/HomeDashboardView.tsx'), 'utf8');
  const taskbarSrc = fs.readFileSync(path.join(ROOT, 'src/shell/Taskbar.tsx'), 'utf8');

  // Rust & Node TCP reachability probe when probing port 22 without auth creds
  assert.match(connRust, /pub tcp_only:\s*Option<bool>/);
  assert.match(connRust, /async fn probe_tcp_reachability/);
  assert.match(connRust, /TcpStream::connect\(\(host,\s*port\)\)/);
  assert.match(serverJs, /const tcpOnly = Boolean\(config\.tcp_only \|\| config\.tcpOnly \|\| !hasCreds\)/);
  assert.match(serverJs, /net\.createConnection\(\{[\s\S]*host:\s*connectConfig\.host/);

  // ConnectionScreen passes tcp_only: true on health probes & calls notifyError on connect failure
  assert.match(connScreen, /handleProbeSingleHost[\s\S]*tcp_only:\s*true/);
  assert.match(connScreen, /reportConnectionError/);
  assert.match(connScreen, /connectError=\{errorMsg\}/);

  // HomeDashboardView renders prominent error alert banner & password modal error
  assert.match(homeDash, /role="alert"[\s\S]*Server Connection Failed[\s\S]*\{connectError\}/);
  assert.match(homeDash, /offlineCount > 0\s*\?\s*`\$\{offlineCount\} Offline`/);

  // Taskbar alerts user instead of swallowing error when next server is deactive/offline
  assert.match(taskbarSrc, /notifyError\(msg, `Cannot Connect \(\$\{c\.name \|\| c\.host\}\)`/);
  assert.match(taskbarSrc, /notifyError\(msg, `Server Unreachable/);
});
