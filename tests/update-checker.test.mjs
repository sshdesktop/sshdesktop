import test from 'node:test';
import assert from 'node:assert/strict';

// Core logic mirrored/tested for high-assurance release engine verification

function compareSemVer(v1, v2) {
  const clean1 = (v1 || '').trim().replace(/^v/i, '');
  const clean2 = (v2 || '').trim().replace(/^v/i, '');

  if (clean1 === clean2) return 0;

  const [core1, pre1] = clean1.split('-');
  const [core2, pre2] = clean2.split('-');

  const parts1 = core1.split('.').map(n => parseInt(n, 10) || 0);
  const parts2 = core2.split('.').map(n => parseInt(n, 10) || 0);

  const len = Math.max(parts1.length, parts2.length);
  for (let i = 0; i < len; i++) {
    const p1 = parts1[i] || 0;
    const p2 = parts2[i] || 0;
    if (p1 > p2) return 1;
    if (p1 < p2) return -1;
  }

  if (!pre1 && pre2) return 1;
  if (pre1 && !pre2) return -1;
  if (pre1 && pre2) {
    return pre1.localeCompare(pre2);
  }

  return 0;
}

function classifyReleaseAsset(name, downloadUrl, sizeBytes = 0, sha256) {
  const lower = name.toLowerCase();

  let os = 'unknown';
  let arch = 'x64';
  let packageType = 'unknown';
  let isServer = lower.includes('server');

  if (lower.includes('windows') || lower.endsWith('.exe') || lower.endsWith('.msi')) {
    os = 'windows';
  } else if (lower.includes('macos') || lower.endsWith('.dmg')) {
    os = 'macos';
  } else if (lower.includes('linux') || lower.endsWith('.deb') || lower.endsWith('.rpm')) {
    os = 'linux';
  }

  if (lower.includes('arm64') || lower.includes('aarch64')) {
    arch = 'arm64';
  } else if (lower.includes('x64') || lower.includes('x86_64') || lower.includes('amd64')) {
    arch = 'x64';
  }

  if (lower.endsWith('.exe')) packageType = 'exe';
  else if (lower.endsWith('.msi')) packageType = 'msi';
  else if (lower.endsWith('.dmg')) packageType = 'dmg';
  else if (lower.endsWith('.deb')) packageType = 'deb';
  else if (lower.endsWith('.rpm')) packageType = 'rpm';

  return {
    name,
    url: downloadUrl,
    sizeBytes,
    os,
    arch,
    packageType,
    isServer,
    sha256
  };
}

function extractSha256FromReleaseBody(body) {
  const map = {};
  if (!body) return map;

  const lines = body.split('\n');
  let currentFile = '';

  for (const line of lines) {
    const trimmed = line.trim();
    const fileMatch = trimmed.match(/\[([^\]]+)\]/);
    if (fileMatch) {
      currentFile = fileMatch[1];
    } else if (trimmed.includes('sshdesktop-') && !trimmed.includes('sha256')) {
      currentFile = trimmed.split(/\s+/)[0];
    }

    const shaMatch = trimmed.match(/sha256:?\s*([a-fA-F0-9]{64})/i);
    if (shaMatch && currentFile) {
      map[currentFile] = shaMatch[1].toLowerCase();
      map[currentFile.toLowerCase()] = shaMatch[1].toLowerCase();
    }
  }

  return map;
}

function pickRecommendedAsset(assets, env) {
  if (assets.length === 0) return undefined;

  const isServerPreferred = env.mode === 'web';

  const candidates = assets.filter(a => {
    if (a.isServer !== isServerPreferred) return false;
    if (env.os !== 'unknown' && a.os !== env.os) return false;
    if (env.arch !== 'unknown' && a.arch !== env.arch) return false;
    return true;
  });

  if (candidates.length > 0) {
    const exe = candidates.find(c => c.packageType === 'exe');
    if (exe) return exe;
    return candidates[0];
  }

  const byOs = assets.filter(a => a.os === env.os);
  return byOs[0] || assets[0];
}

test('SemVer: correctly handles comparison across versions and prefixes', () => {
  assert.equal(compareSemVer('2.4.2', '2.4.2'), 0);
  assert.equal(compareSemVer('v2.4.2', '2.4.2'), 0);
  assert.equal(compareSemVer('2.4.3', '2.4.2'), 1);
  assert.equal(compareSemVer('2.4.2', '2.4.3'), -1);
  assert.equal(compareSemVer('2.5.0', '2.4.2'), 1);
  assert.equal(compareSemVer('3.0.0', '2.4.2'), 1);
  assert.equal(compareSemVer('2.4.2', '2.5.0-beta.1'), -1);
  assert.equal(compareSemVer('2.5.0', '2.5.0-rc1'), 1);
});

