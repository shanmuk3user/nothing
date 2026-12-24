// What the companion can do on the PC. The model asks; this file does it.
'use strict';
const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const { isWebAddress } = require('./policy.js');
const { SCRIPTS, DESK, LIST } = require('./control.js');

const text = (description) => ({ type: 'string', description });
const tool = (name, description, properties, required) => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, required } },
});

const TOOLS = [
  tool('open', 'Open an app, a file, a folder or a website on their PC.', {
    target: text('App name like "notepad" or "spotify", a full path, or a web address'),
  }, ['target']),
  tool('close_app', 'Close a program that is open on their PC. It can still ask them about unsaved work.', {
    name: text('The program, for example "notepad" or "chrome", or "all"'),
  }, ['name']),
  tool('system_info', 'Look up battery, free disk space, memory and open programs. Not for files, downloads or music.', {}, []),
  tool('list_folder', 'List a folder you already know. Do not use this to locate a named file.', {
    path: text('Folder, for example "Desktop" or "C:\\Users"'),
  }, ['path']),
  tool('find_files', 'Search for files by part of their name, including subfolders. Use this to answer where a named file is.', {
    name: text('Part of the file name'),
    folder: text('Where to search; their user folder if empty'),
  }, ['name']),
  tool('read_file', 'Read a text file.', { path: text('The file') }, ['path']),
  tool('make_folder', 'Create a new, empty folder. Not for notes or files.', { path: text('The folder, for example "Desktop\\Projects"') }, ['path']),
  tool('write_file', 'Create a text file such as a note or a list, or replace or add to one.', {
    path: text('The file, for example "Desktop\\list.txt"'),
    content: text('The text to write'),
    append: { type: 'boolean', description: 'Add to the end instead of replacing' },
  }, ['path', 'content']),
  tool('move_file', 'Move or rename a file or folder.', {
    from: text('What to move or rename'),
    to: text('The new name, or the folder to move it into'),
  }, ['from', 'to']),
  tool('delete_file', 'Delete a file or folder. It goes to the Recycle Bin.', { path: text('What to delete') }, ['path']),
  tool('type_text', 'Type text into a program, as if they typed it on the keyboard. To save text in a file, use write_file instead.', {
    text: text('What to type'),
    app: text('The program, for example "notepad"; empty for the window they were using'),
  }, ['text']),
  tool('press_keys', 'Press a key or shortcut, for example "ctrl+s", "enter", "volume_up", "mute" or "win+d".', {
    keys: text('The keys'),
    app: text('The program; empty for the window they were using'),
  }, ['keys']),
  tool('click', 'Click a button, link, menu or tab in a program, by the words on it.', {
    name: text('The words on it, for example "Save"'),
    app: text('The program; empty for the window they were using'),
  }, ['name']),
  tool('read_screen', 'Read what a program window shows right now. Its result includes a Visible text line; report that text accurately.', {
    app: text('The program; empty for the window they were using'),
  }, []),
  tool('run_powershell', 'Run a PowerShell command on their Windows PC and get its output. Use it for anything the other tools cannot do, such as changing settings or installing programs.', {
    command: text('The PowerShell command'),
  }, ['command']),
];

