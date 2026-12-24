(function initWinOnXClient() {
  'use strict';

  async function postJson(action, payload = {}) {
    const response = await fetch(`/api/${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const text = await response.text();
    try {
      return JSON.parse(text);
    } catch {
      return {
        ok: false,
        error: text.trim() || `HTTP ${response.status} ${response.statusText}`,
        code: `HTTP_${response.status}`,
      };
    }
  }

  function createHttpBridge() {
    let eventSource = null;
    const listeners = new Set();

    function ensureEvents() {
      if (eventSource) return;
      eventSource = new EventSource('/api/events');
      eventSource.onmessage = (ev) => {
        try {
          const parsed = JSON.parse(ev.data);
          for (const cb of listeners) cb(parsed);
        } catch {
          // ignore keepalive
        }
      };
    }

    return {
      mode: 'web',
      getPathForFile: (file) => file?.path || file?.name || '',
      bootstrap: () => postJson('bootstrap'),
      refreshWine: () => postJson('refreshWine'),
      updateConfig: (patch) => postJson('updateConfig', { patch }),
      createBottle: (input) => postJson('createBottle', input),
      updateBottle: (bottleId, patch) => postJson('updateBottle', { bottleId, patch }),
      cloneBottle: (bottleId, newName) => postJson('cloneBottle', { bottleId, newName }),
      deleteBottle: (bottleId) => postJson('deleteBottle', { bottleId }),
      initializeBottle: (bottleId) => postJson('initializeBottle', { bottleId }),
      rebootBottle: (bottleId) => postJson('rebootBottle', { bottleId }),
      killBottle: (bottleId) => postJson('killBottle', { bottleId }),
      addDriveMount: (bottleId, mount) => postJson('addDriveMount', { bottleId, mount }),
      removeDriveMount: (bottleId, letter) => postJson('removeDriveMount', { bottleId, letter }),
      scanBottleApps: (bottleId) => postJson('scanBottleApps', { bottleId }),
      addApp: (bottleId, appInput) => postJson('addApp', { bottleId, appInput }),
      updateApp: (bottleId, appId, patch) => postJson('updateApp', { bottleId, appId, patch }),
      removeApp: (bottleId, appId) => postJson('removeApp', { bottleId, appId }),
      launchApp: (bottleId, appId) => postJson('launchApp', { bottleId, appId }),
      runExecutable: (bottleId, options) => postJson('runExecutable', { bottleId, options }),
      launchUtility: (bottleId, utilityId) => postJson('launchUtility', { bottleId, utilityId }),
      installRuntime: (bottleId, componentId) => postJson('installRuntime', { bottleId, componentId }),
      stopProcess: (runId) => postJson('stopProcess', { runId }),
      clearLogs: (bottleId) => postJson('clearLogs', { bottleId }),
      openDriveC: (bottleId) => postJson('openDriveC', { bottleId }),
      pickExecutable: async () => ({ ok: true, data: { canceled: true, browserMode: true } }),
      pickFolder: async () => ({ ok: true, data: { canceled: true, browserMode: true } }),
      pickWineBinary: async () => ({ ok: true, data: { canceled: true, browserMode: true } }),
      onEvent: (cb) => {
        ensureEvents();
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
    };
  }

  window.winonxClient = window.winonxAPI || createHttpBridge();
})();
