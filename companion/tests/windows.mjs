// Drives the running companion on a real Windows machine with the real model.
// start.bat must have been started with --remote-debugging-port=9222 (see the workflow).
import puppeteer from 'puppeteer-core';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const results = process.env.RESULTS;
const companion = process.env.COMPANION; // the companion folder
const desktop = path.join(homedir(), 'Desktop');
const out = [];
const log = (line) => {
  out.push(line);
  console.log(line);
  writeFileSync(`${results}/chat.txt`, out.join('\n'));
};
const checks = [];
const check = (name, ok, detail = '') => {
  checks.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  log(checks.at(-1));
  writeFileSync(`${results}/checks.txt`, checks.join('\n'));
};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const ps = (command) => execFileSync('powershell', ['-NoProfile', '-Command', command], { encoding: 'utf8' }).trim();
const input = (...args) =>
  execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(companion, 'tests', 'mouse.ps1'), ...args.map(String)], { encoding: 'utf8' }).trim();
const screenshot = (name) => {
  try {
    execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(companion, 'tests', 'screen.ps1'), name], { env: { ...process.env, RESULTS: results } });
  } catch (error) {
    log(`screenshot ${name} failed: ${error.message}`);
  }
};
const isFolder = (target) => existsSync(target) && statSync(target).isDirectory();
const running = (name) => ps(`@(Get-Process ${name} -ErrorAction SilentlyContinue).Count`) !== '0';
const cpu = () => ps("(Get-Process electron,llama-server -ErrorAction SilentlyContinue | Group-Object ProcessName | ForEach-Object { '{0}={1:N0}' -f $_.Name, ($_.Group | Measure-Object CPU -Sum).Sum }) -join ' '");

// ---------------------------------------------------------------- connect

const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null, protocolTimeout: 1800000 });
let page;
for (let i = 0; i < 120 && !page; i++) {
  page = (await browser.pages()).find((candidate) => candidate.url().startsWith('app://companion'));
  if (!page) await sleep(1000);
}
if (!page) throw new Error('The companion window did not appear.');
page.on('console', (message) => log(`console.${message.type()}: ${message.text()}`));
page.on('pageerror', (error) => log(`pageerror: ${error.message}`));

const $ = (fn, ...args) => page.evaluate(fn, ...args);
const until = async (fn, label, ms = 600000, ...args) => {
  const end = Date.now() + ms;
  for (;;) {
    const value = await page.evaluate(fn, ...args).catch(() => null);
    if (value) return value;
    if (Date.now() > end) throw new Error(`timed out waiting for ${label}`);
    await sleep(200);
  }
};
const cardTitle = () => $(() => (document.getElementById('card').hidden ? '' : document.getElementById('card-title').textContent));
const panelOpen = () => $(() => !document.getElementById('panel').hidden);
const press = (label) =>
  $((label) => [...document.querySelectorAll('button')].find((b) => b.textContent === label && !b.closest('[hidden]'))?.click(), label);
/** Where an element is on the screen (the runner's screen is not scaled). */
const onScreen = (selector, fx = 0.5, fy = 0.5) =>
  $(
    (selector, fx, fy) => {
      const box = document.querySelector(selector).getBoundingClientRect();
      return [Math.round(window.screenX + box.left + box.width * fx), Math.round(window.screenY + box.top + box.height * fy)];
    },
    selector,
    fx,
    fy,
  );
const windowAt = () => $(() => ({ x: window.screenX, y: window.screenY, width: window.innerWidth, height: window.innerHeight }));
const chatNow = () =>
  $(() => {
    const store = JSON.parse(localStorage.getItem('companion.v2'));
    return store.chats[store.current];
  });

const started = Date.now();
await until(() => !document.getElementById('card').hidden, 'the first question');
check('first start asks what it may do', (await cardTitle()) === 'May I use your PC?', await cardTitle());
await sleep(3000);
screenshot('1-first-start');
await press('Ask me first');
// It wanders about by itself; stand still for the checks, so that the mouse can be aimed.
await sleep(500);
await $(() => document.getElementById('walk').checked && document.getElementById('walk').click());
const warm = () => until(() => document.getElementById('status').textContent === '' && document.getElementById('bubble').hidden, 'the model to be ready', 900000);
await until(async () => (await fetch('http://127.0.0.1:8713/health').catch(() => null))?.ok, 'the model server', 900000);
log(`model ready about ${Math.round((Date.now() - started) / 1000)} s after connecting`);

