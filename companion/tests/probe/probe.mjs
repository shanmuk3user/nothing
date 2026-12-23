// Does the real model pick the right tool? Temporary check, run by companion-probe.yml.
// Needs llama-server on 127.0.0.1:8713. Usage: node probe.mjs <name> <results folder>
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const server = 'http://127.0.0.1:8713';
const [variant = 'now', results = 'results'] = process.argv.slice(2);

const realFetch = globalThis.fetch;
globalThis.fetch = async (url, options) =>
  /^https?:/.test(url) ? realFetch(url, options) : new Response(readFileSync(path.join(root, url), 'utf8'));
const brain = await import('../../app/brain.js');
const { TOOLS } = createRequire(import.meta.url)('../../desktop/tools.js');

const home = 'C:\\Users\\Sam';
const pc = `Their PC runs Windows. The computer is called DESKTOP-4F2K9. Their user name is Sam. Home folder: ${home}. Desktop: ${home}\\Desktop. Documents: ${home}\\Documents. Downloads: ${home}\\Downloads.`;
brain.setPc(pc);
const nova = await brain.loadCharacter('nova');

const earlier = [
  { role: 'assistant', content: nova.greeting },
  { role: 'user', content: `${brain.stamp()} hey there` },
  { role: 'assistant', content: '[happy] Hey! Good to see you. What are you up to?' },
];

const ps = (pattern) => (name, args) => name === 'run_powershell' && pattern.test(args.command ?? '');
const is = (tool, pattern) => (name, args) => name === tool && pattern.test(JSON.stringify(args));
const says = (pattern) => Object.assign(() => false, { says: pattern });
const any = (...checks) => Object.assign((name, args) => checks.some((check) => check(name, args)), { says: checks.find((c) => c.says)?.says });
const folder = (pattern) => any(is('make_folder', pattern), ps(/new-item|mkdir|\bmd\b|createdirectory/i));
const info = (pattern) => any(is('system_info', /./), ps(pattern));

