'use strict';

const path = require('path');
const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const { WinOnXService } = require('../core/winonxService');

let mainWindow = null;
let service = null;

function broadcast(type, data) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('winonx:event', { type, data });
  }
}

function registerIpcHandlers() {
  const wrap = (channel, fn) => {
    ipcMain.handle(channel, async (_event, ...args) => {
      try {
        const result = await fn(...args);
        return { ok: true, data: result };
      } catch (err) {
        return { ok: false, error: err.message || String(err), code: err.code || 'ERR' };
      }
    });
  };

  wrap('winonx:bootstrap', () => service.init());
  wrap('winonx:refreshWine', () => service.refreshWineEnvironment());
  wrap('winonx:updateConfig', (patch) => service.updateConfig(patch));
  wrap('winonx:createBottle', (input) => service.createBottle(input));
  wrap('winonx:updateBottle', (bottleId, patch) => service.updateBottle(bottleId, patch));
  wrap('winonx:cloneBottle', (bottleId, newName) => service.cloneBottle(bottleId, newName));
  wrap('winonx:deleteBottle', (bottleId) => service.deleteBottle(bottleId));
  wrap('winonx:initializeBottle', (bottleId) => service.initializeBottlePrefix(bottleId));
  wrap('winonx:rebootBottle', (bottleId) => service.rebootBottle(bottleId));
  wrap('winonx:killBottle', (bottleId) => service.killBottle(bottleId));
  wrap('winonx:addDriveMount', (bottleId, mount) => service.addDriveMount(bottleId, mount));
  wrap('winonx:removeDriveMount', (bottleId, letter) => service.removeDriveMount(bottleId, letter));
  wrap('winonx:scanBottleApps', (bottleId) => service.scanBottleApps(bottleId));
  wrap('winonx:addApp', (bottleId, appInput) => service.addApp(bottleId, appInput));
  wrap('winonx:updateApp', (bottleId, appId, patch) => service.updateApp(bottleId, appId, patch));
  wrap('winonx:removeApp', (bottleId, appId) => service.removeApp(bottleId, appId));
  wrap('winonx:launchApp', (bottleId, appId) => service.launchApp(bottleId, appId));
  wrap('winonx:runExecutable', (bottleId, options) => service.runExecutable(bottleId, options));
  wrap('winonx:launchUtility', (bottleId, utilityId) => service.launchUtility(bottleId, utilityId));
  wrap('winonx:installRuntime', (bottleId, componentId) => service.installRuntime(bottleId, componentId));
  wrap('winonx:stopProcess', (runId) => service.stopProcess(runId));
  wrap('winonx:clearLogs', (bottleId) => service.clearLogs(bottleId));

  wrap('winonx:openDriveC', async (bottleId) => {
    const driveC = service.getDriveCPath(bottleId);
    const err = await shell.openPath(driveC);
    if (err) throw new Error(err);
    return { opened: driveC };
  });

  wrap('winonx:pickExecutable', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Windows Installer or Application (.exe / .msi)',
      properties: ['openFile'],
      filters: [
        { name: 'Windows Executables', extensions: ['exe', 'msi', 'bat', 'cmd'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    });
    return { canceled: res.canceled, filePath: res.filePaths[0] || null };
  });

  wrap('winonx:pickFolder', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Host Folder to Mount as Windows Drive',
      properties: ['openDirectory', 'createDirectory'],
    });
    return { canceled: res.canceled, folderPath: res.filePaths[0] || null };
  });

  wrap('winonx:pickWineBinary', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Wine 64-bit Binary (wine64 or wine)',
      properties: ['openFile'],
    });
    return { canceled: res.canceled, filePath: res.filePaths[0] || null };
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 940,
    minHeight: 620,
    title: 'WinOnX 64',
    icon: path.join(__dirname, '..', '..', 'assets', 'icon.png'),
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: process.platform === 'darwin' ? { x: 16, y: 16 } : undefined,
    backgroundColor: '#F4F5F7',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  service = new WinOnXService();
  await service.init();

  service.engine.on('log', (entry) => broadcast('log', entry));
  service.engine.on('logs:cleared', (data) => broadcast('logs:cleared', data));
  service.engine.on('process:started', (proc) => broadcast('process:started', proc));
  service.engine.on('process:exited', (proc) => broadcast('process:exited', proc));

  registerIpcHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
