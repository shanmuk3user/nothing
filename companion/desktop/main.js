// The desktop part: a see-through window on top of everything, the tray icon and hotkeys,
// the two local engines, and the PC actions.
'use strict';
const { execFile, execFileSync } = require('node:child_process');
const { app, BrowserWindow, Menu, Tray, dialog, globalShortcut, ipcMain, nativeImage, protocol, screen, session, shell } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const geometry = require('./geometry.js');
const { approvalNeeded } = require('./policy.js');
const { TOOLS, runTool, prepare, describe, powershell } = require('./tools.js');
const { createServer } = require('./servers.js');

const root = path.join(__dirname, '..'); // the companion folder
const runtime = path.join(root, 'runtime');
const CHAT_PORT = 8713;
const SPEECH_PORT = 8714;
const HOTKEYS = { talk: 'Control+Alt+Space', chat: 'Control+Alt+C', stop: 'Control+Alt+X' };

app.setName('Companion');
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// Draw the 3D model even on old or missing graphics drivers. Only local content is ever shown.
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-unsafe-swiftshader');
if (process.env.COMPANION_NO_GPU) app.disableHardwareAcceleration();

let win = null;
let tray = null;
let settings = { freedom: null, walk: true, height: null, anchor: null, admin: false };
let notice = ''; // something to tell them once the window is up
let place; // { anchor, height, open }
let dragging = null;
let menuInfo = { characters: [], current: '', muted: false, handsFree: false };

// ---------------------------------------------------------------- files and settings

const userFile = (...parts) => path.join(app.getPath('userData'), ...parts);

function loadSettings() {
  try {
    settings = { ...settings, ...JSON.parse(fs.readFileSync(userFile('settings.json'), 'utf8')) };
  } catch {
    /* first start */
  }
}

function saveSettings() {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(userFile('settings.json'), JSON.stringify(settings, null, 1));
}

/** A program inside the newest runtime/ folder with this prefix, wherever the zip put it. */
function inRuntime(prefix, program) {
  const folders = fs.existsSync(runtime)
    ? fs.readdirSync(runtime, { withFileTypes: true }).filter((e) => e.isDirectory() && e.name.startsWith(prefix)).map((e) => e.name).sort()
    : [];
  const folder = path.join(runtime, folders.at(-1) ?? prefix);
  const find = (at, depth) => {
    for (const entry of fs.existsSync(at) ? fs.readdirSync(at, { withFileTypes: true }) : []) {
      const full = path.join(at, entry.name);
      if (entry.isFile() && entry.name.toLowerCase() === program) return full;
      if (entry.isDirectory() && depth < 3) {
        const found = find(full, depth + 1);
        if (found) return found;
      }
    }
    return null;
  };
  return find(folder, 0) ?? path.join(folder, program);
}

/** The chat model start.bat chose, or any model file it downloaded. */
function chatModel() {
  try {
    const chosen = fs.readFileSync(path.join(runtime, 'model-path.txt'), 'utf8').trim();
    if (chosen && fs.existsSync(chosen)) return chosen;
  } catch {
    /* not written */
  }
  const folder = path.join(runtime, 'models');
  const found = fs.existsSync(folder) ? fs.readdirSync(folder).find((name) => name.endsWith('.gguf')) : null;
  return found ? path.join(folder, found) : null;
}

/** Relative to the app folder when inside it: not every program can open a path with unusual letters. */
const local = (file) => (file.startsWith(root + path.sep) ? path.relative(root, file) : file);

const modelFile = (character) =>
  [
    character && userFile('models', `${character}.vrm`),
    userFile('models', 'default.vrm'),
    path.join(root, 'model.vrm'),
    path.join(runtime, 'sample.vrm'),
  ].find((file) => file && fs.existsSync(file));

const characterIds = () =>
  fs
    .readdirSync(path.join(root, 'characters'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(root, 'characters', entry.name, 'persona.md')))
    .map((entry) => entry.name)
    .sort((a, b) => (a === 'nova' ? -1 : b === 'nova' ? 1 : a.localeCompare(b)));

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.md': 'text/markdown' };

