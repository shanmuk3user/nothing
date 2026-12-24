// Checks that need no Windows and no model: node --test companion/tests/unit.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createSpeechDetector, wav } from '../app/listen.js';
import path from 'node:path';
import { answersQuestion, bodyRequest, changeNotes, chatMessages, converse, pendingQuestion, questionHint, readDiary, reflect, tidy } from '../app/brain.js';

const require = createRequire(import.meta.url);
const { approvalNeeded, isReadOnly, isCatastrophic, isBigFolder } = require('../desktop/policy.js');
const { layout, clampAnchor, defaultHeight, clampHeight } = require('../desktop/geometry.js');

test('looking runs freely in ask mode, changing asks', () => {
  for (const command of [
    'Get-ChildItem $env:USERPROFILE\\Downloads',
    'Get-Process | Sort-Object CPU -Descending | Select-Object -First 5',
    'ipconfig /all',
    'dir; whoami',
  ]) assert.equal(isReadOnly(command), true, command);
  for (const command of [
    'Remove-Item a.txt',
    'Get-ChildItem | Remove-Item',
    'Get-ChildItem | ForEach-Object Delete',
    'Get-ChildItem | % { $_.Delete() }',
    'echo hi > a.txt',
    'Stop-Process -Name chrome',
    'ipconfig /release',
    'Get-Item (Remove-Item a.txt)',
    'Get-Content a.txt & calc',
  ]) assert.equal(isReadOnly(command), false, command);
  assert.equal(approvalNeeded('ask', 'read_file', { path: 'a.txt' }), null);
  assert.equal(approvalNeeded('ask', 'open', { target: 'notepad' }), null);
  assert.equal(approvalNeeded('ask', 'open', { target: 'youtube.com' }), null);
  assert.equal(approvalNeeded('ask', 'open', { target: 'https://example.com/setup.exe' }), null);
  assert.ok(approvalNeeded('ask', 'open', { target: 'C:\\tools\\thing.com' }));
  assert.ok(approvalNeeded('ask', 'open', { target: 'cleanup.bat' }));
  assert.ok(approvalNeeded('ask', 'open', { target: 'C:\\Users\\me\\Downloads\\setup.exe' }));
  assert.ok(approvalNeeded('ask', 'write_file', { path: 'a.txt', content: 'x' }));
  assert.ok(approvalNeeded('ask', 'delete_file', { path: 'a.txt' }));
  assert.ok(approvalNeeded('ask', 'make_folder', { path: 'Desktop\\Projects' }));
  assert.ok(approvalNeeded('ask', 'move_file', { from: 'a.txt', to: 'b.txt' }));
  assert.ok(approvalNeeded('ask', 'close_app', { name: 'notepad' }));
  assert.equal(approvalNeeded('full', 'close_app', { name: 'all' }), null);
  assert.equal(approvalNeeded('full', 'move_file', { from: 'Desktop\\a.txt', to: 'Documents' }), null);
  assert.ok(approvalNeeded('full', 'move_file', { from: 'C:\\Users\\Asha\\Documents', to: 'D:\\old' }));
  assert.equal(approvalNeeded('ask', 'system_info', {}), null);
});

test('full freedom only stops at wiping drives or whole folders', () => {
  for (const command of [
    'Remove-Item -Recurse -Force C:\\',
    'rm -r -fo $env:USERPROFILE',
    'Remove-Item "C:\\Users\\Asha\\Documents" -Recurse',
    'del /s /q D:\\*',
    'Remove-Item ~\\Downloads\\* -Force',
    'format D: /q',
    'Clear-Disk -Number 1 -RemoveData',
    'vssadmin delete shadows /all',
    'Remove-Item C:\\Users\\Asha\\Documents\\*.* -Recurse',
    'Remove-Item $env:OneDrive -Recurse -Force',
    '[IO.Directory]::Delete("C:\\Users\\Asha\\Documents", $true)',
    'Remove-Item ([Environment]::GetFolderPath("MyDocuments")) -Recurse',
    'Clear-RecycleBin -Force',
  ]) assert.equal(isCatastrophic(command), true, command);
  for (const command of [
    'Remove-Item $env:USERPROFILE\\Desktop\\old.txt',
    'Get-ChildItem C:\\',
    'del C:\\Users\\Asha\\Desktop\\notes.txt',
    'Format-Table',
    'mkdir C:\\stuff',
    'Remove-Item C:\\Users\\Asha\\Documents\\*.tmp',
    '[Environment]::GetFolderPath("MyDocuments")',
  ]) assert.equal(isCatastrophic(command), false, command);
  assert.equal(approvalNeeded('full', 'run_powershell', { command: 'shutdown /a' }), null);
  assert.equal(approvalNeeded('full', 'delete_file', { path: 'Desktop\\a.txt' }), null);
  assert.ok(approvalNeeded('full', 'delete_file', { path: 'C:\\Users\\Asha\\Documents' }));
  assert.equal(isBigFolder('C:\\Users\\Asha\\Documents\\taxes.pdf'), false);
});

