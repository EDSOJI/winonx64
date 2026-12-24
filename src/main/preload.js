'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('winonxAPI', {
  mode: 'electron',
  getPathForFile: (file) => {
    try {
      if (webUtils && typeof webUtils.getPathForFile === 'function') {
        return webUtils.getPathForFile(file);
      }
      return file.path || '';
    } catch {
      return file.path || '';
    }
  },
  bootstrap: () => ipcRenderer.invoke('winonx:bootstrap'),
  refreshWine: () => ipcRenderer.invoke('winonx:refreshWine'),
  updateConfig: (patch) => ipcRenderer.invoke('winonx:updateConfig', patch),
  createBottle: (input) => ipcRenderer.invoke('winonx:createBottle', input),
  updateBottle: (bottleId, patch) => ipcRenderer.invoke('winonx:updateBottle', bottleId, patch),
  cloneBottle: (bottleId, newName) => ipcRenderer.invoke('winonx:cloneBottle', bottleId, newName),
  deleteBottle: (bottleId) => ipcRenderer.invoke('winonx:deleteBottle', bottleId),
  initializeBottle: (bottleId) => ipcRenderer.invoke('winonx:initializeBottle', bottleId),
  rebootBottle: (bottleId) => ipcRenderer.invoke('winonx:rebootBottle', bottleId),
  killBottle: (bottleId) => ipcRenderer.invoke('winonx:killBottle', bottleId),
  addDriveMount: (bottleId, mount) => ipcRenderer.invoke('winonx:addDriveMount', bottleId, mount),
  removeDriveMount: (bottleId, letter) => ipcRenderer.invoke('winonx:removeDriveMount', bottleId, letter),
  scanBottleApps: (bottleId) => ipcRenderer.invoke('winonx:scanBottleApps', bottleId),
  addApp: (bottleId, appInput) => ipcRenderer.invoke('winonx:addApp', bottleId, appInput),
  updateApp: (bottleId, appId, patch) => ipcRenderer.invoke('winonx:updateApp', bottleId, appId, patch),
  removeApp: (bottleId, appId) => ipcRenderer.invoke('winonx:removeApp', bottleId, appId),
  launchApp: (bottleId, appId) => ipcRenderer.invoke('winonx:launchApp', bottleId, appId),
  runExecutable: (bottleId, options) => ipcRenderer.invoke('winonx:runExecutable', bottleId, options),
  launchUtility: (bottleId, utilityId) => ipcRenderer.invoke('winonx:launchUtility', bottleId, utilityId),
  installRuntime: (bottleId, componentId) => ipcRenderer.invoke('winonx:installRuntime', bottleId, componentId),
  stopProcess: (runId) => ipcRenderer.invoke('winonx:stopProcess', runId),
  clearLogs: (bottleId) => ipcRenderer.invoke('winonx:clearLogs', bottleId),
  openDriveC: (bottleId) => ipcRenderer.invoke('winonx:openDriveC', bottleId),
  pickExecutable: () => ipcRenderer.invoke('winonx:pickExecutable'),
  pickFolder: () => ipcRenderer.invoke('winonx:pickFolder'),
  pickWineBinary: () => ipcRenderer.invoke('winonx:pickWineBinary'),
  onEvent: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('winonx:event', handler);
    return () => ipcRenderer.removeListener('winonx:event', handler);
  },
});
