// Wires together the character on the desktop, the chat panel, the voice, the microphone,
// the chat model and the PC tools.

import { createStage } from './stage.js';
import { createVoice } from './voice.js';
import { createReplyParser, plainText } from './reply.js';
import { createListener } from './listen.js';
import { createStroll } from './stroll.js';
import * as brain from './brain.js';
import { loadStore, chatOf, saveStore } from './store.js';

const desktop = window.desktop;
const BUBBLE = 170; // as in desktop/geometry.js
const $ = (id) => document.getElementById(id);
const ui = {
  pet: $('pet'),
  canvas: $('view'),
  bubble: $('bubble'),
  bubbleText: $('bubble-text'),
  card: $('card'),
  dock: $('dock'),
  grip: $('grip'),
  panel: $('panel'),
  log: $('log'),
  input: $('input'),
  send: $('form').querySelector('[type=submit]'),
  status: $('status'),
  character: $('character'),
  characterForm: $('character-form'),
  handsFree: $('hands-free'),
  voice: $('voice'),
  muted: $('muted'),
  walk: $('walk'),
  freedom: $('freedom'),
  admin: $('admin'),
  notes: $('notes'),
  diary: $('diary'),
};

const store = loadStore();
let settings = { freedom: null, walk: true }; // kept by the desktop part
let tools = [];
let builtIn = []; // [{ id, name, about }]
let character = null;
let chat = null;
let stage;
let voice;
let listener;
let stroll;
let layout; // where things are inside the window
let panelOpen = false;
let server = { state: 'starting', text: 'Waking up…' };
let turn = null; // the reply being written
let side = null; // quiet-time work, stopped as soon as you come back
let lastActivity = Date.now();
let askedThisPause = false;

// ---------------------------------------------------------------- bubble, status, cards

let bubbleKind = null; // 'reply' or 'status'
let bubbleTimer = 0;

function showBubble(text, kind, hideAfter = 0) {
  clearTimeout(bubbleTimer);
  if (panelOpen || !text || !ui.card.hidden) return hideBubble();
  bubbleKind = kind;
  ui.bubbleText.textContent = text;
  ui.bubble.hidden = false;
  if (hideAfter) bubbleTimer = setTimeout(hideBubble, hideAfter);
}

function hideBubble() {
  clearTimeout(bubbleTimer);
  ui.bubble.hidden = true;
  bubbleKind = null;
}

/** Leave a finished reply up long enough to read. */
function fadeBubble() {
  if (bubbleKind !== 'reply') return;
  clearTimeout(bubbleTimer);
  bubbleTimer = setTimeout(hideBubble, 4000 + ui.bubbleText.textContent.length * 40);
}

function status(text = '', problem = false) {
  ui.status.textContent = text;
  ui.status.classList.toggle('problem', problem);
  if (text) showBubble(text, 'status', problem ? 15000 : 0);
  else if (bubbleKind === 'status') hideBubble();
}

function problem(error) {
  if (error instanceof TypeError) status('I cannot reach the chat model. Try quitting and starting me again.', true);
  else if (error.status === 503) status('The chat model is still loading. Try again in a moment.', true);
  else status(error.message, true);
}

let cardDone = null;

/** A question above the character's head. Resolves with the chosen button's value. */
function showCard({ title, detail = '', note = '', buttons }) {
  hideCard('replaced');
  hideBubble();
  return new Promise((resolve) => {
    $('card-title').textContent = title;
    $('card-detail').textContent = detail;
    $('card-note').textContent = note;
    $('card-buttons').replaceChildren(
      ...buttons.filter(Boolean).map(([value, label], index) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        if (index === 0) button.className = 'primary';
        button.onclick = () => hideCard(value);
        return button;
      }),
    );
    cardDone = resolve;
    ui.card.hidden = false;
  });
}

function hideCard(value) {
  ui.card.hidden = true;
  const done = cardDone;
  cardDone = null;
  done?.(value);
  tellIfBroken();
}

// A chat model that cannot run stays on screen until clicked: nothing works without it.
function tellIfBroken() {
  if (server.state === 'error' && !panelOpen && ui.card.hidden) showBubble(server.text, 'status');
}

// (The browser's own confirm() leaves text boxes unusable in a window like this one.)
const sure = (title, yes) => showCard({ title, buttons: [['yes', yes], ['no', 'Cancel']] }).then((answer) => answer === 'yes');

// ---------------------------------------------------------------- the chat log

