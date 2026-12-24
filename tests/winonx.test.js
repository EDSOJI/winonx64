'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { WineEngine, detectWineEnvironment } = require('../src/core/wineEngine');
const { BottleStore } = require('../src/core/bottleStore');
const { WinOnXService } = require('../src/core/winonxService');
const { createBridgeServer } = require('../src/server/bridgeServer');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function createFakeWineToolchain(binDir) {
  fs.mkdirSync(binDir, { recursive: true });

  const wine64Script = `#!/usr/bin/env bash
if [ "$1" = "--version" ]; then
  echo "wine-9.0 (WinOnX Test Stub)"
  exit 0
fi
echo "STUB_WINE_PREFIX=$WINEPREFIX"
echo "STUB_WINE_ARCH=$WINEARCH"
echo "STUB_WINE_ARGS=$*"
if [ "$1" = "sleep_app" ] || [[ "$*" == *"sleep_test.exe"* ]]; then
  sleep 2
fi
exit 0
`;
  const winebootScript = `#!/usr/bin/env bash
mkdir -p "$WINEPREFIX/drive_c/windows"
touch "$WINEPREFIX/system.reg" "$WINEPREFIX/user.reg"
echo "wineboot completed for $WINEPREFIX"
exit 0
`;
  const wineserverScript = `#!/usr/bin/env bash
echo "wineserver $*"
exit 0
`;

  for (const [name, content] of [
    ['wine64', wine64Script],
    ['wine', wine64Script],
    ['wineboot', winebootScript],
    ['wineserver', wineserverScript],
  ]) {
    const filePath = path.join(binDir, name);
    fs.writeFileSync(filePath, content, { mode: 0o755 });
  }

  return path.join(binDir, 'wine64');
}