async function serveFile(request) {
  const url = new URL(request.url);
  let file = null;
  const headers = { 'Cache-Control': 'no-store' };
  if (url.pathname === '/model.vrm') {
    file = modelFile(url.searchParams.get('character')?.replace(/[^\w-]/g, ''));
    const info = file && (await fs.promises.stat(file).catch(() => null));
    if (info) headers['X-Model'] = encodeURIComponent(`${file} ${info.size} ${info.mtimeMs}`);
  } else {
    const relative = decodeURIComponent(url.pathname).slice(1);
    const resolved = path.resolve(root, relative);
    if ((relative === 'index.html' || /^(app|characters|behaviour|animations)\//.test(relative)) && resolved.startsWith(root + path.sep)) {
      file = resolved;
    }
  }
  const data = file ? await fs.promises.readFile(file).catch(() => null) : null;
  if (!data) return new Response('Not found', { status: 404 });
  headers['Content-Type'] = TYPES[path.extname(file)] ?? 'application/octet-stream';
  return new Response(data, { headers });
}

// ---------------------------------------------------------------- engines

const cores = os.cpus().length;
const threads = Number(process.env.COMPANION_THREADS) || Math.max(1, cores <= 4 ? cores - 1 : Math.floor(cores / 2));
let chatServer;
let speechServer;
let serverState = { state: 'starting', text: 'Waking up…' };

function tell(channel, ...args) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, ...args);
}

function setServerState(state, text) {
  serverState = { state, text };
  tell('server', serverState);
}

// llama.cpp picks the build made for the processor. Windows 10 cannot run the one for the newest
// server processors (AMX): it stops at once with "illegal instruction". The next best build works.
const ILLEGAL_INSTRUCTION = 'exit code 3221225501';
function setAsideNewestBuild() {
  const file = path.join(path.dirname(inRuntime('llama-', 'llama-server.exe')), 'ggml-cpu-sapphirerapids.dll');
  if (!fs.existsSync(file)) return false;
  fs.renameSync(file, `${file}.unused`);
  return true;
}

let chatStops = [];
// It was running and stopped by itself: start it again, but not for ever.
function chatStopped(how) {
  chatStops = [...chatStops.filter((at) => Date.now() - at < 600000), Date.now()];
  if (chatStops.length > 2) return setServerState('error', `My thinking engine keeps stopping (${how}). Right-click me and choose "Open logs folder".`);
  startChat();
}

async function startChat() {
  const model = chatModel();
  const source = model ? ['-m', local(model)] : ['-hf', 'google/gemma-4-E2B-it-qat-q4_0-gguf', '-hff', 'gemma-4-E2B_q4_0-it.gguf'];
  chatServer?.stop();
  chatServer = createServer({
    command: inRuntime('llama-', 'llama-server.exe'),
    args: [
      ...source,
      '--no-mmproj',
      '--host', '127.0.0.1',
      '--port', String(CHAT_PORT),
      '-c', '16384',
      '-np', '2',
      '-t', String(threads),
      '--poll', process.env.COMPANION_POLL ?? '0',
      '--reasoning', 'off',
      '--cache-ram', '1024',
      '--cors-origins', 'app://companion',
      '--no-ui',
    ],
    port: CHAT_PORT,
    logFile: userFile('llama.log'),
    cwd: root,
    onExit: chatStopped,
  });
  setServerState('starting', model ? 'Waking up…' : 'Downloading my brain (3.4 GB). This takes a while.');
  try {
    await chatServer.start();
    setServerState('ready', '');
  } catch (error) {
    if (error.message.includes(ILLEGAL_INSTRUCTION) && setAsideNewestBuild()) return startChat();
    setServerState('error', `My thinking engine did not start. ${error.message} Right-click me and choose "Open logs folder".`);
  }
}

function speechEngine() {
  speechServer ??= createServer({
    command: inRuntime('whisper-', 'whisper-server.exe'),
    args: ['-m', local(path.join(runtime, 'models', 'ggml-base.en.bin')), '--host', '127.0.0.1', '--port', String(SPEECH_PORT), '-t', String(threads), '-l', 'en', '-sns'],
    port: SPEECH_PORT,
    logFile: userFile('whisper.log'),
    cwd: root,
  });
  return speechServer;
}