const scroll = () => (ui.log.scrollTop = ui.log.scrollHeight);

function addLine(kind, text) {
  const item = document.createElement('li');
  item.className = kind;
  item.textContent = text;
  ui.log.append(item);
  scroll();
  return item;
}

function showHistory() {
  ui.log.replaceChildren();
  for (const message of chat.history) {
    if (message.hidden) continue;
    if (message.role === 'user') addLine('user', message.shown);
    else if (message.role === 'tool') message.shown && addLine('action', message.shown);
    else if (message.content) addLine('assistant', plainText(message.content));
  }
}

function replyParser() {
  return createReplyParser(Object.keys(character.body.gestures), (item) => voice.say(item));
}

/** Say something that did not come from a live reply. */
function sayText(text) {
  const parser = replyParser();
  parser.push(text);
  parser.end();
  showBubble(plainText(text), 'reply');
}

// ---------------------------------------------------------------- a reply

const size = (message) => message.content.length + (message.tool_calls ? JSON.stringify(message.tool_calls).length : 0);

/** Drop old messages in one large piece: every cut makes the model read the rest again. */
function trimHistory(limit) {
  if (chat.history.reduce((total, message) => total + size(message), 0) <= limit) return;
  let cut = chat.history.length;
  for (let kept = 0; cut > 0 && kept + size(chat.history[cut - 1]) <= limit / 2; ) kept += size(chat.history[--cut]);
  while (cut < chat.history.length && chat.history[cut].role !== 'user') cut++;
  if (cut === chat.history.length) cut = Math.max(0, chat.history.findLastIndex((m) => m.role === 'user'));
  chat.history.splice(0, cut);
  chat.reflected = Math.max(0, chat.reflected - cut);
  brain.recall(chat); // the model has to read everything again anyway
}

const waiting = new Set();

function ready(signal) {
  if (server.state === 'ready') return Promise.resolve();
  if (server.state === 'error') return Promise.reject(new Error(server.text));
  return new Promise((resolve, reject) => {
    const entry = { resolve, reject };
    waiting.add(entry);
    signal.addEventListener('abort', () => (waiting.delete(entry), reject(signal.reason)), { once: true });
  });
}

const think = () => stage.setThinking(Boolean(turn || side));

function updateSendButton() {
  ui.send.textContent = turn && !ui.input.value.trim() ? 'Stop' : 'Send';
}

function wake() {
  lastActivity = Date.now();
  askedThisPause = false;
  stage.setState(turn ? 'working' : voice.busy ? 'speaking' : 'idle');
}

/** Record what a reply said and did, also when it was cut short. */
function finish(done) {
  if (done.finished) return;
  done.finished = true;
  const messages = brain.tidy(done.added).map((m) => (m.role === 'tool' ? { ...m, shown: done.titles.get(m.tool_call_id) } : m));
  done.chat.history.push(...messages);
  saveStore(store);
  done.line?.classList.remove('pending');
  if (done.line && !done.line.textContent) done.line.remove();
  if (turn === done) turn = null;
  lastActivity = Date.now();
  updateSendButton();
  think();
  if (!turn && !voice.busy) {
    stage.setState('idle');
    fadeBubble();
  }
}

function interrupt() {
  if (turn) {
    turn.controller.abort();
    desktop.stopTools();
    finish(turn);
  }
  voice.stop();
}

async function runTool(call, mine) {
  const name = call.function.name;
  let args;
  try {
    args = JSON.parse(call.function.arguments || '{}');
  } catch {
    return 'Error: the arguments were not valid JSON.';
  }
  const title = await desktop.describe(name, args);
  mine.titles.set(call.id, title);
  if (mine.line && !mine.line.textContent) mine.line.remove();
  const action = addLine('action', title);
  mine.line = null; // what it says next goes below the action
  mine.text = '';
  showBubble(`${title}…`, 'status');
  const result = await desktop.tool(name, args);
  // Say so here when it failed, whatever the model says next.
  if (/^Error:/.test(result)) {
    const failed = `${title}. That did not work: ${result.slice(6).split('\n')[0].trim()}`;
    action.textContent = failed;
    mine.titles.set(call.id, failed);
  }
  return result;
}

