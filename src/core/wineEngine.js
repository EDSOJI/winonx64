'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');
const { EventEmitter } = require('events');

const WINDOWS_VERSIONS = {
  win11: {
    id: 'win11',
    label: 'Windows 11',
    ntVersion: '10.0',
    buildNumber: '22621',
    productName: 'Microsoft Windows 11',
    csdVersion: '',
    major: 10,
    minor: 0,
  },
  win10: {
    id: 'win10',
    label: 'Windows 10',
    ntVersion: '10.0',
    buildNumber: '19045',
    productName: 'Microsoft Windows 10',
    csdVersion: '',
    major: 10,
    minor: 0,
  },
  win81: {
    id: 'win81',
    label: 'Windows 8.1',
    ntVersion: '6.3',
    buildNumber: '9600',
    productName: 'Microsoft Windows 8.1',
    csdVersion: '',
    major: 6,
    minor: 3,
  },
  win7: {
    id: 'win7',
    label: 'Windows 7',
    ntVersion: '6.1',
    buildNumber: '7601',
    productName: 'Microsoft Windows 7',
    csdVersion: 'Service Pack 1',
    major: 6,
    minor: 1,
  },
  winxp: {
    id: 'winxp',
    label: 'Windows XP',
    ntVersion: '5.1',
    buildNumber: '2600',
    productName: 'Microsoft Windows XP',
    csdVersion: 'Service Pack 3',
    major: 5,
    minor: 1,
  },
};

const BUILTIN_UTILITIES = [
  { id: 'winecfg', name: 'Wine Configuration', exe: 'winecfg', description: 'Configure Windows version, libraries, audio, and graphics' },
  { id: 'explorer', name: 'Windows Explorer', exe: 'explorer', description: 'Browse virtual C: drive and mounted folders' },
  { id: 'cmd', name: 'Command Prompt', exe: 'cmd', description: 'Open Windows cmd.exe terminal inside this bottle' },
  { id: 'notepad', name: 'Notepad', exe: 'notepad', description: 'Lightweight Windows text editor' },
  { id: 'regedit', name: 'Registry Editor', exe: 'regedit', description: 'Inspect and modify the Windows registry' },
  { id: 'control', name: 'Control Panel', exe: 'control', description: 'Windows Control Panel applets' },
  { id: 'taskmgr', name: 'Task Manager', exe: 'taskmgr', description: 'View running Windows processes inside Wine' },
  { id: 'uninstaller', name: 'Add/Remove Programs', exe: 'uninstaller', description: 'Uninstall installed Windows software' },
];

const RUNTIME_COMPONENTS = [
  { id: 'mono', name: 'Wine Mono (.NET)', verb: 'mono', description: 'Open-source .NET Framework runtime required by C# / .NET apps' },
  { id: 'gecko', name: 'Wine Gecko (HTML)', verb: 'gecko', description: 'Embedded web rendering engine for apps using MSHTML / IE controls' },
  { id: 'corefonts', name: 'MS Core Fonts', verb: 'corefonts', description: 'Arial, Times New Roman, Verdana, Courier New, and Tahoma fonts' },
  { id: 'vcrun2019', name: 'Visual C++ 2015–2022', verb: 'vcrun2019', description: 'Microsoft Visual C++ Redistributable runtime libraries' },
  { id: 'dotnet48', name: '.NET Framework 4.8', verb: 'dotnet48', description: 'Official Microsoft .NET Framework 4.8 via Winetricks' },
  { id: 'dxvk', name: 'DXVK (DirectX → Vulkan)', verb: 'dxvk', description: 'Hardware-accelerated Direct3D 9/10/11 translation layer' },
];

const IGNORED_EXE_PATTERNS = [
  /^unins\d*\.exe$/i,
  /^uninstall.*\.exe$/i,
  /^setup.*\.exe$/i,
  /^install.*\.exe$/i,
  /^update(r)?.*\.exe$/i,
  /^crash(reporter|handler|sender).*\.exe$/i,
  /^vc_redist.*\.exe$/i,
  /^elevate.*\.exe$/i,
  /^helper.*\.exe$/i,
  /^msiexec\.exe$/i,
  /^regsvr32\.exe$/i,
];

