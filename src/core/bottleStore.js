'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const BOTTLE_PRESETS = {
  productivity: {
    id: 'productivity',
    name: 'Productivity (64-bit)',
    description: 'Balanced Windows 10 64-bit environment with Mono (.NET) and sandboxed folder access.',
    arch: 'win64',
    settings: {
      windowsVersion: 'win10',
      enableMono: true,
      enableGecko: true,
      allowHostRootZ: false,
      dpi: 96,
      virtualDesktop: false,
      desktopResolution: '1440x900',
      esync: true,
      metalHud: false,
      debugLevel: '-all',
      dllOverrides: '',
      customEnv: {},
    },
  },
  dotnet: {
    id: 'dotnet',
    name: '.NET & Business Apps',
    description: 'Windows 10 64-bit preconfigured with Wine Mono and crisp HiDPI scaling for enterprise tools.',
    arch: 'win64',
    settings: {
      windowsVersion: 'win10',
      enableMono: true,
      enableGecko: true,
      allowHostRootZ: false,
      dpi: 120,
      virtualDesktop: false,
      desktopResolution: '1440x900',
      esync: true,
      metalHud: false,
      debugLevel: '-all',
      dllOverrides: '',
      customEnv: {},
    },
  },
  legacy: {
    id: 'legacy',
    name: 'Legacy 32-bit (Windows 7)',
    description: 'Classic 32-bit prefix tuned for older Windows utilities and installers.',
    arch: 'win32',
    settings: {
      windowsVersion: 'win7',
      enableMono: true,
      enableGecko: false,
      allowHostRootZ: false,
      dpi: 96,
      virtualDesktop: true,
      desktopResolution: '1280x800',
      esync: false,
      metalHud: false,
      debugLevel: '-all',
      dllOverrides: '',
      customEnv: {},
    },
  },
  gaming: {
    id: 'gaming',
    name: 'DirectX & Fullscreen',
    description: 'Windows 11 64-bit with ESync enabled and fullscreen virtual desktop support.',
    arch: 'win64',
    settings: {
      windowsVersion: 'win11',
      enableMono: true,
      enableGecko: false,
      allowHostRootZ: false,
      dpi: 96,
      virtualDesktop: true,
      desktopResolution: '1920x1080',
      esync: true,
      metalHud: false,
      debugLevel: '-all',
      dllOverrides: '',
      customEnv: {},
    },
  },
};

const APP_ACCENT_COLORS = [
  '#2563EB',
  '#0D9488',
  '#D97706',
  '#DC2626',
  '#0284C7',
  '#059669',
  '#4F46E5',
  '#475569',
];

function slugify(input) {
  return String(input || 'bottle')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36) || 'bottle';
}

function getDefaultDataDir() {
  if (process.env.WINONX64_HOME) {
    return path.resolve(process.env.WINONX64_HOME);
  }
  return path.join(os.homedir(), '.winonx64');
}

function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

class BottleStore {
  constructor(options = {}) {
    this.dataDir = path.resolve(options.dataDir || getDefaultDataDir());
    this.bottlesDir = path.join(this.dataDir, 'bottles');
    this.configPath = path.join(this.dataDir, 'config.json');
    this.indexPath = path.join(this.dataDir, 'bottles.json');
    this.engine = options.engine || null;

    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.mkdirSync(this.bottlesDir, { recursive: true });

    this.config = this._loadConfig();
    this.bottles = this._loadBottles();
  }

  _loadConfig() {
    const defaults = {
      customWinePath: '',
      theme: 'light',
      defaultArch: 'win64',
      defaultWindowsVersion: 'win10',
      autoScanAfterInstaller: true,
    };
    const loaded = readJsonSafe(this.configPath, {});
    const merged = { ...defaults, ...loaded };
    writeJsonAtomic(this.configPath, merged);
    return merged;
  }

  _loadBottles() {
    const raw = readJsonSafe(this.indexPath, null);
    if (Array.isArray(raw)) {
      return raw;
    }
    return [];
  }

  _saveBottles() {
    writeJsonAtomic(this.indexPath, this.bottles);
  }

  getConfig() {
    return { ...this.config };
  }

