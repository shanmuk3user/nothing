// What the companion can do on the PC. The model asks; this file does it.
'use strict';
const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const { isWebAddress } = require('./policy.js');

const text = (description) => ({ type: 'string', description });
const tool = (name, description, properties, required) => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, required } },
});

const TOOLS = [
  tool('open', 'Open an app, a file, a folder or a website on their PC.', {
    target: text('App name like "notepad" or "spotify", a full path, or a web address'),
  }, ['target']),
  tool('list_folder', 'List the files and folders inside a folder.', {
    path: text('Folder, for example "Desktop" or "C:\\Users"'),
  }, ['path']),
  tool('find_files', 'Search for files by part of their name.', {
    name: text('Part of the file name'),
    folder: text('Where to search; their user folder if empty'),
  }, ['name']),
  tool('read_file', 'Read a text file.', { path: text('The file') }, ['path']),
  tool('write_file', 'Create a text file, or replace or add to one.', {
    path: text('The file, for example "Desktop\\list.txt"'),
    content: text('The text to write'),
    append: { type: 'boolean', description: 'Add to the end instead of replacing' },
  }, ['path', 'content']),
  tool('delete_file', 'Delete a file or folder. It goes to the Recycle Bin.', { path: text('What to delete') }, ['path']),
  tool('run_powershell', 'Run a PowerShell command on their Windows PC and get its output. Use it for anything the other tools cannot do, such as system information, settings, or closing programs.', {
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

const PATHS = { list_folder: 'path', find_files: 'folder', read_file: 'path', write_file: 'path', delete_file: 'path' };
const LOOKS_FOR = new Set(['list_folder', 'read_file', 'delete_file']); // these need something that exists

/** A name given without its folder: the one of that name on the desktop, in documents or in downloads. */
function findKnown(file, folders, exists = require('node:fs').existsSync) {
  const home = path.resolve(folders.home);
  if (exists(file) || path.dirname(file).toLowerCase() !== home.toLowerCase()) return file;
  const found = [folders.desktop, folders.documents, folders.downloads]
    .map((folder) => path.join(folder, path.basename(file)))
    .filter((candidate) => exists(candidate));
  return found.length === 1 ? found[0] : file;
}

/** The same action with real paths, so that what you approve is what happens. */
function prepare(name, args, folders, exists) {
  const key = PATHS[name];
  if (!key || !args[key]) return args;
  const file = resolvePath(args[key], folders, exists);
  return { ...args, [key]: LOOKS_FOR.has(name) ? findKnown(file, folders, exists) : file };
}

const size = (bytes) => (bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1048576).toFixed(1)} MB`);

async function listFolder(folder) {
  const entries = await fs.readdir(folder, { withFileTypes: true });
  const rows = await Promise.all(
    entries
      .filter((entry) => !/^(desktop\.ini|thumbs\.db)$/i.test(entry.name))
      .slice(0, 200)
      .map(async (entry) => {
        const info = await fs.stat(path.join(folder, entry.name)).catch(() => null);
        const when = info ? info.mtime.toISOString().slice(0, 10) : '';
        return { folder: entry.isDirectory(), line: entry.isDirectory() ? `${entry.name}\\` : `${entry.name}  ${info ? size(info.size) : ''}  ${when}` };
      }),
  );
  rows.sort((a, b) => b.folder - a.folder || a.line.localeCompare(b.line));
  const more = entries.length > 200 ? `\n(and ${entries.length - 200} more)` : '';
  return `${folder} (${entries.length} items)\n${rows.map((row) => row.line).join('\n')}${more}`;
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
      if (entry.name.toLowerCase().includes(wanted)) found.push(entry.isDirectory() ? `${full}\\` : full);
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

// Output comes back as UTF-8; progress bars would only clutter it.
const WRAPPER = `$ProgressPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}
try { Invoke-Expression $env:COMPANION_COMMAND 2>&1 | Out-String -Width 160 }
catch { "Error: " + $_.Exception.Message }`;

/** Stop a program and everything it started. */
function killTree(child) {
  if (process.platform === 'win32') execFile('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true }, () => {});
  else child.kill('SIGKILL');
}

function powershell(command, env, { signal, timeout = 60000, cwd } = {}) {
  return new Promise((resolve) => {
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(command, 'utf16le').toString('base64')],
      { env: { ...process.env, ...env }, cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let output = '';
    let note = '';
    const collect = (chunk) => {
      if (output.length < 100000) output += chunk;
    };
    child.stdout.setEncoding('utf8').on('data', collect);
    child.stderr.setEncoding('utf8').on('data', collect);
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
      // Drop PowerShell's XML form of progress and error records.
      const clean = output.replace(/#< CLIXML[\s\S]*?(<\/Objs>|$)/g, '').trim();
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
const OPEN_APP = `$name = $env:COMPANION_TARGET
$pattern = '*' + [WildcardPattern]::Escape($name) + '*'
$apps = @(Get-StartApps)
$app = $apps | Where-Object { $_.Name -ieq $name } | Select-Object -First 1
if (-not $app) { $app = $apps | Where-Object { $_.Name -ilike $pattern } | Sort-Object { $_.Name.Length } | Select-Object -First 1 }
if ($app) { Start-Process ('shell:AppsFolder\\' + $app.AppID); "Opened $($app.Name)." }
else { try { Start-Process $name -ErrorAction Stop; "Opened $name." } catch { "Error: no app, file or website called $name was found." } }`;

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

async function open(target, host) {
  const wanted = String(target ?? '').trim().replace(/^["']+|["']+$/g, '');
  if (!wanted) return 'Error: nothing to open.';
  // A site name is never looked up as a file: a file called "example.com" would be a program.
  if (isWebAddress(wanted)) {
    const url = /^[a-z-]+:/i.test(wanted) ? wanted : `https://${wanted}`;
    await host.openExternal(url);
    return `Opened ${url}.`;
  }
  const file = resolvePath(wanted, host.folders);
  const found = await fs.stat(file).catch(() => null);
  if (found) {
    const problem = await host.openPath(file);
    return problem ? `Error: ${problem}` : `Opened ${file}.`;
  }
  const result = await powershell(OPEN_APP, { COMPANION_TARGET: wanted }, { cwd: host.folders.home });
  const site = siteFor(wanted);
  if (!site || !result.startsWith('Error:')) return result;
  await host.openExternal(site);
  return `Opened ${site}.`;
}