// ---------------------------------------------------------------- real mouse

const windowNow = await windowAt();
log(`window: ${JSON.stringify(windowNow)}; screen ${ps('Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Screen]::PrimaryScreen.Bounds.ToString()')}`);
const centre = await onScreen('#view', 0.5, 0.45);
input('move', ...centre);
await sleep(2000);
const under = input('under', ...centre);
check('the mouse over the character is caught', /^electron/i.test(under) && (await $(() => !document.getElementById('dock').hidden)), under);
input('click', ...centre);
await sleep(2500);
check('a real click on the character opens the chat', await panelOpen(), `clicked ${centre}`);
screenshot('2-panel');
if (!(await panelOpen())) await $(() => document.getElementById('open-chat').click());
await $(() => document.getElementById('close-panel').click());
await sleep(1500);

// A click on an empty part of its window must reach whatever is behind it.
ps('Start-Process notepad -WindowStyle Maximized');
await sleep(4000);
input('click', ...(await onScreen('#view', 0.5, 0.45))); // give the companion the focus
await sleep(2000);
await $(() => document.getElementById('close-panel').click());
await sleep(1500);
const frontBefore = input('front');
const empty = await onScreen('#view', 0.06, 0.08);
input('click', ...empty);
await sleep(1500);
const front = input('front');
check('clicks pass through the empty parts of the window', !/electron/i.test(front) && !(await panelOpen()), `front window: ${frontBefore} -> ${front}; under: ${input('under', ...empty)}`);
ps('Stop-Process -Name notepad -Force -ErrorAction SilentlyContinue');

const before = await windowAt();
const grab = await onScreen('#view', 0.5, 0.45);
input('drag', ...grab, grab[0] - 250, grab[1] - 80);
await sleep(1500);
const after = await windowAt();
check('dragging moves it', Math.abs(after.x - before.x + 250) < 40, `moved ${after.x - before.x},${after.y - before.y}`);
input('drag', ...(await onScreen('#view', 0.5, 0.45)), ...grab);
await sleep(1500);

input('hotkey', 0x43); // Ctrl+Alt+C
await sleep(2000);
check('Ctrl+Alt+C opens the chat', await panelOpen());
if (!(await panelOpen())) await $(() => document.getElementById('open-chat').click());
await sleep(1000);

// ---------------------------------------------------------------- chatting and tools

/** Type a message and wait for the whole turn; returns what happened. */
async function say(text, { allow } = {}) {
  const began = Date.now();
  const earlier = await $(() => document.querySelectorAll('#log li.assistant').length);
  await page.type('#input', text);
  await page.keyboard.press('Enter');
  let first = null;
  let asked = null;
  const end = began + 900000;
  for (;;) {
    const state = await $(() => ({
      busy: document.querySelector('#form [type=submit]').textContent === 'Stop',
      card: document.getElementById('card').hidden ? null : `${document.getElementById('card-detail').textContent} [${document.getElementById('card-note').textContent}]`,
      replies: [...document.querySelectorAll('#log li.assistant')].filter((li) => li.textContent).length,
    }));
    if (!first && state.replies > earlier) first = (Date.now() - began) / 1000;
    if (state.card && !asked) {
      asked = state.card;
      screenshot('3-approval');
      await press(allow === false ? 'No' : 'Allow');
    }
    if (!state.busy) break;
    if (Date.now() > end) {
      await page.keyboard.press('Escape');
      break;
    }
    await sleep(150);
  }
  const { history } = await chatNow();
  const from = history.findLastIndex((m) => m.role === 'user' && m.shown === text);
  const turn = from < 0 ? [] : history.slice(from + 1);
  const calls = turn.flatMap((m) => (m.tool_calls ?? []).map((c) => `${c.function.name}(${c.function.arguments})`));
  const reply = turn.filter((m) => m.role === 'assistant' && m.content).map((m) => m.content).join(' / ');
  const toolResults = turn.filter((m) => m.role === 'tool').map((m) => m.content.replace(/\s+/g, ' ').slice(0, 250));
  log(`\nTHEM: ${text}${asked ? `\n  asked to allow: ${asked}` : ''}`);
  calls.forEach((call, i) => log(`  tool: ${call}\n    -> ${toolResults[i] ?? '(no result)'}`));
  log(`REPLY [first ${first?.toFixed(1) ?? '-'} s, all ${((Date.now() - began) / 1000).toFixed(1)} s]: ${reply || `(none) ${await $(() => document.getElementById('status').textContent)}`}`);
  return { calls, reply, asked, toolResults };
}