/** Turn "Desktop\a.txt", "~\x" or a guessed user name into a real path. */
function resolvePath(input, folders, exists = require('node:fs').existsSync) {
  let target = String(input ?? '').trim().replace(/^["']+|["']+$/g, '');
  target = target.replace(/%([^%\\/]+)%/g, (all, name) => process.env[name] ?? all);
  target = target.replace(/^(~|\$env:USERPROFILE|\$HOME)(?=$|[\\/])/i, () => folders.home);
  // Models often invent a user name: C:\Users\User\Desktop.
  const guessed = target.match(/^([a-z]:[\\/]users[\\/][^\\/]+)([\\/].*)?$/i);
  if (guessed && !exists(guessed[1])) target = folders.home + (guessed[2] ?? '');
  const [first, ...rest] = target.split(/[\\/]+/);
  const known = folders[first.toLowerCase()];
  if (known && !path.isAbsolute(target)) target = path.join(known, ...rest);
  return path.resolve(folders.home, target.replace(/\\/g, path.sep) || '.');
}

const PATHS = { list_folder: 'path', find_files: 'folder', read_file: 'path', make_folder: 'path', write_file: 'path', delete_file: 'path' };
const LOOKS_FOR = new Set(['list_folder', 'read_file', 'delete_file']); // these need something that exists

/** Where else the same name is: on the desktop, in documents or in downloads. */
const usualPlaces = (file, folders, exists) =>
  [folders.desktop, folders.documents, folders.downloads]
    .map((folder) => path.join(folder, path.basename(file)))
    .filter((candidate) => candidate !== file && exists(candidate));

/**
 * A name given without its folder: the one of that name on the desktop, in documents or in downloads.
 * With `guessed`, one of those folders may also be wrong, as models often guess which.
 */
function findKnown(file, folders, exists = require('node:fs').existsSync, guessed = false) {
  if (exists(file)) return file;
  const unsure = [folders.home, ...(guessed ? [folders.desktop, folders.documents, folders.downloads] : [])];
  if (!unsure.some((folder) => path.resolve(folder).toLowerCase() === path.dirname(file).toLowerCase())) return file;
  const found = usualPlaces(file, folders, exists);
  return found.length === 1 ? found[0] : file;
}

/** The same action with real paths, so that what you approve is what happens. */
function prepare(name, args, folders, exists) {
  if (name === 'move_file') {
    if (!args.from || !args.to) return args;
    const from = findKnown(resolvePath(args.from, folders, exists), folders, exists, true);
    const to = String(args.to).trim();
    // A new name alone keeps it where it is.
    const newName = !/[\\/]/.test(to) && !folders[to.toLowerCase()];
    return { ...args, from, to: newName ? path.join(path.dirname(from), to) : resolvePath(to, folders, exists) };
  }
  const key = PATHS[name];
  if (!key || !args[key]) return args;
  const file = resolvePath(args[key], folders, exists);
  // Deleting never guesses a folder.
  return { ...args, [key]: LOOKS_FOR.has(name) ? findKnown(file, folders, exists, name === 'read_file') : file };
}

const size = (bytes) => (bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1048576).toFixed(1)} MB`);

async function listFolder(folder) {
  // Windows' own files are left out, also from the count: told of more items than it can see, the model makes one up.
  const entries = (await fs.readdir(folder, { withFileTypes: true })).filter((entry) => !/^(desktop\.ini|thumbs\.db)$/i.test(entry.name));
  const rows = await Promise.all(
    entries
      .slice(0, 200)
      .map(async (entry) => {
        const info = await fs.stat(path.join(folder, entry.name)).catch(() => null);
        const when = info ? info.mtime.toISOString().slice(0, 10) : '';
        return { folder: entry.isDirectory(), line: entry.isDirectory() ? `${entry.name}\\  (folder)` : `${entry.name}  ${info ? size(info.size) : ''}  ${when}` };
      }),
  );
  rows.sort((a, b) => b.folder - a.folder || a.line.localeCompare(b.line));
  const more = entries.length > 200 ? `\n(and ${entries.length - 200} more)` : '';
  const count = `${entries.length} item${entries.length === 1 ? '' : 's'}`;
  return `${folder} (${count})\n${rows.map((row) => row.line).join('\n')}${more}`;
}

const SKIP = /^(appdata|node_modules|\$recycle\.bin|windows|program files( \(x86\))?|programdata|system volume information)$/i;

async function findFiles(name, folder) {
  const wanted = String(name).toLowerCase().replace(/^\*+|\*+$/g, '');
  const found = [];
  const queue = [[folder, 0]];
  const until = Date.now() + 8000;
  while (queue.length && found.length < 30 && Date.now() < until) {
    const [current, depth] = queue.shift();
    const entries = await fs.readdir(current, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.name.toLowerCase().includes(wanted)) found.push(entry.isDirectory() ? `${full}\\  (folder)` : full);
      if (entry.isDirectory() && depth < 6 && !entry.name.startsWith('.') && !SKIP.test(entry.name)) queue.push([full, depth + 1]);
      if (found.length >= 30) break;
    }
  }
  return found.length ? found.join('\n') : `No file with "${wanted}" in its name under ${folder}.`;
}

async function readFile(file) {
  const handle = await fs.open(file, 'r');
  try {
    const info = await handle.stat();
    if (info.isDirectory()) return 'That is a folder. Use list_folder.';
    const buffer = Buffer.alloc(Math.min(info.size, 65536));
    await handle.read(buffer, 0, buffer.length, 0);
    let content;
    if (buffer[0] === 0xff && buffer[1] === 0xfe) content = buffer.subarray(2).toString('utf16le');
    else if (buffer.subarray(0, 4096).includes(0)) return `${file} is not a text file (${size(info.size)}).`;
    else content = buffer.toString('utf8').replace(/^\uFEFF/, '');
    const shown = content.slice(0, 2800);
    return shown.length < content.length || info.size > buffer.length ? `${shown}\n(cut: the file is ${size(info.size)})` : shown || '(the file is empty)';
  } finally {
    await handle.close();
  }
}

const WRAPPER = `try { & ([scriptblock]::Create($env:COMPANION_COMMAND)) 2>&1 | Out-String -Width 160 }
catch { "Error: " + $_.Exception.Message }`;

/** Stop a program and everything it started. */
function killTree(child) {
  if (process.platform === 'win32') execFile('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true }, () => {});
  else child.kill('SIGKILL');
}

// Before every script: output in UTF-8, and no progress bars mixed into it.
const PREAMBLE = `$ProgressPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}
`;
// The script itself goes in on standard input: Windows cuts a command line off at 32,767
// characters, and the screen control scripts are longer than that.
const LOADER = Buffer.from('& ([scriptblock]::Create((New-Object IO.StreamReader([Console]::OpenStandardInput(), [Text.Encoding]::UTF8)).ReadToEnd()))', 'utf16le').toString('base64');

// PowerShell writes its errors to stderr as XML records, between other records such as progress.
const XML = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
function plainErrors(stderr) {
  return stderr.replace(/#< CLIXML[\s\S]*?(<\/Objs>|$)/g, (records) =>
    [...records.matchAll(/<S S="Error">([\s\S]*?)<\/S>/g)]
      .map(([, text]) => text.replace(/_x([0-9A-F]{4})_/g, (_, code) => String.fromCharCode(parseInt(code, 16))).replace(/&(\w+);/g, (all, name) => XML[name] ?? all))
      .join(''),
  );
}

function powershell(command, env, { signal, timeout = 60000, cwd } = {}) {
  return new Promise((resolve) => {
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-OutputFormat', 'Text', '-EncodedCommand', LOADER],
      { env: { ...process.env, ...env }, cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] },
    );
    child.stdin.on('error', () => {}); // it can end before reading everything
    child.stdin.end(PREAMBLE + command);
    // Kept apart: PowerShell can write XML records to stderr, which must not swallow the real output.
    let output = '';
    let errors = '';
    let note = '';
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      if (output.length < 100000) output += chunk;
    });
    child.stderr.setEncoding('utf8').on('data', (chunk) => {
      if (errors.length < 20000) errors += chunk;
    });
    const timer = setTimeout(() => {
      note = `(stopped after ${timeout / 1000} s)`;
      killTree(child);
    }, timeout);
    const abort = () => {
      note = '(stopped by the person)';
      killTree(child);
    };
    signal?.addEventListener('abort', abort, { once: true });
    const done = (code) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      const clean = [output, plainErrors(errors)].map((part) => part.trim()).filter(Boolean).join('\n');
      const body = clean.length > 2800 ? `${clean.slice(0, 2000)}\n…\n${clean.slice(-700)}` : clean;
      resolve([body || '(no output)', note, code ? `(exit code ${code})` : ''].filter(Boolean).join('\n'));
    };
    child.on('error', (error) => {
      output = `Error: ${error.message}`;
      done(1);
    });
    child.on('close', done);
  });
}

// An installed app by name, from the Start menu; otherwise whatever Windows can find.
// Part of a name only counts from the start of a word: "chrome" finds Google Chrome, "it" finds nothing odd.
const OPEN_APP = `$name = $env:COMPANION_TARGET
$start = [WildcardPattern]::Escape($name) + '*'
$apps = @(Get-StartApps)
$app = $apps | Where-Object { $_.Name -ieq $name } | Select-Object -First 1
if (-not $app -and $name.Length -ge 3) { $app = $apps | Where-Object { $_.Name -ilike $start -or $_.Name -ilike "* $start" } | Sort-Object { $_.Name.Length } | Select-Object -First 1 }
# With administrator rights, Explorer starts it, so that it runs with the usual rights.
function Start-Plain($what) { if ($env:COMPANION_ELEVATED) { Start-Process explorer.exe ('"' + $what + '"') -ErrorAction Stop } else { Start-Process $what -ErrorAction Stop } }
try {
  if ($app) { Start-Plain ('shell:AppsFolder\\' + $app.AppID); "Opened $($app.Name)." }
  else {
    if ($env:COMPANION_ELEVATED -and $name -notmatch ':') { Start-Plain ((Get-Command $name -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source) }
    else { Start-Plain $name }
    "Opened $name."
  }
} catch { "Error: no app, file or website called $name was found." }`;

// Sites often asked for by name. Used only when no app or file has the name.
const SITES = {
  youtube: 'https://www.youtube.com',
  google: 'https://www.google.com',
  gmail: 'https://mail.google.com',
  'google drive': 'https://drive.google.com',
  'google maps': 'https://maps.google.com',
  github: 'https://github.com',
  whatsapp: 'https://web.whatsapp.com',
  instagram: 'https://www.instagram.com',
  facebook: 'https://www.facebook.com',
  twitter: 'https://x.com',
  reddit: 'https://www.reddit.com',
  netflix: 'https://www.netflix.com',
  spotify: 'https://open.spotify.com',
  chatgpt: 'https://chatgpt.com',
  linkedin: 'https://www.linkedin.com',
  wikipedia: 'https://www.wikipedia.org',
};
const siteFor = (name) => SITES[name.toLowerCase().replace(/^the\s+/, '').replace(/\s+(web ?site|site|app)$/, '')] ?? null;

// What people ask about their PC, with labels, so that no number can be taken for another.
const SYSTEM_INFO = `$ErrorActionPreference = 'SilentlyContinue'
$system = Get-CimInstance Win32_OperatingSystem
"Computer name: $env:COMPUTERNAME"
"System: $($system.Caption)"
$battery = Get-CimInstance Win32_Battery | Select-Object -First 1
if ($battery) { "Battery: $($battery.EstimatedChargeRemaining)%$(if ($battery.BatteryStatus -in 2,3,6,7,8,9) { ', plugged in' })" }
else { 'Battery: this PC has no battery' }
Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | ForEach-Object { 'Drive {0} {1:N1} GB free of {2:N1} GB' -f $_.DeviceID, ($_.FreeSpace / 1GB), ($_.Size / 1GB) }
'Memory (RAM): {0:N1} GB free of {1:N1} GB' -f ($system.FreePhysicalMemory / 1MB), ($system.TotalVisibleMemorySize / 1MB)
$open = @(Get-Windows | Where-Object { -not $_.Owned } | ForEach-Object { if ($_.About) { $_.About } else { $_.Name } } | Sort-Object -Unique)
"Open programs: $(if ($open) { $open -join ', ' } else { 'none' })"`;

// Asks each window to close, as clicking its X does, so programs can still offer to save.
const CLOSE_APPS = `$name = $env:COMPANION_TARGET
$keep = 'llama-server','whisper-server','explorer'
$every = $name -match '^(all|everything)( (the )?(windows|apps|programs))?$'
# "All" leaves command windows alone: closing one can kill whatever is running in it.
if ($every) { $keep += 'WindowsTerminal','cmd','powershell','pwsh','conhost','OpenConsole' }
# The program's own name, or else a word in its window title or description.
$word = '(^|[^a-z0-9])' + [regex]::Escape($name)
function Test-Named($window) {
  if ($every -or $window.Name -ieq $name -or $window.Program -ieq $name) { return $true }
  if ($name.Length -lt 3) { return $false }
  $window.Name -imatch $word -or $window.Title -imatch $word -or $window.About -imatch $word
}
function Find-Windows { @(Get-Windows | Where-Object { $keep -notcontains $_.Program -and (Test-Named $_) }) }
# Folder windows belong to Windows Explorer, so they are closed one by one.
$shell = New-Object -ComObject Shell.Application
$folders = @($shell.Windows() | Where-Object { $every -or $name -match '^(file )?explorer$' -or ($_.LocationName -and $name -match [regex]::Escape($_.LocationName)) })
foreach ($window in $folders) { "Closed the $($window.LocationName) folder window."; $window.Quit() }
$found = Find-Windows
if (-not $found) { if (-not $folders) { "Error: no open program called $name was found." }; return }
$names = $found | ForEach-Object { $_.Name } | Sort-Object -Unique
$asked = @{}
foreach ($round in 1..5) {
  # A program waiting for an answer (its window is off) and the question itself are left alone.
  $next = @(Find-Windows | Where-Object { $_.Enabled -and -not $_.Owned -and -not $asked[$_.Handle] })
  if (-not $next) { break }
  foreach ($window in $next) { $asked[$window.Handle] = $true; [Desk]::Close($window.Handle) }
  Start-Sleep -Milliseconds 700
}
$rest = Find-Windows
$left = @($rest | ForEach-Object { $_.Name } | Sort-Object -Unique)
$closed = @($names | Where-Object { $left -notcontains $_ })
if ($closed) { "Closed $($closed -join ', ')." }
if (-not $left) { return }
# "Did NOT close" first: a small model reads "Still open: …" and still says it closed it.
$asking = @($rest | Where-Object { $_.Owned -or -not $_.Enabled } | ForEach-Object { $_.Name } | Sort-Object -Unique)
if (-not $asking) { "$($left -join ' and ') did NOT close and is still open."; return }
$question = $rest | Where-Object { $_.Owned } | Select-Object -First 1
$buttons = if ($question) { [Desk]::Buttons($question.Handle) }
$about = if (-not $buttons -or ($buttons -match 'save')) { 'whether to save the changes' } else { 'a question first' }
"$($asking -join ' and ') did NOT close: it is asking $about$(if ($buttons) { " (buttons: $($buttons -join ', '))" })."
$others = @($left | Where-Object { $asking -notcontains $_ })
if ($others) { "$($others -join ' and ') did not close either." }`;

async function moveFile(from, to, host) {
  await fs.stat(from);
  const same = () => from.toLowerCase() === to.toLowerCase(); // a change of capitals only
  if (!same() && (await fs.stat(to).catch(() => null))?.isDirectory()) to = path.join(to, path.basename(from));
  if (!same() && (await fs.stat(to).catch(() => null))) return `Error: ${to} already exists.`;
  await fs.mkdir(path.dirname(to), { recursive: true });
  try {
    await fs.rename(from, to);
  } catch (error) {
    if (error.code !== 'EXDEV') throw error; // another drive: copy, then put the original in the bin
    await fs.cp(from, to, { recursive: true, errorOnExist: true, force: false });
    await host.trashItem(from);
  }
  return `Moved ${from} to ${to}.`;
}

async function open(target, host) {
  const wanted = String(target ?? '').trim().replace(/^["']+|["']+$/g, '');
  if (!wanted) return 'Error: nothing to open.';
  // A site name is never looked up as a file: a file called "example.com" would be a program.
  if (isWebAddress(wanted)) {
    let url = /^[a-z-]+:/i.test(wanted) ? wanted : `https://${wanted}`;
    // A model often leaves the words in a search URL unencoded. The browser needs a valid URL.
    if (/\s/.test(url)) {
      try {
        url = new URL(url).toString();
      } catch {
        return `Error: that web address is not valid: ${wanted}`;
      }
    }
    await host.openExternal(url);
    return `Opened ${url} in their browser. You cannot see the page.`;
  }
  const file = resolvePath(wanted, host.folders);
  const found = await fs.stat(file).catch(() => null);
  if (found) {
    const problem = await host.openPath(file);
    return problem ? `Error: ${problem}` : `Opened ${file}.`;
  }
  const result = await powershell(OPEN_APP, { COMPANION_TARGET: wanted, COMPANION_ELEVATED: host.elevated ? '1' : '' }, { cwd: host.folders.home });
  const site = siteFor(wanted);
  if (!site || !result.startsWith('Error:')) return result;
  await host.openExternal(site);
  return `Opened ${site} in their browser. You cannot see the page.`;
}

