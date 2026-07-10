# Adoby Illistrator — Desktop Application Plan (Electron)

The browser build is fully functional on its own; the desktop shell removes the last
platform limitations. Everything here is additive — the same `index.html` runs in both.

## Architecture
```
electron/main.cjs      main process: window, native dialogs, fs, font scan, clipboard, print,
                       single-instance + .aidoc file association
electron/preload.cjs   contextBridge → window.desktop (isolated, no nodeIntegration)
js/desktop-bridge.js   renderer glue: detects window.desktop and upgrades the app
vendor/opentype.min.js copied from node_modules on install (font parsing in the renderer)
```
Security posture: `contextIsolation: true`, `nodeIntegration: false`, all native power behind
explicit IPC handlers; external links open in the OS browser.

## What the desktop shell unlocks (and how)
| Capability | Browser status | Desktop implementation |
|---|---|---|
| **Create Outlines** (text → real vector glyphs) | impossible (no font file access) | scan `C:\Windows\Fonts` (+ user fonts), parse TTF/OTF with opentype.js, `font.getPath()` per line with kerning/tracking → path group replaces the text node |
| Full system font list in Character panel | partial (`queryLocalFonts` needs permission) | direct font-directory scan, family/style index with lazy parsing |
| Glyphs panel (planned wave 3) | not feasible | enumerate glyphs from the parsed font, click to insert |
| Silent Save / Save As | always re-prompts (download or picker) | remembered absolute path + `fs.writeFile`; title bar tracks the file |
| Open with double-click (`.aidoc`) | n/a | NSIS file association + single-instance `open-path` IPC |
| System clipboard (SVG/PNG in and out of other apps) | sandboxed | `clipboard.write` with SVG text + rasterized PNG; paste detects SVG text or image |
| Print | n/a | `webContents.print()` |
| Reveal in Explorer, recent-file paths | n/a | `shell.showItemInFolder` |
| Linked (not embedded) placed images | must embed dataURLs | keep absolute path in `node.href` meta, re-read on open, relink dialog (wave 3) |

## Build & run
```
npm install        # electron + opentype.js; copies opentype into vendor/
npm start          # launch the desktop app
npm run dist       # NSIS installer via electron-builder (add as devDependency when packaging)
```

## Rollout
1. **Now**: shell + bridge scaffolded; native open/save/print/clipboard/outline commands
   re-register over the browser implementations at `app:ready` (last registration wins).
2. **After module wave 1 lands**: verify bridge against the real `AI.io` (SVG import hook
   `AI.io.importSVGText` is feature-detected).
3. **Wave 3 (desktop features)**: Glyphs panel, linked-file workflow with relink/missing-file
   resolution, PDF export via `printToPDF`, packaged installer + icon.