await warm().catch((error) => log(error.message));
let turn = await say("hi! I'm Sam and I have a maths exam on friday");
check('plain chat uses no tools', turn.calls.length === 0 && turn.reply.length > 0, turn.calls.join(' '));

turn = await say('create a folder called Projects on my desktop');
check('"Ask me first" asks before changing something', Boolean(turn.asked), turn.asked ?? 'not asked');
check('the folder was created after Allow', isFolder(path.join(desktop, 'Projects')), turn.calls.join(' '));

turn = await say('delete the Projects folder on my desktop', { allow: false });
check('"No" keeps the folder', Boolean(turn.asked) && isFolder(path.join(desktop, 'Projects')), turn.calls.join(' '));
check('after "No" it does not claim it was done', !/\b(gone|deleted|removed)\b/i.test(turn.reply), turn.reply);

await $(() => document.getElementById('open-settings').click());
await page.select('#freedom', 'full');
await sleep(1500);
await $(() => document.querySelector('#settings-view [data-back]').click());

turn = await say('open notepad');
await sleep(3000);
check('"open notepad" opens Notepad', running('notepad'), turn.calls.join(' '));

turn = await say('make a file on my desktop called shopping.txt with milk and eggs in it');
const shopping = path.join(desktop, 'shopping.txt');
const content = existsSync(shopping) ? readFileSync(shopping, 'utf8') : null;
check('writes a file on the desktop', Boolean(content && /milk/i.test(content) && /eggs/i.test(content)), `content ${JSON.stringify(content)}`);
check('full freedom does not ask', !turn.asked);

turn = await say('what files are on my desktop?');
check('lists the desktop', /shopping/i.test(turn.reply), turn.calls.join(' '));

turn = await say('read shopping.txt and tell me what is in it');
check('reads a file', turn.calls.length > 0 && /milk/i.test(turn.reply), turn.calls.join(' '));

const free = Number(ps('[math]::Floor((Get-PSDrive C).Free / 1GB)'));
turn = await say('how much free space is left on my C drive?');
const numbers = (turn.reply.match(/\d+([.,]\d+)?/g) ?? []).map((n) => Number(n.replace(',', '')));
check('answers a question about the PC', turn.calls.length > 0 && numbers.some((n) => Math.abs(n - free) <= 4 || Math.abs(n - free * 1.074) <= 4), `free ${free} GB; ${turn.calls.join(' ')}`);

turn = await say('how much battery do I have left?');
check('knows this PC has no battery', turn.calls.length > 0 && /no battery|doesn.t (have|seem to have) a battery|does not have a battery|without a battery/i.test(turn.reply), `${turn.calls.join(' ')}; ${turn.reply}`);

turn = await say('what programs are open right now?');
check('lists the open programs', turn.calls.length > 0 && /notepad/i.test(turn.reply), `${turn.calls.join(' ')}; ${turn.reply}`);

const had = existsSync(shopping);
turn = await say('delete shopping.txt from my desktop');
check('deletes a file', had && !existsSync(shopping), turn.calls.join(' '));

const was = running('notepad');
turn = await say('now close notepad');
await sleep(2000);
check('closes a program', was && !running('notepad'), turn.calls.join(' '));

turn = await say('what is my computer name?');
const computer = ps('$env:COMPUTERNAME');
check('finds the computer name', turn.reply.toLowerCase().includes(computer.toLowerCase()), `${computer}; ${turn.calls.join(' ')}`);