async function send(text) {
  stopSideWork();
  interrupt();
  wake();
  status();
  hideBubble();

  const asking = tools.length ? brain.pendingQuestion(chat.history) : null;
  const message = { role: 'user', content: `${brain.stamp()} ${text}`, shown: text, ...(asking && { hint: brain.questionHint(asking) }) };
  chat.history.push(message);
  trimHistory(14000);
  saveStore(store);
  const sent = addLine('user', text);
  const mine = { chat, controller: new AbortController(), added: [], titles: new Map(), line: addLine('assistant pending', ''), text: '', said: false };
  turn = mine;
  updateSendButton();
  think();
  stage.setState('working');

  const parser = replyParser();
  const onText = (piece) => {
    mine.text += piece;
    parser.push(piece);
    const visible = plainText(mine.text).trim();
    if (!visible) return;
    mine.said = true;
    mine.line ??= addLine('assistant', '');
    mine.line.classList.remove('pending');
    mine.line.textContent = visible;
    scroll();
    showBubble(visible, 'reply');
  };

  try {
    if (server.state !== 'ready') {
      status(server.text);
      await ready(mine.controller.signal);
      status();
    }
    const move = brain.bodyRequest(text); // walking and dancing need no tools
    let useTool = Boolean(asking && brain.answersQuestion(text));
    if (tools.length && !move && !useTool) {
      const last = chat.history.slice(0, -1).findLast((m) => m.role === 'assistant' && m.content)?.content;
      useTool = await brain.needsPc(last, text, { signal: mine.controller.signal }).catch((error) => {
        if (mine.controller.signal.aborted) throw error;
        return false;
      });
    }
    await brain.converse(brain.chatMessages(character, chat), {
      added: mine.added,
      tools,
      useTool,
      signal: mine.controller.signal,
      runTool: (call) => runTool(call, mine),
      onText,
    });
    parser.end();
    // The model often forgets the tag: do what was asked anyway. There is no waving animation
    // unless one was added (see animations/CREDITS.md), so the raised palm stands in for it.
    const gesture = move === 'wave' && !character.body.gestures.wave ? 'look' : move;
    if (gesture && !mine.added.some((m) => m.content?.includes(`[${gesture}]`))) {
      if (gesture === 'walk') goForWalk();
      else stage.playGesture(gesture);
    }
    if (!mine.said) {
      const result = mine.added.findLast((m) => m.role === 'tool');
      if (!result) throw new Error('The chat model sent an empty reply.');
      const fallback = result.content.startsWith('Error') ? `That did not work. ${result.content.split('\n')[0]}` : '[happy] Done.';
      mine.added.push({ role: 'assistant', content: fallback });
      onText(fallback);
      parser.end();
    }
  } catch (error) {
    if (mine.controller.signal.aborted) return;
    if (error.status === 400 && /context/i.test(error.message)) {
      trimHistory(2000);
      status('That was too much to hold in my head. I let go of the older chat, so say it again.', true);
    } else {
      problem(error);
    }
    if (!mine.added.some((m) => m.content || m.tool_calls)) {
      // Nothing came back: take the message out again and put it back in the box.
      const index = mine.chat.history.indexOf(message);
      if (index !== -1) mine.chat.history.splice(index, 1);
      sent.classList.add('unsent');
      ui.input.value ||= text;
    }
  } finally {
    finish(mine);
  }
}

// ---------------------------------------------------------------- quiet time

function stopSideWork() {
  if (!side) return;
  side.abort();
  side = null;
  think();
}

async function sideWork(task) {
  stopSideWork();
  const controller = new AbortController();
  side = controller;
  think();
  try {
    await task(controller.signal);
  } catch (error) {
    if (!controller.signal.aborted) console.warn(error);
  } finally {
    if (side === controller) side = null;
    think();
  }
}

/** Have the model read the prompt now, so the next reply starts sooner. */
function warm() {
  if (server.state !== 'ready' || !character || turn || side) return;
  sideWork(async (signal) => {
    await brain.warmUp(brain.chatMessages(character, chat), { tools, signal });
    if (tools.length) await brain.needsPc('', 'hello', { signal }); // reads the sorting question too
  });
}

async function reflect(signal) {
  const [who, mine] = [character, chat];
  const upTo = mine.history.length;
  const result = await brain.reflect(who, mine, signal);
  if (signal.aborted) return;
  mine.notes = result.notes;
  if (result.entry) {
    mine.diary.push({ date: brain.stamp().slice(1, -1), ...result.entry });
    const total = () => mine.diary.reduce((sum, d) => sum + d.entry.length, 0);
    while (total() > who.body.diary.max_total_characters) mine.diary.shift();
  }
  mine.reflected = upTo;
  trimHistory(8000);
  saveStore(store);
  await brain.warmUp(brain.chatMessages(who, mine), { tools, signal });
}