async function transcribe(wav) {
  await speechEngine().start();
  const form = new FormData();
  form.append('file', new Blob([wav], { type: 'audio/wav' }), 'speech.wav');
  form.append('response_format', 'json');
  form.append('temperature', '0.0');
  const response = await fetch(`http://127.0.0.1:${SPEECH_PORT}/inference`, { method: 'POST', body: form, signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error(`Speech recognition failed (${response.status}).`);
  const { text = '' } = await response.json();
  // Whisper writes sounds as [MUSIC] or (laughs); those are not words.
  return text.replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*/g, ' ').replace(/\s+/g, ' ').trim();
}

// ---------------------------------------------------------------- administrator rights

/** Whether this runs with administrator rights (Windows calls it a high integrity level). */
function isElevated() {
  if (process.platform !== 'win32') return false;
  try {
    const whoami = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'whoami.exe');
    return execFileSync(whoami, ['/groups'], { encoding: 'utf8', windowsHide: true }).includes('S-1-16-12288');
  } catch {
    return false;
  }
}
const elevated = isElevated();

/** What it takes to start this app again the same way. */
function startAgain() {
  const args = process.argv.slice(1).filter((arg) => arg !== '--elevated');
  return {
    COMPANION_EXE: process.execPath,
    COMPANION_ARGS: args.map((arg) => `"${arg.startsWith('-') ? arg : path.resolve(arg)}"`).join(' '),
    COMPANION_DIR: root,
    COMPANION_LINK: userFile('restart.lnk'),
  };
}

/** Start it again with administrator rights. Windows asks them first; false when they say no. */
async function startElevated() {
  const env = startAgain();
  env.COMPANION_ARGS += ' "--elevated"';
  app.releaseSingleInstanceLock();
  const result = await powershell(
    `try { Start-Process -FilePath $env:COMPANION_EXE -ArgumentList $env:COMPANION_ARGS -WorkingDirectory $env:COMPANION_DIR -Verb RunAs -ErrorAction Stop; 'STARTED' } catch { 'REFUSED' }`,
    env,
    { timeout: 300000 },
  );
  if (result.startsWith('STARTED')) return true;
  app.requestSingleInstanceLock();
  return false;
}

/** Start it again with the usual rights, from Explorer, through a shortcut that carries the arguments. */
async function startPlain() {
  app.releaseSingleInstanceLock();
  await powershell(
    `$link = (New-Object -ComObject WScript.Shell).CreateShortcut($env:COMPANION_LINK)
$link.TargetPath = $env:COMPANION_EXE
$link.Arguments = $env:COMPANION_ARGS
$link.WorkingDirectory = $env:COMPANION_DIR
$link.Save()
Start-Process explorer.exe ('"' + $env:COMPANION_LINK + '"')`,
    startAgain(),
  );
}

/** From the menu or the settings: give or take administrator rights. The app starts again. */
let changingRights = false; // one Windows question at a time
async function setAdmin(on) {
  if (changingRights) return;
  settings.admin = on;
  saveSettings();
  if (on === elevated) return tray?.setContextMenu(buildMenu());
  changingRights = true;
  await Promise.all([chatServer?.stop(), speechServer?.stop()]);
  if (on) {
    if (await startElevated()) return app.quit();
    settings.admin = false;
    saveSettings();
    tell('command', 'admin', false);
    tell('command', 'notice', 'Windows did not give me administrator rights.');
    tray?.setContextMenu(buildMenu());
    changingRights = false;
    startChat();
  } else {
    await startPlain();
    app.quit();
  }
}

// With administrator rights, Explorer opens things, so that they run with the usual rights.
const openPlainly = (target) =>
  new Promise((done) => execFile('explorer.exe', [`"${target}"`], { windowsVerbatimArguments: true }, () => done('')));

// ---------------------------------------------------------------- the window

const areaAt = (point) => screen.getDisplayNearestPoint(point).workArea;

function arrange() {
  const area = areaAt(place.anchor);
  place.height = geometry.clampHeight(place.height, area);
  place.anchor = geometry.clampAnchor(place.anchor, place.height, area);
  const { bounds, view } = geometry.layout(place.anchor, place.height, place.open, area);
  // setBounds with a fixed size: setPosition drifts in size on scaled screens.
  win.setBounds(bounds);
  tell('layout', view);
  return view;
}

function remember() {
  settings.anchor = place.anchor;
  settings.height = place.height;
  saveSettings();
}

