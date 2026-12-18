const { app, BrowserWindow, ipcMain, globalShortcut, screen } = require('electron');
const path = require('path');
const fs = require('fs');

const POS_FILE = path.join(app.getPath('userData'), 'overlay-pos.json');
const WIDTH = 420;
const HEIGHT = 320;

function loadPosition() {
  try {
    return JSON.parse(fs.readFileSync(POS_FILE, 'utf8'));
  } catch {
    return null;
  }
}

function savePosition(pos) {
  try {
    fs.writeFileSync(POS_FILE, JSON.stringify(pos));
  } catch {

  }
}

let win;

function createWindow() {
  const saved = loadPosition();
  const { width: screenW, height: screenH } = screen.getPrimaryDisplay().workAreaSize;

  win = new BrowserWindow({
    width: WIDTH,
    height: HEIGHT,
    x: saved ? saved.x : screenW - WIDTH - 20,
    y: saved ? saved.y : screenH - HEIGHT - 20,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,

    focusable: false,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  win.setContentProtection(true);

  win.loadFile('index.html');

  if (process.env.OVERLAY_DEBUG) {
    win.webContents.on('console-message', (event) => {
      console.log('[renderer]', event.message);
    });
  }

  let saveTimer = null;
  win.on('moved', () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      const [x, y] = win.getPosition();
      savePosition({ x, y });
    }, 300);
  });
}

function teleportToCursor() {
  if (!win) return;
  const cursor = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(cursor);
  const { x: dx, y: dy, width: dw, height: dh } = display.workArea;

  let x = Math.round(cursor.x - WIDTH / 2);
  let y = Math.round(cursor.y - HEIGHT / 2);
  x = Math.max(dx, Math.min(x, dx + dw - WIDTH));
  y = Math.max(dy, Math.min(y, dy + dh - HEIGHT));

  win.setPosition(x, y);
  savePosition({ x, y });
}

app.whenReady().then(() => {
  createWindow();

  const okM = globalShortcut.register('CommandOrControl+Shift+M', teleportToCursor);
  const okO = globalShortcut.register('CommandOrControl+Shift+O', () => {
    if (win) win.webContents.send('scroll-down');
  });
  const okY = globalShortcut.register('CommandOrControl+Shift+Y', () => {
    if (win) win.webContents.send('scroll-up');
  });
  const okH = globalShortcut.register('CommandOrControl+Shift+H', () => {
    if (win) win.webContents.send('trigger-sequence-add');
  });
  const okG = globalShortcut.register('CommandOrControl+Shift+G', () => {
    if (win) win.webContents.send('trigger-sequence-analyze');
  });

  if (!okM || !okO || !okY || !okH || !okG) {
    console.warn('Could not register a global shortcut. Check for conflicts.');
  }
});

app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => globalShortcut.unregisterAll());

ipcMain.on('overlay-close', () => app.quit());