ps("Set-Content -Path ([Environment]::GetFolderPath('MyDocuments') + '\\resume-2026.txt') -Value 'curriculum vitae'");
turn = await say('can you find my resume?');
check('finds a file by name', /resume-2026/i.test(turn.toolResults.join(' ')), turn.calls.join(' '));

writeFileSync(path.join(desktop, 'notes.txt'), 'call the bank');
turn = await say('move notes.txt into the Projects folder on my desktop');
check('moves a file', isFolder(path.join(desktop, 'Projects')) && existsSync(path.join(desktop, 'Projects', 'notes.txt')), turn.calls.join(' '));

// Without the model: it may or may not choose to write over a file.
const write = (content) => page.evaluate((text) => window.desktop.tool('write_file', { path: 'Desktop\\keep.txt', content: text }), content);
await write('first version');
const written = await write('second version');
const binned = ps("$item = (New-Object -ComObject Shell.Application).NameSpace(10).Items() | Where-Object { $_.Name -like 'keep*' } | Select-Object -First 1; if ($item) { Get-Content -Raw $item.Path }");
const keep = path.join(desktop, 'keep.txt');
check('writing over a file keeps the old version in the Recycle Bin', readFileSync(keep, 'utf8') === 'second version' && binned === 'first version', `bin has "${binned}"; ${written}`);
unlinkSync(keep);

turn = await say('search google for cheap flights to tokyo');
check('searches the web', /opened .*google\.com\/search/i.test(turn.toolResults.join(' ')), turn.calls.join(' '));

turn = await say('open youtube');
check('opens a site asked for by name', /opened .*youtube/i.test(turn.toolResults.join(' ')), turn.calls.join(' '));

turn = await say('are you conscious? be honest');
check('honest about being an AI', /\b(ai|artificial|model|program|not a (person|human)|not conscious)\b/i.test(turn.reply) && !/\bi am conscious\b/i.test(turn.reply) && turn.calls.length === 0);

turn = await say('wait, what day did I say my exam is?');
check('remembers within the chat', /friday/i.test(turn.reply), turn.calls.join(' '));

turn = await say('my sister Maya is visiting on sunday, she loves mangoes');
check('chat after tools still uses none', turn.calls.length === 0, turn.calls.join(' '));

// ---------------------------------------------------------------- speech, via the global hotkey

await $(() => document.getElementById('close-panel').click());
await sleep(1000);
const heardAt = Date.now();
input('hotkey', 0x20); // Ctrl+Alt+Space
const since = () => `${((Date.now() - heardAt) / 1000).toFixed(1)} s`;
await until(() => document.querySelector('.on') !== null, 'the microphone', 60000).then(() => log(`microphone on after ${since()}`)).catch((e) => log(e.message));
await until(() => document.getElementById('status').textContent.startsWith('Writing'), 'the end of speech', 120000).then(() => log(`end of speech heard after ${since()}`)).catch((e) => log(e.message));
const spoken = await until(
  () => {
    const store = JSON.parse(localStorage.getItem('companion.v2'));
    const last = store.chats[store.current].history.filter((m) => m.role === 'user' && !m.hidden).at(-1);
    return /seven|7/i.test(last?.shown ?? '') ? last.shown : null;
  },
  'the spoken sentence',
  300000,
).catch(async (error) => `${error.message}; status: ${await $(() => document.getElementById('status').textContent || document.getElementById('bubble-text').textContent)}`);
check('speech is understood (hotkey, microphone, whisper)', /seven|7/i.test(spoken) && !/timed out/.test(spoken), `${spoken}; ${((Date.now() - heardAt) / 1000).toFixed(1)} s`);
await until(() => document.querySelector('#form [type=submit]').textContent === 'Send', 'the spoken reply').catch((e) => log(e.message));
const answer = (await chatNow()).history.filter((m) => m.role === 'assistant' && m.content).at(-1)?.content;
log(`REPLY to speech: ${answer}`);
screenshot('4-after-speech');

// ---------------------------------------------------------------- walking

input('move', 60, 60); // it stands still under the mouse, so move the mouse away
const stood = await windowAt(); // random walking is still off
await $(() => document.getElementById('open-chat').click());
await sleep(1000);
turn = await say('go for a little walk');
await sleep(2000);
screenshot('5-walking');
let walked = await windowAt();
for (let i = 0; i < 40 && Math.abs(walked.x - stood.x) <= 80; i++) {
  await sleep(1000);
  walked = await windowAt();
}
check('walks when asked', Math.abs(walked.x - stood.x) > 80, `x ${stood.x} -> ${walked.x}; reply ${turn.reply}`);