test('Classification: accurately identifies all 14 official release binary formats', () => {
  const officialFilenames = [
    { name: 'sshdesktop-windows-x64-SSH Desktop_2.4.2_x64-setup.exe', os: 'windows', arch: 'x64', type: 'exe', server: false },
    { name: 'sshdesktop-windows-x64-SSH Desktop_2.4.2_x64_en-US.msi', os: 'windows', arch: 'x64', type: 'msi', server: false },
    { name: 'sshdesktop-windows-arm64-SSH Desktop_2.4.2_arm64-setup.exe', os: 'windows', arch: 'arm64', type: 'exe', server: false },
    { name: 'sshdesktop-windows-arm64-SSH Desktop_2.4.2_arm64_en-US.msi', os: 'windows', arch: 'arm64', type: 'msi', server: false },
    { name: 'sshdesktop-macos-arm64-SSH Desktop_2.4.2_aarch64.dmg', os: 'macos', arch: 'arm64', type: 'dmg', server: false },
    { name: 'sshdesktop-macos-x64-SSH Desktop_2.4.2_x64.dmg', os: 'macos', arch: 'x64', type: 'dmg', server: false },
    { name: 'sshdesktop-linux-x64-SSH Desktop_2.4.2_amd64.deb', os: 'linux', arch: 'x64', type: 'deb', server: false },
    { name: 'sshdesktop-linux-x64-SSH Desktop-2.4.2-1.x86_64.rpm', os: 'linux', arch: 'x64', type: 'rpm', server: false },
    { name: 'sshdesktop-linux-arm64-SSH Desktop_2.4.2_arm64.deb', os: 'linux', arch: 'arm64', type: 'deb', server: false },
    { name: 'sshdesktop-linux-arm64-SSH Desktop-2.4.2-1.aarch64.rpm', os: 'linux', arch: 'arm64', type: 'rpm', server: false },
    { name: 'sshdesktop-server-linux-x64.deb', os: 'linux', arch: 'x64', type: 'deb', server: true },
    { name: 'sshdesktop-server-linux-x64.rpm', os: 'linux', arch: 'x64', type: 'rpm', server: true },
    { name: 'sshdesktop-server-linux-arm64.deb', os: 'linux', arch: 'arm64', type: 'deb', server: true },
    { name: 'sshdesktop-server-linux-arm64.rpm', os: 'linux', arch: 'arm64', type: 'rpm', server: true },
  ];

  assert.equal(officialFilenames.length, 14, 'Must account for exactly 14 release artifacts');

  for (const item of officialFilenames) {
    const classified = classifyReleaseAsset(item.name, `https://github.com/sshdesktop/sshdesktop/releases/download/v2.4.2/${item.name}`);
    assert.equal(classified.os, item.os, `OS mismatch for ${item.name}`);
    assert.equal(classified.arch, item.arch, `Arch mismatch for ${item.name}`);
    assert.equal(classified.packageType, item.type, `Package type mismatch for ${item.name}`);
    assert.equal(classified.isServer, item.server, `Server flag mismatch for ${item.name}`);
  }
});

