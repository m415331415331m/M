import { contextBridge } from 'electron';

contextBridge.exposeInMainWorld('mawasilDesktop', {
  platform: process.platform,
  arch: process.arch,
});