  updateConfig(patch = {}) {
    this.config = {
      ...this.config,
      ...patch,
    };
    writeJsonAtomic(this.configPath, this.config);
    if (this.engine && 'customWinePath' in patch) {
      this.engine.setCustomWinePath(this.config.customWinePath);
    }
    return this.getConfig();
  }

  listBottles() {
    return this.bottles.map((b) => this._enrichBottle(b));
  }

  getBottle(bottleId) {
    const found = this.bottles.find((b) => b.id === bottleId);
    return found ? this._enrichBottle(found) : null;
  }

  _enrichBottle(bottle) {
    const driveCExists = fs.existsSync(path.join(bottle.prefixPath, 'drive_c'));
    const registryExists = fs.existsSync(path.join(bottle.prefixPath, 'system.reg'));
    const liveDrives = this.engine ? this.engine.inspectBottleDrives(bottle) : [];
    const runningProcesses = this.engine ? this.engine.getRunningProcesses(bottle.id) : [];

    return {
      ...bottle,
      status: {
        prefixReady: driveCExists,
        registryInitialized: registryExists,
        runningCount: runningProcesses.length,
        runningProcesses,
      },
      liveDrives,
    };
  }

  async ensureDefaultBottle() {
    if (this.bottles.length > 0) return this.listBottles();
    const docsPath = path.join(os.homedir(), 'Documents');
    const defaultDrives = fs.existsSync(docsPath)
      ? [{ id: crypto.randomUUID(), letter: 'D', label: 'Host Documents', hostPath: docsPath }]
      : [];

    await this.createBottle({
      name: 'Main Windows 10 (64-bit)',
      preset: 'productivity',
      drives: defaultDrives,
      skipWineInit: true,
    });
    return this.listBottles();
  }

  async createBottle(input = {}) {
    const name = String(input.name || '').trim();
    if (!name) {
      throw new Error('Bottle name is required.');
    }

    const preset = BOTTLE_PRESETS[input.preset] || BOTTLE_PRESETS.productivity;
    const id = crypto.randomUUID();
    const folderName = `${slugify(name)}-${id.slice(0, 6)}`;
    const prefixPath = path.join(this.bottlesDir, folderName);

    const arch = input.arch === 'win32' || input.arch === 'win64'
      ? input.arch
      : preset.arch;

    const settings = {
      ...preset.settings,
      ...(input.settings || {}),
    };
    if (input.windowsVersion) {
      settings.windowsVersion = input.windowsVersion;
    }

    const drives = Array.isArray(input.drives)
      ? input.drives.map((d) => ({
          id: d.id || crypto.randomUUID(),
          letter: String(d.letter || 'D').toUpperCase().replace(/:$/, ''),
          label: d.label || path.basename(d.hostPath || 'Folder'),
          hostPath: path.resolve(d.hostPath),
        }))
      : [];

    const now = new Date().toISOString();
    const bottle = {
      id,
      name,
      preset: preset.id,
      arch,
      prefixPath,
      createdAt: now,
      updatedAt: now,
      settings,
      drives,
      apps: [],
    };

    this.bottles.push(bottle);
    this._saveBottles();
    writeJsonAtomic(path.join(prefixPath, 'winonx-bottle.json'), bottle);

    if (this.engine) {
      if (input.skipWineInit) {
        this.engine.ensurePrefixSkeleton(bottle);
      } else {
        await this.engine.initializeBottle(bottle);
      }
    }

    return this._enrichBottle(bottle);
  }

  async updateBottle(bottleId, patch = {}) {
    const idx = this.bottles.findIndex((b) => b.id === bottleId);
    if (idx === -1) throw new Error('Bottle not found.');

    const current = this.bottles[idx];
    const updated = {
      ...current,
      name: patch.name !== undefined ? String(patch.name).trim() || current.name : current.name,
      settings: patch.settings
        ? { ...current.settings, ...patch.settings }
        : current.settings,
      drives: Array.isArray(patch.drives) ? patch.drives : current.drives,
      updatedAt: new Date().toISOString(),
    };

    this.bottles[idx] = updated;
    this._saveBottles();
    writeJsonAtomic(path.join(updated.prefixPath, 'winonx-bottle.json'), updated);

    if (this.engine) {
      await this.engine.applyBottleSettings(updated);
    }

    return this._enrichBottle(updated);
  }

