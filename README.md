# nullbox://os

> A 100% client-side, zero-backend, ad-free **developer IDE-styled utility OS** and **fullscreen screensaver suite**.
> Inspired by the single-purpose-tool school of [JasperBernaers.com](https://jasperbernaers.com), rebuilt as one persistent
> VS Code / Linux-terminal hybrid workspace that runs entirely in your browser tab.

No accounts. No servers. No uploads. No ads. Every byte of every tool — canvas rendering, Web Audio synthesis, JSON diffs,
QR matrices, ISS telemetry caching — happens on your machine. Pull the network cable out and it still works.

![modules](https://img.shields.io/badge/modules-18%20working-39d353) ![backend](https://img.shields.io/badge/backend-none-58a6ff) ![stack](https://img.shields.io/badge/React%2019-TS%20%C2%B7%20Vite%20%C2%B7%20Tailwind%204-c9d1d9)

---

## Quick start

```bash
npm install
npm run dev           # http://localhost:5173
npm run build         # → dist/          installable PWA (manifest + offline service worker)
npm run build:single  # → dist-single/index.html   one portable file, runs from file://
npm run preview       # serve dist/ at http://localhost:4173
```

There is no runtime configuration and no API key to set. See **[Install it on your PC](#install-it-on-your-pc)**.

---

## Install it on your PC

There is nothing to compile at runtime and nothing to sign up for. Pick the path that suits you — the
first one is the "real" install, the others need no installer at all.

### 1. Windows installer — `nullbox-setup.exe` (recommended)

Download **`releases/nullbox-setup.exe`** (≈1.8 MB, x64, Windows 10/11) and double-click it:

1. **Welcome** — shows the install location: `%LOCALAPPDATA%\Programs\nullbox`. No admin password is ever asked
   for; everything is written under your user profile (`HKCU` only).
2. **Options** — tick any of: desktop shortcut · Start menu entry (plus a second shortcut that launches straight
   into a screensaver) · start with Windows · launch when setup finishes.
3. **Install** — writes `nullbox.exe`, the whole web app as `nullbox.html`, and `README.txt`.
4. **Done** — *Launch nullbox* or *Open install folder*.

Then:

- **`nullbox.exe` opens the launcher**: all 18 modules in an IDE-styled window. Pick one → it opens in your
  default browser, or press **Ctrl+1 … Ctrl+6** to run a screensaver **natively, inside the window** (no browser
  involved at all), **F11** for fullscreen, **ESC** to come back.
- **File ▸ Save portable copy** writes the entire app back out as one HTML file you can carry anywhere.
- **Uninstall** works like any other Windows app (Settings ▸ Apps, or `nullbox.exe /uninstall`) and removes the
  shortcuts, the Run-key entry and the install folder.

Prefer no installer? **`releases/nullbox.exe`** is the same application with no setup at all: drop it in a folder
and run it. Add `/portable` if you also want its settings stored next to the exe instead of in `%APPDATA%`.

```bash
nullbox.exe                 # launcher window
nullbox.exe /portable       # settings in .\nullbox.ini
nullbox.exe /screensaver    # straight into a fullscreen screensaver
nullbox.exe /uninstall      # remove the installed copy
```

> **How the EXE is built** — `npm run build:windows` compiles `desktop/win32/*.c` with `zig cc` for
> `x86_64-windows-gnu`, embeds the single-file HTML plus a 16/24/32/48/64/128/256 px icon, and statically links
> everything, so the result has **no runtime dependencies and no Visual C++ redistributable**. The build also runs
> a PE verifier that checks the machine type, GUI subsystem, resource directory and payload sizes.
> Nothing has to be installed to build it except Zig.

### 2. Install as a desktop app (PWA) — no download


```bash
npm install && npm run build      # static bundle in dist/
npx serve dist                    # or: npm run preview  (http://localhost:4173)
```

Open it in Chrome / Edge / Brave and click the **⊕ install icon** in the address bar — or use the
**[ Install app ]** button in the top bar (also in ⚙ settings and the command palette, `Ctrl+K` → “install”).
You get:

- its own window with no browser chrome, a taskbar / Start-menu / dock icon and jump-list shortcuts
  (Matrix, Lava Lamp, Notepad, Arcade);
- a **service worker that precaches every asset**, so the installed app runs with the network completely off;
- your pins, notes, tabs, high scores and screensaver settings saved in that install.

> Serve the built `dist/` folder from any static host — GitHub Pages, Netlify, Cloudflare Pages, S3, a Raspberry Pi,
> even a `python3 -m http.server`. HTTPS (or `localhost`) is required for the install prompt and offline cache.
> Firefox has no PWA installer — use a Chromium browser, or path 2.

### 3. One portable HTML file — no server, no install

```bash
npm run build:single        # → dist-single/index.html  (~550 kB, everything inlined)
```

Copy that single file anywhere (desktop, USB stick, network share) and double-click it — it runs from `file://`
with every tool working. For a window that looks like a real app:

```bash
# Windows
"C:\Program Files\Google\Chrome\Application\chrome.exe" --app="file:///C:/nullbox/index.html"
# macOS
open -na "Google Chrome" --args --app="file:///Users/you/nullbox/index.html"
# Linux
google-chrome --app="file:///home/you/nullbox/index.html"
```

Right-click that shortcut → pin to taskbar / add to Start menu. (The in-app **Install** panel shows these commands
for your current URL, with copy buttons.)

### 4. Develop locally

```bash
npm run dev            # http://localhost:5173 with HMR
npm run typecheck      # strict TS, zero errors
npm run icons          # regenerate the PNG app icons from public/icon.svg
npm run ico            # pack those PNGs into public/icon.ico (16…256 px)
npm run build:windows  # build releases/nullbox-setup.exe + releases/nullbox.exe (needs Zig)
```

---

## The Windows app

`desktop/win32/` is the whole native side — three C files, no frameworks:

| File | What it is |
| --- | --- |
| `main.c` | entry point: `/uninstall`, `/portable`, `/screensaver`, URL routes, and the `/S` silent install |
| `nullbox.c` | the launcher window: module list, detail pane, menus, accelerators, and the six screensavers rendered with GDI (matrix rain, DVD bounce, Game of Life, lava lamp, BSOD prank, flip clock) |
| `installer.c` | `nullbox-setup.exe`: four-step owner-drawn installer, progress, shortcut creation, uninstall registration |
| `nb_util.c` | UTF-8 ↔ wide strings, embedded resources, `%APPDATA%`/`%LOCALAPPDATA%` paths, INI prefs, `.lnk` creation, registry |
| `nullbox.rc.in` | resource template: icon, manifest, version info, and the HTML/exe payloads |

Everything is double-buffered GDI on a 32-bit DIB, so there is no flicker and no dependency on a UI toolkit.

---

## The IDE shell

| Region | What it does |
| --- | --- |
| **Left file tree** | `profile.sh` home dashboard · `screensavers/` · `security-dev/` · `media-audio/` · `space-retro/` folders (expandable, auto-expand on navigate) · `terminal.sh` toggle · pinned favourites · collapsible to an icon rail |
| **Top bar** | Fuzzy command palette search, breadcrumb, live clock, `💤 Sleep / Screensaver Now`, settings popover (theme · default screensaver · auto-idle · scanlines) |
| **Tab strip** | Open tool appears as an editor tab with the active-accent underline, `wall url` copy, pin toggle, terminal toggle, `sleep` |
| **Bottom terminal** | Real CLI drawer (see commands below) |
| **Status bar** | `100% Client-Side • Zero Uploads • Offline Ready`, active path, online/offline, shortcut hints |

### Keyboard

| Shortcut | Action |
| --- | --- |
| `Ctrl/⌘ + K` | Command palette (fuzzy search every tool, action and wallpaper URL) |
| `Ctrl/⌘ + \`` | Toggle the terminal drawer |
| `Ctrl/⌘ + Shift + J` | Sleep — launch the default screensaver in fullscreen |
| `Esc` | Wake from any screensaver back to the IDE |
| `↑` / `↓` / `Enter` | Palette navigation |
| `↑` / `↓` in terminal | Command history |

### Terminal commands

```
help                        this message
apps-list                   list every tool, category and id
open <tool>                 open a tool by id, file name or fuzzy name
screensaver <name>          launch a screensaver fullscreen (default if omitted)
neofetch                    live system banner (cores, RAM, screen, uptime)
theme <dark|matrix|amber>   switch the palette
clear                       clear the buffer      (alias: Ctrl+L)
whoami · date · echo · exit
```

Aliases: `ls`, `list`, `apps`, `saver`, `wall`, `home`, `profile`.

---

## Screensavers & prank screens

All screensavers support **true Fullscreen API**, **ESC to wake**, a **2-second cursor auto-hide**, and can be launched
without chrome via a bookmarkable `#/wall/<id>` URL (see [Wallpaper mode](#wallpaper--desktop-screensaver-mode)).

1. **Matrix Digital Rain** — canvas katakana/hex rain, 5 palettes (Classic Green, Cyberpunk Cyan, Amber CRT, Blood Red,
   Rainbow), live speed + glyph-size + glow controls, digital clock overlay, and a **hidden message** that types itself out
   in the centre of the screen.
2. **Bouncing DVD Logo** — smooth vector logo, random colour shifts on every edge hit, **wall-hit & corner-hit counters**
   persisted in `localStorage`, custom text, motion trail, corner-magnet physics.
3. **Conway's Game of Life** — click-to-stamp interactive grid, play/pause, step, speed slider (1–40 gen/s), density
   reseed, wrap toggle and preset stamps: **Glider**, **Gosper Glider Gun**, **Pulsar**, Blinker, Acorn, R-Pentomino.
4. **Lava Lamp** — real metaball fluid: radial gradients composited with `lighter` + a live blur so blobs fuse, with
   buoyancy, wall squash, breathing radius, glass reflection; 5 colour gradients, heat speed, blob count, wobble, grain.
5. **Windows 11 BSOD & Fake OS Update** — pixel-honest Win 11 blue screen with editable **stop code**, "what failed",
   creeping percentage and decorative QR, plus **Windows Update** and **macOS Update** progress screens.
6. **Flip Clock & Orbit** — flip-card, ring or binary clock faces, 4 palettes, orbiting planetary rings.

### Wallpaper / desktop screensaver mode

```
#/wall/matrix        #/wall/dvd        #/wall/life      #/wall/lava
#/wall/bsod          #/wall/clock      #/wall/visualizer
```

These routes render **only** the visuals — no chrome, no buttons, no status bar. Point Lively Wallpaper, Wallpaper Engine,
or a `screenSaverDefaults` wrapper at them for a free desktop screensaver. **Auto-idle** (Off / 1m / 5m / 15m, in ⚙) fires
the screensaver automatically when mouse/keyboard activity stops.

---

## Security, developer & document tools

7. **Multi-Tab Code Notepad & Live Runner** — tabs (add/close/rename, per-tab language), line-numbered editor with Tab
   indentation, `localStorage` autosave, and a **sandboxed live preview** (`sandbox="allow-scripts"`, no same-origin) with
   a bridged console that captures `console.*`, errors and unhandled rejections. `Ctrl/⌘ + Enter` runs; optional live-run.
8. **Password Generator & Entropy Analyzer** — `crypto.getRandomValues` with rejection sampling (no `Math.random`),
   charset toggles, look-alike exclusion, diceware passphrases from a 1000-word list, entropy bits, strength bar,
   observed Shannon entropy, keyspace and crack-time estimates (throttled → nation-state) plus a *typed password*
   analyser that flags weak patterns. Recent values live in memory only.
9. **Email Header & SPF/DMARC Inspector** — unfolds raw headers, parses every `Received` hop into a timeline with delay
   per hop, parses `Authentication-Results` for SPF/DKIM/DMARC verdicts, and flags anomalies: From/Return-Path domain
   mismatch, Reply-To divergence, auth failures, clock skew ("travelled back in time"), slow hops, PHP `mail()` hints.
10. **JSON · Diff · RegEx Lab** — three panes: format/validate with syntax highlighting, indent slider and key sorting;
    LCS line **diff** with per-character intra-line highlighting; **RegEx tester** with flag toggles, match highlighting,
    capture groups, named groups and a cheat sheet.
11. **LLM Token & Cost Counter + PII Scrubber** — heuristic token estimates across GPT / Claude / Gemini / Llama
    context windows, per-model cost table (input, output, per 1k calls), context-usage meter, and a one-click **PII
    redactor** (emails, IPv4/IPv6, phones, Luhn-verified cards, SSN, IBAN, JWT, API keys, UUIDs) with toggles per type.

---

## Audio, synth & image tools (Web Audio API + Canvas)

12. **Web Audio Synth & Drum Loop Studio** — 8-step sequencer (Kick / Snare / Hi-Hat / Clap synthesised from oscillators
    and filtered noise — zero samples), BPM + swing, look-ahead scheduling against `AudioContext.currentTime`, plus a
    **playable 2-octave keyboard** (Sine / Square / Saw / Triangle, ADSR-shaped) mapped to `A W S E D F T G Y H U J K`.
13. **Mic / Audio Reactive Visualizer** — 2048-point FFT driving **bars**, **radial spokes + circular waveform**, or an
    **oscilloscope**; sources: built-in demo loop, local MP3/WAV (`createObjectURL`, never uploaded) or live microphone.
    Idle animation keeps it alive as a wallpaper.
14. **Image & Text to ASCII Art Studio** — built-in figlet-style **text banners** (two weights, A–Z 0–9 punctuation) and
    **image → ASCII** with configurable columns, charset ramps, colour output, **Braille (2×4 dot)** mode, invert, and
    `.txt` / `.png` export.
15. **Client-Side Image Compressor & QR Studio** — drag-and-drop compress/resize to WebP/JPEG/PNG with a quality slider,
    before/after previews, size + ratio deltas and presets (EXIF stripped by re-encode); plus a **QR generator** with
    custom colours, quiet zone, error correction and PNG/SVG export.

---

## Live space telemetry & retro games

16. **Cosmic Observatory & World Clock** — real-time **ISS telemetry** from the public `api.wheretheiss.at` endpoint,
    cached in `localStorage` so it keeps working offline (with a locally interpolated orbit when the network is gone); a
    rotating canvas globe with day/night terminator, orbit trail, city markers and the ISS track; **Earth/universe age and
    epoch counters**; and an editable **world-clock wall** using the IANA timezone database.
17. **Retro Arcade** — 60 fps canvas **Snake** (growing speed, wall collisions, persistent best score) and **Block Drop**
    (7 tetrominoes, wall kicks, ghost piece, next preview, line-clear scoring, level gravity), both with high scores in
    `localStorage` and a live mini-map of the stack.

---

## Hash router

```
#/                  home dashboard (profile.sh)
#/tool/<id>         a tool in the IDE shell   → bookmarkable deep link
#/wall/<id>         borderless wallpaper mode  → Lively / Wallpaper Engine
```

Ids: `matrix`, `dvd`, `life`, `lava`, `bsod`, `clock`, `notepad`, `passwords`, `email`, `json`, `tokens`, `synth`,
`visualizer`, `ascii`, `images`, `observatory`, `arcade`, `profile`.

---

## Architecture

```
├ public/                icon.svg → generated PNG icons, manifest.webmanifest, sw.js (built)
├ scripts/               generate-icons.mjs (pure-Node PNG encoder) · build-single.mjs
src/
├ index.css            design tokens + 3 themes + component layer
├ settings.tsx         theme / default screensaver / idle / scanlines (persisted)
├ registry.ts          single source of truth: id, file, icon, keywords, category, component
├ App.tsx              shell, shortcuts, idle timer, routes
├ components/          TopBar · Sidebar · CommandPalette · Terminal · StatusBar · ToolFrame
│                      ScreensaverHost · controls.tsx (Section/Row/Slider/Segmented/Stat…)
├ lib/                 router · hooks(localStorage, rAF, hi-dpi canvas) · fullscreen
│                      fuzzy matcher · audio engine · crypto/entropy · install/PWA · utils
└ tools/               screensavers/ · dev/ · media/ · space/ · Home.tsx
```

- **Strict TypeScript**, no `any` in app code, `noUnusedLocals` on.
- Each tool is a self-contained module registered in `registry.ts` — add one file + one registry entry to extend the OS.
- Persistence is a tiny `useLocalStorage` hook (namespaced keys, same-tab sync via a custom event) — no state library.
- Animation loops read live settings through refs, so sliders and palettes apply without restarting the render loop.
- Themes are CSS custom properties (`dark`, `matrix`, `amber`) applied via `data-theme` on `<html>`.
- The offline service worker and the icon PNGs are generated at **build** time (no native tooling): a small Vite
  plugin walks `dist/`, writes a versioned `sw.js` precache list, and `scripts/generate-icons.mjs` rasterises the SVG
  with a hand-rolled PNG encoder.

## Privacy

Nothing is uploaded, nothing is logged, there is no analytics and no third-party script. The only network request in the
entire app is the ISS telemetry fetch (optional, cached, fails gracefully). Image, audio, header and document data never
leave the tab; microphone input is analysed in-graph and never recorded.

## Licence

MIT.