function createWindow() {
  const area = screen.getPrimaryDisplay().workArea;
  const height = geometry.clampHeight(settings.height ?? geometry.defaultHeight(area), area);
  const anchor = settings.anchor ?? { x: area.x + area.width - Math.round(height * 0.6), y: area.y + area.height };
  place = { height, anchor: geometry.clampAnchor(anchor, height, areaAt(anchor)), open: false };
  const { bounds } = geometry.layout(place.anchor, place.height, false, areaAt(place.anchor));
  win = new BrowserWindow({
    ...bounds,
    title: 'Companion',
    transparent: true,
    frame: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  win.setAlwaysOnTop(true, 'floating');
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.once('ready-to-show', () => win.showInactive());
  win.on('closed', () => (win = null));
  win.loadURL('app://companion/index.html');
}

function trayIcon() {
  // A round dot, drawn here so no image file is needed (BGRA pixels).
  const size = 32;
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const distance = Math.hypot(x - 15.5, y - 15.5);
      if (distance > 14) continue;
      pixels.set(distance > 6 ? [255, 164, 147, 255] : [255, 255, 255, 255], (y * size + x) * 4);
    }
  }
  return nativeImage.createFromBitmap(pixels, { width: size, height: size });
}

function buildMenu() {
  const send = (name, value) => () => tell('command', name, value);
  const freedom = (level, label) => ({
    label,
    type: 'radio',
    checked: settings.freedom === level,
    click: () => tell('command', 'freedom', level),
  });
  return Menu.buildFromTemplate([
    { label: 'Chat', accelerator: HOTKEYS.chat, registerAccelerator: false, click: send('chat') },
    { label: 'Talk', accelerator: HOTKEYS.talk, registerAccelerator: false, click: send('talk') },
    { label: 'Hands-free talking', type: 'checkbox', checked: menuInfo.handsFree, click: send('hands-free') },
    { label: 'Stop everything', accelerator: HOTKEYS.stop, registerAccelerator: false, click: stopEverything },
    { type: 'separator' },
    {
      label: 'Character',
      submenu: [
        ...menuInfo.characters.map(({ id, name, about }) => ({
          label: about ? `${name}  (${about})` : name,
          type: 'radio',
          checked: id === menuInfo.current,
          click: send('character', id),
        })),
        { type: 'separator' },
        { label: 'New character…', click: send('new-character') },
      ],
    },
    { label: 'Walk around', type: 'checkbox', checked: settings.walk, click: send('walk') },
    { label: 'Walk now', click: send('walk-now') },
    { label: 'Dance', click: send('dance') },
    {
      label: 'Size',
      submenu: [
        ['Small', 0.3],
        ['Medium', 0.45],
        ['Large', 0.65],
      ].map(([label, share]) => ({
        label,
        click: () => {
          place.height = areaAt(place.anchor).height * share;
          arrange();
          remember();
        },
      })),
    },
    { label: 'Mute voice', type: 'checkbox', checked: menuInfo.muted, click: send('mute') },
    { type: 'separator' },
    {
      label: 'Access to my PC',
      submenu: [
        freedom('full', 'Full freedom'),
        freedom('ask', 'Ask me first'),
        freedom('off', 'Chat only'),
        { type: 'separator' },
        { label: 'Administrator rights (Windows asks first)', type: 'checkbox', checked: elevated, click: () => setAdmin(!elevated) },
      ],
    },
    { label: 'Change 3D model…', click: send('model') },
    { label: 'Settings and memory', click: send('settings') },
    { label: 'Open logs folder', click: () => shell.openPath(app.getPath('userData')) },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]);
}

// ---------------------------------------------------------------- PC actions

const approvals = new Map(); // id -> resolve
let approvalId = 0;
let allowAll = false; // "Allow everything until I quit"
let running = new AbortController();

function folders() {
  const home = app.getPath('home');
  const found = { home };
  for (const name of ['desktop', 'documents', 'downloads', 'pictures', 'music', 'videos']) {
    try {
      found[name] = app.getPath(name);
    } catch {
      found[name] = path.join(home, name[0].toUpperCase() + name.slice(1));
    }
  }
  return found;
}

const pcFacts = () => {
  const places = folders();
  const rights = elevated
    ? 'You have administrator rights on it.'
    : 'You have no administrator rights on it. For something that needs them, say they can right-click you and tick "Administrator rights".';
  return `Their PC runs Windows. The computer is called ${os.hostname()}. Their user name is ${os.userInfo().username}. Home folder: ${places.home}. Desktop: ${places.desktop}. Documents: ${places.documents}. Downloads: ${places.downloads}. ${rights}`;
};