async function speakUp(signal) {
  const minutes = Math.round((Date.now() - lastActivity) / 60000);
  const said = await brain.speakUp(character, chat, minutes, { tools, signal });
  if (!said || signal.aborted) return;
  chat.history.push({ role: 'user', content: said.note, hidden: true }, { role: 'assistant', content: said.text });
  saveStore(store);
  addLine('assistant', plainText(said.text));
  sayText(said.text);
}

function tick() {
  if (turn || side || voice.busy || server.state !== 'ready' || !ui.card.hidden) return;
  const minutes = (Date.now() - lastActivity) / 60000;
  const when = character.body.quiet_time;
  if (minutes > 0.2) stage.setMood('neutral');
  if (minutes >= when.sleep_after_minutes) {
    stage.setState('sleep');
    return;
  }
  const unread = chat.history.slice(chat.reflected).some((m) => m.role === 'user' && !m.hidden);
  if (unread && minutes >= when.write_diary_after_minutes) {
    sideWork(reflect);
  } else if (!askedThisPause && minutes >= when.may_speak_after_minutes && chat.history.some((m) => m.role === 'user')) {
    askedThisPause = true;
    sideWork(speakUp);
  }
}

function serverChanged(next) {
  server = next;
  if (next.state === 'ready') {
    for (const entry of waiting) entry.resolve();
    waiting.clear();
    if (ui.status.textContent && !turn) status();
    warm();
  } else if (next.state === 'error') {
    for (const entry of waiting) entry.reject(new Error(next.text));
    waiting.clear();
    status(next.text, true);
    tellIfBroken();
  } else {
    status(next.text);
  }
}

// ---------------------------------------------------------------- talking

const talkButtons = () => document.querySelectorAll('[data-talk]');

async function talk() {
  wake();
  if (listener.mode === 'always') return setHandsFree(false);
  if (listener.mode) return listener.finish();
  interrupt(); // stop talking, so it can hear you
  desktop.warmSpeech();
  try {
    await listener.start('once');
  } catch (error) {
    status(error.message, true);
  }
}

async function setHandsFree(on) {
  store.handsFree = on;
  saveStore(store);
  ui.handsFree.setAttribute('aria-pressed', String(on));
  updateMenu();
  if (!on) return listener.stop();
  desktop.warmSpeech();
  try {
    await listener.start('always');
    showControls(true);
  } catch (error) {
    setHandsFree(false);
    status(error.message, true);
  }
}

async function heard(wav) {
  wake();
  status('Writing that down…');
  try {
    const text = await desktop.transcribe(wav);
    if (text) {
      status();
      send(text);
    } else if (listener.mode !== 'always') {
      status('I did not catch that.');
      setTimeout(() => ui.status.textContent === 'I did not catch that.' && status(), 4000);
    } else {
      status();
    }
  } catch (error) {
    status(`I could not understand the recording. ${error.message.replace(/^Error invoking remote method '\w+': (Error: )?/, '')}`, true);
  }
}

function listenerChanged(state) {
  const live = state === 'listening' || state === 'hearing';
  for (const button of talkButtons()) button.classList.toggle('on', live);
  if (state === 'listening' && listener.mode === 'once') status('Listening… (press again when you are done)');
  else if (state === 'hearing') status('I hear you…');
  else if (state === 'off' && ui.status.textContent.startsWith('Listening')) status();
  else if (state === 'listening') status();
}

function setMuted(muted) {
  store.muted = muted;
  saveStore(store);
  voice.setMuted(muted);
  ui.muted.checked = muted;
  updateMenu();
}

// ---------------------------------------------------------------- walking

function goForWalk() {
  closePanel();
  wake();
  stroll.soon();
}

// ---------------------------------------------------------------- characters

const allCharacters = () => [...builtIn, ...store.custom.map(({ id, name, about }) => ({ id, name, about }))];

function updateMenu(popup = false) {
  if (!character) return;
  desktop.menu({ characters: allCharacters(), current: character.id, muted: store.muted, handsFree: store.handsFree, popup });
}

function listCharacters() {
  ui.character.replaceChildren(...allCharacters().map(({ id, name }) => new Option(name, id)), new Option('New character…', '+'));
  ui.character.value = character.id;
  updateMenu();
}

