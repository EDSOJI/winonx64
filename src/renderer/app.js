(function initWinOnXApp() {
  'use strict';

  const client = window.winonxClient;

  const state = {
    config: {},
    wine: null,
    bottles: [],
    activeBottleId: null,
    activeTab: 'apps',
    searchQuery: '',
    processes: [],
    logs: [],
    metadata: {
      presets: [],
      windowsVersions: [],
      utilities: [],
      runtimes: [],
      accentColors: [],
    },
    selectedNewPreset: 'productivity',
  };

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getActiveBottle() {
    return state.bottles.find((b) => b.id === state.activeBottleId) || null;
  }

  function getWinVersionLabel(id) {
    const found = state.metadata.windowsVersions.find((v) => v.id === id);
    return found ? found.label : (id || 'Windows 10');
  }

  function getInitials(name) {
    const parts = String(name || 'W').trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return String(name || 'W').slice(0, 2).toUpperCase();
  }

  function formatTime(iso) {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      return d.toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } catch {
      return '';
    }
  }

  function showToast(message, variant = 'info') {
    const container = $('toast-container');
    const el = document.createElement('div');
    el.className = `toast ${variant}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.2s ease';
      setTimeout(() => el.remove(), 220);
    }, 3600);
  }

  function unwrap(res) {
    if (!res || !res.ok) {
      const err = new Error(res?.error || 'Operation failed');
      err.code = res?.code;
      throw err;
    }
    return res.data;
  }

  function openModal(id) {
    const modal = $(id);
    if (modal) modal.classList.remove('hidden');
  }

  function closeModal(id) {
    const modal = $(id);
    if (modal) modal.classList.add('hidden');
  }

  function applyTheme(theme) {
    const normalized = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', normalized);
    state.config.theme = normalized;
  }

  function upsertBottleInState(updatedBottle) {
    const idx = state.bottles.findIndex((b) => b.id === updatedBottle.id);
    if (idx === -1) {
      state.bottles.push(updatedBottle);
    } else {
      state.bottles[idx] = updatedBottle;
    }
  }

  /* ================= RENDERERS ================= */

  function renderWineStatus() {
    const wine = state.wine;
    const dot = $('engine-status-dot');
    const text = $('engine-status-text');
    const banner = $('wine-warning-banner');

    if (!wine) return;

    if (wine.available) {
      dot.className = 'status-dot ready';
      text.textContent = wine.version ? `Wine ready (${wine.version})` : 'Wine 64-bit ready';
      banner.classList.add('hidden');
    } else {
      dot.className = 'status-dot missing';
      text.textContent = 'Wine 64-bit not detected';
      banner.classList.remove('hidden');
    }
  }

  function renderBottleSidebar() {
    const container = $('bottle-list');
    if (state.bottles.length === 0) {
      container.innerHTML = '<div style="padding:12px 8px;color:var(--text-muted);font-size:12px;">No bottles yet.</div>';
      return;
    }

    container.innerHTML = state.bottles.map((bottle) => {
      const isActive = bottle.id === state.activeBottleId;
      const runningCount = state.processes.filter((p) => p.bottleId === bottle.id).length;
      const archShort = bottle.arch === 'win32' ? '32' : '64';
      const winLabel = getWinVersionLabel(bottle.settings?.windowsVersion);

      return `
        <button class="bottle-item ${isActive ? 'active' : ''}" data-bottle-id="${escapeHtml(bottle.id)}" type="button">
          <div class="bottle-icon">${archShort}</div>
          <div class="bottle-item-body">
            <div class="bottle-item-name">${escapeHtml(bottle.name)}</div>
            <div class="bottle-item-meta">
              <span>${escapeHtml(winLabel)}</span>
              <span>&middot;</span>
              <span>${bottle.apps.length} app${bottle.apps.length === 1 ? '' : 's'}</span>
            </div>
          </div>
          ${runningCount > 0 ? `<span class="bottle-run-dot" title="${runningCount} running"></span>` : ''}
        </button>
      `;
    }).join('');
  }

  function renderWorkspace() {
    const bottle = getActiveBottle();
    const emptyWs = $('empty-workspace');
    const activeWs = $('bottle-workspace');

    if (!bottle) {
      emptyWs.classList.remove('hidden');
      activeWs.classList.add('hidden');
      return;
    }

    emptyWs.classList.add('hidden');
    activeWs.classList.remove('hidden');

    const bottleProcs = state.processes.filter((p) => p.bottleId === bottle.id);

    $('active-bottle-name').textContent = bottle.name;
    $('active-bottle-arch').textContent = bottle.arch === 'win32' ? '32-bit (win32)' : '64-bit (win64)';
    $('active-bottle-winver').textContent = getWinVersionLabel(bottle.settings?.windowsVersion);
    $('active-bottle-path').textContent = bottle.prefixPath;

    const runBadge = $('active-bottle-running-badge');
    const killBtn = $('btn-kill-bottle');
    const procCountPill = $('tab-proc-count');

    if (bottleProcs.length > 0) {
      runBadge.textContent = `${bottleProcs.length} running`;
      runBadge.classList.remove('hidden');
      killBtn.classList.remove('hidden');
      procCountPill.textContent = String(bottleProcs.length);
      procCountPill.classList.remove('hidden');
    } else {
      runBadge.classList.add('hidden');
      killBtn.classList.add('hidden');
      procCountPill.classList.add('hidden');
    }

    $('tab-apps-count').textContent = String(bottle.apps.length);
    $('apps-search-wrap').classList.toggle('hidden', state.activeTab !== 'apps');

    renderAppsTab(bottle, bottleProcs);
    renderDrivesTab(bottle);
    renderConfigTab(bottle);
    renderMonitorTab(bottle, bottleProcs);
  }

  function renderAppsTab(bottle, bottleProcs) {
    const query = state.searchQuery.trim().toLowerCase();
    const filteredApps = query
      ? bottle.apps.filter((app) =>
          app.name.toLowerCase().includes(query) || app.exePath.toLowerCase().includes(query)
        )
      : bottle.apps;

    $('apps-summary-text').textContent = `${bottle.apps.length} pinned application${bottle.apps.length === 1 ? '' : 's'}`;

    const grid = $('apps-grid');
    const emptyState = $('apps-empty-state');

    if (filteredApps.length === 0) {
      grid.innerHTML = '';
      emptyState.classList.remove('hidden');
      emptyState.querySelector('p').textContent = query
        ? `No pinned applications matching "${state.searchQuery}".`
        : 'No Windows applications pinned in this bottle yet.';
    } else {
      emptyState.classList.add('hidden');
      grid.innerHTML = filteredApps.map((app) => {
        const runningProc = bottleProcs.find((p) => p.appId === app.id);
        const launchMeta = app.launchCount
          ? `Launched ${app.launchCount}×`
          : 'Never launched';

        return `
          <article class="app-card" data-app-id="${escapeHtml(app.id)}">
            <div class="app-card-top">
              <div class="app-avatar" style="background:${escapeHtml(app.accentColor || '#2563EB')}">${escapeHtml(getInitials(app.name))}</div>
              <div class="app-card-info">
                <div class="app-card-title-row">
                  <div class="app-card-name" title="${escapeHtml(app.name)}">${escapeHtml(app.name)}</div>
                  ${runningProc ? '<span class="meta-badge running">Running</span>' : ''}
                </div>
                <div class="app-card-path" title="${escapeHtml(app.exePath)}">${escapeHtml(app.exePath)}</div>
              </div>
            </div>
            <div class="app-card-footer">
              <span class="app-card-meta">${escapeHtml(launchMeta)}</span>
              <div class="app-card-actions">
                <button class="btn btn-ghost btn-sm" data-action="edit-app" data-app-id="${escapeHtml(app.id)}" type="button">Edit</button>
                <button class="btn btn-ghost btn-sm" data-action="remove-app" data-app-id="${escapeHtml(app.id)}" type="button">Remove</button>
                ${
                  runningProc
                    ? `<button class="btn btn-danger-ghost btn-sm" data-action="stop-proc" data-run-id="${escapeHtml(runningProc.runId)}" type="button">Stop</button>`
                    : `<button class="btn btn-primary btn-sm" data-action="launch-app" data-app-id="${escapeHtml(app.id)}" type="button">Launch</button>`
                }
              </div>
            </div>
          </article>
        `;
      }).join('');
    }

    // Built-in Windows utilities
    const utilsGrid = $('utilities-grid');
    utilsGrid.innerHTML = state.metadata.utilities.map((util) => `
      <button class="utility-card" data-utility-id="${escapeHtml(util.id)}" type="button">
        <div>
          <div class="utility-name">${escapeHtml(util.name)}</div>
          <div class="utility-desc">${escapeHtml(util.description)}</div>
        </div>
        <span class="utility-launch-tag">Open</span>
      </button>
    `).join('');
  }

  function renderDrivesTab(bottle) {
    // Checked means restricted (Z: hidden)
    $('toggle-sandbox-z').checked = !bottle.settings?.allowHostRootZ;

    const drives = [];
    drives.push({
      letter: 'C',
      title: 'Virtual Windows Drive (drive_c)',
      path: `${bottle.prefixPath}/drive_c`,
      system: true,
      primary: true,
    });

    for (const mount of bottle.drives || []) {
      drives.push({
        letter: mount.letter,
        title: mount.label || `Mounted Folder (${mount.letter}:)`,
        path: mount.hostPath,
        system: false,
        primary: false,
      });
    }

    if (bottle.settings?.allowHostRootZ) {
      drives.push({
        letter: 'Z',
        title: 'Host Root Filesystem (Unsandboxed)',
        path: '/',
        system: true,
        primary: false,
      });
    }

    $('drives-count-meta').textContent = `${drives.length} active drive${drives.length === 1 ? '' : 's'}`;

    $('drives-list').innerHTML = drives.map((d) => `
      <div class="drive-row">
        <div class="drive-row-left">
          <div class="drive-letter-badge ${d.primary ? 'primary' : ''}">${escapeHtml(d.letter)}:</div>
          <div style="min-width:0;">
            <div class="drive-title">${escapeHtml(d.title)}</div>
            <div class="drive-path" title="${escapeHtml(d.path)}">${escapeHtml(d.path)}</div>
          </div>
        </div>
        <div>
          ${
            d.system
              ? `<span class="meta-badge neutral">${d.primary ? 'System' : 'Host Root'}</span>`
              : `<button class="btn btn-danger-ghost btn-sm" data-action="unmount-drive" data-letter="${escapeHtml(d.letter)}" type="button">Unmount</button>`
          }
        </div>
      </div>
    `).join('');
  }

  function renderConfigTab(bottle) {
    $('cfg-bottle-name').value = bottle.name;
    const winSelect = $('cfg-win-version');
    winSelect.innerHTML = state.metadata.windowsVersions
      .map((v) => `<option value="${escapeHtml(v.id)}">${escapeHtml(v.label)}</option>`)
      .join('');
    winSelect.value = bottle.settings?.windowsVersion || 'win10';

    $('cfg-dpi').value = String(bottle.settings?.dpi || 96);
    $('cfg-virtual-desktop').checked = Boolean(bottle.settings?.virtualDesktop);
    $('cfg-desktop-res').value = bottle.settings?.desktopResolution || '1440x900';
    $('row-desktop-res').style.opacity = bottle.settings?.virtualDesktop ? '1' : '0.55';
    $('cfg-enable-mono').checked = bottle.settings?.enableMono !== false;
    $('cfg-esync').checked = Boolean(bottle.settings?.esync);
    $('cfg-dll-overrides').value = bottle.settings?.dllOverrides || '';

    $('runtimes-grid').innerHTML = state.metadata.runtimes.map((rt) => `
      <div class="runtime-card">
        <div>
          <div class="runtime-name">${escapeHtml(rt.name)}</div>
          <div class="runtime-desc">${escapeHtml(rt.description)}</div>
        </div>
        <button class="btn btn-secondary btn-sm" data-action="install-runtime" data-runtime-id="${escapeHtml(rt.id)}" type="button">Install</button>
      </div>
    `).join('');
  }

  function renderMonitorTab(bottle, bottleProcs) {
    const procContainer = $('processes-list');
    if (bottleProcs.length === 0) {
      procContainer.innerHTML = `
        <div class="inline-empty">
          <p style="margin:0;">No active Windows processes running in <strong>${escapeHtml(bottle.name)}</strong>.</p>
        </div>
      `;
    } else {
      procContainer.innerHTML = bottleProcs.map((proc) => `
        <div class="process-row">
          <div style="min-width:0;">
            <div class="process-title">
              <span class="bottle-run-dot"></span>
              <span>${escapeHtml(proc.label)}</span>
              <span class="meta-badge neutral">PID ${escapeHtml(proc.pid)}</span>
            </div>
            <div class="process-cmd">${escapeHtml(proc.command)}</div>
          </div>
          <button class="btn btn-danger-ghost btn-sm" data-action="stop-proc" data-run-id="${escapeHtml(proc.runId)}" type="button">Terminate</button>
        </div>
      `).join('');
    }

    renderConsoleLogs(bottle.id);
  }

  function renderConsoleLogs(bottleId) {
    const consoleEl = $('console-output');
    const filtered = state.logs.filter((l) => !l.bottleId || l.bottleId === bottleId);
    if (filtered.length === 0) {
      consoleEl.innerHTML = '<div style="color:#64748B;">No Wine output captured yet. Launch an executable or initialize this bottle to view live logs.</div>';
      return;
    }
    consoleEl.innerHTML = filtered.map((entry) => `
      <div class="log-line ${escapeHtml(entry.level)}">
        <span class="log-time">[${escapeHtml(formatTime(entry.timestamp))}]</span>
        <span class="log-source">[${escapeHtml(entry.source)}]</span>
        <span class="log-msg">${escapeHtml(entry.message)}</span>
      </div>
    `).join('');
    consoleEl.scrollTop = consoleEl.scrollHeight;
  }

  function renderWineEngineModal() {
    const wine = state.wine || {};
    const diag = $('wine-diagnostics-panel');
    const items = [
      { label: 'Engine Status', value: wine.available ? 'Installed & Ready' : 'Not Detected' },
      { label: 'Wine Version', value: wine.version || '—' },
      { label: 'Wine 64 Binary', value: wine.wine64Bin || wine.wineBin || 'Not found in PATH' },
      { label: 'Winetricks', value: wine.winetricksBin || 'Not installed' },
      { label: 'Host OS & Arch', value: `${wine.platform || 'unknown'} (${wine.arch || 'unknown'})` },
      { label: 'Bridge Mode', value: client.mode === 'electron' ? 'Native Electron Desktop' : 'Local Web Bridge' },
    ];

    diag.innerHTML = items.map((item) => `
      <div>
        <div class="diag-item-label">${escapeHtml(item.label)}</div>
        <div class="diag-item-value mono">${escapeHtml(item.value)}</div>
      </div>
    `).join('');

    $('custom-wine-path').value = state.config.customWinePath || '';

    const guidesWrap = $('wine-install-guides');
    const platformGuides = wine.platform === 'darwin'
      ? (wine.installGuides?.darwin || [])
      : (wine.installGuides?.linux || []);

    const otherGuides = wine.platform === 'darwin'
      ? (wine.installGuides?.linux || [])
      : (wine.installGuides?.darwin || []);

    const allGuides = [...platformGuides, ...otherGuides];
    guidesWrap.innerHTML = allGuides.map((g) => `
      <div class="guide-card">
        <div class="guide-title">${escapeHtml(g.title)}</div>
        <pre class="guide-code">${escapeHtml(g.commands.join('\n'))}</pre>
        <div class="guide-note">${escapeHtml(g.note)}</div>
      </div>
    `).join('');
  }

  function renderNewBottleWizard() {
    const presetContainer = $('preset-cards');
    presetContainer.innerHTML = state.metadata.presets.map((p) => `
      <button type="button" class="preset-card ${p.id === state.selectedNewPreset ? 'selected' : ''}" data-preset-id="${escapeHtml(p.id)}">
        <div class="preset-card-title">${escapeHtml(p.name)}</div>
        <div class="preset-card-desc">${escapeHtml(p.description)}</div>
      </button>
    `).join('');

    const winSelect = $('new-bottle-winver');
    winSelect.innerHTML = state.metadata.windowsVersions
      .map((v) => `<option value="${escapeHtml(v.id)}">${escapeHtml(v.label)}</option>`)
      .join('');

    const selected = state.metadata.presets.find((p) => p.id === state.selectedNewPreset);
    if (selected) {
      $('new-bottle-arch').value = selected.arch;
      winSelect.value = selected.settings.windowsVersion;
    }
  }

  function renderDriveLetterOptions(bottle) {
    const used = new Set((bottle.drives || []).map((d) => d.letter.toUpperCase()));
    const select = $('drive-letter-select');
    const letters = [];
    for (let code = 68; code <= 89; code++) {
      const ch = String.fromCharCode(code);
      if (!used.has(ch)) letters.push(ch);
    }
    select.innerHTML = letters
      .map((l) => `<option value="${l}">${l}:\\</option>`)
      .join('');
  }

  /* ================= ACTIONS ================= */

  function switchTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      const isMatch = btn.dataset.tab === tabName;
      btn.classList.toggle('active', isMatch);
      btn.setAttribute('aria-selected', String(isMatch));
    });
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === `panel-${tabName}`);
    });
    $('apps-search-wrap').classList.toggle('hidden', tabName !== 'apps');
  }

  async function handleRunOrPinExecutable(runNow) {
    const bottle = getActiveBottle();
    if (!bottle) return;

    const exePath = $('run-exe-path').value.trim();
    const name = $('run-exe-name').value.trim();
    const args = $('run-exe-args').value.trim();
    const pinToBottle = $('run-exe-pin').checked;

    if (!exePath) {
      showToast('Please enter or select a Windows .exe or .msi path.', 'error');
      return;
    }

    try {
      if (!runNow) {
        const res = unwrap(await client.addApp(bottle.id, { exePath, name, args }));
        upsertBottleInState(res.bottle);
        closeModal('modal-run-exe');
        renderBottleSidebar();
        renderWorkspace();
        showToast(`Pinned "${res.app.name}" to ${bottle.name}.`, 'success');
        return;
      }

      const res = unwrap(await client.runExecutable(bottle.id, {
        targetPath: exePath,
        name,
        args,
        pinToBottle,
      }));
      upsertBottleInState(res.bottle);
      closeModal('modal-run-exe');
      renderBottleSidebar();
      renderWorkspace();
      showToast(`Launched "${res.process.label}" in ${bottle.name}.`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
      if (err.code === 'WINE_NOT_INSTALLED') {
        renderWineEngineModal();
        openModal('modal-wine-engine');
      }
    }
  }

  async function handleScanApps() {
    const bottle = getActiveBottle();
    if (!bottle) return;
    try {
      const data = unwrap(await client.scanBottleApps(bottle.id));
      const list = $('scan-results-list');
      if (!data.candidates || data.candidates.length === 0) {
        list.innerHTML = `
          <div class="inline-empty">
            <p style="margin:0;">No installed <code>.exe</code> executables found yet inside <code>drive_c/Program Files</code>. Run an installer first or pin a portable <code>.exe</code>.</p>
          </div>
        `;
      } else {
        list.innerHTML = data.candidates.map((c) => `
          <div class="scan-row">
            <div style="min-width:0;">
              <div class="utility-name">${escapeHtml(c.name)}</div>
              <div class="drive-path">${escapeHtml(c.relativePath)}</div>
            </div>
            ${
              c.alreadyPinned
                ? '<span class="meta-badge neutral">Pinned</span>'
                : `<button class="btn btn-primary btn-sm" data-action="pin-scanned" data-name="${escapeHtml(c.name)}" data-path="${escapeHtml(c.exePath)}" type="button">Add to Bottle</button>`
            }
          </div>
        `).join('');
      }
      openModal('modal-scan-results');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  /* ================= EVENT BINDING ================= */

  function bindEvents() {
    // Sidebar bottle selection
    $('bottle-list').addEventListener('click', (e) => {
      const btn = e.target.closest('.bottle-item');
      if (!btn) return;
      state.activeBottleId = btn.dataset.bottleId;
      renderBottleSidebar();
      renderWorkspace();
    });

    // Segmented tabs
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // App search filter
    $('app-search-input').addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      renderWorkspace();
    });

    // Theme toggle
    $('btn-toggle-theme').addEventListener('click', async () => {
      const next = state.config.theme === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      try {
        await client.updateConfig({ theme: next });
      } catch {
        // non-fatal
      }
    });

    // Open Wine Engine modal
    const openEngine = () => {
      renderWineEngineModal();
      openModal('modal-wine-engine');
    };
    $('btn-wine-status').addEventListener('click', openEngine);
    $('btn-open-engine-settings').addEventListener('click', openEngine);
    $('btn-banner-setup').addEventListener('click', openEngine);

    // Recheck & update Wine binary path
    $('btn-recheck-wine').addEventListener('click', async () => {
      try {
        state.wine = unwrap(await client.refreshWine());
        renderWineStatus();
        renderWineEngineModal();
        showToast(state.wine.available ? `Detected ${state.wine.version || 'Wine'}` : 'Wine still not detected in PATH.', state.wine.available ? 'success' : 'info');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    $('btn-browse-wine').addEventListener('click', async () => {
      const res = unwrap(await client.pickWineBinary());
      if (!res.canceled && res.filePath) {
        $('custom-wine-path').value = res.filePath;
      } else if (res.browserMode) {
        showToast('Enter the full binary path directly (native file dialog is active in Electron desktop mode).', 'info');
      }
    });

    $('form-wine-path').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const customWinePath = $('custom-wine-path').value.trim();
        const res = unwrap(await client.updateConfig({ customWinePath }));
        state.config = res.config;
        state.wine = res.wine;
        renderWineStatus();
        renderWineEngineModal();
        showToast(res.wine.available ? `Using Wine at ${res.wine.primaryBin}` : 'Saved Wine path, but executable was not found.', res.wine.available ? 'success' : 'error');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // New Bottle modal
    const openNewBottleModal = () => {
      $('new-bottle-name').value = '';
      state.selectedNewPreset = 'productivity';
      renderNewBottleWizard();
      openModal('modal-new-bottle');
      setTimeout(() => $('new-bottle-name').focus(), 40);
    };
    $('btn-new-bottle').addEventListener('click', openNewBottleModal);
    $('btn-empty-create-bottle').addEventListener('click', openNewBottleModal);

    $('preset-cards').addEventListener('click', (e) => {
      const card = e.target.closest('.preset-card');
      if (!card) return;
      state.selectedNewPreset = card.dataset.presetId;
      renderNewBottleWizard();
    });

    $('form-new-bottle').addEventListener('submit', async (e) => {
      e.preventDefault();
      const submitBtn = $('btn-submit-new-bottle');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Creating...';
      try {
        const bottle = unwrap(await client.createBottle({
          name: $('new-bottle-name').value.trim(),
          preset: state.selectedNewPreset,
          arch: $('new-bottle-arch').value,
          windowsVersion: $('new-bottle-winver').value,
        }));
        upsertBottleInState(bottle);
        state.activeBottleId = bottle.id;
        closeModal('modal-new-bottle');
        renderBottleSidebar();
        renderWorkspace();
        showToast(`Created bottle "${bottle.name}".`, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Create Bottle';
      }
    });

    // Open Install / Run EXE Modal
    const openRunModal = (presetPath = '', pinDefault = true) => {
      $('run-exe-path').value = presetPath;
      $('run-exe-name').value = '';
      $('run-exe-args').value = '';
      $('run-exe-pin').checked = pinDefault;
      openModal('modal-run-exe');
      setTimeout(() => $('run-exe-path').focus(), 40);
    };

    $('btn-install-exe').addEventListener('click', () => openRunModal('', false));
    $('btn-dropzone-run').addEventListener('click', async () => {
      const picked = unwrap(await client.pickExecutable());
      if (!picked.canceled && picked.filePath) {
        openRunModal(picked.filePath, false);
      } else {
        openRunModal('', false);
      }
    });
    $('btn-dropzone-pin').addEventListener('click', () => openRunModal('', true));
    $('btn-inline-install').addEventListener('click', () => openRunModal('', false));
    $('btn-inline-scan').addEventListener('click', handleScanApps);
    $('btn-scan-apps').addEventListener('click', handleScanApps);

    $('btn-browse-exe').addEventListener('click', async () => {
      const picked = unwrap(await client.pickExecutable());
      if (!picked.canceled && picked.filePath) {
        $('run-exe-path').value = picked.filePath;
      } else if (picked.browserMode) {
        showToast('Enter the full .exe or .msi path (native file picker is available in Electron mode).', 'info');
      }
    });

    $('form-run-exe').addEventListener('submit', (e) => {
      e.preventDefault();
      handleRunOrPinExecutable(true);
    });
    $('btn-pin-only').addEventListener('click', () => handleRunOrPinExecutable(false));

    // Drag & Drop .exe / .msi onto dropzone
    const dropzone = $('exe-dropzone');
    ['dragenter', 'dragover'].forEach((evName) => {
      dropzone.addEventListener(evName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropzone.classList.add('drag-over');
      });
    });
    ['dragleave', 'drop'].forEach((evName) => {
      dropzone.addEventListener(evName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropzone.classList.remove('drag-over');
      });
    });
    dropzone.addEventListener('drop', (e) => {
      const file = e.dataTransfer?.files?.[0];
      if (!file) return;
      const fullPath = client.getPathForFile(file);
      openRunModal(fullPath, !/setup|install|\.msi$/i.test(file.name));
    });

    // Open C: Drive
    $('btn-open-drive-c').addEventListener('click', async () => {
      const bottle = getActiveBottle();
      if (!bottle) return;
      try {
        const res = unwrap(await client.openDriveC(bottle.id));
        if (res.browserMode) {
          showToast(`Virtual C: drive path: ${res.opened}`, 'info');
        }
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Kill All Processes
    const killAll = async () => {
      const bottle = getActiveBottle();
      if (!bottle) return;
      try {
        const res = unwrap(await client.killBottle(bottle.id));
        upsertBottleInState(res.bottle);
        state.processes = state.processes.filter((p) => p.bottleId !== bottle.id);
        renderBottleSidebar();
        renderWorkspace();
        showToast(`Stopped all Windows processes in "${bottle.name}".`, 'info');
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
    $('btn-kill-bottle').addEventListener('click', killAll);
    $('btn-monitor-kill-all').addEventListener('click', killAll);

    // Pinned App Card Actions
    $('apps-grid').addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const bottle = getActiveBottle();
      if (!bottle) return;
      const action = btn.dataset.action;

      if (action === 'launch-app') {
        try {
          const res = unwrap(await client.launchApp(bottle.id, btn.dataset.appId));
          upsertBottleInState(res.bottle);
          renderWorkspace();
          showToast(`Launching "${res.process.label}"...`, 'success');
        } catch (err) {
          showToast(err.message, 'error');
          if (err.code === 'WINE_NOT_INSTALLED') {
            renderWineEngineModal();
            openModal('modal-wine-engine');
          }
        }
      } else if (action === 'stop-proc') {
        try {
          unwrap(await client.stopProcess(btn.dataset.runId));
          showToast('Termination signal sent.', 'info');
        } catch (err) {
          showToast(err.message, 'error');
        }
      } else if (action === 'edit-app') {
        const app = bottle.apps.find((a) => a.id === btn.dataset.appId);
        if (!app) return;
        $('edit-app-id').value = app.id;
        $('edit-app-name').value = app.name;
        $('edit-app-path').value = app.exePath;
        $('edit-app-args').value = app.args || '';
        $('edit-app-workdir').value = app.workingDir || '';
        openModal('modal-edit-app');
      } else if (action === 'remove-app') {
        try {
          const res = unwrap(await client.removeApp(bottle.id, btn.dataset.appId));
          upsertBottleInState(res.bottle);
          renderBottleSidebar();
          renderWorkspace();
          showToast('Removed application shortcut from bottle.', 'info');
        } catch (err) {
          showToast(err.message, 'error');
        }
      }
    });

    // Save Edited App
    $('form-edit-app').addEventListener('submit', async (e) => {
      e.preventDefault();
      const bottle = getActiveBottle();
      if (!bottle) return;
      try {
        const res = unwrap(await client.updateApp(bottle.id, $('edit-app-id').value, {
          name: $('edit-app-name').value.trim(),
          exePath: $('edit-app-path').value.trim(),
          args: $('edit-app-args').value.trim(),
          workingDir: $('edit-app-workdir').value.trim(),
        }));
        upsertBottleInState(res.bottle);
        closeModal('modal-edit-app');
        renderWorkspace();
        showToast(`Updated "${res.app.name}".`, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Pin from Scan Results
    $('scan-results-list').addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-action="pin-scanned"]');
      if (!btn) return;
      const bottle = getActiveBottle();
      if (!bottle) return;
      try {
        const res = unwrap(await client.addApp(bottle.id, {
          name: btn.dataset.name,
          exePath: btn.dataset.path,
        }));
        upsertBottleInState(res.bottle);
        btn.outerHTML = '<span class="meta-badge neutral">Pinned</span>';
        renderBottleSidebar();
        renderWorkspace();
        showToast(`Added "${res.app.name}" to ${bottle.name}.`, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Launch Built-in Windows Utilities
    $('utilities-grid').addEventListener('click', async (e) => {
      const card = e.target.closest('.utility-card');
      if (!card) return;
      const bottle = getActiveBottle();
      if (!bottle) return;
      try {
        const res = unwrap(await client.launchUtility(bottle.id, card.dataset.utilityId));
        showToast(`Started ${res.process.label}.`, 'success');
      } catch (err) {
        showToast(err.message, 'error');
        if (err.code === 'WINE_NOT_INSTALLED') {
          renderWineEngineModal();
          openModal('modal-wine-engine');
        }
      }
    });

    // Sandbox Z: toggle
    $('toggle-sandbox-z').addEventListener('change', async (e) => {
      const bottle = getActiveBottle();
      if (!bottle) return;
      const allowHostRootZ = !e.target.checked;
      try {
        const updated = unwrap(await client.updateBottle(bottle.id, {
          settings: { allowHostRootZ },
        }));
        upsertBottleInState(updated);
        renderWorkspace();
        showToast(
          allowHostRootZ
            ? 'Host root Z:\\ drive mounted (unsandboxed).'
            : 'Sandbox enabled: Z:\\ host root drive hidden.',
          'success'
        );
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Mount Host Folder
    $('btn-add-drive').addEventListener('click', () => {
      const bottle = getActiveBottle();
      if (!bottle) return;
      renderDriveLetterOptions(bottle);
      $('drive-label-input').value = '';
      $('drive-host-path').value = '';
      openModal('modal-add-drive');
    });

    $('btn-browse-folder').addEventListener('click', async () => {
      const res = unwrap(await client.pickFolder());
      if (!res.canceled && res.folderPath) {
        $('drive-host-path').value = res.folderPath;
      } else if (res.browserMode) {
        showToast('Enter a folder path directly (native folder picker works in Electron mode).', 'info');
      }
    });

    $('form-add-drive').addEventListener('submit', async (e) => {
      e.preventDefault();
      const bottle = getActiveBottle();
      if (!bottle) return;
      try {
        const updated = unwrap(await client.addDriveMount(bottle.id, {
          letter: $('drive-letter-select').value,
          label: $('drive-label-input').value.trim(),
          hostPath: $('drive-host-path').value.trim(),
        }));
        upsertBottleInState(updated);
        closeModal('modal-add-drive');
        renderWorkspace();
        showToast(`Mounted drive ${$('drive-letter-select').value}:\\.`, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    $('drives-list').addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-action="unmount-drive"]');
      if (!btn) return;
      const bottle = getActiveBottle();
      if (!bottle) return;
      try {
        const updated = unwrap(await client.removeDriveMount(bottle.id, btn.dataset.letter));
        upsertBottleInState(updated);
        renderWorkspace();
        showToast(`Unmounted drive ${btn.dataset.letter}:\\.`, 'info');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Bottle Config Form
    $('cfg-virtual-desktop').addEventListener('change', (e) => {
      $('row-desktop-res').style.opacity = e.target.checked ? '1' : '0.55';
    });

    $('bottle-config-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const bottle = getActiveBottle();
      if (!bottle) return;
      const saveBtn = $('btn-save-config');
      saveBtn.disabled = true;
      try {
        const updated = unwrap(await client.updateBottle(bottle.id, {
          name: $('cfg-bottle-name').value.trim(),
          settings: {
            windowsVersion: $('cfg-win-version').value,
            dpi: Number($('cfg-dpi').value) || 96,
            virtualDesktop: $('cfg-virtual-desktop').checked,
            desktopResolution: $('cfg-desktop-res').value,
            enableMono: $('cfg-enable-mono').checked,
            esync: $('cfg-esync').checked,
            dllOverrides: $('cfg-dll-overrides').value.trim(),
          },
        }));
        upsertBottleInState(updated);
        renderBottleSidebar();
        renderWorkspace();
        showToast(`Saved configuration for "${updated.name}".`, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        saveBtn.disabled = false;
      }
    });

    // Install Runtimes (Winetricks)
    $('runtimes-grid').addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-action="install-runtime"]');
      if (!btn) return;
      const bottle = getActiveBottle();
      if (!bottle) return;
      try {
        const res = unwrap(await client.installRuntime(bottle.id, btn.dataset.runtimeId));
        showToast(`Started ${res.process.label}. Monitor progress in Processes & Logs.`, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Bottle Maintenance Buttons
    $('btn-init-prefix').addEventListener('click', async () => {
      const bottle = getActiveBottle();
      if (!bottle) return;
      try {
        const res = unwrap(await client.initializeBottle(bottle.id));
        upsertBottleInState(res.bottle);
        renderWorkspace();
        showToast(
          res.result.initialized
            ? 'Wine prefix initialized successfully.'
            : 'Prefix skeleton ready. Install Wine 64-bit to initialize the live registry.',
          res.result.initialized ? 'success' : 'info'
        );
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    $('btn-reboot-bottle').addEventListener('click', async () => {
      const bottle = getActiveBottle();
      if (!bottle) return;
      try {
        const res = unwrap(await client.rebootBottle(bottle.id));
        showToast(res.rebooted ? 'Simulated Windows reboot completed.' : 'Wine is not installed yet.', res.rebooted ? 'success' : 'info');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    $('btn-clone-bottle').addEventListener('click', async () => {
      const bottle = getActiveBottle();
      if (!bottle) return;
      try {
        const cloned = unwrap(await client.cloneBottle(bottle.id, `${bottle.name} Copy`));
        upsertBottleInState(cloned);
        state.activeBottleId = cloned.id;
        renderBottleSidebar();
        renderWorkspace();
        showToast(`Cloned into "${cloned.name}".`, 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    $('btn-delete-bottle').addEventListener('click', async () => {
      const bottle = getActiveBottle();
      if (!bottle) return;
      const ok = window.confirm(`Permanently delete bottle "${bottle.name}" and its entire virtual C: drive?`);
      if (!ok) return;
      try {
        unwrap(await client.deleteBottle(bottle.id));
        state.bottles = state.bottles.filter((b) => b.id !== bottle.id);
        state.activeBottleId = state.bottles[0]?.id || null;
        renderBottleSidebar();
        renderWorkspace();
        showToast(`Deleted bottle "${bottle.name}".`, 'info');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Process list terminate button
    $('processes-list').addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-action="stop-proc"]');
      if (!btn) return;
      try {
        unwrap(await client.stopProcess(btn.dataset.runId));
        showToast('Sent termination signal to process.', 'info');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Console Logs actions
    $('btn-clear-logs').addEventListener('click', async () => {
      const bottle = getActiveBottle();
      try {
        unwrap(await client.clearLogs(bottle?.id || null));
        state.logs = bottle ? state.logs.filter((l) => l.bottleId !== bottle.id) : [];
        if (bottle) renderConsoleLogs(bottle.id);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    $('btn-copy-logs').addEventListener('click', async () => {
      const bottle = getActiveBottle();
      const lines = state.logs
        .filter((l) => !l.bottleId || l.bottleId === bottle?.id)
        .map((l) => `[${l.timestamp}] [${l.source}] ${l.message}`)
        .join('\n');
      try {
        await navigator.clipboard.writeText(lines);
        showToast('Copied console logs to clipboard.', 'success');
      } catch {
        showToast('Unable to access clipboard.', 'error');
      }
    });

    // Generic modal close triggers
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });
    document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) closeModal(backdrop.id);
      });
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        document.querySelectorAll('.modal-backdrop:not(.hidden)').forEach((m) => m.classList.add('hidden'));
      }
    });
  }

  function subscribeLiveEvents() {
    client.onEvent((event) => {
      if (!event || !event.type) return;
      if (event.type === 'log') {
        state.logs.push(event.data);
        if (state.logs.length > 500) state.logs.shift();
        const active = getActiveBottle();
        if (active && (!event.data.bottleId || event.data.bottleId === active.id)) {
          renderConsoleLogs(active.id);
        }
      } else if (event.type === 'logs:cleared') {
        const bId = event.data?.bottleId;
        state.logs = bId ? state.logs.filter((l) => l.bottleId !== bId) : [];
        const active = getActiveBottle();
        if (active) renderConsoleLogs(active.id);
      } else if (event.type === 'process:started') {
        state.processes = state.processes.filter((p) => p.runId !== event.data.runId);
        state.processes.push(event.data);
        renderBottleSidebar();
        renderWorkspace();
      } else if (event.type === 'process:exited') {
        state.processes = state.processes.filter((p) => p.runId !== event.data.runId);
        renderBottleSidebar();
        renderWorkspace();
      }
    });
  }

  async function bootstrap() {
    try {
      const data = unwrap(await client.bootstrap());
      state.config = data.config || {};
      state.wine = data.wine || null;
      state.bottles = data.bottles || [];
      state.processes = data.processes || [];
      state.logs = data.logs || [];
      state.metadata = data.metadata || state.metadata;
      state.activeBottleId = state.bottles[0]?.id || null;

      applyTheme(state.config.theme || 'light');
      renderWineStatus();
      renderBottleSidebar();
      renderWorkspace();
    } catch (err) {
      showToast(`Startup error: ${err.message}`, 'error');
    }
  }

  bindEvents();
  subscribeLiveEvents();
  bootstrap();
})();