test('WineEngine detects custom wine64 toolchain and builds accurate launch commands', async () => {
  const tmpDir = makeTempDir('winonx-engine-');
  const fakeBinDir = path.join(tmpDir, 'fake-wine');
  const fakeWine64 = createFakeWineToolchain(fakeBinDir);

  try {
    const env = detectWineEnvironment(fakeWine64);
    assert.equal(env.available, true);
    assert.equal(env.wine64Bin, fakeWine64);
    assert.match(env.version, /wine-9\.0/);
    assert.ok(env.winebootBin.endsWith('wineboot'));
    assert.ok(env.wineserverBin.endsWith('wineserver'));

    const engine = new WineEngine({ customWinePath: fakeWine64 });
    const bottle = {
      id: 'b123456',
      name: 'Work Bottle',
      arch: 'win64',
      prefixPath: path.join(tmpDir, 'prefix'),
      settings: {
        windowsVersion: 'win10',
        enableMono: true,
        allowHostRootZ: false,
        virtualDesktop: false,
        esync: true,
      },
      drives: [],
    };

    const msiCmd = engine.buildLaunchCommand(bottle, { targetPath: '/tmp/installer.msi' });
    assert.equal(msiCmd.command, fakeWine64);
    assert.deepEqual(msiCmd.args, ['msiexec', '/i', '/tmp/installer.msi']);

    const batCmd = engine.buildLaunchCommand(bottle, { targetPath: '/tmp/run.bat', args: '--quiet' });
    assert.deepEqual(batCmd.args, ['cmd', '/c', '/tmp/run.bat', '--quiet']);

    const desktopCmd = engine.buildLaunchCommand(bottle, {
      targetPath: '/tmp/game.exe',
      virtualDesktop: true,
      desktopResolution: '1920x1080',
    });
    assert.equal(desktopCmd.args[0], 'explorer');
    assert.match(desktopCmd.args[1], /^\/desktop=WinOnX_b12345,1920x1080$/);
    assert.equal(desktopCmd.args[2], '/tmp/game.exe');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('BottleStore manages bottles, sandboxed drives, executable scanning, cloning, and app pinning', async () => {
  const tmpDir = makeTempDir('winonx-store-');
  const fakeWine64 = createFakeWineToolchain(path.join(tmpDir, 'fake-wine'));
  const sharedHostDir = path.join(tmpDir, 'host-projects');
  fs.mkdirSync(sharedHostDir, { recursive: true });

  try {
    const engine = new WineEngine({ customWinePath: fakeWine64 });
    const store = new BottleStore({ dataDir: path.join(tmpDir, 'data'), engine });

    const bottle = await store.createBottle({
      name: 'Productivity Lab',
      preset: 'productivity',
    });

    assert.equal(bottle.arch, 'win64');
    assert.equal(bottle.status.prefixReady, true);
    assert.equal(bottle.status.registryInitialized, true);

    // Sandbox: Z: must NOT exist by default
    const dosDevices = path.join(bottle.prefixPath, 'dosdevices');
    assert.equal(fs.existsSync(path.join(dosDevices, 'c:')), true);
    assert.equal(fs.existsSync(path.join(dosDevices, 'z:')), false);

    // Mount custom host folder on E:
    const mounted = store.addDriveMount(bottle.id, {
      letter: 'E',
      label: 'Projects',
      hostPath: sharedHostDir,
    });
    assert.equal(mounted.drives.length, 1);
    assert.equal(fs.readlinkSync(path.join(dosDevices, 'e:')), sharedHostDir);

    // Reject reserved drive letters
    assert.throws(() => {
      store.addDriveMount(bottle.id, { letter: 'C', hostPath: sharedHostDir });
    }, /between D and Y/i);

    // Seed fake installed Windows executables and scan
    const appDir = path.join(bottle.prefixPath, 'drive_c', 'Program Files', 'NotepadPlus');
    fs.mkdirSync(appDir, { recursive: true });
    const mainExe = path.join(appDir, 'notepad++.exe');
    const uninsExe = path.join(appDir, 'unins000.exe');
    fs.writeFileSync(mainExe, 'MZ');
    fs.writeFileSync(uninsExe, 'MZ');

    const scanned = engine.scanBottleExecutables(bottle);
    assert.equal(scanned.length, 1);
    assert.equal(scanned[0].fileName, 'notepad++.exe');

    // Pin app & verify deduplication + update
    const pinned = store.addApp(bottle.id, { name: 'Notepad++', exePath: mainExe, args: '-multiInst' });
    assert.equal(pinned.name, 'Notepad++');
    const updatedApp = store.updateApp(bottle.id, pinned.id, { name: 'Notepad++ 64' });
    assert.equal(updatedApp.name, 'Notepad++ 64');

    // Clone bottle & verify app path rewritten to cloned prefix
    const cloned = await store.cloneBottle(bottle.id, 'Productivity Backup');
    assert.equal(cloned.apps.length, 1);
    assert.ok(cloned.apps[0].exePath.startsWith(cloned.prefixPath));

    // Unmount E: and verify symlink removed
    store.removeDriveMount(bottle.id, 'E');
    assert.equal(fs.existsSync(path.join(dosDevices, 'e:')), false);

    // Delete original bottle and verify directory removed
    await store.deleteBottle(bottle.id);
    assert.equal(fs.existsSync(bottle.prefixPath), false);
    assert.equal(store.listBottles().length, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Bridge HTTP API boots, runs executables via WineEngine, and streams logs cleanly', async () => {
  const tmpDir = makeTempDir('winonx-api-');
  const fakeWine64 = createFakeWineToolchain(path.join(tmpDir, 'fake-wine'));
  const service = new WinOnXService({
    dataDir: path.join(tmpDir, 'data'),
    customWinePath: fakeWine64,
  });

  const { server } = createBridgeServer({ service });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  async function api(action, payload = {}) {
    const res = await fetch(`${baseUrl}/api/${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return res.json();
  }

  try {
    const boot = await api('bootstrap');
    assert.equal(boot.ok, true);
    assert.equal(boot.data.bottles.length, 1);
    assert.equal(boot.data.wine.available, true);

    const bottleId = boot.data.bottles[0].id;
    const dummyExe = path.join(tmpDir, 'hello.exe');
    fs.writeFileSync(dummyExe, 'MZ');

    const runRes = await api('runExecutable', {
      bottleId,
      options: {
        targetPath: dummyExe,
        name: 'Hello Win64',
        pinToBottle: true,
      },
    });
    assert.equal(runRes.ok, true);
    assert.equal(runRes.data.app.name, 'Hello Win64');
    assert.ok(runRes.data.process.pid > 0);

    // Wait briefly for stub process to flush output and exit
    await new Promise((r) => setTimeout(r, 150));

    const logs = service.getLogs(bottleId);
    assert.ok(logs.some((l) => l.message.includes('STUB_WINE_ARCH=win64')));

    // Verify bottle creation, app pinning, config update, and deletion over HTTP API
    const created = await api('createBottle', {
      name: 'Office & .NET',
      preset: 'dotnet',
    });
    assert.equal(created.ok, true);
    assert.equal(created.data.name, 'Office & .NET');

    const pinned = await api('addApp', {
      bottleId: created.data.id,
      appInput: { name: 'Notepad++ 64', exePath: dummyExe },
    });
    assert.equal(pinned.ok, true);
    assert.equal(pinned.data.app.name, 'Notepad++ 64');

    const cfgRes = await api('updateConfig', { patch: { theme: 'dark' } });
    assert.equal(cfgRes.ok, true);
    assert.equal(cfgRes.data.config.theme, 'dark');

    const delRes = await api('deleteBottle', { bottleId: created.data.id });
    assert.equal(delRes.ok, true);
    assert.equal(delRes.data.deleted, true);

    // Verify static UI & favicon serve cleanly
    const htmlRes = await fetch(`${baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(html, /WinOnX 64/);

    const favRes = await fetch(`${baseUrl}/favicon.ico`);
    assert.equal(favRes.status, 204);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
