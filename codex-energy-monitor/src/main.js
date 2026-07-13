const { app, BrowserWindow, ipcMain, screen } = require('electron');
const fs = require('fs');
const path = require('path');

const WINDOW_SIZE = { width: 33, height: 110 };
const CONFIG_NAME = 'window-state.json';
const isDev = !app.isPackaged || process.argv.includes('--dev');

let mainWindow;
let reloadTimer;

if (isDev) {
  app.setPath('userData', path.join(app.getPath('temp'), 'codex-energy-monitor-dev'));
}

function configPath() {
  return path.join(app.getPath('userData'), CONFIG_NAME);
}

function readWindowState() {
  try {
    return JSON.parse(fs.readFileSync(configPath(), 'utf8'));
  } catch {
    return null;
  }
}

function saveWindowState(win) {
  if (!win || win.isDestroyed()) return;
  const [x, y] = win.getPosition();
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify({ x, y }, null, 2));
}

function clampToDisplay(bounds) {
  const display = screen.getDisplayNearestPoint({
    x: bounds.x ?? 0,
    y: bounds.y ?? 0,
  }).workArea;

  return {
    x: Math.min(Math.max(bounds.x, display.x), display.x + display.width - WINDOW_SIZE.width),
    y: Math.min(Math.max(bounds.y, display.y), display.y + display.height - WINDOW_SIZE.height),
  };
}

function createWindow() {
  const saved = readWindowState();
  const pos = saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)
    ? clampToDisplay(saved)
    : undefined;

  mainWindow = new BrowserWindow({
    width: WINDOW_SIZE.width,
    height: WINDOW_SIZE.height,
    minWidth: WINDOW_SIZE.width,
    minHeight: WINDOW_SIZE.height,
    maxWidth: WINDOW_SIZE.width,
    maxHeight: WINDOW_SIZE.height,
    x: pos?.x,
    y: pos?.y,
    frame: false,
    transparent: true,
    resizable: false,
    fullscreenable: false,
    maximizable: false,
    minimizable: false,
    hasShadow: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      devTools: isDev,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.on('moved', () => saveWindowState(mainWindow));
  mainWindow.on('close', () => saveWindowState(mainWindow));
  watchDevFiles(mainWindow);
}

function watchDevFiles(win) {
  if (!isDev || !win || win.isDestroyed()) return;

  const reload = () => {
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(() => {
      if (!win.isDestroyed()) {
        win.webContents.reloadIgnoringCache();
      }
    }, 80);
  };

  const rendererDir = path.join(__dirname, 'renderer');
  try {
    fs.watch(rendererDir, { recursive: true }, (_eventType, filename) => {
      if (!filename || /\.(html|css|js)$/i.test(filename)) {
        reload();
      }
    });
  } catch {
    // File watching is a convenience only; manual refresh still works.
  }

  try {
    fs.watch(path.join(__dirname, 'preload.js'), reload);
  } catch {
    // Ignore watcher setup failures.
  }
}

function walkRolloutFiles(root) {
  const results = [];
  const sessions = path.join(root, 'sessions');
  const archived = path.join(root, 'archived_sessions');

  function walk(dir, recursive) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory() && recursive) {
        walk(full, true);
      } else if (entry.isFile()) {
        const isSessionRollout = entry.name.startsWith('rollout-') && entry.name.endsWith('.jsonl');
        const isArchivedJsonl = !recursive && entry.name.endsWith('.jsonl');
        if (isSessionRollout || isArchivedJsonl) {
          const stat = fs.statSync(full);
          results.push({ full, mtimeMs: stat.mtimeMs });
        }
      }
    }
  }

  walk(sessions, true);
  walk(archived, false);
  return results.sort((a, b) => b.mtimeMs - a.mtimeMs);
}

function readRecentLines(file, byteLimit = 512 * 1024) {
  const stat = fs.statSync(file);
  const start = Math.max(0, stat.size - byteLimit);
  const size = stat.size - start;
  const fd = fs.openSync(file, 'r');
  try {
    const buffer = Buffer.alloc(size);
    fs.readSync(fd, buffer, 0, size, start);
    return buffer.toString('utf8').split(/\r?\n/);
  } finally {
    fs.closeSync(fd);
  }
}

function toLocalIso(seconds) {
  if (!Number.isFinite(seconds)) return null;
  return new Date(seconds * 1000).toISOString();
}

function fromEvent(event, sourceFile) {
  if (!event || event.type !== 'event_msg') return null;
  const payload = event.payload;
  if (!payload || payload.type !== 'token_count') return null;
  const limits = payload.rate_limits;
  if (!limits) return null;

  const primaryUsed = limits.primary?.used_percent;
  const secondaryUsed = limits.secondary?.used_percent;
  if (!Number.isFinite(primaryUsed) && !Number.isFinite(secondaryUsed)) return null;

  return {
    ok: true,
    plan: limits.plan_type || 'local',
    primary: {
      used: Number.isFinite(primaryUsed) ? primaryUsed : null,
      remaining: Number.isFinite(primaryUsed) ? Math.max(0, Math.min(100, 100 - primaryUsed)) : null,
      resetAt: toLocalIso(limits.primary?.resets_at),
    },
    secondary: {
      used: Number.isFinite(secondaryUsed) ? secondaryUsed : null,
      remaining: Number.isFinite(secondaryUsed) ? Math.max(0, Math.min(100, 100 - secondaryUsed)) : null,
      resetAt: toLocalIso(limits.secondary?.resets_at),
    },
    lastTokens: payload.info?.last_token_usage?.total_tokens || 0,
    sourceFile,
    updatedAt: new Date().toISOString(),
  };
}

function getLatestQuota() {
  const root = path.join(app.getPath('home'), '.codex');
  const files = walkRolloutFiles(root);

  for (const file of files) {
    const lines = readRecentLines(file.full);
    for (let index = lines.length - 1; index >= 0; index -= 1) {
      const line = lines[index];
      if (!line || !line.includes('"token_count"')) continue;
      try {
        const parsed = JSON.parse(line);
        const quota = fromEvent(parsed, file.full);
        if (quota) return quota;
      } catch {
        // Keep scanning older lines.
      }
    }
  }

  return {
    ok: false,
    message: 'No local quota snapshot',
    updatedAt: new Date().toISOString(),
  };
}

const gotSingleInstanceLock = isDev || app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else if (!isDev) {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
}

app.whenReady().then(() => {
  ipcMain.handle('quota:refresh', () => getLatestQuota());
  ipcMain.handle('window:close', () => {
    if (mainWindow) mainWindow.close();
  });
  createWindow();
});

app.on('window-all-closed', () => {
  app.quit();
});
