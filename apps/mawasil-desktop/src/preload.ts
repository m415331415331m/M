import { contextBridge, ipcRenderer } from 'electron';

const bridge = {
  getConfig: () => ipcRenderer.invoke('wesal:get-config'),
  setServerUrl: (url: string) => ipcRenderer.invoke('wesal:set-server-url', url),
  saveExport: (filename: string, content: string) =>
    ipcRenderer.invoke('wesal:save-export', { filename, content }),
  notify: (title: string, body: string) => ipcRenderer.invoke('wesal:notify', { title, body }),
  print: () => ipcRenderer.invoke('wesal:print'),
  openExternal: (url: string) => ipcRenderer.invoke('wesal:open-external', url),
};

contextBridge.exposeInMainWorld('wesalDesktop', bridge);
contextBridge.exposeInMainWorld('mawasilDesktop', bridge);
