const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  downloadPdf: (options) => ipcRenderer.invoke('download-pdf', options),
  network: {
    getConfig: () => ipcRenderer.invoke('network:get-config'),
    setHostEnabled: (enabled) => ipcRenderer.invoke('network:set-host-enabled', enabled),
    testRemote: (rawUrl) => ipcRenderer.invoke('network:test-remote', rawUrl),
    connectRemote: (rawUrl) => ipcRenderer.invoke('network:connect-remote', rawUrl),
    switchToLocal: () => ipcRenderer.invoke('network:switch-to-local'),
    retryRemote: () => ipcRenderer.invoke('network:retry-remote'),
  },
})