/**
 * Do one action. `host` supplies the parts that need Electron:
 * { openExternal, openPath, trashItem, folders: { home, desktop, documents, downloads, pictures, music, videos } }
 */
async function runTool(name, args, host, { signal } = {}) {
  const { folders } = host;
  try {
    switch (name) {
      case 'open':
        return await open(args.target, host);
      case 'list_folder':
        return await listFolder(resolvePath(args.path || folders.home, folders));
      case 'find_files':
        return await findFiles(args.name ?? '', resolvePath(args.folder || folders.home, folders));
      case 'read_file':
        return await readFile(resolvePath(args.path, folders));
      case 'write_file': {
        const file = resolvePath(args.path, folders);
        await fs.mkdir(path.dirname(file), { recursive: true });
        const content = String(args.content ?? '');
        if (args.append === true || args.append === 'true') await fs.appendFile(file, content);
        else await fs.writeFile(file, content);
        return `Saved ${content.length} characters to ${file}.`;
      }
      case 'delete_file': {
        const file = resolvePath(args.path, folders);
        await fs.stat(file);
        await host.trashItem(file);
        return `Moved ${file} to the Recycle Bin.`;
      }
      case 'run_powershell':
        return await powershell(WRAPPER, { COMPANION_COMMAND: String(args.command ?? '') }, { signal, cwd: folders.home });
      default:
        return `Error: there is no tool called ${name}.`;
    }
  } catch (error) {
    return `Error: ${error.code === 'ENOENT' ? `not found: ${error.path}` : error.message}`;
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
    case 'run_powershell':
      return `Run: ${short(args.command)}`;
    default:
      return `${name} ${short(JSON.stringify(args))}`;
  }
}

module.exports = { TOOLS, runTool, resolvePath, prepare, describe, powershell, siteFor };