function isExecutableFile(filePath) {
  if (!filePath) return false;
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return false;
    fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function getCandidateBinDirs(customWinePath) {
  const dirs = [];
  if (customWinePath) {
    try {
      const stat = fs.statSync(customWinePath);
      dirs.push(stat.isDirectory() ? customWinePath : path.dirname(customWinePath));
    } catch {
      dirs.push(path.dirname(customWinePath));
    }
  }

  const envPath = process.env.PATH || '';
  for (const segment of envPath.split(path.delimiter)) {
    if (segment) dirs.push(segment);
  }

  if (process.platform === 'darwin') {
    const home = os.homedir();
    dirs.push(
      '/opt/homebrew/bin',
      '/usr/local/bin',
      '/Applications/Wine Stable.app/Contents/Resources/wine/bin',
      '/Applications/Wine Devel.app/Contents/Resources/wine/bin',
      '/Applications/Wine Staging.app/Contents/Resources/wine/bin',
      '/Applications/CrossOver.app/Contents/SharedSupport/CrossOver/bin',
      path.join(home, 'Library/Application Support/com.isaacmarovitz.Whisky/Libraries/Wine/bin')
    );
  } else {
    dirs.push(
      '/usr/bin',
      '/usr/local/bin',
      '/opt/wine-stable/bin',
      '/opt/wine-staging/bin',
      '/opt/wine-devel/bin'
    );
  }

  return [...new Set(dirs)];
}

function findBinaryInDirs(names, dirs) {
  for (const dir of dirs) {
    for (const name of names) {
      const full = path.join(dir, name);
      if (isExecutableFile(full)) {
        return full;
      }
    }
  }
  return null;
}

function probeVersion(binPath) {
  if (!binPath) return null;
  try {
    const out = execFileSync(binPath, ['--version'], {
      timeout: 3000,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return out.trim() || null;
  } catch {
    return null;
  }
}

function checkRosetta2() {
  if (process.platform !== 'darwin' || process.arch !== 'arm64') {
    return null;
  }
  try {
    execFileSync('arch', ['-x86_64', '/usr/bin/true'], {
      timeout: 2000,
      stdio: 'ignore',
    });
    return true;
  } catch {
    return false;
  }
}

function detectWineEnvironment(customWinePath = '') {
  const dirs = getCandidateBinDirs(customWinePath);

  let wine64Bin = null;
  let wineBin = null;

  if (customWinePath && isExecutableFile(customWinePath)) {
    wineBin = customWinePath;
    if (path.basename(customWinePath).includes('64')) {
      wine64Bin = customWinePath;
    }
  }

  if (!wine64Bin) {
    wine64Bin = findBinaryInDirs(['wine64'], dirs);
  }
  if (!wineBin) {
    wineBin = findBinaryInDirs(['wine', 'wine64'], dirs);
  }

  const primaryBin = wine64Bin || wineBin;
  const binDir = primaryBin ? path.dirname(primaryBin) : null;
  const searchDirs = binDir ? [binDir, ...dirs] : dirs;

  const winebootBin = findBinaryInDirs(['wineboot'], searchDirs);
  const wineserverBin = findBinaryInDirs(['wineserver'], searchDirs);
  const winecfgBin = findBinaryInDirs(['winecfg'], searchDirs);
  const winetricksBin = findBinaryInDirs(['winetricks'], searchDirs);
  const version = probeVersion(primaryBin);

  return {
    available: Boolean(primaryBin),
    primaryBin,
    wineBin: wineBin || wine64Bin,
    wine64Bin: wine64Bin || wineBin,
    winebootBin,
    wineserverBin,
    winecfgBin,
    winetricksBin,
    binDir,
    version,
    platform: process.platform,
    arch: process.arch,
    isAppleSilicon: process.platform === 'darwin' && process.arch === 'arm64',
    rosettaAvailable: checkRosetta2(),
    installGuides: {
      darwin: [
        {
          title: 'Homebrew (Recommended for macOS)',
          commands: [
            'brew install --cask --no-quarantine wine-stable',
            'brew install winetricks',
          ],
          note: 'On Apple Silicon (M1–M4), install Rosetta 2 first with: softwareupdate --install-rosetta',
        },
      ],
      linux: [
        {
          title: 'Ubuntu / Debian',
          commands: [
            'sudo dpkg --add-architecture i386',
            'sudo apt update && sudo apt install -y wine64 wine32 winetricks',
          ],
          note: 'Provides 64-bit and 32-bit Windows compatibility.',
        },
        {
          title: 'Fedora / Arch Linux',
          commands: [
            '# Fedora: sudo dnf install wine winetricks',
            '# Arch:   sudo pacman -S wine wine-mono wine-gecko winetricks',
          ],
          note: 'Enable multilib on Arch for 32-bit Windows software.',
        },
      ],
    },
  };
}

class WineEngine extends EventEmitter {
  constructor(options = {}) {
    super();
    this.customWinePath = options.customWinePath || '';
    this.activeProcesses = new Map();
    this.logs = [];
    this.maxLogEntries = options.maxLogEntries || 1000;
    this._wineInfoCache = null;
  }

  getEnvironment(forceRefresh = false) {
    if (!this._wineInfoCache || forceRefresh) {
      this._wineInfoCache = detectWineEnvironment(this.customWinePath);
    }
    return this._wineInfoCache;
  }

  setCustomWinePath(customPath) {
    this.customWinePath = customPath || '';
    return this.getEnvironment(true);
  }

  appendLog(entry) {
    const record = {
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      level: entry.level || 'info',
      bottleId: entry.bottleId || null,
      runId: entry.runId || null,
      source: entry.source || 'engine',
      message: String(entry.message || ''),
    };
    this.logs.push(record);
    if (this.logs.length > this.maxLogEntries) {
      this.logs.splice(0, this.logs.length - this.maxLogEntries);
    }
    this.emit('log', record);
    return record;
  }

  getLogs(bottleId = null, limit = 200) {
    const filtered = bottleId
      ? this.logs.filter((l) => !l.bottleId || l.bottleId === bottleId)
      : this.logs;
    return filtered.slice(-limit);
  }

  clearLogs(bottleId = null) {
    if (!bottleId) {
      this.logs = [];
    } else {
      this.logs = this.logs.filter((l) => l.bottleId !== bottleId);
    }
    this.emit('logs:cleared', { bottleId });
  }

  buildWineEnv(bottle, extraEnv = {}) {
    const envInfo = this.getEnvironment();
    const env = { ...process.env };
    env.WINEPREFIX = bottle.prefixPath;
    env.WINEARCH = bottle.arch === 'win32' ? 'win32' : 'win64';
    env.WINEDEBUG = bottle.settings?.debugLevel || '-all';

    if (envInfo.binDir) {
      env.PATH = `${envInfo.binDir}${path.delimiter}${env.PATH || ''}`;
    }

    const dllOverrides = [];
    if (bottle.settings?.enableMono === false) {
      dllOverrides.push('mscoree=d');
    }
    if (bottle.settings?.enableGecko === false) {
      dllOverrides.push('mshtml=d');
    }
    if (bottle.settings?.dllOverrides) {
      dllOverrides.push(bottle.settings.dllOverrides);
    }
    if (dllOverrides.length > 0) {
      env.WINEDLLOVERRIDES = dllOverrides.join(';');
    }

    if (bottle.settings?.esync) {
      env.WINEESYNC = '1';
    }
    if (process.platform === 'darwin' && bottle.settings?.metalHud) {
      env.MTL_HUD_ENABLED = '1';
    }

    if (bottle.settings?.customEnv && typeof bottle.settings.customEnv === 'object') {
      for (const [k, v] of Object.entries(bottle.settings.customEnv)) {
        if (k && v !== undefined && v !== null) env[k] = String(v);
      }
    }

    if (extraEnv && typeof extraEnv === 'object') {
      for (const [k, v] of Object.entries(extraEnv)) {
        if (k && v !== undefined && v !== null) env[k] = String(v);
      }
    }

    return env;
  }

  ensurePrefixSkeleton(bottle) {
    const username = os.userInfo().username || 'user';
    const dirs = [
      bottle.prefixPath,
      path.join(bottle.prefixPath, 'dosdevices'),
      path.join(bottle.prefixPath, 'drive_c'),
      path.join(bottle.prefixPath, 'drive_c', 'Program Files'),
      path.join(bottle.prefixPath, 'drive_c', 'Program Files (x86)'),
      path.join(bottle.prefixPath, 'drive_c', 'windows', 'system32'),
      path.join(bottle.prefixPath, 'drive_c', 'users', username, 'Desktop'),
      path.join(bottle.prefixPath, 'drive_c', 'users', username, 'Documents'),
      path.join(bottle.prefixPath, 'drive_c', 'users', username, 'AppData', 'Local', 'Programs'),
    ];
    for (const dir of dirs) {
      fs.mkdirSync(dir, { recursive: true });
    }
    this.syncBottleDrives(bottle);
  }

  syncBottleDrives(bottle) {
    const dosDevicesDir = path.join(bottle.prefixPath, 'dosdevices');
    fs.mkdirSync(dosDevicesDir, { recursive: true });

    const setSymlink = (linkPath, targetPath) => {
      try {
        const existing = fs.lstatSync(linkPath);
        if (existing.isSymbolicLink() || existing.isFile()) {
          fs.unlinkSync(linkPath);
        }
      } catch {
        // Does not exist
      }
      fs.symlinkSync(targetPath, linkPath);
    };

    // Always ensure C: points to ../drive_c
    setSymlink(path.join(dosDevicesDir, 'c:'), '../drive_c');

    // Sandbox control for Z: host root drive
    const zLink = path.join(dosDevicesDir, 'z:');
    if (bottle.settings?.allowHostRootZ) {
      setSymlink(zLink, '/');
    } else {
      try {
        const stat = fs.lstatSync(zLink);
        if (stat.isSymbolicLink()) fs.unlinkSync(zLink);
      } catch {
        // Already isolated
      }
    }

    // Track desired custom drives (d: through y:)
    const desiredLetters = new Set();
    const mounts = Array.isArray(bottle.drives) ? bottle.drives : [];
    for (const mount of mounts) {
      const letter = String(mount.letter || '').trim().toLowerCase().replace(/:$/, '');
      if (!/^[d-y]$/.test(letter) || !mount.hostPath) continue;
      desiredLetters.add(letter);
      setSymlink(path.join(dosDevicesDir, `${letter}:`), path.resolve(mount.hostPath));
    }

    // Remove stale user-mapped symlinks (d: - y:) no longer in bottle.drives
    for (const entry of fs.readdirSync(dosDevicesDir)) {
      const match = /^([d-y]):$/.exec(entry);
      if (match && !desiredLetters.has(match[1])) {
        const full = path.join(dosDevicesDir, entry);
        try {
          if (fs.lstatSync(full).isSymbolicLink()) {
            fs.unlinkSync(full);
          }
        } catch {
          // ignore
        }
      }
    }

    return this.inspectBottleDrives(bottle);
  }

  inspectBottleDrives(bottle) {
    const dosDevicesDir = path.join(bottle.prefixPath, 'dosdevices');
    if (!fs.existsSync(dosDevicesDir)) return [];
    const results = [];
    for (const entry of fs.readdirSync(dosDevicesDir).sort()) {
      if (!/^[a-z]:$/i.test(entry)) continue;
      const full = path.join(dosDevicesDir, entry);
      try {
        const stat = fs.lstatSync(full);
        if (stat.isSymbolicLink()) {
          const rawTarget = fs.readlinkSync(full);
          const resolvedTarget = path.resolve(dosDevicesDir, rawTarget);
          results.push({
            letter: entry[0].toUpperCase(),
            drive: entry.toUpperCase(),
            target: rawTarget,
            resolvedTarget,
            exists: fs.existsSync(resolvedTarget),
            system: entry.toLowerCase() === 'c:' || entry.toLowerCase() === 'z:',
          });
        }
      } catch {
        // ignore broken entry
      }
    }
    return results;
  }

  async initializeBottle(bottle) {
    this.ensurePrefixSkeleton(bottle);
    const envInfo = this.getEnvironment();

    if (!envInfo.available) {
      this.appendLog({
        level: 'warn',
        bottleId: bottle.id,
        source: 'wineboot',
        message: `Created bottle directory structure at ${bottle.prefixPath}. Install Wine 64-bit to initialize the live Windows registry.`,
      });
      return {
        initialized: false,
        skeletonReady: true,
        reason: 'wine_not_installed',
      };
    }

    const wineBin = bottle.arch === 'win32' ? envInfo.wineBin : envInfo.wine64Bin;
    const bootCmd = envInfo.winebootBin ? envInfo.winebootBin : wineBin;
    const bootArgs = envInfo.winebootBin ? ['--init'] : ['wineboot', '--init'];

    this.appendLog({
      level: 'info',
      bottleId: bottle.id,
      source: 'wineboot',
      message: `Initializing ${bottle.arch} Wine prefix "${bottle.name}" (${bottle.settings?.windowsVersion || 'win10'})...`,
    });

    await this._runOneShot(bottle, bootCmd, bootArgs, 'Initialize Bottle (wineboot)');
    await this.applyBottleSettings(bottle);
    this.syncBottleDrives(bottle);

    this.appendLog({
      level: 'info',
      bottleId: bottle.id,
      source: 'wineboot',
      message: `Bottle "${bottle.name}" initialized and ready.`,
    });

    return { initialized: true, skeletonReady: true };
  }

  async applyBottleSettings(bottle) {
    this.syncBottleDrives(bottle);
    const envInfo = this.getEnvironment();
    if (!envInfo.available) {
      return { appliedToRegistry: false, reason: 'wine_not_installed' };
    }

    const wineBin = bottle.arch === 'win32' ? envInfo.wineBin : envInfo.wine64Bin;
    const winVer = WINDOWS_VERSIONS[bottle.settings?.windowsVersion] || WINDOWS_VERSIONS.win10;
    const dpi = Number(bottle.settings?.dpi) || 96;

    const regOps = [
      ['reg', 'add', 'HKCU\\Software\\Wine', '/v', 'Version', '/t', 'REG_SZ', '/d', winVer.id, '/f'],
      ['reg', 'add', 'HKLM\\Software\\Microsoft\\Windows NT\\CurrentVersion', '/v', 'ProductName', '/t', 'REG_SZ', '/d', winVer.productName, '/f'],
      ['reg', 'add', 'HKLM\\Software\\Microsoft\\Windows NT\\CurrentVersion', '/v', 'CurrentVersion', '/t', 'REG_SZ', '/d', winVer.ntVersion, '/f'],
      ['reg', 'add', 'HKLM\\Software\\Microsoft\\Windows NT\\CurrentVersion', '/v', 'CurrentBuildNumber', '/t', 'REG_SZ', '/d', winVer.buildNumber, '/f'],
      ['reg', 'add', 'HKCU\\Control Panel\\Desktop', '/v', 'LogPixels', '/t', 'REG_DWORD', '/d', String(dpi), '/f'],
    ];

    if (bottle.settings?.virtualDesktop && bottle.settings?.desktopResolution) {
      regOps.push([
        'reg', 'add', 'HKCU\\Software\\Wine\\Explorer', '/v', 'Desktop', '/t', 'REG_SZ', '/d', 'WinOnXDesktop', '/f',
      ]);
      regOps.push([
        'reg', 'add', 'HKCU\\Software\\Wine\\Explorer\\Desktops', '/v', 'WinOnXDesktop', '/t', 'REG_SZ', '/d', bottle.settings.desktopResolution, '/f',
      ]);
    } else {
      regOps.push([
        'reg', 'delete', 'HKCU\\Software\\Wine\\Explorer', '/v', 'Desktop', '/f',
      ]);
    }

    for (const args of regOps) {
      try {
        await this._runOneShot(bottle, wineBin, args, 'Apply Registry Settings', { ignoreNonZero: true });
      } catch {
        // Non-fatal registry key delete/update
      }
    }

    return { appliedToRegistry: true };
  }

  buildLaunchCommand(bottle, options) {
    const envInfo = this.getEnvironment();
    const wineBin = bottle.arch === 'win32' ? envInfo.wineBin : envInfo.wine64Bin;
    const target = options.targetPath;
    const extraArgs = Array.isArray(options.args)
      ? options.args
      : typeof options.args === 'string' && options.args.trim()
        ? options.args.match(/(?:[^\s"]+|"[^"]*")+/g).map((s) => s.replace(/^"|"$/g, ''))
        : [];

    const ext = path.extname(target).toLowerCase();
    let wineArgs = [];

    if (options.isUtility) {
      wineArgs = [target, ...extraArgs];
    } else if (ext === '.msi') {
      wineArgs = ['msiexec', '/i', target, ...extraArgs];
    } else if (ext === '.bat' || ext === '.cmd') {
      wineArgs = ['cmd', '/c', target, ...extraArgs];
    } else {
      wineArgs = [target, ...extraArgs];
    }

    const useDesktop = options.virtualDesktop ?? bottle.settings?.virtualDesktop;
    const resolution = options.desktopResolution || bottle.settings?.desktopResolution || '1280x800';
    if (useDesktop && !options.isUtility && ext !== '.msi') {
      const desktopName = `WinOnX_${bottle.id.slice(0, 6)}`;
      wineArgs = ['explorer', `/desktop=${desktopName},${resolution}`, ...wineArgs];
    }

    return {
      command: wineBin,
      args: wineArgs,
    };
  }

  launchExecutable(bottle, options = {}) {
    const envInfo = this.getEnvironment();
    if (!envInfo.available) {
      const msg = 'Wine 64-bit is not installed or configured. Open Wine Engine Settings to install or select your wine binary.';
      this.appendLog({
        level: 'error',
        bottleId: bottle.id,
        source: 'launcher',
        message: msg,
      });
      const err = new Error(msg);
      err.code = 'WINE_NOT_INSTALLED';
      throw err;
    }

    if (!options.targetPath) {
      throw new Error('Target executable path is required.');
    }

    if (!options.isUtility && !fs.existsSync(options.targetPath)) {
      throw new Error(`Executable not found: ${options.targetPath}`);
    }

    this.ensurePrefixSkeleton(bottle);
    const { command, args } = this.buildLaunchCommand(bottle, options);
    const env = this.buildWineEnv(bottle, options.env);
    const cwd = options.workingDir && fs.existsSync(options.workingDir)
      ? options.workingDir
      : (!options.isUtility && fs.existsSync(path.dirname(options.targetPath)))
        ? path.dirname(options.targetPath)
        : path.join(bottle.prefixPath, 'drive_c');

    const runId = crypto.randomUUID();
    const label = options.label || path.basename(options.targetPath);

    this.appendLog({
      level: 'info',
      bottleId: bottle.id,
      runId,
      source: 'launcher',
      message: `Launching "${label}": ${command} ${args.join(' ')}`,
    });

    const child = spawn(command, args, {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const record = {
      runId,
      pid: child.pid,
      bottleId: bottle.id,
      bottleName: bottle.name,
      appId: options.appId || null,
      label,
      targetPath: options.targetPath,
      command: `${command} ${args.join(' ')}`,
      startedAt: new Date().toISOString(),
      status: 'running',
      exitCode: null,
      child,
    };

    this.activeProcesses.set(runId, record);
    this.emit('process:started', this._serializeProcess(record));

    const handleChunk = (stream, chunk) => {
      const text = chunk.toString('utf8');
      for (const line of text.split(/\r?\n/)) {
        if (!line.trim()) continue;
        this.appendLog({
          level: stream === 'stderr' ? 'warn' : 'info',
          bottleId: bottle.id,
          runId,
          source: label,
          message: line,
        });
      }
    };

    child.stdout.on('data', (chunk) => handleChunk('stdout', chunk));
    child.stderr.on('data', (chunk) => handleChunk('stderr', chunk));

    child.on('error', (error) => {
      record.status = 'error';
      this.activeProcesses.delete(runId);
      this.appendLog({
        level: 'error',
        bottleId: bottle.id,
        runId,
        source: label,
        message: `Failed to start process: ${error.message}`,
      });
      this.emit('process:exited', this._serializeProcess(record));
    });

    child.on('close', (code) => {
      record.status = 'exited';
      record.exitCode = code;
      this.activeProcesses.delete(runId);
      this.appendLog({
        level: code === 0 ? 'info' : 'warn',
        bottleId: bottle.id,
        runId,
        source: label,
        message: `Process "${label}" exited with code ${code ?? 'unknown'}.`,
      });
      this.emit('process:exited', this._serializeProcess(record));
    });

    return this._serializeProcess(record);
  }

  installRuntimeComponent(bottle, componentId) {
    const component = RUNTIME_COMPONENTS.find((c) => c.id === componentId);
    if (!component) {
      throw new Error(`Unknown runtime component: ${componentId}`);
    }
    const envInfo = this.getEnvironment();
    if (!envInfo.available) {
      const err = new Error('Wine 64-bit is required before installing runtime components.');
      err.code = 'WINE_NOT_INSTALLED';
      throw err;
    }
    if (!envInfo.winetricksBin) {
      const err = new Error('Winetricks was not found on your system. Install winetricks via Homebrew (brew install winetricks) or your Linux package manager.');
      err.code = 'WINETRICKS_NOT_INSTALLED';
      throw err;
    }

    const env = this.buildWineEnv(bottle);
    const runId = crypto.randomUUID();
    const label = `Install ${component.name}`;

    this.appendLog({
      level: 'info',
      bottleId: bottle.id,
      runId,
      source: 'winetricks',
      message: `Running winetricks -q ${component.verb} in bottle "${bottle.name}"...`,
    });

    const child = spawn(envInfo.winetricksBin, ['-q', component.verb], {
      cwd: bottle.prefixPath,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const record = {
      runId,
      pid: child.pid,
      bottleId: bottle.id,
      bottleName: bottle.name,
      appId: null,
      label,
      targetPath: `winetricks:${component.verb}`,
      command: `${envInfo.winetricksBin} -q ${component.verb}`,
      startedAt: new Date().toISOString(),
      status: 'running',
      exitCode: null,
      child,
    };

    this.activeProcesses.set(runId, record);
    this.emit('process:started', this._serializeProcess(record));

    child.stdout.on('data', (chunk) => {
      for (const line of chunk.toString('utf8').split(/\r?\n/)) {
        if (line.trim()) {
          this.appendLog({ level: 'info', bottleId: bottle.id, runId, source: 'winetricks', message: line });
        }
      }
    });
    child.stderr.on('data', (chunk) => {
      for (const line of chunk.toString('utf8').split(/\r?\n/)) {
        if (line.trim()) {
          this.appendLog({ level: 'warn', bottleId: bottle.id, runId, source: 'winetricks', message: line });
        }
      }
    });
    child.on('close', (code) => {
      record.status = 'exited';
      record.exitCode = code;
      this.activeProcesses.delete(runId);
      this.appendLog({
        level: code === 0 ? 'info' : 'error',
        bottleId: bottle.id,
        runId,
        source: 'winetricks',
        message: `${label} finished with exit code ${code}.`,
      });
      this.emit('process:exited', this._serializeProcess(record));
    });

    return this._serializeProcess(record);
  }

  stopProcess(runId) {
    const record = this.activeProcesses.get(runId);
    if (!record) return false;
    try {
      record.child.kill('SIGTERM');
      this.appendLog({
        level: 'warn',
        bottleId: record.bottleId,
        runId,
        source: 'launcher',
        message: `Sent SIGTERM to "${record.label}" (PID ${record.pid}).`,
      });
      return true;
    } catch {
      return false;
    }
  }

  async killBottleProcesses(bottle) {
    for (const [runId, proc] of this.activeProcesses.entries()) {
      if (proc.bottleId === bottle.id) {
        this.stopProcess(runId);
      }
    }
    const envInfo = this.getEnvironment();
    if (envInfo.wineserverBin) {
      await this._runOneShot(bottle, envInfo.wineserverBin, ['-k'], 'Kill Bottle Processes', { ignoreNonZero: true });
    }
    this.appendLog({
      level: 'warn',
      bottleId: bottle.id,
      source: 'wineserver',
      message: `Terminated all Windows processes in bottle "${bottle.name}".`,
    });
    return true;
  }

  async rebootBottle(bottle) {
    const envInfo = this.getEnvironment();
    if (!envInfo.available) {
      return { rebooted: false, reason: 'wine_not_installed' };
    }
    const wineBin = bottle.arch === 'win32' ? envInfo.wineBin : envInfo.wine64Bin;
    const cmd = envInfo.winebootBin || wineBin;
    const args = envInfo.winebootBin ? ['-r'] : ['wineboot', '-r'];
    await this._runOneShot(bottle, cmd, args, 'Reboot Bottle', { ignoreNonZero: true });
    this.appendLog({
      level: 'info',
      bottleId: bottle.id,
      source: 'wineboot',
      message: `Rebooted Windows environment for "${bottle.name}".`,
    });
    return { rebooted: true };
  }

  getRunningProcesses(bottleId = null) {
    const list = [];
    for (const proc of this.activeProcesses.values()) {
      if (!bottleId || proc.bottleId === bottleId) {
        list.push(this._serializeProcess(proc));
      }
    }
    return list;
  }

  scanBottleExecutables(bottle, maxDepth = 4) {
    const driveC = path.join(bottle.prefixPath, 'drive_c');
    if (!fs.existsSync(driveC)) return [];

    const searchRoots = [
      path.join(driveC, 'Program Files'),
      path.join(driveC, 'Program Files (x86)'),
    ];

    const usersDir = path.join(driveC, 'users');
    if (fs.existsSync(usersDir)) {
      try {
        for (const u of fs.readdirSync(usersDir)) {
          const localPrograms = path.join(usersDir, u, 'AppData', 'Local', 'Programs');
          if (fs.existsSync(localPrograms)) searchRoots.push(localPrograms);
        }
      } catch {
        // ignore
      }
    }

    const discovered = [];
    const seen = new Set();

    const walk = (dir, depth) => {
      if (depth > maxDepth || !fs.existsSync(dir)) return;
      let entries;
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }

      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (['Common Files', 'Internet Explorer', 'Windows Media Player', 'Windows NT'].includes(entry.name)) {
            continue;
          }
          walk(full, depth + 1);
        } else if (entry.isFile() && /\.exe$/i.test(entry.name)) {
          if (IGNORED_EXE_PATTERNS.some((re) => re.test(entry.name))) continue;
          if (seen.has(full)) continue;
          seen.add(full);
          try {
            const stat = fs.statSync(full);
            const rawName = path.basename(entry.name, path.extname(entry.name));
            const prettyName = rawName
              .replace(/[_-]+/g, ' ')
              .replace(/([a-z])([A-Z])/g, '$1 $2')
              .replace(/\b\w/g, (c) => c.toUpperCase());
            discovered.push({
              name: prettyName,
              fileName: entry.name,
              exePath: full,
              relativePath: path.relative(driveC, full),
              sizeBytes: stat.size,
              modifiedAt: stat.mtime.toISOString(),
            });
          } catch {
            // ignore unreadable file
          }
        }
      }
    };

    for (const root of searchRoots) {
      walk(root, 0);
    }

    return discovered.sort((a, b) => a.name.localeCompare(b.name));
  }

  _runOneShot(bottle, command, args, label, opts = {}) {
    return new Promise((resolve, reject) => {
      const env = this.buildWineEnv(bottle);
      const child = spawn(command, args, {
        cwd: bottle.prefixPath,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      let stderr = '';
      child.stderr.on('data', (chunk) => {
        stderr += chunk.toString('utf8');
      });
      child.on('error', (err) => {
        if (opts.ignoreNonZero) return resolve({ code: -1, error: err.message });
        reject(err);
      });
      child.on('close', (code) => {
        if (code !== 0 && !opts.ignoreNonZero) {
          this.appendLog({
            level: 'warn',
            bottleId: bottle.id,
            source: label,
            message: stderr.trim() || `${label} exited with code ${code}`,
          });
        }
        resolve({ code, stderr });
      });
    });
  }

  _serializeProcess(record) {
    return {
      runId: record.runId,
      pid: record.pid,
      bottleId: record.bottleId,
      bottleName: record.bottleName,
      appId: record.appId,
      label: record.label,
      targetPath: record.targetPath,
      command: record.command,
      startedAt: record.startedAt,
      status: record.status,
      exitCode: record.exitCode,
    };
  }
}

module.exports = {
  WineEngine,
  WINDOWS_VERSIONS,
  BUILTIN_UTILITIES,
  RUNTIME_COMPONENTS,
  detectWineEnvironment,
};