function logAction(name, args, result) {
  const line = `${new Date().toISOString()} ${name} ${JSON.stringify(args)}\n  -> ${String(result).replace(/\s+/g, ' ').slice(0, 500)}\n`;
  fs.appendFile(userFile('actions.log'), line, () => {});
}

function askApproval(request) {
  const id = ++approvalId;
  return new Promise((resolve) => {
    const timer = setTimeout(() => finish('deny'), 120000);
    const finish = (choice) => {
      clearTimeout(timer);
      approvals.delete(id);
      tell('approval', { id, done: true });
      resolve(choice);
    };
    approvals.set(id, finish);
    tell('approval', { id, ...request });
  });
}

async function useTool(name, request) {
  const args = prepare(name, request, folders());
  if (settings.freedom !== 'full' && settings.freedom !== 'ask') return 'Not allowed: they have not given you access to the PC.';
  const signal = running.signal;
  // "Allow all until I quit" works like full freedom: what could destroy a lot still asks.
  const blanket = settings.freedom === 'ask' && allowAll;
  const reason = approvalNeeded(blanket ? 'full' : settings.freedom, name, args);
  if (reason) {
    const choice = await askApproval({ title: describe(name, args), reason, canAllowAll: settings.freedom === 'ask' && !blanket });
    if (choice === 'deny' || signal.aborted) {
      logAction(name, args, 'refused');
      return 'Not done: they did not allow it.'; // brain.js looks for "Not done:"
    }
    if (choice === 'always') allowAll = true;
  }
  const host = {
    folders: folders(),
    elevated,
    openExternal: elevated ? openPlainly : (url) => shell.openExternal(url),
    openPath: elevated ? openPlainly : (file) => shell.openPath(file),
    trashItem: (file) => shell.trashItem(file),
  };
  const result = await runTool(name, args, host, { signal });
  logAction(name, args, result);
  return result;
}

function stopTools() {
  running.abort();
  running = new AbortController();
  for (const finish of [...approvals.values()]) finish('deny');
}

function stopEverything() {
  stopTools();
  tell('command', 'stop');
}

// ---------------------------------------------------------------- messages from the page

// What the page is told about the settings.
const shared = () => ({ freedom: settings.freedom, walk: settings.walk, admin: elevated || Boolean(settings.admin) });