let modelShown = null; // which file, so switching characters does not reload the same one

async function loadModel() {
  const response = await fetch(`model.vrm?character=${encodeURIComponent(character.id)}`, { cache: 'no-store' }).catch(() => null);
  let failure = null;
  if (response?.ok) {
    const file = response.headers.get('X-Model');
    if (stage.hasModel && file === modelShown) return;
    try {
      await stage.setModel(await response.arrayBuffer());
      modelShown = file;
    } catch (error) {
      failure = error.message;
    }
  }
  if (stage.hasModel && !failure) return;
  showCard({
    title: failure ? 'That 3D model could not be opened' : `Choose a 3D model for ${character.name}`,
    detail: failure ?? '',
    note: 'A .vrm file. You can make one for free in VRoid Studio.',
    buttons: [['choose', 'Choose file'], ['later', 'Later']],
  }).then((answer) => answer === 'choose' && chooseModel(null));
}

async function chooseModel(id) {
  if (await desktop.chooseModel(id)) await loadModel();
}

async function useCharacter(id) {
  stopSideWork();
  interrupt();
  hideBubble();
  try {
    character = await brain.loadCharacter(id, store.custom);
  } catch (error) {
    console.warn(error);
    character = await brain.loadCharacter('nova');
  }
  store.current = character.id;
  chat = chatOf(store, character.id);
  const fresh = !chat.history.length && Boolean(character.greeting);
  if (fresh) chat.history.push({ role: 'assistant', content: character.greeting });
  saveStore(store);
  brain.recall(chat);
  voice.setPreferred(character.voices);
  voice.setVoice(store.voices[character.id] ?? '');
  for (const element of document.querySelectorAll('[data-name]')) element.textContent = character.name;
  ui.input.placeholder = `Say something to ${character.name}`;
  listCharacters();
  showHistory();
  if (panelOpen) showView('chat');
  await loadModel();
  if (fresh) sayText(character.greeting);
  warm();
}

function voiceOptions(select, value) {
  const options = [new Option('Automatic (offline voice)', '')];
  for (const v of voice.voices()) options.push(new Option(`${v.name} (${v.lang})${v.localService ? '' : ', online'}`, v.name));
  select.replaceChildren(...options);
  select.value = value;
}

function editCharacter(id) {
  openPanel('character');
  const form = ui.characterForm;
  const field = (name) => form.elements.namedItem(name);
  const existing = store.custom.find((candidate) => candidate.id === id);
  form.dataset.id = existing?.id ?? '';
  for (const name of ['name', 'about', 'persona', 'greeting']) field(name).value = existing?.[name] ?? '';
  voiceOptions(field('voice'), existing ? (store.voices[existing.id] ?? '') : '');
  $('delete-character').hidden = !existing;
  ui.character.value = existing ? existing.id : '+';
}

// ---------------------------------------------------------------- panel and settings

