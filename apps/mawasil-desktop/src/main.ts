import { app, BrowserWindow, dialog, ipcMain, Notification, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

interface DesktopConfig {
  serverUrl: string;
}

const PROD_SERVER_URL = 'https://mawasil-ultimate-enterprise-ecosystem.ai.studio';
const OLD_PREVIEW_PATTERN = /^https?:\/\/ais-(?:pre|dev)-[a-z0-9-]+\.[a-z0-9-]+\.run\.app\/?$/i;

function normalizeServerUrl(url?: string): string {
  const clean = (url || '').trim().replace(/\/+$/, '');
  if (!clean || OLD_PREVIEW_PATTERN.test(clean)) return getDefaultServerUrl();
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return getDefaultServerUrl();
    return parsed.origin;
  } catch {
    return getDefaultServerUrl();
  }
}

function getConfigPath(): string {
  return path.join(app.getPath('userData'), 'wesal-desktop-config.json');
}

function getLegacyConfigPath(): string {
  return path.join(app.getPath('userData'), 'mawasil-desktop-config.json');
}

function getDefaultServerUrl(): string {
  return app.isPackaged ? PROD_SERVER_URL : 'http://localhost:3000';
}

function readConfig(): DesktopConfig {
  try {
    const raw = fs.readFileSync(getConfigPath(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<DesktopConfig>;
    return { serverUrl: normalizeServerUrl(parsed.serverUrl) };
  } catch {
    try {
      const legacy = fs.readFileSync(getLegacyConfigPath(), 'utf8');
      const parsed = JSON.parse(legacy) as Partial<DesktopConfig>;
      return { serverUrl: normalizeServerUrl(parsed.serverUrl) };
    } catch {
      return { serverUrl: getDefaultServerUrl() };
    }
  }
}

function writeConfig(cfg: DesktopConfig): void {
  fs.mkdirSync(path.dirname(getConfigPath()), { recursive: true });
  fs.writeFileSync(getConfigPath(), JSON.stringify(cfg, null, 2), 'utf8');
}

function resolveAppIcon(): string {
  const icoPath = path.join(__dirname, '..', 'assets', 'icon.ico');
  const pngPath = path.join(__dirname, '..', 'assets', 'icon.png');
  if (process.platform === 'win32' && fs.existsSync(icoPath)) return icoPath;
  return pngPath;
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1400,
    height: 880,
    minWidth: 1080,
    minHeight: 720,
    title: 'وِصَال | WESAL Desktop — منظومة الإدارة والعمليات',
    icon: resolveAppIcon(),
    backgroundColor: '#0D0E11',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const rendererIndex = path.join(__dirname, '..', 'dist-renderer', 'index.html');
  win.loadFile(rendererIndex);
}

app.whenReady().then(() => {
  const handleGetConfig = () => readConfig();
  const handleSetServerUrl = (_event: Electron.IpcMainInvokeEvent, serverUrl: string) => {
    const clean = normalizeServerUrl(String(serverUrl || ''));
    writeConfig({ serverUrl: clean });
    return { serverUrl: clean };
  };
  const handleSaveExport = async (
    _event: Electron.IpcMainInvokeEvent,
    payload: { filename: string; content: string },
  ) => {
    const result = await dialog.showSaveDialog({
      defaultPath: payload.filename || 'wesal-export.csv',
    });
    if (result.canceled || !result.filePath) {
      return { saved: false };
    }
    fs.writeFileSync(result.filePath, payload.content, 'utf8');
    return { saved: true, filePath: result.filePath };
  };
  const handleNotify = (_event: Electron.IpcMainInvokeEvent, payload: { title: string; body: string }) => {
    if (Notification.isSupported()) {
      new Notification({ title: payload.title, body: payload.body }).show();
    }
    return { ok: true };
  };
  const handlePrint = (event: Electron.IpcMainInvokeEvent) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    win?.webContents.print({ silent: false, printBackground: true });
    return { ok: true };
  };
  const handleOpenExternal = async (_event: Electron.IpcMainInvokeEvent, url: string) => {
    if (/^(https?:\/\/|tel:|mailto:)/i.test(url)) {
      await shell.openExternal(url);
    }
    return { ok: true };
  };

  ipcMain.handle('wesal:get-config', handleGetConfig);
  ipcMain.handle('mawasil:get-config', handleGetConfig);

  ipcMain.handle('wesal:set-server-url', handleSetServerUrl);
  ipcMain.handle('mawasil:set-server-url', handleSetServerUrl);

  ipcMain.handle('wesal:save-export', handleSaveExport);
  ipcMain.handle('mawasil:save-export', handleSaveExport);

  ipcMain.handle('wesal:notify', handleNotify);
  ipcMain.handle('mawasil:notify', handleNotify);

  ipcMain.handle('wesal:print', handlePrint);
  ipcMain.handle('mawasil:print', handlePrint);

  ipcMain.handle('wesal:open-external', handleOpenExternal);

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