test('deleting everything in the current folder asks, also without naming it', () => {
  // Commands run in the user folder, so these would empty the whole profile.
  for (const command of [
    'Remove-Item * -Recurse -Force',
    'rm -rf .\\*',
    'del /s /q *.*',
    'rmdir /s /q .',
    'cmd /c "rd /s /q ."',
    'Remove-Item -Path:* -Recurse',
    'Remove-Item -Recurse -Force ..',
    'rm -r \\',
    'Remove-Item (Get-Location) -Recurse',
    'Remove-Item $pwd\\* -Recurse',
    'Get-ChildItem | Remove-Item -Recurse -Force',
    'gci -Recurse | del',
    'ls . | ForEach-Object { $_.Delete() }',
    'dir -Force | % { rm $_.FullName -Recurse }',
    '(Get-ChildItem).Delete()',
    'Remove-Item $env:SystemDrive\\ -Recurse',
    'Remove-Item %APPDATA% -Recurse',
    'Remove-Item HKLM:\\SOFTWARE -Recurse -Force',
    'reg delete HKLM\\SYSTEM /f',
    'format /q /fs:ntfs d:',
  ]) assert.equal(isCatastrophic(command), true, command);
  for (const command of [
    'Remove-Item .\\old.txt',
    'Remove-Item *.tmp',
    'del report.*',
    'Get-ChildItem *.log | Remove-Item',
    'Get-ChildItem -Recurse -Filter *.tmp | Remove-Item',
    'Get-ChildItem Projects\\build | Remove-Item -Recurse',
    'Get-ChildItem | Format-Table',
    'Remove-Item HKCU:\\Software\\SomeApp\\Settings',
    'echo *',
    'echo "rm *"',
    'Write-Output "remove-item *"',
    'Get-ChildItem | Where-Object { $_.Name -eq "keep.txt" } | Remove-Item',
    'Get-ChildItem | Select-Object -First 1 | Remove-Item',
    'Get-ChildItem .; Remove-Item C:\\temp\\x.txt',
  ]) assert.equal(isCatastrophic(command), false, command);
});

test('turning the PC off or restarting it asks, in every mode', () => {
  for (const command of ['shutdown /s /t 0', 'shutdown.exe -r', 'Stop-Computer -Force', 'Restart-Computer', 'logoff', 'shutdown /h'])
    assert.ok(approvalNeeded('full', 'run_powershell', { command }), command);
  for (const command of ['shutdown /a', 'Get-Process shutdown', 'echo restart']) assert.equal(approvalNeeded('full', 'run_powershell', { command }), null, command);
});

test('throwing away unsaved work asks, in every mode', () => {
  assert.ok(approvalNeeded('full', 'click', { app: 'notepad', name: "Don't Save" }));
  assert.ok(approvalNeeded('full', 'press_keys', { keys: 'don’t save' }));
  assert.ok(approvalNeeded('full', 'click', { name: 'Discard changes' }));
  assert.equal(approvalNeeded('full', 'click', { name: 'Save' }), null);
  assert.equal(approvalNeeded('full', 'press_keys', { keys: 'delete' }), null);
});

test('a warning also shows where the ordinary questions are allowed', () => {
  // "Allow all until I quit" uses the full-freedom rules, so these must not slip through.
  assert.ok(approvalNeeded('full', 'run_powershell', { command: 'Remove-Item * -Recurse -Force' }));
  assert.equal(approvalNeeded('ask', 'delete_file', { path: 'C:\\Users\\Asha\\Documents' }), 'This is a whole folder.');
});