  async cloneBottle(bottleId, newName) {
    const source = this.bottles.find((b) => b.id === bottleId);
    if (!source) throw new Error('Source bottle not found.');

    const targetName = String(newName || `${source.name} Copy`).trim();
    const id = crypto.randomUUID();
    const folderName = `${slugify(targetName)}-${id.slice(0, 6)}`;
    const targetPrefix = path.join(this.bottlesDir, folderName);

    fs.cpSync(source.prefixPath, targetPrefix, { recursive: true, verbatimSymlinks: true });

    const now = new Date().toISOString();
    const clonedApps = source.apps.map((app) => ({
      ...app,
      id: crypto.randomUUID(),
      exePath: app.exePath.startsWith(source.prefixPath)
        ? path.join(targetPrefix, path.relative(source.prefixPath, app.exePath))
        : app.exePath,
    }));

    const cloned = {
      ...source,
      id,
      name: targetName,
      prefixPath: targetPrefix,
      createdAt: now,
      updatedAt: now,
      settings: { ...source.settings },
      drives: source.drives.map((d) => ({ ...d, id: crypto.randomUUID() })),
      apps: clonedApps,
    };

    this.bottles.push(cloned);
    this._saveBottles();
    writeJsonAtomic(path.join(targetPrefix, 'winonx-bottle.json'), cloned);

    if (this.engine) {
      this.engine.syncBottleDrives(cloned);
    }

    return this._enrichBottle(cloned);
  }

  async deleteBottle(bottleId) {
    const idx = this.bottles.findIndex((b) => b.id === bottleId);
    if (idx === -1) throw new Error('Bottle not found.');
    const [removed] = this.bottles.splice(idx, 1);

    if (this.engine) {
      await this.engine.killBottleProcesses(removed);
    }

    this._saveBottles();
    if (removed.prefixPath && removed.prefixPath.startsWith(this.bottlesDir)) {
      fs.rmSync(removed.prefixPath, { recursive: true, force: true });
    }
    return { deleted: true, id: bottleId };
  }

  addDriveMount(bottleId, mountInput = {}) {
    const bottle = this.bottles.find((b) => b.id === bottleId);
    if (!bottle) throw new Error('Bottle not found.');

    const letter = String(mountInput.letter || '').trim().toUpperCase().replace(/:$/, '');
    if (!/^[D-Y]$/.test(letter)) {
      throw new Error('Drive letter must be between D and Y (C: and Z: are reserved).');
    }

    const hostPath = String(mountInput.hostPath || '').trim();
    if (!hostPath) {
      throw new Error('Host folder path is required.');
    }
    const resolved = path.resolve(hostPath);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
      throw new Error(`Host folder does not exist: ${resolved}`);
    }

    // Replace existing letter if present
    bottle.drives = bottle.drives.filter((d) => d.letter.toUpperCase() !== letter);
    const mount = {
      id: crypto.randomUUID(),
      letter,
      label: String(mountInput.label || path.basename(resolved) || `Drive ${letter}:`).trim(),
      hostPath: resolved,
    };
    bottle.drives.push(mount);
    bottle.drives.sort((a, b) => a.letter.localeCompare(b.letter));
    bottle.updatedAt = new Date().toISOString();

