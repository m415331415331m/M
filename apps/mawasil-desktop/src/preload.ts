import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('mawasilDesktop', {
  getConfig: () => ipcRenderer.invoke('mawasil:get-config'),
  setServerUrl: (url: string) => ipcRenderer.invoke('mawasil:set-server-url', url),
});
