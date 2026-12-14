import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('mawasilDesktop', {
  getConfig: () => ipcRenderer.invoke('mawasil:get-config'),
  setServerUrl: (url: string) => ipcRenderer.invoke('mawasil:set-server-url', url),
  saveExport: (filename: string, content: string) =>
    ipcRenderer.invoke('mawasil:save-export', { filename, content }),
  notify: (title: string, body: string) => ipcRenderer.invoke('mawasil:notify', { title, body }),
  print: () => ipcRenderer.invoke('mawasil:print'),
});