/** Typing, keys, clicking and reading the screen. */
async function control(name, args, host, { signal }) {
  const app = String(args.app ?? '').trim().replace(/\.exe$/i, '');
  const needed = { type_text: 'text', press_keys: 'keys', click: 'name' }[name];
  if (needed && !String(args[needed] ?? '').trim()) return `Error: ${needed === 'name' ? 'what should be clicked' : `which ${needed}`}?`;
  const env = {
    COMPANION_APP: app,
    COMPANION_TEXT: String(args.text ?? '').slice(0, 5000),
    COMPANION_KEYS: String(args.keys ?? ''),
    COMPANION_NAME: String(args.name ?? ''),
  };
  const run = () => powershell(SCRIPTS[name], env, { signal, cwd: host.folders.home });
  let result = await run();
  // A small model "presses" a button such as Don't Save as if it were a key, so click it then.
  if (name === 'press_keys' && result.startsWith('Error: there is no key called')) {
    const clicked = await powershell(SCRIPTS.click, { ...env, COMPANION_NAME: env.COMPANION_KEYS }, { signal, cwd: host.folders.home });
    return clicked.startsWith('Clicked') ? clicked : result;
  }
  if (!result.startsWith('NOT_OPEN')) return result;
  if (name !== 'type_text') return `Error: ${app} is not open. Open it first.`;
  // "Type this in Notepad" with no Notepad yet: open it, then type.
  const opened = await open(app, host);
  if (opened.startsWith('Error:')) return opened;
  for (let tries = 0; tries < 8 && result.startsWith('NOT_OPEN') && !signal?.aborted; tries++) {
    await new Promise((done) => setTimeout(done, 1000));
    result = await run();
  }
  return result.startsWith('NOT_OPEN') ? `Error: ${opened} But its window did not appear, so nothing was typed.` : result;
}

