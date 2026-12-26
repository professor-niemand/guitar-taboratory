# Taboratory

**Try it:** https://professor-niemand.github.io/taboratory/

A free, open-source guitar tab app that runs in the browser. Make tabs, play them back,
practise with slow-down and loops, and save them as Guitar Pro, PDF, MIDI or text.
Nothing is uploaded; everything stays on the device. It can be installed as an app and
works offline.

## Run it on your computer

It needs a tiny local web server, because browsers block some features on plain files.

1. Open a terminal in this folder.
2. `python3 -m http.server 8081 --bind 127.0.0.1`
   - `-m http.server` runs Python's built-in web server.
   - `8081` is the port; change it if something else is using it.
   - `--bind 127.0.0.1` keeps it reachable from this computer only, not from the network.
3. Open http://localhost:8081
4. Stop it with Ctrl+C.

## Put it online (GitHub Pages)

Upload this folder's contents to a repository, then switch on Pages for the main branch in
the repository settings. Every path in the app is relative, so it also works from a
sub-folder address. An https address is also what makes install-as-an-app and offline mode
work on phones.

## After you change any file

Run `python3 build_sw.py` in this folder. It rewrites `sw.js`, which lists the files kept
for offline use and carries a version stamp made from their contents. Without it, installed
copies keep showing the old version.

## What is where

| File | What it does |
| --- | --- |
| `index.html` | the page: every button, panel and dialog |
| `css/style.css` | layout and look; all colours and sizes are CSS variables |
| `js/model.js` | a tab as plain data, the editing rules, and conversion to and from alphaTab |
| `js/appearance.js` | colours, fonts, button options, and the readability maths |
| `js/store.js` | the library (IndexedDB) and backup/restore |
| `js/app.js` | wires the page to everything else |
| `vendor/` | alphaTab, its music font and sound bank, and the four interface fonts |
| `sw.js`, `manifest.webmanifest`, `icons/` | installing and offline use |
| `build_sw.py` | regenerates `sw.js` |
| `TESTING-CHECKLIST.md` | things to try |

Every file is commented line by line, so it can be read as well as run.

## How the colours stay readable

The user picks six colours. Writing never takes one of those colours blindly: each piece of
text works out whether the chosen colour is comfortable against whatever it is sitting on,
and uses black or white instead when it is not. The maths is in `appearance.js`
(`contrast`, `readable`, `labelOn`, `fadeButReadable`), and Settings tells the user when a
colour has been substituted. This means no combination of settings can make the app
unreadable.

## Licences and attribution

- alphaTab: MPL-2.0 (`vendor/alphatab/LICENSE-alphaTab-MPL-2.0.txt`, with third-party
  notices alongside). alphaTab asks that the small "alphaTab.net" mark it draws on scores
  stays visible, including in print and PDF. Please keep it.
  See https://alphatab.net/docs/attribution
- Bravura music font: SIL OFL. SONiVOX sound bank: Apache 2.0.
- Interface fonts: Atkinson Hyperlegible, Nunito, Archivo Black and JetBrains Mono,
  all SIL OFL (`vendor/fonts/`).
- The code of this app: GPL version 3 only (see `LICENSE`). Copyright 2026 professor-niemand.
