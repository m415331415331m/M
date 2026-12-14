import { app, BrowserWindow, dialog, ipcMain, Notification } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

interface DesktopConfig {
  serverUrl: string;
}

function getConfigPath(): string {
  return path.join(app.getPath('userData'), 'mawasil-desktop-config.json');
}

function getDefaultServerUrl(): string {
  return app.isPackaged
    ? 'https://ais-pre-bns6clqru4gurcnhxua6zd-627808762809.europe-west3.run.app'
    : 'http://localhost:3000';
}

function readConfig(): DesktopConfig {
  try {
    const raw = fs.readFileSync(getConfigPath(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<DesktopConfig>;
    return { serverUrl: parsed.serverUrl?.trim() || getDefaultServerUrl() };
  } catch {
    return { serverUrl: getDefaultServerUrl() };
  }
}

function writeConfig(cfg: DesktopConfig): void {
  fs.mkdirSync(path.dirname(getConfigPath()), { recursive: true });
  fs.writeFileSync(getConfigPath(), JSON.stringify(cfg, null, 2), 'utf8');
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1400,
    height: 880,
    minWidth: 1080,
    minHeight: 720,
    title: 'MAWASIL GOLD — منظومة العمليات والإدارة',
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    backgroundColor: '#0D0E11',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const rendererIndex = path.join(__dirname, '..', 'dist-renderer', 'index.html');
  win.loadFile(rendererIndex);
}

app.whenReady().then(() => {
  ipcMain.handle('mawasil:get-config', () => readConfig());
  ipcMain.handle('mawasil:set-server-url', (_event, serverUrl: string) => {
    const clean = String(serverUrl || '').trim().replace(/\/+$/, '') || getDefaultServerUrl();
    writeConfig({ serverUrl: clean });
    return { serverUrl: clean };
  });

  ipcMain.handle('mawasil:save-export', async (_event, payload: { filename: string; content: string }) => {
    const result = await dialog.showSaveDialog({
      defaultPath: payload.filename || 'mawasil-export.csv',
    });
    if (result.canceled || !result.filePath) {
      return { saved: false };
    }
    fs.writeFileSync(result.filePath, payload.content, 'utf8');
    return { saved: true, filePath: result.filePath };
  });

  ipcMain.handle('mawasil:notify', (_event, payload: { title: string; body: string }) => {
    if (Notification.isSupported()) {
      new Notification({ title: payload.title, body: payload.body }).show();
    }
    return { ok: true };
  });

  ipcMain.handle('mawasil:print', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    win?.webContents.print({ silent: false, printBackground: true });
    return { ok: true };
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