function applyLayout(next) {
  layout = next;
  Object.assign(ui.pet.style, {
    left: `${next.petLeft}px`,
    top: `${next.petTop}px`,
    width: `${next.petWidth}px`,
    height: `${next.petHeight}px`,
  });
  if (next.panel) {
    const { left, top, width, height } = next.panel;
    Object.assign(ui.panel.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
  }
}

function showView(name) {
  for (const id of ['chat', 'settings', 'character']) $(`${id}-view`).hidden = id !== name;
  if (name === 'settings') {
    voiceOptions(ui.voice, store.voices[character.id] ?? '');
    listMemory();
    ui.muted.checked = store.muted;
    ui.walk.checked = settings.walk;
    ui.freedom.value = settings.freedom ?? 'off';
    ui.admin.checked = settings.admin;
    $('edit-character').hidden = !store.custom.some((candidate) => candidate.id === character.id);
  }
  if (name === 'chat') {
    ui.character.value = character.id;
    ui.input.focus();
    scroll();
  }
}

async function openPanel(view = 'chat') {
  if (!character) return; // still starting up
  stroll.stop();
  wake();
  if (!panelOpen) {
    panelOpen = true;
    hideBubble();
    applyLayout(await desktop.panel(true));
    ui.panel.hidden = false;
  }
  showView(view);
}

function closePanel() {
  if (!panelOpen) return;
  panelOpen = false;
  ui.panel.hidden = true;
  desktop.panel(false).then(applyLayout);
}

const togglePanel = () => (panelOpen ? closePanel() : openPanel());

function listMemory() {
  const row = (text, remove) => {
    const item = document.createElement('li');
    const label = document.createElement('span');
    label.textContent = text;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = '✕';
    button.title = 'Forget this';
    button.onclick = () => {
      remove();
      saveStore(store);
      brain.recall(chat);
      listMemory();
      warm();
    };
    item.append(label, button);
    return item;
  };
  ui.notes.replaceChildren(...chat.notes.map((note, i) => row(note, () => chat.notes.splice(i, 1))));
  ui.diary.replaceChildren(...chat.diary.map((d, i) => row(`${d.date}: ${d.entry}`, () => chat.diary.splice(i, 1))));
}

async function change(patch) {
  const next = await desktop.set(patch);
  settings = next.settings;
  tools = next.tools;
  brain.setPc(next.pc);
  ui.walk.checked = settings.walk;
  ui.freedom.value = settings.freedom ?? 'off';
  ui.admin.checked = settings.admin;
}

async function setFreedom(freedom) {
  stopSideWork();
  interrupt();
  await change({ freedom });
  warm();
}

function askFreedom() {
  showCard({
    title: 'May I use your PC?',
    note: 'With full freedom I open, change and delete files, type, click and run commands without asking, except before wiping whole folders or shutting down. A small AI model makes mistakes, and words inside a file or web page can mislead it. Change this any time in Settings; Ctrl+Alt+X stops me.',
    buttons: [['full', 'Full freedom'], ['ask', 'Ask me first'], ['off', 'Just chat']],
  }).then((answer) => ['full', 'ask', 'off'].includes(answer) && setFreedom(answer));
}

async function reset(question, yes, apply) {
  if (!(await sure(question, yes))) return;
  stopSideWork();
  interrupt();
  apply();
  chat.reflected = 0;
  saveStore(store);
  brain.recall(chat);
  showHistory();
  listMemory();
  warm();
}

// ---------------------------------------------------------------- mouse

let overSolid = false; // over a button, the bubble or the panel
let onBody = false; // over the character
let dragging = null;
let resizing = null;
let ignoring = null;
let controlsTimer = 0;

function showControls(show) {
  if (show) {
    clearTimeout(controlsTimer);
    controlsTimer = 0;
    ui.dock.hidden = ui.grip.hidden = false;
  } else if (!controlsTimer && !ui.dock.hidden && listener.mode !== 'always') {
    controlsTimer = setTimeout(() => {
      ui.dock.hidden = ui.grip.hidden = true;
      controlsTimer = 0;
    }, 1500);
  }
}

/** Clicks go through the window except where there is something to click. */
function refreshMouse() {
  const active = Boolean(dragging || resizing || overSolid || onBody || document.activeElement?.tagName === 'SELECT');
  if (ignoring !== !active) {
    ignoring = !active;
    desktop.ignoreMouse(ignoring);
  }
  showControls(Boolean(dragging || resizing || onBody || document.querySelector('#dock:hover, #grip:hover')));
}

function cursorMoved(x, y) {
  overSolid = Boolean(document.elementFromPoint(x, y)?.closest('.solid'));
  const box = ui.canvas.getBoundingClientRect();
  stage.setPointer(x - box.left, y - box.top);
  if (x < box.left || y < box.top || x >= box.right || y >= box.bottom) onBody = false;
  refreshMouse();
}

function connectMouse() {
  ui.canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    dragging = { x: event.screenX, y: event.screenY, moved: false };
    ui.canvas.setPointerCapture(event.pointerId);
  });
  ui.canvas.addEventListener('pointermove', (event) => {
    if (!dragging) return;
    if (!dragging.moved) {
      if (Math.hypot(event.screenX - dragging.x, event.screenY - dragging.y) < 5) return;
      dragging.moved = true;
      stroll.stop();
      ui.canvas.classList.add('dragging');
      desktop.drag('start', dragging.x, dragging.y);
    }
    dragging.last = [event.screenX, event.screenY];
    desktop.drag('move', ...dragging.last);
  });
  const drop = (event) => {
    if (!dragging) return;
    const { moved, last } = dragging;
    dragging = null;
    ui.canvas.classList.remove('dragging');
    wake();
    if (moved) desktop.drag('end', ...last);
    else if (event.type === 'pointerup') togglePanel();
    refreshMouse();
  };
  ui.canvas.addEventListener('pointerup', drop);
  ui.canvas.addEventListener('pointercancel', drop);

  const height = () => layout.petHeight - BUBBLE;
  ui.canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      desktop.resize(height() * (event.deltaY < 0 ? 1.08 : 1 / 1.08));
    },
    { passive: false },
  );
  ui.grip.addEventListener('pointerdown', (event) => {
    stroll.stop();
    resizing = { y: event.screenY, height: height() };
    ui.grip.setPointerCapture(event.pointerId);
  });
  ui.grip.addEventListener('pointermove', (event) => {
    if (resizing) desktop.resize(resizing.height + resizing.y - event.screenY);
  });
  const release = () => {
    resizing = null;
    refreshMouse();
  };
  ui.grip.addEventListener('pointerup', release);
  ui.grip.addEventListener('pointercancel', release);
  ui.canvas.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    updateMenu(true);
  });

  window.addEventListener('dragover', (event) => event.preventDefault());
  window.addEventListener('drop', async (event) => {
    event.preventDefault();
    const file = event.dataTransfer.files[0];
    if (file && (await desktop.dropModel(file, null))) {
      hideCard('replaced');
      await loadModel();
    } else if (file) {
      status('That is not a .vrm model.', true);
    }
  });
}

