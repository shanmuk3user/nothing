// Wires the stage, the voice and the chat model together.

import { createStage } from './stage.js';
import { createVoice } from './voice.js';
import { createReplyParser, plainText } from './reply.js';
import * as brain from './brain.js';
import { loadStore, saveStore, saveModelFile, readModelFile } from './store.js';

const $ = (id) => document.getElementById(id);
const ui = {
  log: $('log'),
  input: $('input'),
  status: $('status'),
  empty: $('empty'),
  file: $('file'),
  settings: $('settings'),
  voice: $('voice'),
  muted: $('muted'),
  notes: $('notes'),
  diary: $('diary'),
};

const store = loadStore();
let character;
let stage;
let voice;
let turn = null; // the reply being written
let side = null; // quiet-time work, stopped as soon as you come back
let lastActivity = Date.now();
let askedThisPause = false;

function status(text = '', problem = false) {
  ui.status.textContent = text;
  ui.status.classList.toggle('problem', problem);
}

function problem(error) {
  if (error instanceof TypeError) status('Cannot reach the chat model. Is its window still open?', true);
  else if (error.status === 503) status('The chat model is still loading. Try again in a moment.', true);
  else status(error.message, true);
}

function bubble(role, text) {
  const item = document.createElement('li');
  item.className = role;
  item.textContent = text;
  ui.log.append(item);
  item.scrollIntoView({ block: 'end' });
  return item;
}

function showHistory() {
  ui.log.replaceChildren();
  for (const message of store.history) {
    if (message.hidden) continue;
    bubble(message.role, message.role === 'user' ? message.shown : plainText(message.content));
  }
}

function replyParser() {
  return createReplyParser(Object.keys(character.body.gestures), (item) => voice.say(item));
}

function trimHistory(limit = 8000) {
  const size = store.history.reduce((total, message) => total + message.content.length, 0);
  if (size <= limit) return;
  // Drop a large piece at once: every cut makes the model read the rest again.
  let cut = Math.max(0, store.history.length - 12);
  while (cut < store.history.length && store.history[cut].role !== 'user') cut++;
  store.history = store.history.slice(cut);
  store.reflected = Math.max(0, store.reflected - cut);
  brain.recall(store); // the model has to read everything again anyway
}

function stopSideWork() {
  side?.abort();
  side = null;
}

function wake() {
  lastActivity = Date.now();
  askedThisPause = false;
  stage.setState(turn ? 'working' : voice.busy ? 'speaking' : 'idle');
}

function finish(done) {
  if (done.finished) return;
  done.finished = true;
  done.bubble.classList.remove('pending');
  if (done.raw) store.history.push({ role: 'assistant', content: done.raw });
  else done.bubble.remove();
  saveStore(store);
  if (turn === done) turn = null;
  lastActivity = Date.now();
  if (!turn && !voice.busy) stage.setState('idle');
}

async function send(text) {
  stopSideWork();
  if (turn) {
    turn.controller.abort();
    finish(turn);
  }
  voice.stop();
  status();

  const message = { role: 'user', content: `${brain.stamp()} ${text}`, shown: text };
  store.history.push(message);
  trimHistory(14000);
  saveStore(store);
  const sent = bubble('user', text);
  const mine = { controller: new AbortController(), raw: '', bubble: bubble('assistant', ''), finished: false };
  mine.bubble.classList.add('pending');
  turn = mine;
  wake();

  const parser = replyParser();
  try {
    await brain.reply(brain.chatMessages(character, store), {
      signal: mine.controller.signal,
      onText(piece) {
        mine.raw += piece;
        mine.bubble.classList.remove('pending');
        mine.bubble.textContent = plainText(mine.raw);
        mine.bubble.scrollIntoView({ block: 'end' });
        parser.push(piece);
      },
    });
    parser.end();
    if (!mine.raw) throw new Error('The chat model sent an empty reply.');
  } catch (error) {
    if (mine.controller.signal.aborted) return;
    problem(error);
    if (!mine.raw) {
      // Nothing came back: take the message out again and put it back in the box.
      const index = store.history.indexOf(message);
      if (index !== -1) store.history.splice(index, 1);
      sent.classList.add('unsent');
      ui.input.value ||= text;
    }
  } finally {
    finish(mine);
  }
}

async function sideWork(task) {
  const controller = new AbortController();
  side = controller;
  try {
    await task(controller.signal);
  } catch (error) {
    if (!controller.signal.aborted) console.warn(error);
  } finally {
    if (side === controller) side = null;
  }
}

async function reflect(signal) {
  const upTo = store.history.length;
  const result = await brain.reflect(character, store, signal);
  if (signal.aborted) return;
  store.notes = result.notes;
  if (result.entry) {
    store.diary.push({ date: brain.stamp().slice(1, -1), ...result.entry });
    const size = () => store.diary.reduce((total, d) => total + d.entry.length, 0);
    while (size() > character.body.diary.max_total_characters) store.diary.shift();
  }
  store.reflected = upTo;
  trimHistory();
  saveStore(store);
  await brain.warmUp(brain.chatMessages(character, store), { signal });
}

async function speakUp(signal) {
  const minutes = Math.round((Date.now() - lastActivity) / 60000);
  const said = await brain.speakUp(character, store, minutes, signal);
  if (!said || signal.aborted) return;
  store.history.push({ role: 'user', content: said.note, hidden: true }, { role: 'assistant', content: said.text });
  saveStore(store);
  bubble('assistant', plainText(said.text));
  const parser = replyParser();
  parser.push(said.text);
  parser.end();
}