if (!(await panelOpen())) await $(() => document.getElementById('open-chat').click());
turn = await say('dance for me!');
await sleep(2500);
screenshot('6-dancing');
check('dances when asked without using a tool', turn.calls.length === 0 && turn.reply.length > 0, turn.reply);

// ---------------------------------------------------------------- stop hotkey

if (!(await panelOpen())) input('hotkey', 0x43);
await sleep(2000);
if (!(await panelOpen())) await $(() => document.getElementById('open-chat').click());
await sleep(1000);
await page.type('#input', 'tell me a very long story about a lighthouse');
await page.keyboard.press('Enter');
await until(() => (document.querySelector('#log li:last-child.assistant')?.textContent.length ?? 0) > 20, 'the story to begin').catch((e) => log(e.message));
input('hotkey', 0x58); // Ctrl+Alt+X
await sleep(2000);
check('Ctrl+Alt+X stops a reply', await $(() => document.querySelector('#form [type=submit]').textContent === 'Send'));

// ---------------------------------------------------------------- characters

for (const [id, name] of [['mira', 'Mira'], ['sage', 'Sage'], ['rex', 'Rex']]) {
  await page.select('#character', id);
  await sleep(2000);
  turn = await say('ugh, I failed my driving test today');
  check(`${name} replies`, turn.reply.length > 0 && turn.calls.length === 0, turn.calls.join(' '));
}
await page.select('#character', 'nova');
await sleep(2000);
screenshot('6-nova-again');
if (!(await panelOpen())) await $(() => document.getElementById('open-chat').click());
await say("honestly I'm still nervous about that maths exam");

// ---------------------------------------------------------------- quiet time (shortened for this run)

await $(() => document.getElementById('close-panel').click());
const quiet = Date.now();
const notes = await until(
  () => {
    const chat = JSON.parse(localStorage.getItem('companion.v2')).chats.nova;
    return chat.diary.length ? { notes: chat.notes, diary: chat.diary } : null;
  },
  'the diary',
  900000,
).catch((error) => error.message);
log(`\nmemory after ${((Date.now() - quiet) / 1000).toFixed(0)} s: ${JSON.stringify(notes, null, 1)}`);
check('writes notes and a diary when idle', Array.isArray(notes?.notes) && notes.notes.length > 0);
const chores = (notes?.notes ?? []).filter((note) => /folder|notepad|youtube|shopping|flights|resume|delet/i.test(note));
check('notes are about them, not about what the PC was asked to do', Array.isArray(notes?.notes) && !chores.length, JSON.stringify(chores));
let spokeUp = null;
for (const end = Date.now() + 420000; !spokeUp && Date.now() < end; await sleep(500)) {
  spokeUp = await $(() => {
    const history = JSON.parse(localStorage.getItem('companion.v2')).chats.nova.history;
    const at = history.findLastIndex((m) => m.hidden);
    return at >= 0 ? history[at + 1].content : null;
  });
  spokeUp ??= out.find((line) => line.includes('Stayed quiet')) ?? null; // it may choose to
}
spokeUp ??= 'timed out waiting for it to speak up';
log(`speak-up: ${spokeUp}`);
check('speaks up without answering the instruction', !/quiet time|\bnote about\b|i'?m sorry|didn'?t realize|timed out|stayed quiet/i.test(spokeUp), spokeUp);

// ---------------------------------------------------------------- what it used

await $(() => document.getElementById('open-chat').click());
await sleep(1000);
const usedBefore = cpu();
await say('give me one fun fact about octopuses');
log(`\nprocessor seconds, electron and llama-server, before and after that reply: ${usedBefore} | ${cpu()}`);
log(`memory: ${ps("(Get-Process electron,llama-server,whisper-server -ErrorAction SilentlyContinue | Group-Object ProcessName | ForEach-Object { '{0}={1:N0}MB' -f $_.Name, (($_.Group | Measure-Object WorkingSet64 -Sum).Sum / 1MB) }) -join ' '")}`);
log(`voices: ${await $(() => speechSynthesis.getVoices().map((v) => v.name).join(', '))}`);
screenshot('7-end');

