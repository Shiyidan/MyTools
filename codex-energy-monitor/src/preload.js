const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('codexEnergy', {
  refreshQuota: () => ipcRenderer.invoke('quota:refresh'),
  close: () => ipcRenderer.invoke('window:close'),
});