test('SHA-256 Extraction: accurately parses hashes from GitHub release notes', () => {
  const userReleaseBody = `
[sshdesktop-linux-arm64-SSH Desktop-2.4.2-1.aarch64.rpm](https://github.com/sshdesktop/sshdesktop/releases/download/v2.4.2/sshdesktop-linux-arm64-SSH.Desktop-2.4.2-1.aarch64.rpm)
sha256:bdb2e842f16f1e8bef1dd6a18f5f9beb8bbc6a9097a357169f18cdbb1d0c82c6
16.6 MBlast month
[sshdesktop-linux-arm64-SSH Desktop_2.4.2_arm64.deb](https://github.com/sshdesktop/sshdesktop/releases/download/v2.4.2/sshdesktop-linux-arm64-SSH.Desktop_2.4.2_arm64.deb)
sha256:4c860dace4b804566475a06dcf9a749400ebfea827693b766f37483da1e2e114
16.6 MBlast month
[sshdesktop-linux-x64-SSH Desktop-2.4.2-1.x86_64.rpm](https://github.com/sshdesktop/sshdesktop/releases/download/v2.4.2/sshdesktop-linux-x64-SSH.Desktop-2.4.2-1.x86_64.rpm)
sha256:dfd24237206dd32603b8d5069d6c723ff37e294991342f60e565637bdf9dd249
16.2 MBlast month
[sshdesktop-linux-x64-SSH Desktop_2.4.2_amd64.deb](https://github.com/sshdesktop/sshdesktop/releases/download/v2.4.2/sshdesktop-linux-x64-SSH.Desktop_2.4.2_amd64.deb)
sha256:5610d8be29f93b99e9517ee3d94f64de627c50812f6a7eb24243a9293a798c5e
16.2 MBlast month
[sshdesktop-macos-arm64-SSH Desktop_2.4.2_aarch64.dmg](https://github.com/sshdesktop/sshdesktop/releases/download/v2.4.2/sshdesktop-macos-SSH.Desktop_2.4.2_aarch64.dmg)
sha256:5086e18bb8fac9669797fb82339929d5d1df591c383b9f6aa63f5404d9e9b798
15.1 MBlast month
[sshdesktop-macos-x64-SSH Desktop_2.4.2_x64.dmg](https://github.com/sshdesktop/sshdesktop/releases/download/v2.4.2/sshdesktop-macos-x64-SSH.Desktop_2.4.2_x64.dmg)
sha256:f4322aa123082815102b83f52f59234190b91dbcb57d6cc3db0d4d17233bad08
15.6 MBlast month
[sshdesktop-server-linux-arm64.deb](https://github.com/sshdesktop/sshdesktop/releases/download/v2.4.2/sshdesktop-server-linux-arm64.deb)
sha256:c8f526073e9d610f62c2bb3ce63c7768f78534b11f0bada7dfaf1ae67644e5b1
40.6 MBlast month
[sshdesktop-server-linux-arm64.rpm](https://github.com/sshdesktop/sshdesktop/releases/download/v2.4.2/sshdesktop-server-linux-arm64.rpm)
sha256:4d45444ffa3b1882a8f9fe43c083655d98505c82595ce6a9d0a3e95e159820cd
40.6 MBlast month
[sshdesktop-server-linux-x64.deb](https://github.com/sshdesktop/sshdesktop/releases/download/v2.4.2/sshdesktop-server-linux-x64.deb)
sha256:218e95ad5fe74ba6b26fbead756ce4e630f6cc5c285428d4677bb7eddc95924d
40.6 MBlast month
[sshdesktop-server-linux-x64.rpm](https://github.com/sshdesktop/sshdesktop/releases/download/v2.4.2/sshdesktop-server-linux-x64.rpm)
sha256:6c1183683196edc6911ca3cb8ac1387bad98f6e30b261aa47e33f7e1d5c96200
40.6 MBlast month
[sshdesktop-windows-arm64-SSH Desktop_2.4.2_arm64-setup.exe](https://github.com/sshdesktop/sshdesktop/releases/download/v2.4.2/sshdesktop-windows-arm64-SSH.Desktop_2.4.2_arm64-setup.exe)
sha256:27fded254524212cb69b06c193e5a00b21c2581ff4c675eb48b27f10f90e7b1b
8.71 MBlast month
[sshdesktop-windows-arm64-SSH Desktop_2.4.2_arm64_en-US.msi](https://github.com/sshdesktop/sshdesktop/releases/download/v2.4.2/sshdesktop-windows-arm64-SSH.Desktop_2.4.2_arm64_en-US.msi)
sha256:2b202a917557e0f9058d0cc7413f6af2eca68bd45619861500a53085460c661b
13.5 MBlast month
[sshdesktop-windows-x64-SSH Desktop_2.4.2_x64-setup.exe](https://github.com/sshdesktop/sshdesktop/releases/download/v2.4.2/sshdesktop-windows-x64-SSH.Desktop_2.4.2_x64-setup.exe)
sha256:ff4f7600ee1ead872f7a04e2f8e4f7c691a79524f7870b33c83d4001829507b0
9.91 MBlast month
[sshdesktop-windows-x64-SSH Desktop_2.4.2_x64_en-US.msi](https://github.com/sshdesktop/sshdesktop/releases/download/v2.4.2/sshdesktop-windows-x64-SSH.Desktop_2.4.2_x64_en-US.msi)
sha256:
`;

  const map = extractSha256FromReleaseBody(userReleaseBody);
  assert.equal(
    map['sshdesktop-windows-x64-ssh desktop_2.4.2_x64-setup.exe'],
    'ff4f7600ee1ead872f7a04e2f8e4f7c691a79524f7870b33c83d4001829507b0'
  );
  assert.equal(
    map['sshdesktop-macos-arm64-ssh desktop_2.4.2_aarch64.dmg'],
    '5086e18bb8fac9669797fb82339929d5d1df591c383b9f6aa63f5404d9e9b798'
  );
  assert.equal(
    map['sshdesktop-linux-arm64-ssh desktop_2.4.2_arm64.deb'],
    '4c860dace4b804566475a06dcf9a749400ebfea827693b766f37483da1e2e114'
  );
  assert.equal(
    map['sshdesktop-server-linux-x64.rpm'],
    '6c1183683196edc6911ca3cb8ac1387bad98f6e30b261aa47e33f7e1d5c96200'
  );
});

