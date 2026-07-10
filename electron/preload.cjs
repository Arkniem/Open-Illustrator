/* Adoby Illistrator — Electron preload: safe desktop bridge exposed as window.desktop */
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  isDesktop: true,
  platform: process.platform,

  /* file dialogs — encoding: 'utf8' (default) | 'binary' (ArrayBuffer) */
  openFile: (opts) => ipcRenderer.invoke('dialog:open', opts),
  saveFileAs: (opts) => ipcRenderer.invoke('dialog:save', opts),

  /* direct fs (silent save to a known path) */
  readFile: (path, encoding) => ipcRenderer.invoke('fs:read', path, encoding),
  writeFile: (path, data, encoding) => ipcRenderer.invoke('fs:write', path, data, encoding),
  exists: (path) => ipcRenderer.invoke('fs:exists', path),
  showInFolder: (path) => ipcRenderer.invoke('app:showInFolder', path),

  /* system fonts */
  listFonts: () => ipcRenderer.invoke('fonts:list'),
  readFont: (path) => ipcRenderer.invoke('fonts:read', path),

  /* system clipboard */
  clipboardWriteSVG: (svgText, pngDataURL) => ipcRenderer.invoke('clipboard:writeSVG', svgText, pngDataURL),
  clipboardReadText: () => ipcRenderer.invoke('clipboard:readText'),
  clipboardReadImage: () => ipcRenderer.invoke('clipboard:readImage'),

  /* printing / app */
  print: () => ipcRenderer.invoke('app:print'),
  version: () => ipcRenderer.invoke('app:version'),

  /* opened via file association / second instance */
  onOpenPath: (cb) => ipcRenderer.on('open-path', (e, p) => cb(p))
});
