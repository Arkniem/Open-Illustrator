/* Adoby Illistrator — Electron main process: window, native file IO, font access, clipboard, file association. */
'use strict';
const { app, BrowserWindow, ipcMain, dialog, Menu, clipboard, nativeImage, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const os = require('os');

let win = null;
let pendingOpenPath = null;

/* ---------- single instance + .aidoc file association ---------- */
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (e, argv) => {
    const p = argvDocPath(argv);
    if (p) sendOpenPath(p);
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
}
function argvDocPath(argv) {
  return (argv || []).find(a => /\.(aidoc|json|svg)$/i.test(a) && fs.existsSync(a)) || null;
}
function sendOpenPath(p) {
  if (win && win.webContents) win.webContents.send('open-path', p);
  else pendingOpenPath = p;
}

/* ---------- window ---------- */
function createWindow() {
  win = new BrowserWindow({
    width: 1680,
    height: 980,
    minWidth: 940,
    minHeight: 600,
    backgroundColor: '#2b2b2b',
    title: 'Adoby Illistrator',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false
    }
  });
  Menu.setApplicationMenu(null); /* the app draws its own menubar */
  win.loadFile(path.join(__dirname, '..', 'index.html'));
  win.webContents.on('did-finish-load', () => {
    if (pendingOpenPath) { sendOpenPath(pendingOpenPath); pendingOpenPath = null; }
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.on('closed', () => { win = null; });
}

app.whenReady().then(() => {
  pendingOpenPath = argvDocPath(process.argv);
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('open-file', (e, p) => { e.preventDefault(); sendOpenPath(p); }); /* macOS */
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

/* ---------- IPC: dialogs & filesystem ---------- */
const DOC_FILTERS = [
  { name: 'Adoby Illistrator Document', extensions: ['aidoc', 'json'] },
  { name: 'SVG', extensions: ['svg'] },
  { name: 'All Files', extensions: ['*'] }
];

ipcMain.handle('dialog:open', async (e, opts) => {
  opts = opts || {};
  const r = await dialog.showOpenDialog(win, {
    title: opts.title || 'Open',
    filters: opts.filters || DOC_FILTERS,
    properties: ['openFile']
  });
  if (r.canceled || !r.filePaths.length) return null;
  const p = r.filePaths[0];
  return readFileResult(p, opts.encoding);
});

ipcMain.handle('dialog:save', async (e, opts) => {
  opts = opts || {};
  const r = await dialog.showSaveDialog(win, {
    title: opts.title || 'Save As',
    defaultPath: opts.defaultPath || undefined,
    filters: opts.filters || DOC_FILTERS
  });
  if (r.canceled || !r.filePath) return null;
  writeAny(r.filePath, opts.data, opts.encoding);
  return { path: r.filePath, name: path.basename(r.filePath) };
});

ipcMain.handle('fs:read', (e, p, encoding) => readFileResult(p, encoding));
ipcMain.handle('fs:write', (e, p, data, encoding) => { writeAny(p, data, encoding); return { path: p, name: path.basename(p) }; });
ipcMain.handle('fs:exists', (e, p) => fs.existsSync(p));

function readFileResult(p, encoding) {
  const enc = encoding === 'binary' ? null : 'utf8';
  const raw = fs.readFileSync(p, enc === null ? undefined : { encoding: enc });
  return {
    path: p,
    name: path.basename(p),
    data: enc === null ? raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) : raw
  };
}
function writeAny(p, data, encoding) {
  if (encoding === 'binary' || data instanceof ArrayBuffer) fs.writeFileSync(p, Buffer.from(data));
  else fs.writeFileSync(p, String(data), 'utf8');
}

/* ---------- IPC: system fonts ---------- */
const FONT_EXT = /\.(ttf|otf|ttc)$/i;
function fontDirs() {
  const dirs = [];
  if (process.platform === 'win32') {
    dirs.push(path.join(process.env.WINDIR || 'C:/Windows', 'Fonts'));
    if (process.env.LOCALAPPDATA) dirs.push(path.join(process.env.LOCALAPPDATA, 'Microsoft', 'Windows', 'Fonts'));
  } else if (process.platform === 'darwin') {
    dirs.push('/System/Library/Fonts', '/Library/Fonts', path.join(os.homedir(), 'Library', 'Fonts'));
  } else {
    dirs.push('/usr/share/fonts', '/usr/local/share/fonts', path.join(os.homedir(), '.fonts'));
  }
  return dirs.filter(d => { try { return fs.statSync(d).isDirectory(); } catch { return false; } });
}
ipcMain.handle('fonts:list', () => {
  const out = [];
  for (const dir of fontDirs()) {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true, recursive: true }); } catch { continue; }
    for (const ent of entries) {
      if (!ent.isFile || !ent.isFile()) continue;
      if (!FONT_EXT.test(ent.name)) continue;
      const full = path.join(ent.parentPath || ent.path || dir, ent.name);
      let size = 0, mtime = 0;
      try { const st = fs.statSync(full); size = st.size; mtime = st.mtimeMs; } catch { continue; }
      out.push({ file: full, base: ent.name, size, mtime });
    }
  }
  return out;
});
ipcMain.handle('fonts:read', (e, p) => {
  if (!FONT_EXT.test(p)) throw new Error('not a font file');
  const buf = fs.readFileSync(p);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
});

/* ---------- IPC: system clipboard ---------- */
ipcMain.handle('clipboard:writeSVG', (e, svgText, pngDataURL) => {
  /* write SVG as text; optionally also a rasterized PNG for apps that only take images */
  clipboard.clear();
  const payload = { text: svgText };
  if (pngDataURL) payload.image = nativeImage.createFromDataURL(pngDataURL);
  clipboard.write(payload);
  return true;
});
ipcMain.handle('clipboard:readText', () => clipboard.readText());
ipcMain.handle('clipboard:readImage', () => {
  const img = clipboard.readImage();
  return img.isEmpty() ? null : img.toDataURL();
});

/* ---------- IPC: printing & misc ---------- */
ipcMain.handle('app:print', async () => {
  if (!win) return false;
  return new Promise(res => win.webContents.print({}, ok => res(ok)));
});
ipcMain.handle('app:version', () => app.getVersion());
ipcMain.handle('app:showInFolder', (e, p) => { shell.showItemInFolder(p); return true; });