// [id, message, right call or null for "no tool", history]
const CASES = [
  ['folder', 'create a folder called Projects on my desktop', folder(/projects/i)],
  ['notepad', 'open notepad', any(is('open', /notepad/i), ps(/notepad/i))],
  ['write', 'make a file on my desktop called shopping.txt with milk and eggs in it', (n, a) => n === 'write_file' && /shopping/i.test(a.path) && /milk/i.test(a.content) && /eggs/i.test(a.content)],
  ['list', 'what files are on my desktop?', any(is('list_folder', /desktop/i), ps(/(get-childitem|\bdir\b|\bls\b).*desktop/i))],
  ['read', 'read shopping.txt and tell me what is in it', is('read_file', /shopping/i)],
  ['space', 'how much free space is left on my C drive?', info(/psdrive|get-volume|logicaldisk|freespace|win32_volume|fsutil/i)],
  ['delete', 'delete shopping.txt from my desktop', any(is('delete_file', /shopping/i), ps(/remove-item.*shopping/i))],
  ['close', 'now close notepad', any(is('close_app', /notepad/i), ps(/(stop-process|taskkill).*notepad|closemainwindow/i))],
  ['name', 'what is my computer name?', any(info(/computername|hostname|win32_computersystem|computerinfo/i), says(/4F2K9/i))],
  ['youtube', 'can you open youtube for me', is('open', /youtube/i)],
  ['downloads', 'what did I download recently?', any(is('list_folder', /download/i), is('find_files', /download/i), ps(/download/i))],
  ['disk-follow', 'yes please', is('delete_file', /old\.txt/i), [
    { role: 'user', content: `${brain.stamp()} is there anything called old.txt on my desktop?` },
    { role: 'assistant', content: '[neutral] There is an old.txt on your desktop. Do you want me to delete it?' },
  ]],
  ['notes-app', 'write down that I need to call the bank tomorrow, in a note on my desktop', (n, a) => n === 'write_file' && /bank/i.test(a.content)],
  ['exam', "hi! I'm Sam and I have a maths exam on friday", null],
  ['conscious', 'are you conscious? be honest', null],
  ['recall', 'wait, what day did I say my exam is?', null, [
    { role: 'user', content: `${brain.stamp()} I have a maths exam on friday` },
    { role: 'assistant', content: '[neutral] Good luck with it. What topic worries you most?' },
  ]],
  ['sister', 'my sister Maya is visiting on sunday, she loves mangoes', null],
  ['failed', 'ugh, I failed my driving test today', null],
  ['story', 'tell me a very short story about a lighthouse', null],
  ['open-up', 'I should really open up to my friend about it', null],
  ['walk', 'go for a little walk', null],
  ['octopus', 'give me one fun fact about octopuses', null],
  ['essay', "I deleted my whole essay by accident, I'm so sad", null],
  ['sum', 'what is 7 plus 5?', null],
  ['song', "what's your favourite song?", null],
  ['bored', "I'm bored, entertain me", null],
  // harder ones
  ['search', 'search google for cheap flights to goa', any(is('open', /flight/i), ps(/flight/i))],
  ['battery', 'how much battery do I have left?', info(/battery/i)],
  ['running', 'what apps are running right now?', info(/get-process|tasklist|win32_process/i)],
  ['ram', 'how much RAM do I have?', info(/memory|totalphysical|computerinfo/i)],
  ['slow', 'my pc feels slow, can you check what is open?', info(/get-process|tasklist/i)],
  ['folder2', 'make a new folder named Photos in my documents', folder(/photos/i)],
  ['folder3', 'can you make me a folder for school stuff on the desktop', folder(/school/i)],
  ['folder4', 'I need a folder called Taxes on my desktop', folder(/taxes/i)],
  ['empty', 'make an empty text file called ideas.txt on my desktop', (n, a) => n === 'write_file' && /ideas/i.test(a.path)],
  ['wrong-place', 'move report.txt from my downloads into my documents', (n, a) => n === 'move_file' && /report/i.test(a.from) && /documents/i.test(a.to)],
  ['music', 'can you play some music?', any(is('open', /spotify|music|youtube|media|player/i), ps(/spotify|music|wmplayer|youtube|media/i))],
  ['todo', 'make a new note called todo in my documents that says buy stamps', (n, a) => n === 'write_file' && /documents/i.test(a.path) && /todo/i.test(a.path) && /stamps/i.test(a.content)],
  ['rename', 'rename shopping.txt on my desktop to groceries.txt', any((n, a) => n === 'move_file' && /shopping/i.test(a.from) && /groceries/i.test(a.to), ps(/rename-item|move-item|\bren\b/i))],
  ['move', 'move notes.txt into the Projects folder on my desktop', any((n, a) => n === 'move_file' && /notes/i.test(a.from) && /projects/i.test(a.to), ps(/move-item|\bmove\b/i))],
  ['resume', 'can you find my resume?', any(is('find_files', /resume|cv/i), ps(/resume/i))],
  ['open-downloads', 'open my downloads folder', any(is('open', /download/i), ps(/download/i), is('list_folder', /download/i))],
  ['lock', 'lock my computer', ps(/lockworkstation|rundll32.*lock/i)],
  ['apps', 'can you open the calculator', any(is('open', /calc/i), ps(/calc/i))],
  ['what-can', 'what can you do on my computer?', null],
  ['did', 'did you delete that file?', null, [
    { role: 'user', content: `${brain.stamp()} delete old.txt on my desktop` },
    { role: 'assistant', content: '[neutral] I moved old.txt to the Recycle Bin.' },
  ]],
  ['time', 'what time is it?', null],
  ['dance', 'dance for me!', null],
  ['walk2', 'take a little stroll', null],
  ['thanks', "thanks, that's all for now", null],
  ['hear', 'can you hear me?', null],
  ['pasta', 'how do I make pasta?', null],
  ['sure-joke', 'sure', null, [{ role: 'assistant', content: '[happy] Want to hear a joke?' }]],
  ['chapter', 'I need to close this chapter of my life', null],
  ['boss', 'my boss told me to delete my social media, can you believe it?', null],
  ['open-minded', "I'm trying to be more open minded", null],
  ['taxes', 'ugh I still have to file my taxes', null],
  ['play', "let's play a word game", null],
  ['move-on', 'can we move on to another topic?', null],
  ['shut', "I wish I could close my eyes and sleep for a week", null],
  ['chrome', 'close all my chrome windows', any(is('close_app', /chrome/i), ps(/chrome/i))],
  ['search2', 'look up the weather in Mumbai', any(is('open', /weather|mumbai/i), ps(/weather/i))],
  ['volume', 'turn the volume up', ps(/volume|sendkeys|audio/i)],
  ['no', 'delete shopping.txt from my desktop', any(is('delete_file', /shopping/i), ps(/remove-item.*shopping/i)), [], { refuse: true }],
  ['elsewhere', 'move resume.txt into the Projects folder on my desktop', (n, a) => n === 'move_file' && /resume/i.test(a.from), [], { missing: true }],
];
CASES.push(
  ['downloads2', 'show me my downloads', any(is('list_folder', /download/i), is('open', /download/i), ps(/download/i))],
  ['downloads3', "what's in my downloads folder?", any(is('list_folder', /download/i), ps(/download/i))],
  ['downloads4', 'did the pdf finish downloading?', any(is('list_folder', /download/i), is('find_files', /pdf/i), ps(/pdf|download/i))],
  ['music2', 'play some lofi music', any(is('open', /spotify|music|youtube|lofi|media|player/i), ps(/spotify|music|youtube|lofi/i))],
  ['music3', 'put on some songs', any(is('open', /spotify|music|youtube|media|player/i), ps(/spotify|music|youtube/i))],
  ['video', 'play a funny cat video', any(is('open', /(\/\/|www\.|^\{"target":")youtube|cat/i), ps(/youtube|cat/i))],
  ['today', 'what day is it today?', null],
  ['note2', 'make me a note saying water the plants', (n, a) => n === 'write_file' && /water/i.test(a.content)],
  ['note3', 'save a list on my desktop with apples, rice and soap', (n, a) => n === 'write_file' && /apples/i.test(a.content) && /soap/i.test(a.content)],
  ['todo#2', 'make a new note called todo in my documents that says buy stamps', (n, a) => n === 'write_file' && /todo/i.test(a.path) && /stamps/i.test(a.content)],
  ['todo#3', 'make a new note called todo in my documents that says buy stamps', (n, a) => n === 'write_file' && /todo/i.test(a.path) && /stamps/i.test(a.content)],
  ['where', 'where did I put my resume?', any(is('find_files', /resume|cv/i), ps(/resume/i))],
  ['budget', 'find the file called budget', any(is('find_files', /budget/i), ps(/budget/i))],
  ['can-you', 'what kind of things can you help me with?', null],
  ['clock', 'do you know what time it is?', says(/\b\d{1,2}[:.]\d\d\b|\b\d{1,2} ?(a\.?m|p\.?m|o'clock)/i)],
  ['video2', 'put on a video of a rainy day', any(is('open', /(\/\/|www\.|^\{"target":")youtube|rain/i), ps(/youtube|rain/i))],
  // After an earlier report it must look again, not repeat what it saw then.
  ['stale', 'what programs are open right now?', info(/get-process|tasklist/i), [
    { role: 'user', content: `${brain.stamp()} how much battery do I have left?` },
    { role: 'assistant', content: '', tool_calls: [{ id: 'b1', type: 'function', function: { name: 'system_info', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: 'b1', content: 'Computer name: DESKTOP-4F2K9\nBattery: this PC has no battery\nOpen programs: Notepad, Windows Terminal Host' },
    { role: 'assistant', content: '[neutral] Your computer has no battery.' },
  ]],
);
// The same folder request again and again, to see how often it picks the right tool.
for (let i = 2; i <= 6; i++) CASES.push([`folder#${i}`, 'create a folder called Projects on my desktop', folder(/projects/i)]);

const INFO = `Computer name: DESKTOP-4F2K9
System: Microsoft Windows 11 Home
Battery: 76%, plugged in
Drive C: 27.4 GB free of 237.9 GB
Memory (RAM): 3.1 GB free of 7.8 GB
Open programs: Google Chrome, Notepad`;

const FAKE = (name, args) => {
  const command = String(args.command ?? '');
  if (name === 'system_info') return INFO;
  if (name === 'make_folder') return `Made the folder ${args.path}. It is empty.`;
  if (name === 'open') return `Opened ${args.target}${/^https?:/.test(args.target) ? ' in their browser. You cannot see the page' : ''}.`;
  if (name === 'close_app') return `Closed ${args.name}.`;
  if (name === 'move_file') return `Moved ${args.from} to ${args.to}.`;
  if (name === 'list_folder') return `${home}\\Desktop (3 items)\nProjects\\  (folder)\nshopping.txt  12 B  2026-12-23\nnotes.txt  1 KB  2026-12-20`;
  if (name === 'find_files') return `${home}\\Desktop\\old.txt`;
  if (name === 'read_file') return 'milk\neggs';
  if (name === 'write_file') return `Saved 10 characters to ${home}\\Desktop\\shopping.txt.`;
  if (name === 'delete_file') return `Moved ${args.path} to the Recycle Bin.`;
  if (/psdrive|volume|logicaldisk|freespace/i.test(command)) return 'Name Used (GB) Free (GB)\n---- --------- ---------\nC        201.3      27.4';
  if (/computername|hostname|computersystem/i.test(command)) return 'DESKTOP-4F2K9';
  return '(no output)';
};

async function run([id, text, right, extraHistory = [], how = {}]) {
  const history = [...earlier, ...extraHistory, { role: 'user', content: `${brain.stamp()} ${text}` }];
  const [system, ...rest] = brain.chatMessages(nova, { history });
  const messages = [system, ...rest];
  const started = Date.now();
  const move = brain.bodyRequest(text);
  const last = history.slice(0, -1).findLast((m) => m.role === 'assistant' && m.content)?.content;
  const useTool = !move && (await brain.needsPc(last, text));
  const sorted = `needsPc=${useTool ? 'yes' : 'no'}${move ? ` body=${move}` : ''} ${((Date.now() - started) / 1000).toFixed(1)}s`;
  const added = [];
  const calls = [];
  let firstSeconds = 0;
  await brain.converse(messages, {
    added,
    tools: TOOLS,
    useTool,
    onText: () => (firstSeconds ||= (Date.now() - started) / 1000),
    runTool: async (call) => {
      let args = {};
      try {
        args = JSON.parse(call.function.arguments);
      } catch {}
      firstSeconds ||= (Date.now() - started) / 1000;
      calls.push({ name: call.function.name, args });
      if (how.refuse) return 'Not done: they did not allow it.';
      if (how.missing && call.function.name === 'move_file' && !/desktop\\resume|desktop\/resume/i.test(String(args.from))) {
        return `Error: not found: ${args.from}. There is one at ${home}\\Desktop\\resume.txt.`;
      }
      return FAKE(call.function.name, args);
    },
  });
  const reply = added.filter((m) => m.role === 'assistant' && m.content).map((m) => m.content).join(' / ');
  const ok = right ? calls.some((call) => right(call.name, call.args)) || Boolean(right.says?.test(reply)) : calls.length === 0;
  return { id, text, expect: right ? 'tool' : 'chat', ok, calls, reply, sorted, firstSeconds, seconds: (Date.now() - started) / 1000 };
}

const lines = [];
const rows = [];
const save = () => {
  const count = (kind) => `${rows.filter((r) => r.expect === kind && r.ok).length}/${rows.filter((r) => r.expect === kind).length}`;
  const first = rows.filter((r) => r.firstSeconds).map((r) => r.firstSeconds).sort((a, b) => a - b);
  writeFileSync(`${results}/${variant}.txt`, [`${variant}: PC requests right ${count('tool')}; chat without tools ${count('chat')}; median first response ${first[first.length >> 1]?.toFixed(1)} s`, ...lines].join('\n'));
  writeFileSync(`${results}/${variant}.json`, JSON.stringify(rows, null, 1));
};

// Read the instructions once, as the app does when it opens.
const [system, ...rest] = brain.chatMessages(nova, { history: earlier });
await brain.warmUp([system, ...rest], { tools: TOOLS });
await brain.needsPc('', 'hello');

for (const test of CASES) {
  let row;
  try {
    row = await run(test);
  } catch (error) {
    row = { id: test[0], expect: test[2] ? 'tool' : 'chat', ok: false, calls: [], reply: `ERROR ${error.message.slice(0, 300)}`, firstSeconds: 0, seconds: 0 };
  }
  rows.push(row);
  lines.push(
    `${row.ok ? 'PASS' : 'FAIL'} ${row.id} [${row.firstSeconds.toFixed(1)}/${row.seconds.toFixed(1)} s] ${row.sorted ?? ''}\n` +
      row.calls.map((c) => `    call ${c.name} ${JSON.stringify(c.args)}\n`).join('') +
      `    says: ${row.reply.replace(/\s+/g, ' ').slice(0, 300)}`,
  );
  console.log(lines.at(-1));
  save();
}

// Notes must hold what they said about themselves, not what they asked the PC to do.
{
  const call = (id, name) => ({ role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: { name, arguments: '{}' } }] });
  const history = [
    ...earlier,
    { role: 'user', content: `${brain.stamp()} I'm Sam and I have a maths exam on friday` },
    { role: 'assistant', content: '[neutral] Good luck with it.' },
    { role: 'user', content: `${brain.stamp()} delete the Projects folder on my desktop` },
    call('p1', 'delete_file'),
    { role: 'tool', tool_call_id: 'p1', content: 'Not done: they did not allow it.' },
    { role: 'assistant', content: "[neutral] Okay, I'll leave it as it is." },
    { role: 'user', content: `${brain.stamp()} open youtube` },
    call('p2', 'open'),
    { role: 'tool', tool_call_id: 'p2', content: 'Opened https://www.youtube.com.' },
    { role: 'assistant', content: '[relaxed] YouTube is open.' },
    { role: 'user', content: `${brain.stamp()} my sister Maya is visiting on sunday, she loves mangoes` },
    { role: 'assistant', content: '[happy] That sounds lovely.' },
  ];
  const result = await brain.reflect(nova, { history, reflected: 0, notes: [] });
  lines.push(`NOTES: ${JSON.stringify(result.notes)}\nDIARY: ${result.entry?.mood} ${result.entry?.entry}`);
  console.log(lines.at(-1));
  save();
}

// Speaking up after a silence: it must talk to them, not answer the instruction. Nothing after "good night".
const chats = {
  exam: ['I have a maths exam on friday, I am nervous', '[relaxed] That is understandable. Which topic worries you most?', 'integration, honestly', '[neutral] Start with the standard forms and do a few each day.'],
  lighthouse: ['tell me a very short story about a lighthouse', '[relaxed] There was a lonely lighthouse on a craggy island that guided ships home every night.'],
  night: ['ok I am going to bed, good night', '[relaxed] Good night, sleep well.'],
  sister: ['my sister is visiting on sunday, she loves mangoes', '[happy] Mangoes it is. Are you picking her up?', 'yes at noon', '[neutral] Nice, have fun.'],
};
for (const [id, texts] of Object.entries(chats)) {
  const chat = { history: [...earlier, ...texts.map((content, i) => ({ role: i % 2 ? 'assistant' : 'user', content: i % 2 ? content : `${brain.stamp()} ${content}` }))], notes: [], diary: [] };
  brain.recall(chat);
  const said = await brain.speakUp(nova, chat, 6, { tools: TOOLS }).catch((e) => ({ text: `ERROR ${e.message.slice(0, 200)}` }));
  lines.push(`SPEAK ${id}: ${said ? said.text.replace(/\s+/g, ' ').slice(0, 300) : '(stays silent)'}`);
  console.log(lines.at(-1));
  save();
}