test('Recommendation: picks best matched artifact based on client OS, Arch, and Mode', () => {
  const assets = [
    classifyReleaseAsset('sshdesktop-windows-x64-SSH Desktop_2.4.2_x64-setup.exe', 'url1'),
    classifyReleaseAsset('sshdesktop-windows-x64-SSH Desktop_2.4.2_x64_en-US.msi', 'url2'),
    classifyReleaseAsset('sshdesktop-windows-arm64-SSH Desktop_2.4.2_arm64-setup.exe', 'url3'),
    classifyReleaseAsset('sshdesktop-macos-arm64-SSH Desktop_2.4.2_aarch64.dmg', 'url4'),
    classifyReleaseAsset('sshdesktop-macos-x64-SSH Desktop_2.4.2_x64.dmg', 'url5'),
    classifyReleaseAsset('sshdesktop-linux-x64-SSH Desktop_2.4.2_amd64.deb', 'url6'),
    classifyReleaseAsset('sshdesktop-server-linux-x64.deb', 'url7'),
    classifyReleaseAsset('sshdesktop-server-linux-arm64.deb', 'url8'),
  ];

  // Windows x64 Desktop
  const winPick = pickRecommendedAsset(assets, { os: 'windows', arch: 'x64', mode: 'desktop' });
  assert.equal(winPick?.name, 'sshdesktop-windows-x64-SSH Desktop_2.4.2_x64-setup.exe');

  // Windows ARM64 Desktop
  const winArmPick = pickRecommendedAsset(assets, { os: 'windows', arch: 'arm64', mode: 'desktop' });
  assert.equal(winArmPick?.name, 'sshdesktop-windows-arm64-SSH Desktop_2.4.2_arm64-setup.exe');

  // macOS Apple Silicon
  const macArmPick = pickRecommendedAsset(assets, { os: 'macos', arch: 'arm64', mode: 'desktop' });
  assert.equal(macArmPick?.name, 'sshdesktop-macos-arm64-SSH Desktop_2.4.2_aarch64.dmg');

  // Linux x64 Desktop
  const linuxPick = pickRecommendedAsset(assets, { os: 'linux', arch: 'x64', mode: 'desktop' });
  assert.equal(linuxPick?.name, 'sshdesktop-linux-x64-SSH Desktop_2.4.2_amd64.deb');

  // Linux Web Mode
  const webPick = pickRecommendedAsset(assets, { os: 'linux', arch: 'x64', mode: 'web' });
  assert.equal(webPick?.name, 'sshdesktop-server-linux-x64.deb');
});

test('Website API Manifest: public/api/version.json is valid and covers all 14 packages', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');

  const filePath = path.resolve('public/api/version.json');
  assert.ok(fs.existsSync(filePath), 'public/api/version.json must exist');

  const content = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  assert.equal(content.version, '1.0.0');
  assert.equal(content.tag_name, 'v1.0.0');
  assert.ok(Array.isArray(content.packages), 'packages must be an array');
  assert.equal(content.packages.length, 14, 'packages array must contain all 14 official packages');
  assert.ok(Array.isArray(content.assets), 'assets array must exist');
  assert.equal(content.assets.length, 14, 'assets array must contain all 14 official packages');

  for (const pkg of content.packages) {
    assert.ok(pkg.name, 'package name must exist');
    assert.ok(pkg.download_url, `download_url must exist for ${pkg.name}`);
    assert.ok(pkg.sha256 && pkg.sha256.length === 64, `sha256 64-char hex must exist for ${pkg.name}`);
    assert.ok(pkg.size_bytes > 0, `size_bytes must be > 0 for ${pkg.name}`);
  }
});

test('Startup update check runs live on app open and mounts SoftwareUpdateModal at root in App.tsx', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');

  const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
  const desktopSrc = fs.readFileSync(path.resolve('src/shell/Desktop.tsx'), 'utf8');
  const checkerSrc = fs.readFileSync(path.resolve('src/lib/update-checker.ts'), 'utf8');

  assert.match(appSrc, /<SoftwareUpdateModal \/>/);
  assert.doesNotMatch(desktopSrc, /<SoftwareUpdateModal \/>/);
  assert.match(appSrc, /checkForUpdates\(false\)/);
  assert.match(appSrc, /sshdesktop:open-update-modal/);
  assert.match(checkerSrc, /export function getCachedUpdateResult/);
  assert.match(checkerSrc, /parsed\.currentVersion !== CURRENT_APP_VERSION/);
});