// Once a second: has the chat gone quiet? (behaviour/body.json holds the timings.)
function tick() {
  if (turn || side || voice.busy) return;
  const minutes = (Date.now() - lastActivity) / 60000;
  const when = character.body.quiet_time;
  if (minutes > 0.2) stage.setMood('neutral');
  if (minutes >= when.sleep_after_minutes) {
    stage.setState('sleep');
    return;
  }
  const unread = store.history.slice(store.reflected).some((m) => m.role === 'user' && !m.hidden);
  if (unread && minutes >= when.write_diary_after_minutes) {
    sideWork(reflect);
  } else if (!askedThisPause && !document.hidden && minutes >= when.may_speak_after_minutes && store.history.some((m) => m.role === 'user')) {
    askedThisPause = true;
    sideWork(speakUp);
  }
}

async function useModel(file) {
  if (!file) return;
  status(`Opening ${file.name}…`);
  try {
    await stage.setModel(await file.arrayBuffer());
    ui.empty.hidden = true;
    status();
  } catch (error) {
    status(`Could not open ${file.name}: ${error.message}`, true);
    return;
  }
  await saveModelFile(file).catch(() => status('The model is shown, but the browser could not keep a copy.', true));
}

async function loadBody() {
  let saved = await readModelFile().catch(() => null);
  if (!saved) {
    const response = await fetch('model.vrm', { cache: 'no-store' }).catch(() => null);
    if (response?.ok) saved = await response.blob();
  }
  if (!saved) {
    ui.empty.hidden = false;
    return;
  }
  try {
    await stage.setModel(await saved.arrayBuffer());
  } catch (error) {
    ui.empty.hidden = false;
    status(`Could not open the 3D model: ${error.message}`, true);
  }
}

function listVoices() {
  const options = [new Option('Automatic (offline voice)', '')];
  for (const v of voice.voices()) {
    options.push(new Option(`${v.name} (${v.lang})${v.localService ? '' : ', online'}`, v.name));
  }
  ui.voice.replaceChildren(...options);
  ui.voice.value = store.voice;
}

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
      brain.recall(store);
      listMemory();
    };
    item.append(label, button);
    return item;
  };
  ui.notes.replaceChildren(...store.notes.map((note, i) => row(note, () => store.notes.splice(i, 1))));
  ui.diary.replaceChildren(...store.diary.map((d, i) => row(`${d.date}: ${d.entry}`, () => store.diary.splice(i, 1))));
}

function connectControls() {
  $('form').addEventListener('submit', (event) => {
    event.preventDefault();
    const text = ui.input.value.trim();
    if (!text) return;
    ui.input.value = '';
    send(text);
  });
  ui.input.addEventListener('input', () => {
    stopSideWork(); // leave the processor to your message
    wake();
  });
  // Browsers only let a page speak after you have touched it, so greet on the first click in the box.
  ui.input.addEventListener(
    'focus',
    () => {
      if (store.history.length !== 1 || store.history[0].role !== 'assistant') return;
      const parser = replyParser();
      parser.push(store.history[0].content);
      parser.end();
    },
    { once: true },
  );

  $('open-settings').onclick = () => {
    listVoices();
    listMemory();
    ui.muted.checked = store.muted;
    ui.settings.showModal();
  };
  ui.voice.onchange = () => {
    store.voice = ui.voice.value;
    voice.setVoice(store.voice);
    saveStore(store);
    voice.say({ text: `This is how ${character.name} will sound.`, mood: 'happy', gesture: null });
  };
  ui.muted.onchange = () => {
    store.muted = ui.muted.checked;
    voice.setMuted(store.muted);
    saveStore(store);
  };
  for (const button of document.querySelectorAll('[data-choose-model]')) button.onclick = () => ui.file.click();
  ui.file.onchange = () => useModel(ui.file.files[0]);
  window.addEventListener('resize', () => (ui.log.scrollTop = ui.log.scrollHeight));
  window.addEventListener('dragover', (event) => event.preventDefault());
  window.addEventListener('drop', (event) => {
    event.preventDefault();
    useModel(event.dataTransfer.files[0]);
  });

  const reset = (question, apply) => () => {
    if (!confirm(question)) return;
    if (turn) {
      turn.controller.abort();
      finish(turn);
    }
    stopSideWork();
    voice.stop();
    apply();
    saveStore(store);
    brain.recall(store);
    showHistory();
    listMemory();
  };
  $('clear-chat').onclick = reset('Clear the chat? Notes and diary stay.', () => {
    store.history = [];
    store.reflected = 0;
  });
  $('forget-all').onclick = reset('Forget the chat, the notes and the diary?', () => {
    store.history = [];
    store.notes = [];
    store.diary = [];
    store.reflected = 0;
  });
}

async function start() {
  character = await brain.loadCharacter();
  document.title = character.name;
  for (const element of document.querySelectorAll('[data-name]')) element.textContent = character.name;

  stage = createStage($('view'), character.body);
  voice = createVoice({
    preferred: character.voices,
    onStart(item) {
      if (item.mood) stage.setMood(item.mood);
      if (item.gesture) stage.playGesture(item.gesture);
      if (item.text) stage.setState('speaking');
    },
    onIdle() {
      if (!turn) stage.setState('idle');
    },
  });
  stage.setMouthSource(() => voice.mouth());
  voice.setVoice(store.voice);
  voice.setMuted(store.muted);
  voice.onVoicesChanged(listVoices);

  if (!store.history.length && character.greeting) store.history = [{ role: 'assistant', content: character.greeting }];
  brain.recall(store);
  showHistory();
  connectControls();

  await stage.loadMotions();
  await loadBody();

  status('Waking up. The first reply can take a while.');
  brain
    .warmUp(brain.chatMessages(character, store))
    .then(() => !ui.status.classList.contains('problem') && status())
    .catch(problem);
  setInterval(tick, 1000);
}

start().catch((error) => {
  console.error(error);
  status(error.message, true);
});