test('the window is built around the feet and stays on screen', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1032 };
  const height = defaultHeight(area);
  assert.equal(height, 464);
  assert.equal(clampHeight(5000, area), 862);
  const closed = layout({ x: 1700, y: 1032 }, height, false, area);
  assert.equal(closed.bounds.y + closed.bounds.height, 1032);
  assert.equal(closed.bounds.x + closed.bounds.width / 2, 1700);
  const open = layout({ x: 1700, y: 1032 }, height, true, area);
  assert.equal(open.view.panel.side, 'left');
  // The character stays where it was while the panel opens beside it.
  assert.equal(open.bounds.x + open.view.petLeft, closed.bounds.x);
  assert.equal(open.bounds.y + open.view.petTop, closed.bounds.y);
  assert.ok(open.bounds.x >= 0 && open.bounds.y >= 0);
  const high = layout({ x: 200, y: 300 }, height, true, area);
  assert.equal(high.view.panel.side, 'right');
  assert.ok(high.bounds.y >= 0);
  assert.equal(high.bounds.y + high.view.petTop + high.view.petHeight, 300);
  assert.deepEqual(clampAnchor({ x: -50, y: 5000 }, height, area), { x: 93, y: 1032 });
});

test('speech is cut out between silences', () => {
  const said = [];
  const detector = createSpeechDetector({ onSpeech: (samples) => said.push(samples), once: true });
  const frame = (level) => Float32Array.from({ length: 320 }, (_, i) => (i % 2 ? level : -level));
  for (let i = 0; i < 50; i++) detector.push(frame(0.002)); // room noise
  for (let i = 0; i < 100; i++) detector.push(frame(0.1)); // 2 s of talking
  for (let i = 0; i < 60; i++) detector.push(frame(0.002));
  assert.equal(said.length, 1);
  const seconds = said[0].length / 16000;
  assert.ok(seconds > 2 && seconds < 3.5, `${seconds}`);
  const file = new Uint8Array(wav(said[0]));
  assert.equal(String.fromCharCode(...file.slice(0, 4)), 'RIFF');
  assert.equal(file.length, 44 + said[0].length * 2);
});

test('notes keep facts, not the things that were asked', () => {
  const notes = changeNotes(['Has a cat'], 'new: Sam asked what to do tonight\nnew: Their maths exam is on Friday.\n1: Has a cat named Miso');
  assert.deepEqual(notes, ['Has a cat named Miso', 'Their maths exam is on Friday.']);
});

test('notes are about them, not the character', () => {
  const answer = "new: The person's name is Nova.\nnew: Nova suggested a word game.\nnew: The person asked for the capital of France.\nnew: Their name is Sam.";
  assert.deepEqual(changeNotes([], answer, { name: 'Nova', said: 'hi nova, what is the capital of France?' }), ['Their name is Sam.']);
  // Unless that is their name too.
  assert.deepEqual(changeNotes([], "new: The person's name is Nova.", { name: 'Nova', said: "I'm Nova as well" }), ["The person's name is Nova."]);
});

test('characters share the start of the prompt, so switching does not read it all again', () => {
  const shared = { rules: 'R', self: 'S', pc: 'P', tags: 'T' };
  const [nova, mira] = ['Nova', 'Mira'].map((name) => chatMessages({ ...shared, persona: `You are ${name}.` }, { history: [{ role: 'user', content: 'hi' }] }));
  assert.equal(nova[0].content, mira[0].content);
  assert.equal(nova[1].content, 'You are Nova.');
  assert.deepEqual(nova.map((m) => m.role), ['system', 'system', 'user']);
});

