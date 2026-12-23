// The character (read from character/ and behaviour/), the prompt, and the calls
// to the chat model running on this computer.

import { plainText } from './reply.js';

const CHAT_SLOT = 0; // the server keeps the conversation read in here, so later replies start sooner
const SIDE_SLOT = 1; // memory and diary work, so it does not push the conversation out

async function read(path) {
  const response = await fetch(path, { cache: 'no-store' });
  if (!response.ok) throw new Error(`Could not read ${path}`);
  return (await response.text()).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
}

export async function loadCharacter() {
  const [persona, style, self, tags, body, memory, diary, quiet] = await Promise.all(
    [
      'character/persona.md',
      'character/speaking-style.md',
      'character/self-awareness.md',
      'behaviour/body-tags.md',
      'behaviour/body.json',
      'behaviour/memory.md',
      'behaviour/diary.md',
      'behaviour/quiet-time.md',
    ].map(read),
  );
  const match = persona.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!match) throw new Error('character/persona.md must start with a --- block holding name and greeting.');
  const meta = Object.fromEntries(
    match[1].split('\n').map((line) => {
      const colon = line.indexOf(':');
      return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()];
    }),
  );
  const name = meta.name || 'Companion';
  const fill = (text) => text.trim().replaceAll('{name}', name);
  return {
    name,
    greeting: fill(meta.greeting || ''),
    voices: (meta.voice || '').split(',').map((voice) => voice.trim().toLowerCase()).filter(Boolean),
    persona: fill(match[2]),
    style: fill(style),
    self: fill(self),
    tags,
    memory,
    diary,
    quiet,
    body: JSON.parse(body),
  };
}

export function stamp(date = new Date()) {
  const two = (number) => String(number).padStart(2, '0');
  return `[${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}]`;
}

// The notes and diary the model is told about. They change only when recall() is called: a change
// near the start of the prompt makes the model read the whole conversation again, which is slow on a
// processor. What was said since is still in the conversation itself.
let recalled = { notes: [], diary: [] };

export function recall({ notes, diary }) {
  recalled = { notes: [...notes], diary: [...diary] };
}

/** Everything the model is told before the conversation. */
export function chatMessages(character, store) {
  const { notes, diary } = recalled;
  const parts = [character.persona, character.style, character.self, character.tags];
  if (notes.length) {
    parts.push(`Notes you keep about them:\n${notes.map((note) => `- ${note}`).join('\n')}`);
  }
  if (diary.length) {
    parts.push(`Your diary, your earlier thoughts, oldest first:\n${diary.map((d) => `- ${d.date}: ${d.entry}`).join('\n')}`);
  }
  return [
    { role: 'system', content: parts.join('\n\n') },
    ...store.history.map(({ role, content }) => ({ role, content })),
  ];
}

async function ask(messages, { slot, maxTokens, temperature = 0.9, signal, onText }) {
  const response = await fetch('v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      messages,
      stream: true,
      max_tokens: maxTokens,
      temperature,
      top_p: 0.95,
      top_k: 64,
      id_slot: slot,
      cache_prompt: true,
      chat_template_kwargs: { enable_thinking: false },
    }),
  });
  if (!response.ok) {
    const detail = await response.json().catch(() => null);
    const error = new Error(detail?.error?.message || `The chat model answered ${response.status}.`);
    error.status = response.status;
    throw error;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  let text = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return text;
    pending += decoder.decode(value, { stream: true });
    const lines = pending.split('\n');
    pending = lines.pop();
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') return text;
      const event = JSON.parse(data);
      if (event.error) throw new Error(event.error.message);
      const piece = event.choices?.[0]?.delta?.content;
      if (piece) {
        text += piece;
        onText?.(piece);
      }
    }
  }
}

export const reply = (messages, options) => ask(messages, { slot: CHAT_SLOT, maxTokens: 300, ...options });

/** Have the model read the conversation ahead of time, so the next reply starts sooner. */
export const warmUp = (messages, options) => ask(messages, { slot: CHAT_SLOT, maxTokens: 1, ...options });

/** After a silence: one sentence worth saying, or null. */
export async function speakUp(character, store, minutes, signal) {
  const note = `${stamp()} ${character.quiet.replace('{minutes}', minutes)}`;
  const messages = [...chatMessages(character, store), { role: 'user', content: note }];
  const text = await ask(messages, { slot: CHAT_SLOT, maxTokens: 80, signal });
  const said = plainText(text).trim();
  return !said || /^["'*]*silent\b/i.test(said) ? null : { note, text };
}

const SECRET = /password|passcode|\botp\b|\bpin\b|api[ _-]?key|secret|\d{8,}/i;

/** Apply the model's "new: …", "3: …" and "3: FORGET" lines to the notes. */
export function changeNotes(notes, answer) {
  const next = [...notes];
  const forgotten = new Set();
  for (const raw of answer.split('\n')) {
    const line = raw.trim().replace(/^[-*]\s*/, '');
    const added = line.match(/^new\s*:\s*(.+)$/i);
    const changed = line.match(/^(\d+)\s*:\s*(.+)$/);
    const fact = (added?.[1] ?? changed?.[2] ?? '').trim().slice(0, 150);
    if (!fact || /^none\.?$/i.test(fact)) continue;
    if (changed) {
      const index = Number(changed[1]) - 1;
      if (index < 0 || index >= notes.length) continue;
      if (/^forget\.?$/i.test(fact)) forgotten.add(index);
      else if (!SECRET.test(fact)) next[index] = fact;
    } else if (!SECRET.test(fact) && !next.some((note) => note.toLowerCase() === fact.toLowerCase())) {
      next.push(fact);
    }
  }
  const kept = next.filter((_, index) => !forgotten.has(index));
  while (kept.join('\n').length > 2500) kept.shift();
  return kept;
}

export function readDiary(answer, limit) {
  const mood = answer.match(/^\s*mood\s*:\s*\[?([a-z]+)/im)?.[1]?.toLowerCase() ?? 'neutral';
  const entry = plainText(answer.replace(/^\s*mood\s*:[\s\S]*$/im, ''))
    .trim()
    .slice(0, limit);
  return entry ? { entry, mood } : null;
}

/** When the chat goes quiet: update the notes about you, then write a diary entry. */
export async function reflect(character, store, signal) {
  const transcript = store.history
    .slice(store.reflected)
    .filter((message) => !message.hidden)
    .map((m) => (m.role === 'user' ? `Them: ${m.content}` : `${character.name}: ${plainText(m.content)}`))
    .join('\n');
  const numbered = store.notes.map((note, i) => `${i + 1}. ${note}`).join('\n') || '(none yet)';
  const notesAnswer = await ask(
    [
      { role: 'system', content: character.memory },
      { role: 'user', content: `Your numbered notes:\n${numbered}\n\nNew messages:\n${transcript}` },
    ],
    { slot: SIDE_SLOT, maxTokens: 200, temperature: 0.2, signal },
  );
  const diaryAnswer = await ask(
    [
      { role: 'system', content: `${character.persona}\n\n${character.diary}` },
      { role: 'user', content: transcript },
    ],
    { slot: SIDE_SLOT, maxTokens: 140, temperature: 0.7, signal },
  );
  return {
    notes: changeNotes(store.notes, notesAnswer),
    entry: readDiary(diaryAnswer, character.body.diary.max_entry_characters),
  };
}