function connect() {
  ipcMain.handle('hello', () => {
    const access = settings.freedom === 'full' || settings.freedom === 'ask';
    const told = notice;
    notice = '';
    return {
      settings: shared(),
      notice: told,
      tools: access ? TOOLS : [],
      pc: access ? pcFacts() : null,
      view: arrange(),
      characters: characterIds(),
      server: serverState,
      chatServer: `http://127.0.0.1:${CHAT_PORT}`,
      hotkeys: HOTKEYS,
    };
  });
  ipcMain.on('ignore-mouse', (_event, ignore) => win?.setIgnoreMouseEvents(Boolean(ignore), { forward: true }));
  ipcMain.on('drag', (_event, phase, x, y) => {
    if (phase === 'start') dragging = { x, y, anchor: { ...place.anchor } };
    if (!dragging) return;
    place.anchor = { x: dragging.anchor.x + x - dragging.x, y: dragging.anchor.y + y - dragging.y };
    if (phase === 'end') {
      dragging = null;
      // Close to the floor counts as standing on it.
      const area = areaAt(place.anchor);
      if (area.y + area.height - place.anchor.y < 60) place.anchor.y = area.y + area.height;
    }
    arrange();
    if (phase === 'end') remember();
  });
  ipcMain.handle('walk-range', () => {
    const area = areaAt(place.anchor);
    const half = Math.round(place.height * 0.25);
    return { x: place.anchor.x, min: area.x + half, max: area.x + area.width - half };
  });
  ipcMain.on('walk-to', (_event, x, done) => {
    if (dragging || place.open) return;
    place.anchor.x = Math.round(x);
    arrange();
    if (done) remember();
  });
  ipcMain.on('resize', (_event, height) => {
    place.height = height;
    arrange();
    remember();
  });
  ipcMain.handle('panel', (_event, open) => {
    place.open = Boolean(open);
    const view = arrange();
    if (open) win.focus();
    return view;
  });
  ipcMain.handle('set', (_event, patch) => {
    if ('walk' in patch) settings.walk = Boolean(patch.walk);
    if ('freedom' in patch && ['full', 'ask', 'off'].includes(patch.freedom)) {
      settings.freedom = patch.freedom;
      allowAll = false;
      stopTools();
    }
    saveSettings();
    if ('admin' in patch) setAdmin(Boolean(patch.admin));
    const access = settings.freedom === 'full' || settings.freedom === 'ask';
    return { settings: shared(), tools: access ? TOOLS : [], pc: access ? pcFacts() : null };
  });
  ipcMain.on('menu', (_event, info) => {
    menuInfo = info;
    tray?.setContextMenu(buildMenu());
    if (info.popup) buildMenu().popup({ window: win });
  });
  ipcMain.handle('describe', (_event, name, args) => describe(String(name), prepare(String(name), args ?? {}, folders())));
  ipcMain.handle('tool', (_event, name, args) => useTool(String(name), args ?? {}));
  ipcMain.on('approval-answer', (_event, id, choice) => approvals.get(id)?.(choice));
  ipcMain.on('stop-tools', stopTools);
  // Loading the speech model takes a moment, so it starts when listening does, not after.
  ipcMain.on('warm-speech', () => speechEngine().start().catch(() => {})); // a failure shows when it is used
  ipcMain.handle('transcribe', (_event, wav) => transcribe(wav));
  ipcMain.handle('choose-model', async (_event, character) => {
    // Owned by its window, or the dialog opens underneath it and the chat can cover the buttons.
    const choice = await dialog.showOpenDialog(win, {
      title: 'Choose a 3D model (.vrm)',
      filters: [{ name: 'VRM models', extensions: ['vrm'] }],
      properties: ['openFile'],
    });
    return choice.canceled ? false : saveModel(choice.filePaths[0], character);
  });
  ipcMain.handle('drop-model', (_event, file, character) => saveModel(file, character));
  ipcMain.on('open-logs', () => shell.openPath(app.getPath('userData')));
}

async function saveModel(file, character) {
  if (!/\.vrm$/i.test(file ?? '')) return false;
  await fs.promises.mkdir(userFile('models'), { recursive: true });
  const name = String(character ?? '').replace(/[^\w-]/g, '') || 'default';
  await fs.promises.copyFile(file, userFile('models', `${name}.vrm`));
  return true;
}

// ---------------------------------------------------------------- start

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    win?.showInactive();
    tell('command', 'chat');
  });
  app.whenReady().then(async () => {
    loadSettings();
    if (settings.admin && !elevated && !process.argv.includes('--elevated')) {
      if (await startElevated()) return app.quit();
      settings.admin = false;
      saveSettings();
      notice = 'Windows did not give me administrator rights, so I am running without them.';
    }
    protocol.handle('app', serveFile);
    const media = (permission) => permission === 'media';
    session.defaultSession.setPermissionRequestHandler((_contents, permission, allow) => allow(media(permission)));
    session.defaultSession.setPermissionCheckHandler((_contents, permission) => media(permission));
    connect();
    createWindow();
    tray = new Tray(trayIcon());
    tray.setToolTip('Companion');
    tray.setContextMenu(buildMenu());
    tray.on('click', () => tell('command', 'chat'));
    globalShortcut.register(HOTKEYS.talk, () => tell('command', 'talk'));
    globalShortcut.register(HOTKEYS.chat, () => tell('command', 'chat'));
    globalShortcut.register(HOTKEYS.stop, stopEverything);
    // The eyes follow the mouse, and only the character itself catches clicks.
    let lastCursor = '';
    setInterval(() => {
      if (!win || win.isDestroyed()) return;
      const point = screen.getCursorScreenPoint();
      const bounds = win.getBounds();
      const at = `${point.x - bounds.x},${point.y - bounds.y}`;
      if (at === lastCursor) return;
      lastCursor = at;
      tell('cursor', point.x - bounds.x, point.y - bounds.y);
    }, 60);
    screen.on('display-metrics-changed', () => arrange());
    startChat();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    stopTools();
    chatServer?.stop();
    speechServer?.stop();
  });
}