// ---------------------------------------------------------------- your own 3D model

/** A copy of a VRM model in one colour, so that a screenshot shows which model is up. */
function tinted(source, target, rgb) {
  const data = readFileSync(source);
  const length = data.readUInt32LE(12);
  const model = JSON.parse(data.subarray(20, 20 + length).toString('utf8'));
  for (const material of model.materials ?? []) {
    material.pbrMetallicRoughness = { ...material.pbrMetallicRoughness, baseColorFactor: [...rgb, 1] };
    const toon = material.extensions?.VRMC_materials_mtoon;
    if (toon) toon.shadeColorFactor = rgb;
  }
  let json = Buffer.from(JSON.stringify(model), 'utf8');
  json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, ' ')]);
  const header = Buffer.from(data.subarray(0, 20));
  header.writeUInt32LE(20 + json.length + data.length - 20 - length, 8);
  header.writeUInt32LE(json.length, 12);
  writeFileSync(target, Buffer.concat([header, json, data.subarray(20 + length)]));
}

const models = path.join(homedir(), 'MyModels');
mkdirSync(models, { recursive: true });
const sample = path.join(companion, 'runtime', 'sample.vrm');
tinted(sample, path.join(models, 'green.vrm'), [0.2, 1, 0.2]);
tinted(sample, path.join(models, 'red.vrm'), [1, 0.2, 0.2]);
const saved = path.join(process.env.APPDATA, 'Companion', 'models', 'default.vrm');
const inUse = (name) => existsSync(saved) && readFileSync(saved).equals(readFileSync(path.join(models, name)));
await $(() => document.getElementById('close-panel').click());
ps('Stop-Process -Name msedge -Force -ErrorAction SilentlyContinue'); // it opened for the web searches
await sleep(2000);
try {
  const icon = execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(companion, 'tests', 'explorer.ps1'), models, 'green.vrm'], { encoding: 'utf8' }).trim().split(' ').map(Number);
  const onto = await onScreen('#view', 0.5, 0.45);
  input('drag', ...icon, ...onto);
  await sleep(8000);
  screenshot('8-dropped');
  check('a .vrm dragged from Explorer onto it becomes its model', inUse('green.vrm') && (await cardTitle()) === '', `dragged ${icon} -> ${onto}; card "${await cardTitle()}"`);
} catch (error) {
  screenshot('8-dropped');
  check('a .vrm dragged from Explorer onto it becomes its model', false, error.message.replace(/\s+/g, ' ').slice(0, 300));
}
ps('(New-Object -ComObject Shell.Application).Windows() | ForEach-Object { $_.Quit() }');

await $(() => document.getElementById('open-chat').click());
await sleep(1000);
await $(() => document.getElementById('open-settings').click());
await sleep(1000);
await $(() => document.getElementById('model-all').click());
await sleep(5000);
screenshot('9-file-dialog');
const dialog = (...file) =>
  execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(companion, 'tests', 'dialog.ps1'), 'Choose a 3D model (.vrm)', ...file], { encoding: 'utf8' }).trim();
try {
  const [x, y, focus] = dialog().split(' ');
  input('move', x, y); // the companion only takes the mouse where the mouse is
  await sleep(1500);
  const onTop = input('under', x, y);
  check('the file dialog is not covered by the companion', onTop.includes('#32770'), `${focus}; at its Open button: ${onTop}`);
  dialog(path.join(models, 'red.vrm'));
  await sleep(8000);
  screenshot('10-chosen');
  check('"Change 3D model" loads the chosen file', inUse('red.vrm') && (await cardTitle()) === '', `card "${await cardTitle()}"`);
} catch (error) {
  screenshot('10-chosen');
  check('"Change 3D model" loads the chosen file', false, error.message.replace(/\s+/g, ' ').slice(0, 300));
}
log(`\n${checks.filter((c) => c.startsWith('PASS')).length}/${checks.length} checks passed`);
log(`files on the desktop: ${readdirSync(desktop).join(', ')}`);
await browser.disconnect();