test('a question left by closing is remembered until something else happens', () => {
  const asked = { role: 'tool', tool_call_id: 'c', content: "Closed Calculator.\nnotepad did NOT close: it is asking whether to save the changes (buttons: Save, Don't Save, Cancel)." };
  const turn = [{ role: 'user', content: 'close notepad' }, asked, { role: 'assistant', content: 'Save it?' }];
  assert.deepEqual(pendingQuestion(turn), { program: 'notepad', buttons: "Save, Don't Save, Cancel" });
  const refused = { role: 'tool', tool_call_id: 'refused', content: 'Not done: they did not allow it.' };
  assert.deepEqual(pendingQuestion([...turn, refused]), { program: 'notepad', buttons: "Save, Don't Save, Cancel" });
  assert.deepEqual(pendingQuestion([...turn, refused, { role: 'user', content: "don't save it" }]), { program: 'notepad', buttons: "Save, Don't Save, Cancel" });
  assert.equal(pendingQuestion([...turn, { role: 'user', content: 'hm' }, { role: 'tool', tool_call_id: 'd', content: 'Clicked "Save" in Notepad.' }]), null);
  assert.equal(pendingQuestion([...turn, ...[1, 2, 3].map(() => ({ role: 'user', content: 'chat' }))]), null);
  const sent = chatMessages({}, { history: [{ role: 'user', content: 'no', hint: questionHint({ program: 'notepad', buttons: 'Yes, No' }) }] }).at(-1);
  assert.equal(sent.content, 'no\n(notepad is still asking: Yes, No. If they chose, press that button with the click tool.)');
  for (const text of ['no', "don't save it", 'Don’t save', 'yes please', 'save it', 'cancel']) assert.ok(answersQuestion(text), text);
  for (const text of ["don't close it", 'what is the capital of France?', 'nothing, never mind', 'can you save it?']) assert.ok(!answersQuestion(text), text);
});

test('a long diary entry ends with a sentence or a word', () => {
  const long = 'We talked about spicy food. It felt nice to learn a little about him and his sister';
  assert.equal(readDiary(`${long}\nmood: happy`, 60).entry, 'We talked about spicy food.');
  assert.deepEqual(readDiary(long, 200), { entry: long, mood: 'neutral' });
  assert.equal(readDiary('It felt nice to learn a little about him and his sister', 30).entry, 'It felt nice to learn a…');
});

test('a stopped turn leaves no unanswered tool call', () => {
  const added = tidy([
    { role: 'assistant', content: '', tool_calls: [{ id: 'a' }, { id: 'b' }] },
    { role: 'tool', tool_call_id: 'a', content: 'done' },
    { role: 'assistant', content: '' },
  ]);
  assert.deepEqual(added.map((m) => m.tool_call_id ?? m.role), ['assistant', 'b', 'a']);
});

test('a file named without its folder is found where people keep things', async () => {
  const { prepare, siteFor } = require('../desktop/tools.js');
  const home = path.resolve('/home/sam');
  const folders = Object.fromEntries(['desktop', 'documents', 'downloads'].map((name) => [name, path.join(home, name)]));
  folders.home = home;
  const there = new Set([path.join(folders.desktop, 'list.txt'), path.join(folders.desktop, 'twice.txt'), path.join(folders.documents, 'twice.txt')]);
  const exists = (file) => there.has(file);
  const prepared = (name, file) => prepare(name, { path: file }, folders, exists).path;
  assert.equal(prepared('read_file', 'list.txt'), path.join(folders.desktop, 'list.txt'));
  assert.equal(prepared('delete_file', path.join(home, 'list.txt')), path.join(folders.desktop, 'list.txt'));
  assert.equal(prepared('delete_file', 'twice.txt'), path.join(home, 'twice.txt')); // never guess between two
  assert.equal(prepared('write_file', 'list.txt'), path.join(home, 'list.txt'));
  const moved = (from, to) => prepare('move_file', { from, to }, folders, exists);
  assert.equal(moved('list.txt', 'shopping.txt').to, path.join(folders.desktop, 'shopping.txt')); // a new name stays put
  assert.equal(moved('list.txt', 'Documents').to, folders.documents);
  assert.equal(moved('list.txt', 'Desktop/Projects').to, path.join(folders.desktop, 'Projects'));
  // Models guess the folder. Moving and reading look in the others; deleting does not.
  assert.equal(moved('Documents/list.txt', 'Desktop/Projects').from, path.join(folders.desktop, 'list.txt'));
  assert.equal(prepared('read_file', 'Documents/list.txt'), path.join(folders.desktop, 'list.txt'));
  assert.equal(prepared('delete_file', 'Documents/list.txt'), path.join(folders.documents, 'list.txt'));
  assert.equal(siteFor('the YouTube website'), 'https://www.youtube.com');
  assert.equal(siteFor('notepad'), null);
});

test('web searches with spaces become valid browser URLs', async () => {
  const { runTool } = require('../desktop/tools.js');
  const opened = [];
  const host = { folders: { home: '/tmp' }, openExternal: async (url) => opened.push(url) };
  const result = await runTool('open', { target: 'https://www.youtube.com/results?search_query=cheap flights' }, host);
  assert.deepEqual(opened, ['https://www.youtube.com/results?search_query=cheap%20flights']);
  assert.match(result, /cheap%20flights/);
});