// What Windows says when something needs administrator rights.
const NEEDS_ADMIN = /access is denied|requires elevation|requires administrator|run as administrator|elevated (permission|privilege)|unauthorizedaccess|permissiondenied/i;
const COMMAND_TIMEOUT = 600000; // installing something can take minutes; Ctrl+Alt+X stops it

/**
 * Do one action. `host` supplies the parts that need Electron:
 * { openExternal, openPath, trashItem, elevated, folders: { home, desktop, documents, downloads, pictures, music, videos } }
 */
async function runTool(name, args, host, { signal } = {}) {
  const { folders } = host;
  try {
    switch (name) {
      case 'open':
        return await open(args.target, host);
      case 'close_app': {
        const wanted = String(args.name ?? '').trim().replace(/\.exe$/i, '');
        if (!wanted) return 'Error: which program?';
        return await powershell(DESK + LIST + CLOSE_APPS, { COMPANION_TARGET: wanted }, { signal, cwd: folders.home });
      }
      case 'system_info':
        return await powershell(DESK + LIST + SYSTEM_INFO, {}, { signal, cwd: folders.home });
      case 'list_folder':
        return await listFolder(resolvePath(args.path || folders.home, folders));
      case 'find_files':
        return await findFiles(args.name ?? '', resolvePath(args.folder || folders.home, folders));
      case 'read_file':
        return await readFile(resolvePath(args.path, folders));
      case 'make_folder': {
        const folder = resolvePath(args.path, folders);
        const there = await fs.stat(folder).catch(() => null);
        if (there) return there.isDirectory() ? `The folder ${folder} is already there.` : `Error: there is already a file called ${folder}.`;
        await fs.mkdir(folder, { recursive: true });
        return `Made the folder ${folder}. It is empty.`;
      }
      case 'write_file': {
        const file = resolvePath(args.path, folders);
        await fs.mkdir(path.dirname(file), { recursive: true });
        const content = String(args.content ?? '');
        let kept = '';
        if (args.append === true || args.append === 'true') await fs.appendFile(file, content);
        else {
          // A model that means to add a line may write over the whole file, so what was there is kept.
          if ((await fs.stat(file).catch(() => null))?.isFile()) {
            await host.trashItem(file);
            kept = ' The old version is in the Recycle Bin.';
          }
          await fs.writeFile(file, content);
        }
        return `Saved ${content.length} characters to ${file}.${kept}`;
      }
      case 'move_file': {
        if (!args.from || !args.to) return 'Error: say what to move and where to.';
        const { from, to } = prepare('move_file', args, folders);
        return await moveFile(from, to, host);
      }
      case 'delete_file': {
        const file = resolvePath(args.path, folders);
        await fs.stat(file);
        await host.trashItem(file);
        return `Moved ${file} to the Recycle Bin.`;
      }
      case 'type_text':
      case 'press_keys':
      case 'click':
      case 'read_screen':
        return await control(name, args, host, { signal });
      case 'run_powershell': {
        const result = await powershell(WRAPPER, { COMPANION_COMMAND: String(args.command ?? '') }, { signal, cwd: folders.home, timeout: COMMAND_TIMEOUT });
        return !host.elevated && NEEDS_ADMIN.test(result)
          ? `${result}\n(This needs administrator rights. They can give them by right-clicking you and ticking "Administrator rights".)`
          : result;
      }
      default:
        return `Error: there is no tool called ${name}.`;
    }
  } catch (error) {
    if (error.code !== 'ENOENT') return `Error: ${error.message}`;
    const elsewhere = usualPlaces(error.path, folders, require('node:fs').existsSync);
    return `Error: not found: ${error.path}${elsewhere.length ? `. There is one at ${elsewhere.join(' and ')}.` : ''}`;
  }
}