    this._saveBottles();
    writeJsonAtomic(path.join(bottle.prefixPath, 'winonx-bottle.json'), bottle);
    if (this.engine) {
      this.engine.syncBottleDrives(bottle);
    }
    return this._enrichBottle(bottle);
  }

  removeDriveMount(bottleId, letter) {
    const bottle = this.bottles.find((b) => b.id === bottleId);
    if (!bottle) throw new Error('Bottle not found.');

    const cleanLetter = String(letter || '').trim().toUpperCase().replace(/:$/, '');
    bottle.drives = bottle.drives.filter((d) => d.letter.toUpperCase() !== cleanLetter);
    bottle.updatedAt = new Date().toISOString();

    this._saveBottles();
    writeJsonAtomic(path.join(bottle.prefixPath, 'winonx-bottle.json'), bottle);
    if (this.engine) {
      this.engine.syncBottleDrives(bottle);
    }
    return this._enrichBottle(bottle);
  }

  addApp(bottleId, appInput = {}) {
    const bottle = this.bottles.find((b) => b.id === bottleId);
    if (!bottle) throw new Error('Bottle not found.');

    const exePath = String(appInput.exePath || '').trim();
    if (!exePath) throw new Error('Executable path (.exe or .msi) is required.');

    const resolvedExe = path.resolve(exePath);
    const defaultName = path.basename(resolvedExe, path.extname(resolvedExe))
      .replace(/[_-]+/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());

    const existing = bottle.apps.find((a) => path.resolve(a.exePath) === resolvedExe);
    if (existing) {
      return this.updateApp(bottleId, existing.id, appInput);
    }

    const app = {
      id: crypto.randomUUID(),
      name: String(appInput.name || defaultName).trim() || defaultName,
      exePath: resolvedExe,
      args: String(appInput.args || '').trim(),
      workingDir: appInput.workingDir ? path.resolve(appInput.workingDir) : '',
      virtualDesktop: typeof appInput.virtualDesktop === 'boolean' ? appInput.virtualDesktop : null,
      env: appInput.env && typeof appInput.env === 'object' ? appInput.env : {},
      accentColor: appInput.accentColor || APP_ACCENT_COLORS[bottle.apps.length % APP_ACCENT_COLORS.length],
      addedAt: new Date().toISOString(),
      lastLaunchedAt: null,
      launchCount: 0,
    };

    bottle.apps.push(app);
    bottle.updatedAt = new Date().toISOString();
    this._saveBottles();
    writeJsonAtomic(path.join(bottle.prefixPath, 'winonx-bottle.json'), bottle);
    return app;
  }

  updateApp(bottleId, appId, patch = {}) {
    const bottle = this.bottles.find((b) => b.id === bottleId);
    if (!bottle) throw new Error('Bottle not found.');

    const idx = bottle.apps.findIndex((a) => a.id === appId);
    if (idx === -1) throw new Error('Application not found.');

    const current = bottle.apps[idx];
    const updated = {
      ...current,
      name: patch.name !== undefined ? String(patch.name).trim() || current.name : current.name,
      exePath: patch.exePath !== undefined ? path.resolve(String(patch.exePath).trim()) : current.exePath,
      args: patch.args !== undefined ? String(patch.args).trim() : current.args,
      workingDir: patch.workingDir !== undefined ? (patch.workingDir ? path.resolve(patch.workingDir) : '') : current.workingDir,
      virtualDesktop: patch.virtualDesktop !== undefined ? patch.virtualDesktop : current.virtualDesktop,
      env: patch.env !== undefined && typeof patch.env === 'object' ? patch.env : current.env,
      accentColor: patch.accentColor || current.accentColor,
    };

    bottle.apps[idx] = updated;
    bottle.updatedAt = new Date().toISOString();
    this._saveBottles();
    writeJsonAtomic(path.join(bottle.prefixPath, 'winonx-bottle.json'), bottle);
    return updated;
  }

  recordAppLaunch(bottleId, appId) {
    const bottle = this.bottles.find((b) => b.id === bottleId);
    if (!bottle) return null;
    const app = bottle.apps.find((a) => a.id === appId);
    if (!app) return null;
    app.lastLaunchedAt = new Date().toISOString();
    app.launchCount = (app.launchCount || 0) + 1;
    this._saveBottles();
    return app;
  }

  removeApp(bottleId, appId) {
    const bottle = this.bottles.find((b) => b.id === bottleId);
    if (!bottle) throw new Error('Bottle not found.');
    const before = bottle.apps.length;
    bottle.apps = bottle.apps.filter((a) => a.id !== appId);
    if (bottle.apps.length === before) throw new Error('Application not found.');
    bottle.updatedAt = new Date().toISOString();
    this._saveBottles();
    writeJsonAtomic(path.join(bottle.prefixPath, 'winonx-bottle.json'), bottle);
    return { removed: true, appId };
  }
}

module.exports = {
  BottleStore,
  BOTTLE_PRESETS,
  APP_ACCENT_COLORS,
  getDefaultDataDir,
};
