const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pxApi', {
  getConfig: () => ipcRenderer.invoke('config:get'),
  saveConfig: (config) => ipcRenderer.invoke('config:save', config),
  setEnabled: (enabled) => ipcRenderer.invoke('engine:setEnabled', enabled),
  setProfile: (profileId) => ipcRenderer.invoke('engine:setProfile', profileId),
  startRecord: () => ipcRenderer.invoke('engine:startRecord'),
  stopRecord: () => ipcRenderer.invoke('engine:stopRecord'),
  scanDevice: () => ipcRenderer.invoke('engine:scanDevice'),
  listProcesses: () => ipcRenderer.invoke('engine:listProcesses'),
  setAutoStart: (enabled) => ipcRenderer.invoke('app:setAutoStart', enabled),
  exportConfig: () => ipcRenderer.invoke('config:export'),
  importConfig: () => ipcRenderer.invoke('config:import'),
  minimize: () => ipcRenderer.send('window:minimize'),
  maximize: () => ipcRenderer.send('window:maximize'),
  close: () => ipcRenderer.send('window:close'),
  onEngineEvent: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('engine:event', handler);
    return () => ipcRenderer.removeListener('engine:event', handler);
  },
  onConfigUpdated: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('config:updated', handler);
    return () => ipcRenderer.removeListener('config:updated', handler);
  }
});