/** One line for people: what an action is. */
function describe(name, args = {}) {
  const short = (value) => {
    const line = String(value ?? '').replace(/\s+/g, ' ').trim();
    return line.length > 160 ? `${line.slice(0, 157)}…` : line;
  };
  switch (name) {
    case 'open':
      return `Open ${short(args.target)}`;
    case 'close_app':
      return `Close ${short(args.name)}`;
    case 'move_file':
      return `Move ${short(args.from)} to ${short(args.to)}`;
    case 'system_info':
      return 'Check the battery, disk space, memory and open programs';
    case 'make_folder':
      return `Make the folder ${short(args.path)}`;
    case 'list_folder':
      return `Look in ${short(args.path)}`;
    case 'find_files':
      return `Search for "${short(args.name)}"${args.folder ? ` in ${short(args.folder)}` : ''}`;
    case 'read_file':
      return `Read ${short(args.path)}`;
    case 'write_file':
      return `${args.append ? 'Add to' : 'Write'} ${short(args.path)}: "${short(args.content)}"`;
    case 'delete_file':
      return `Delete ${short(args.path)} (to the Recycle Bin)`;
    case 'type_text':
      return `Type "${short(args.text)}"${args.app ? ` in ${short(args.app)}` : ''}`;
    case 'press_keys':
      return `Press ${short(args.keys)}${args.app ? ` in ${short(args.app)}` : ''}`;
    case 'click':
      return `Click "${short(args.name)}"${args.app ? ` in ${short(args.app)}` : ''}`;
    case 'read_screen':
      return `Read what ${short(args.app) || 'the window in front'} shows`;
    case 'run_powershell':
      return `Run: ${short(args.command)}`;
    default:
      return `${name} ${short(JSON.stringify(args))}`;
  }
}

module.exports = { TOOLS, runTool, resolvePath, prepare, describe, powershell, siteFor };
