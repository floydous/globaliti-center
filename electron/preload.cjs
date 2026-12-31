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
  updater: {
    getState: () => ipcRenderer.invoke('updater:get-state'),
    check: () => ipcRenderer.invoke('updater:check'),
    downloadAndInstall: () => ipcRenderer.invoke('updater:download-and-install'),
    onStateChange: (listener) => {
      if (typeof listener !== 'function') return () => {}
      const handler = (_event, nextState) => listener(nextState)
      ipcRenderer.on('updater:state', handler)
      return () => ipcRenderer.removeListener('updater:state', handler)
    },
  },
})