// ---------------------------------------------------------------- controls

function connectControls() {
  $('form').addEventListener('submit', (event) => {
    event.preventDefault();
    const text = ui.input.value.trim();
    if (text) {
      ui.input.value = '';
      send(text);
    } else if (turn) {
      interrupt();
    }
  });
  ui.input.addEventListener('input', () => {
    stopSideWork(); // leave the processor to your message
    wake();
    updateSendButton();
  });
  for (const button of talkButtons()) button.onclick = talk;
  ui.handsFree.onclick = () => setHandsFree(!store.handsFree);
  ui.handsFree.setAttribute('aria-pressed', String(store.handsFree));
  $('open-chat').onclick = togglePanel;
  $('more').onclick = () => updateMenu(true);
  $('close-panel').onclick = closePanel;
  ui.bubble.onclick = () => openPanel();
  $('open-settings').onclick = () => showView('settings');
  for (const button of document.querySelectorAll('[data-back]')) button.onclick = () => showView('chat');
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (turn) interrupt();
    else closePanel();
  });
  window.addEventListener('resize', scroll);

  ui.character.onchange = () => {
    if (ui.character.value === '+') editCharacter(null);
    else useCharacter(ui.character.value);
    ui.character.blur();
  };
  ui.voice.onchange = () => {
    store.voices[character.id] = ui.voice.value;
    saveStore(store);
    voice.setVoice(ui.voice.value);
    voice.say({ text: `This is how ${character.name} will sound.`, mood: 'happy', gesture: null });
  };
  ui.muted.onchange = () => setMuted(ui.muted.checked);
  ui.walk.onchange = () => change({ walk: ui.walk.checked });
  ui.freedom.onchange = () => setFreedom(ui.freedom.value);
  ui.admin.onchange = () => change({ admin: ui.admin.checked });
  $('model-all').onclick = () => chooseModel(null);
  $('model-one').onclick = () => chooseModel(character.id);
  $('open-logs').onclick = () => desktop.openLogs();
  $('new-character').onclick = () => editCharacter(null);
  $('edit-character').onclick = () => editCharacter(character.id);

  ui.characterForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const field = (name) => ui.characterForm.elements.namedItem(name).value.trim();
    const id = ui.characterForm.dataset.id || `own-${Date.now().toString(36)}`;
    const entry = { id, name: field('name'), about: field('about'), persona: field('persona'), greeting: field('greeting'), voice: '' };
    if (!entry.name || !entry.persona) return;
    const index = store.custom.findIndex((candidate) => candidate.id === id);
    if (index === -1) store.custom.push(entry);
    else store.custom[index] = entry;
    store.voices[id] = field('voice');
    saveStore(store);
    useCharacter(id);
  });
  $('delete-character').onclick = async () => {
    const id = ui.characterForm.dataset.id;
    const own = store.custom.find((candidate) => candidate.id === id);
    if (!own || !(await sure(`Delete ${own.name}, with its chat and memory?`, 'Delete'))) return;
    store.custom = store.custom.filter((candidate) => candidate.id !== id);
    delete store.chats[id];
    delete store.voices[id];
    saveStore(store);
    await useCharacter('nova');
  };

  $('clear-chat').onclick = () =>
    reset('Clear this chat? Notes and diary stay.', 'Clear', () => (chat.history = []));
  $('forget-all').onclick = () =>
    reset(`Make ${character.name} forget the chat, the notes and the diary?`, 'Forget', () => {
      chat.history = [];
      chat.notes = [];
      chat.diary = [];
    });
}

