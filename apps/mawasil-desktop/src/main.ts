import { app, BrowserWindow, ipcMain } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

interface DesktopConfig {
  serverUrl: string;
}

function getConfigPath(): string {
  return path.join(app.getPath('userData'), 'mawasil-desktop-config.json');
}

function readConfig(): DesktopConfig {
  try {
    const raw = fs.readFileSync(getConfigPath(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<DesktopConfig>;
    return { serverUrl: parsed.serverUrl?.trim() || 'http://localhost:3000' };
  } catch {
    return { serverUrl: 'http://localhost:3000' };
  }
}

function writeConfig(cfg: DesktopConfig): void {
  fs.mkdirSync(path.dirname(getConfigPath()), { recursive: true });
  fs.writeFileSync(getConfigPath(), JSON.stringify(cfg, null, 2), 'utf8');
}

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1366,
    height: 860,
    minWidth: 1024,
    minHeight: 700,
    title: 'MAWASIL DESKTOP — منظومة العمليات والإدارة',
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
    const clean = String(serverUrl || '').trim().replace(/\/+$/, '') || 'http://localhost:3000';
    writeConfig({ serverUrl: clean });
    return { serverUrl: clean };
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
