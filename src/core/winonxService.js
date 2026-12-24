'use strict';

const fs = require('fs');
const path = require('path');
const { WineEngine, WINDOWS_VERSIONS, BUILTIN_UTILITIES, RUNTIME_COMPONENTS } = require('./wineEngine');
const { BottleStore, BOTTLE_PRESETS, APP_ACCENT_COLORS } = require('./bottleStore');

class WinOnXService {
  constructor(options = {}) {
    this.engine = new WineEngine({ customWinePath: options.customWinePath || '' });
    this.store = new BottleStore({
      dataDir: options.dataDir,
      engine: this.engine,
    });
    const cfg = this.store.getConfig();
    if (cfg.customWinePath) {
      this.engine.setCustomWinePath(cfg.customWinePath);
    }
  }

  async init() {
    await this.store.ensureDefaultBottle();
    return this.getBootstrapState();
  }

  getBootstrapState() {
    return {
      appVersion: '1.0.0',
      config: this.store.getConfig(),
      wine: this.engine.getEnvironment(),
      bottles: this.store.listBottles(),
      processes: this.engine.getRunningProcesses(),
      logs: this.engine.getLogs(null, 200),
      metadata: {
        presets: Object.values(BOTTLE_PRESETS),
        windowsVersions: Object.values(WINDOWS_VERSIONS),
        utilities: BUILTIN_UTILITIES,
        runtimes: RUNTIME_COMPONENTS,
        accentColors: APP_ACCENT_COLORS,
      },
    };
  }

  refreshWineEnvironment() {
    return this.engine.getEnvironment(true);
  }

  updateConfig(patch) {
    const config = this.store.updateConfig(patch);
    return {
      config,
      wine: this.engine.getEnvironment(true),
    };
  }

  listBottles() {
    return this.store.listBottles();
  }

  getBottle(bottleId) {
    return this.store.getBottle(bottleId);
  }

  async createBottle(input) {
    return this.store.createBottle(input);
  }

  async updateBottle(bottleId, patch) {
    return this.store.updateBottle(bottleId, patch);
  }

  async cloneBottle(bottleId, newName) {
    return this.store.cloneBottle(bottleId, newName);
  }

  async deleteBottle(bottleId) {
    return this.store.deleteBottle(bottleId);
  }

  addDriveMount(bottleId, mount) {
    return this.store.addDriveMount(bottleId, mount);
  }

  removeDriveMount(bottleId, letter) {
    return this.store.removeDriveMount(bottleId, letter);
  }

  addApp(bottleId, appInput) {
    const app = this.store.addApp(bottleId, appInput);
    return { app, bottle: this.store.getBottle(bottleId) };
  }

  updateApp(bottleId, appId, patch) {
    const app = this.store.updateApp(bottleId, appId, patch);
    return { app, bottle: this.store.getBottle(bottleId) };
  }

  removeApp(bottleId, appId) {
    const res = this.store.removeApp(bottleId, appId);
    return { ...res, bottle: this.store.getBottle(bottleId) };
  }

  scanBottleApps(bottleId) {
    const bottle = this.store.getBottle(bottleId);
    if (!bottle) throw new Error('Bottle not found.');
    const existingSet = new Set(bottle.apps.map((a) => path.resolve(a.exePath)));
    const found = this.engine.scanBottleExecutables(bottle).map((candidate) => ({
      ...candidate,
      alreadyPinned: existingSet.has(path.resolve(candidate.exePath)),
    }));
    return { bottleId, candidates: found };
  }

  launchApp(bottleId, appId) {
    const bottle = this.store.getBottle(bottleId);
    if (!bottle) throw new Error('Bottle not found.');
    const app = bottle.apps.find((a) => a.id === appId);
    if (!app) throw new Error('Application not found.');
    const proc = this.engine.launchExecutable(bottle, {
      appId: app.id,
      label: app.name,
      targetPath: app.exePath,
      args: app.args,
      workingDir: app.workingDir,
      virtualDesktop: app.virtualDesktop,
      env: app.env,
    });
    this.store.recordAppLaunch(bottleId, appId);
    return { process: proc, bottle: this.store.getBottle(bottleId) };
  }

  runExecutable(bottleId, options = {}) {
    const bottle = this.store.getBottle(bottleId);
    if (!bottle) throw new Error('Bottle not found.');

    let addedApp = null;
    if (options.pinToBottle && options.targetPath) {
      addedApp = this.store.addApp(bottleId, {
        name: options.name || undefined,
        exePath: options.targetPath,
        args: options.args || '',
        workingDir: options.workingDir || '',
      });
    }

    const proc = this.engine.launchExecutable(bottle, {
      appId: addedApp ? addedApp.id : null,
      label: options.name || path.basename(options.targetPath || 'Installer'),
      targetPath: options.targetPath,
      args: options.args || '',
      workingDir: options.workingDir || '',
      virtualDesktop: options.virtualDesktop,
      env: options.env || {},
    });

    if (addedApp) {
      this.store.recordAppLaunch(bottleId, addedApp.id);
    }

    return {
      process: proc,
      app: addedApp,
      bottle: this.store.getBottle(bottleId),
    };
  }

  launchUtility(bottleId, utilityId) {
    const bottle = this.store.getBottle(bottleId);
    if (!bottle) throw new Error('Bottle not found.');
    const util = BUILTIN_UTILITIES.find((u) => u.id === utilityId);
    if (!util) throw new Error(`Unknown Windows utility: ${utilityId}`);
    const proc = this.engine.launchExecutable(bottle, {
      isUtility: true,
      label: util.name,
      targetPath: util.exe,
    });
    return { process: proc };
  }

  installRuntime(bottleId, componentId) {
    const bottle = this.store.getBottle(bottleId);
    if (!bottle) throw new Error('Bottle not found.');
    const proc = this.engine.installRuntimeComponent(bottle, componentId);
    return { process: proc };
  }

  async initializeBottlePrefix(bottleId) {
    const bottle = this.store.getBottle(bottleId);
    if (!bottle) throw new Error('Bottle not found.');
    const result = await this.engine.initializeBottle(bottle);
    return { result, bottle: this.store.getBottle(bottleId) };
  }

  async rebootBottle(bottleId) {
    const bottle = this.store.getBottle(bottleId);
    if (!bottle) throw new Error('Bottle not found.');
    return this.engine.rebootBottle(bottle);
  }

  async killBottle(bottleId) {
    const bottle = this.store.getBottle(bottleId);
    if (!bottle) throw new Error('Bottle not found.');
    await this.engine.killBottleProcesses(bottle);
    return { killed: true, bottle: this.store.getBottle(bottleId) };
  }

  stopProcess(runId) {
    return { stopped: this.engine.stopProcess(runId), runId };
  }

  getLogs(bottleId = null) {
    return this.engine.getLogs(bottleId, 300);
  }

  clearLogs(bottleId = null) {
    this.engine.clearLogs(bottleId);
    return { cleared: true };
  }

  getDriveCPath(bottleId) {
    const bottle = this.store.getBottle(bottleId);
    if (!bottle) throw new Error('Bottle not found.');
    const driveC = path.join(bottle.prefixPath, 'drive_c');
    fs.mkdirSync(driveC, { recursive: true });
    return driveC;
  }
}

module.exports = {
  WinOnXService,
};
