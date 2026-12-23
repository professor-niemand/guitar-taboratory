# Guitar Taboratory

A free, open-source guitar tab app that runs in the browser. Make tabs, play them back, practise
with slow-down and loops, and save them as Guitar Pro, PDF, MIDI or text. Nothing is uploaded;
everything stays on the device. It can be installed as an app and works offline.

## Run it on your computer

It needs a tiny local web server (browsers block some features on plain files).

1. Open a terminal in this folder.
2. `python3 -m http.server 8081 --bind 127.0.0.1` (starts a simple web server on port 8081, reachable from this computer only)
3. Open http://localhost:8081
4. Stop it with Ctrl+C.

## Put it online (GitHub Pages)

Upload this folder's contents to a repository, then in the repository settings switch on Pages for the
main branch. All paths are relative, so it also works from a sub-folder address. https is also what
makes install-as-app and offline mode work on phones.

## After you change any file

Run `python3 build_sw.py` in this folder. It rewrites `sw.js` (the list of files kept for offline use and
a version stamp). Without it, installed copies keep showing the old version.

## What is where

- `index.html` – the page
- `css/style.css` – layout and look (colours, sizes and fonts are CSS variables)
- `js/model.js` – the tab as plain data, editing rules, conversion to alphaTex and back
- `js/appearance.js` – colours, fonts, button options, contrast check
- `js/store.js` – the library (IndexedDB) and backup/restore
- `js/app.js` – connects everything to the buttons
- `vendor/` – alphaTab (tab drawing and sound), its music font and sound bank, and the UI fonts
- `sw.js`, `manifest.webmanifest`, `icons/` – install and offline
- `TESTING-CHECKLIST.md` – things to try

## Licences and attribution

- alphaTab: MPL-2.0 (`vendor/alphatab/LICENSE-alphaTab-MPL-2.0.txt`, third-party notices alongside).
  alphaTab asks that the small “alphaTab.net” mark it draws on scores stays visible, including in print and PDF.
  Please keep it. See https://alphatab.net/docs/attribution
- Bravura music font: SIL OFL. SONiVOX sound bank: Apache 2.0.
- UI fonts: Atkinson Hyperlegible, Nunito, Archivo Black, JetBrains Mono, all SIL OFL (`vendor/fonts/`).
- The code of this app: GPL version 3 only (see `LICENSE`). Copyright 2026 professor-niemand.