test('walking, dancing and waving are recognised, and only when asked of it', () => {
  for (const text of [
    'go for a little walk', 'take a stroll', 'can you walk?', 'walk around', 'Nova, go for a walk', 'please walk around the desktop',
    'could you take a walk for me', "let's go for a walk", 'stretch your legs', 'walk!',
  ]) assert.equal(bodyRequest(text), 'walk', text);
  for (const text of ['dance for me!', "let's dance", 'Dance.', 'can you dance?', 'please dance', 'do a little dance', 'show me your dance moves'])
    assert.equal(bodyRequest(text), 'dance', text);
  for (const text of ['wave at me', 'can you wave?', 'wave hello', 'give me a wave', 'hey, wave to me']) assert.equal(bodyRequest(text), 'wave', text);
  for (const text of [
    'walk me through it', 'can you walk me through installing Python?', 'I walked to school', "I'm going for a walk", "I'll go for a walk now",
    'should I go for a walk?', 'what do you think of the walk around the lake?', 'the dance class was fun', 'dance music please',
    'how do I dance salsa?', 'my kids dance for me', 'I love the new wave of films', 'waves are high today', 'wave goodbye to my worries',
  ]) assert.equal(bodyRequest(text), null, text);
});

test('files are moved and renamed without overwriting', async () => {
  const fs = require('node:fs/promises');
  const { runTool } = require('../desktop/tools.js');
  const home = await fs.mkdtemp(path.join(require('node:os').tmpdir(), 'companion-'));
  const desktop = path.join(home, 'Desktop');
  await fs.mkdir(path.join(desktop, 'Projects'), { recursive: true });
  await fs.writeFile(path.join(desktop, 'notes.txt'), 'one');
  await fs.writeFile(path.join(desktop, 'other.txt'), 'two');
  const host = { folders: { home, desktop, documents: path.join(home, 'Documents'), downloads: path.join(home, 'Downloads') } };
  const move = (from, to) => runTool('move_file', { from, to }, host);
  assert.match(await move('notes.txt', 'other.txt'), /already exists/);
  assert.match(await move('notes.txt', 'Desktop/Projects'), /^Moved /);
  assert.equal(await fs.readFile(path.join(desktop, 'Projects', 'notes.txt'), 'utf8'), 'one');
  assert.match(await move('other.txt', 'Other.txt'), /^Moved /);
  assert.match(await move('missing.txt', 'x.txt'), /not found/);
  await fs.rm(home, { recursive: true, force: true });
});

test('writing over a file keeps the old one', async () => {
  const fs = require('node:fs/promises');
  const { runTool } = require('../desktop/tools.js');
  const home = await fs.mkdtemp(path.join(require('node:os').tmpdir(), 'companion-'));
  const desktop = path.join(home, 'Desktop');
  const list = path.join(desktop, 'list.txt');
  const binned = [];
  const host = {
    folders: { home, desktop, documents: path.join(home, 'Documents'), downloads: path.join(home, 'Downloads') },
    trashItem: async (file) => {
      binned.push([file, await fs.readFile(file, 'utf8')]);
      await fs.rm(file);
    },
  };
  const write = (content, append) => runTool('write_file', { path: 'Desktop/list.txt', content, append }, host);
  assert.doesNotMatch(await write('milk'), /Recycle Bin/);
  await write(' and eggs', true);
  assert.equal(binned.length, 0);
  assert.match(await write('bread'), /old version is in the Recycle Bin/);
  assert.deepEqual(binned, [[list, 'milk and eggs']]);
  assert.equal(await fs.readFile(list, 'utf8'), 'bread');
  host.trashItem = async () => {
    throw new Error('no Recycle Bin here');
  };
  assert.match(await write('gone'), /^Error: no Recycle Bin here/);
  assert.equal(await fs.readFile(list, 'utf8'), 'bread');
  await fs.rm(home, { recursive: true, force: true });
});