const commands = {
  chat: togglePanel,
  talk,
  'hands-free': () => setHandsFree(!store.handsFree),
  stop: () => {
    stopSideWork();
    interrupt();
    if (listener.mode === 'once') listener.stop();
    status();
    hideBubble();
  },
  character: (id) => useCharacter(id),
  'new-character': () => editCharacter(null),
  walk: () => change({ walk: !settings.walk }),
  'walk-now': goForWalk,
  dance: () => {
    wake();
    stage.playGesture('dance');
  },
  mute: () => setMuted(!store.muted),
  freedom: setFreedom,
  admin: (on) => (ui.admin.checked = on),
  notice(text) {
    addLine('action', text);
    showBubble(text, 'status', 10000);
  },
  model: () => chooseModel(null),
  settings: () => openPanel('settings'),
};

async function start() {
  let early = null;
  desktop.onServer((next) => (character ? serverChanged(next) : (early = next)));
  const hello = await desktop.hello();
  settings = hello.settings;
  tools = hello.tools;
  brain.setPc(hello.pc);
  brain.setServer(hello.chatServer);
  applyLayout(hello.view);
  desktop.onLayout(applyLayout);

  builtIn = await Promise.all(
    hello.characters.map(async (id) => {
      const { name, about } = await brain.loadCharacter(id);
      return { id, name, about };
    }),
  );
  const first = await brain.loadCharacter(store.current, store.custom).catch(() => brain.loadCharacter('nova'));

  stage = createStage(ui.canvas, first.body, {
    onFrame({ delta, hit }) {
      onBody = hit;
      refreshMouse();
      stroll.step(delta);
    },
  });
  voice = createVoice({
    onStart(item) {
      listener.pause(true);
      if (item.mood) stage.setMood(item.mood);
      if (item.gesture === 'walk') goForWalk();
      else if (item.gesture) stage.playGesture(item.gesture);
      if (item.text) stage.setState('speaking');
    },
    onIdle() {
      setTimeout(() => !voice.busy && listener.pause(false), 500);
      if (turn) return;
      stage.setState('idle');
      fadeBubble();
    },
  });
  stage.setMouthSource(() => voice.mouth());
  voice.setMuted(store.muted);
  voice.onVoicesChanged(() => $('settings-view').hidden || voiceOptions(ui.voice, store.voices[character.id] ?? ''));
  listener = createListener({ onWav: heard, onState: listenerChanged });
  stroll = createStroll({
    stage,
    desktop,
    canWalk: (asked) =>
      // It stands still under the mouse, so that it can be clicked and dragged.
      (settings.walk || asked) && !onBody && !overSolid && !panelOpen && !turn && !voice.busy && !dragging && !resizing && ui.card.hidden &&
      listener.mode !== 'once' && (asked || Date.now() - lastActivity < character.body.quiet_time.sleep_after_minutes * 60000),
  });

  connectControls();
  connectMouse();
  desktop.ignoreMouse((ignoring = true));
  desktop.onCursor(cursorMoved);
  desktop.onCommand((name, value) => commands[name]?.(value));
  desktop.onApproval(({ id, done, title, reason, canAllowAll }) => {
    if (done) {
      if (ui.card.dataset.approval === String(id)) hideCard('gone');
      return;
    }
    const answer = showCard({
      title: 'Do you allow this?',
      detail: title,
      note: reason,
      buttons: [['allow', 'Allow'], ['deny', 'No'], canAllowAll && ['always', 'Allow all until I quit']],
    });
    ui.card.dataset.approval = String(id);
    answer.then((choice) => ['allow', 'deny', 'always'].includes(choice) && desktop.answer(id, choice));
  });

  await stage.loadMotions();
  await useCharacter(first.id);
  serverChanged(early ?? hello.server);
  if (hello.notice) commands.notice(hello.notice);
  if (settings.freedom === null) askFreedom();
  if (store.handsFree) setHandsFree(true);
  setInterval(tick, 1000);
}

start().catch((error) => {
  console.error(error);
  document.getElementById('pet').hidden = false;
  status(error.message, true);
});