test('folders are folders, and a missing file is pointed to', async () => {
  const fs = require('node:fs/promises');
  const { runTool } = require('../desktop/tools.js');
  const home = await fs.mkdtemp(path.join(require('node:os').tmpdir(), 'companion-'));
  const desktop = path.join(home, 'Desktop');
  await fs.mkdir(desktop);
  const host = { folders: { home, desktop, documents: path.join(home, 'Documents'), downloads: path.join(home, 'Downloads') } };
  const run = (name, args) => runTool(name, args, host);
  assert.match(await run('make_folder', { path: 'Desktop/Projects' }), /^Made the folder/);
  assert.equal((await fs.stat(path.join(desktop, 'Projects'))).isDirectory(), true);
  assert.match(await run('make_folder', { path: 'Desktop/Projects' }), /already there/);
  await fs.writeFile(path.join(desktop, 'notes.txt'), 'one');
  await fs.writeFile(path.join(desktop, 'desktop.ini'), '[.ShellClassInfo]');
  assert.match(await run('make_folder', { path: 'Desktop/notes.txt' }), /^Error: there is already a file/);
  assert.match(await run('list_folder', { path: 'Desktop' }), /\(2 items\)\nProjects\\ {2}\(folder\)\nnotes\.txt {2}3 B/);
  assert.match(await run('delete_file', { path: 'Documents/notes.txt' }), /not found: .*There is one at .*Desktop.notes\.txt\./);
  await fs.rm(home, { recursive: true, force: true });
});

test('requests that used the PC are not turned into notes about them', async () => {
  const realFetch = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url, options) => {
    asked.push(JSON.parse(options.body).messages.at(-1).content);
    return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: 'NONE' } }] })}\n\ndata: [DONE]\n\n`);
  };
  const history = [
    { role: 'user', content: 'my exam is on friday' },
    { role: 'assistant', content: 'Good luck.' },
    { role: 'user', content: 'delete the Projects folder' },
    { role: 'assistant', content: '', tool_calls: [{ id: 'a' }] },
    { role: 'tool', tool_call_id: 'a', content: 'Not done: they did not allow it.' },
    { role: 'assistant', content: "Okay, I'll leave it." },
    { role: 'user', content: 'my sister likes mangoes' },
  ];
  const character = { name: 'Nova', memory: '', persona: '', diary: '', body: { diary: { max_entry_characters: 240 } } };
  try {
    await reflect(character, { history, reflected: 0, notes: [] });
    const [notes, diary] = asked;
    assert.match(notes, /exam/);
    assert.match(notes, /mangoes/);
    assert.doesNotMatch(notes, /Projects|leave it/);
    assert.match(diary, /Projects/); // the diary is about what happened, so it keeps everything
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('after a "No" it does not get to claim it was done', async () => {
  const realFetch = globalThis.fetch;
  let requests = 0;
  const call = { index: 0, id: 'a', function: { name: 'delete_file', arguments: '{"path":"a.txt"}' } };
  globalThis.fetch = async () => {
    requests++;
    return new Response(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [call] } }] })}\n\ndata: [DONE]\n\n`);
  };
  try {
    const added = [];
    let shown = '';
    await converse([], { added, tools: [{}], useTool: true, onText: (piece) => (shown += piece), runTool: async () => 'Not done: they did not allow it.' });
    assert.equal(requests, 1);
    assert.match(added.at(-1).content, /leave it/);
    assert.match(shown, /leave it/);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('typing and clicking ask in ask mode; reading and sound keys do not', () => {
  assert.equal(approvalNeeded('ask', 'read_screen', {}), null);
  for (const keys of ['volume_up', 'volume down', 'mute', 'play_pause', 'next track']) assert.equal(approvalNeeded('ask', 'press_keys', { keys }), null, keys);
  for (const keys of ['ctrl+s', 'alt+f4', 'volume_up, delete', 'enter']) assert.ok(approvalNeeded('ask', 'press_keys', { keys }), keys);
  assert.ok(approvalNeeded('ask', 'type_text', { text: 'hello' }));
  assert.ok(approvalNeeded('ask', 'click', { name: 'Save' }));
  assert.equal(approvalNeeded('full', 'type_text', { text: 'hello' }), null);
  assert.equal(approvalNeeded('full', 'click', { name: 'Save' }), null);
  assert.equal(approvalNeeded('full', 'press_keys', { keys: 'alt+f4' }), null);
  assert.ok(approvalNeeded('full', 'click', { name: 'Shut down' }));
  assert.ok(approvalNeeded('full', 'click', { name: 'Uninstall' }));
  assert.ok(approvalNeeded('full', 'type_text', { text: 'Remove-Item -Recurse -Force C:\\\n' }));
});
