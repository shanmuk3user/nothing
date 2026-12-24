// The characters (read from characters/ and behaviour/), the prompt, and the calls
// to the chat model running on this computer, including its use of PC tools.

import { plainText } from './reply.js';

const CHAT_SLOT = 0; // the server keeps the conversation read in here, so later replies start sooner
const SIDE_SLOT = 1; // memory and diary work, so it does not push the conversation out
const MAX_TOOL_ROUNDS = 10; // in one reply

let server = 'http://127.0.0.1:8713';
export function setServer(url) {
  server = url;
}

async function read(path) {
  const response = await fetch(path, { cache: 'no-store' });
  if (!response.ok) throw new Error(`Could not read ${path}`);
  return (await response.text()).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
}

export function readPersona(text, path = 'persona.md') {
  const match = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!match) throw new Error(`${path} must start with a --- block holding name and greeting.`);
  const meta = Object.fromEntries(
    match[1].split('\n').map((line) => {
      const colon = line.indexOf(':');
      return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()];
    }),
  );
  return { meta, persona: match[2].trim() };
}

let shared = null;
async function loadShared() {
  if (shared) return shared;
  const [rules, self, pc, tags, body, memory, diary, quiet] = await Promise.all(
    [
      'characters/how-to-talk.md',
      'behaviour/self-awareness.md',
      'behaviour/pc-access.md',
      'behaviour/body-tags.md',
      'behaviour/body.json',
      'behaviour/memory.md',
      'behaviour/diary.md',
      'behaviour/quiet-time.md',
    ].map(read),
  );
  shared = { rules, self, pc, tags, memory, diary, quiet, body: JSON.parse(body) };
  return shared;
}

/** A built-in character from characters/<id>/persona.md, or one the user made in the app. */
export async function loadCharacter(id, custom = []) {
  const own = custom.find((candidate) => candidate.id === id);
  const { meta, persona } = own
    ? {
        meta: own,
        persona: `You are {name}, an adult AI companion. You live on the computer of the person you are talking with, and you have a 3D body on their desktop.\n\n${own.persona}`,
      }
    : readPersona(await read(`characters/${id}/persona.md`), `characters/${id}/persona.md`);
  const parts = await loadShared();
  const name = meta.name || 'Companion';
  const fill = (text) => text.trim().replaceAll('{name}', name);
  return {
    ...parts,
    id,
    name,
    about: meta.about || '',
    greeting: fill(meta.greeting || ''),
    voices: (meta.voice || '').split(',').map((voice) => voice.trim().toLowerCase()).filter(Boolean),
    persona: fill(persona),
    rules: fill(parts.rules),
    self: fill(parts.self),
    memory: fill(parts.memory),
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

/** Facts about the PC when it has tools, or null when it may not touch the PC. */
let pc = null;
export function setPc(facts) {
  pc = facts;
}

/**
 * Everything the model is told before the conversation. What every character shares comes first, in
 * its own message: the chat template puts the tools right after it, so the model can keep all of
 * that when you change character instead of reading it again, which takes long on a processor.
 */
export function chatMessages(character, chat) {
  const { notes, diary } = recalled;
  const access = pc ? `${character.pc}\n\n${pc}` : 'You cannot see or change anything on their PC.';
  const shared = [character.rules, character.self, access, character.tags];
  const own = [character.persona];
  if (notes.length) {
    own.push(`Notes you keep about them:\n${notes.map((note) => `- ${note}`).join('\n')}`);
  }
  if (diary.length) {
    own.push(`Your diary, your earlier thoughts, oldest first:\n${diary.map((d) => `- ${d.date}: ${d.entry}`).join('\n')}`);
  }
  return [
    { role: 'system', content: shared.join('\n\n') },
    { role: 'system', content: own.join('\n\n') },
    ...chat.history.map(({ role, content, hint, tool_calls, tool_call_id }) => ({
      role,
      content: hint ? `${content}\n${hint}` : content,
      ...(tool_calls && { tool_calls }),
      ...(tool_call_id && { tool_call_id }),
    })),
  ];
}

async function ask(messages, { slot, maxTokens, temperature = 0.9, signal, onText, tools, toolChoice, grammar }) {
  const response = await fetch(`${server}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      messages,
      ...(tools?.length && { tools }),
      ...(tools?.length && toolChoice && { tool_choice: toolChoice }),
      ...(grammar && { grammar }),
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
  const toolCalls = [];
  const done = () => ({ text, toolCalls: toolCalls.filter(Boolean) });
  for (;;) {
    const { value, done: ended } = await reader.read();
    if (ended) return done();
    pending += decoder.decode(value, { stream: true });
    const lines = pending.split('\n');
    pending = lines.pop();
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') return done();
      const event = JSON.parse(data);
      if (event.error) throw new Error(event.error.message);
      const delta = event.choices?.[0]?.delta;
      if (delta?.content) {
        text += delta.content;
        onText?.(delta.content);
      }
      for (const part of delta?.tool_calls ?? []) {
        const call = (toolCalls[part.index ?? 0] ??= { id: '', type: 'function', function: { name: '', arguments: '' } });
        if (part.id) call.id = part.id;
        if (part.function?.name) call.function.name += part.function.name;
        if (part.function?.arguments) call.function.arguments += part.function.arguments;
      }
    }
  }
}

// Left to choose, a small model often says "Opening it now" and calls nothing. So a short question
// first sorts the message, and a request for the PC must then be answered with a tool call.
const SORT = `You sort messages sent to an assistant that lives on the person's Windows PC. It can open apps, files and websites, manage files, run commands, type and click in programs and read the screen.
Answer "yes" if the new message asks it to do something on the PC now (open, close, play, search the web, lock, make, move, change, delete, type, press or click something), or to look up something on the PC such as files, downloads, programs, battery, disk space, memory, settings, system information or what is on the screen.
Answer "no" for everything else: chat, feelings, stories, general knowledge, the time, questions about the assistant or what it can do, asking it to walk or dance, questions about something already done, and things the person did or will do themselves.`;

const question = (last, text) => `The assistant just said: "${last}"\nNew message: "${text}"`;

// Shown as earlier turns, with their answers: a small model follows those far better than examples
// written into the instructions above. [what was said before, the new message, the answer]
const SORTED = [
  ['', 'open spotify', 'yes'],
  ['', 'how do I make pasta?', 'no'],
  ['', 'what programs are open?', 'yes'],
  ['', "I'm so tired today", 'no'],
  ['', 'write a note that says buy milk', 'yes'],
  ['', 'what can you do on my computer?', 'no'],
  ['', 'where did I save my essay?', 'yes'],
  ['', 'did you close it?', 'no'],
  ['', 'look up cheap train tickets', 'yes'],
  ['', 'tell me a story', 'no'],
  ['', 'is my internet working?', 'yes'],
  ['', 'type hello in notepad', 'yes'],
  ['', "what's on my screen?", 'yes'],
  ['', 'click the OK button', 'yes'],
  ['Do you want me to delete it?', 'yes do it', 'yes'],
  ['Want to hear a joke?', 'sure', 'no'],
].flatMap(([last, text, answer]) => [
  { role: 'user', content: question(last, text) },
  { role: 'assistant', content: answer },
]);

/** Whether a message asks for something to be done or looked up on the PC. `last` is what was said before it. */
export async function needsPc(last, text, { signal } = {}) {
  const { text: answer } = await ask(
    [{ role: 'system', content: SORT }, ...SORTED, { role: 'user', content: question(plainText(last ?? '').slice(-300), text.slice(0, 1000)) }],
    { slot: SIDE_SLOT, maxTokens: 3, temperature: 0, grammar: 'root ::= "yes" | "no"', signal },
  );
  return answer.trim().toLowerCase() === 'yes';
}

// Asked of its body, which it moves with tags rather than tools. A small model often forgets the tag.
// Only a request counts: "can you walk me through it" or "I'll go for a walk" are not about its body.
const ASKED = String.raw`(?:^|[.!?,]\s*)(?:(?:hey|hi|ok|okay|so|now|please|oh|and)[ ,]+)*(?:(?:can|could|will|would) you |do you want to |want to |let'?s )?(?:please )?`;
const END_OF_ASK = String.raw`(?=\s*(?:$|[.!?,)]|for (?:me|us)\b|with me\b|please\b|now\b|a (?:bit|little)\b|again\b))`;
const WALK = new RegExp(
  `${ASKED}(?:go (?:for )?(?:a |another )?(?:little |short )?(?:walk|stroll)\\b|take (?:a |another )(?:little |short )?(?:walk|stroll)\\b|walk (?:around|about)\\b|walk${END_OF_ASK}|stretch your legs\\b)`,
  'i',
);
const DANCE = new RegExp(`${ASKED}(?:dance${END_OF_ASK}|do a (?:little )?dance\\b|show (?:me )?(?:a|your) dance(?: moves?)?${END_OF_ASK})`, 'i');
const WAVE = new RegExp(`${ASKED}(?:wave${END_OF_ASK}|wave (?:at|to) me\\b|wave hello\\b|say hi with a wave\\b|give me a wave\\b)`, 'i');

/** 'walk', 'dance', 'wave' or null. */
export function bodyRequest(text) {
  const plain = String(text).trim().replace(/\s+/g, ' ');
  return WALK.test(plain) ? 'walk' : DANCE.test(plain) ? 'dance' : WAVE.test(plain) ? 'wave' : null;
}

/**
 * What closing a program left it asking, such as whether to save, when that is the latest thing a
 * tool said in the last few turns: { program, buttons }, or null.
 */
export function pendingQuestion(history) {
  let turns = 0;
  for (let i = history.length - 1; i >= 0 && turns < 3; i--) {
    const { role, content, hidden } = history[i];
    if (role === 'user' && !hidden) turns++;
    if (role !== 'tool') continue;
    const text = String(content);
    const asking = text.match(/^(.+) did NOT close: it is asking [^(\n]*(?:\(buttons: (.+)\))?\.$/m);
    if (asking) return { program: asking[1], buttons: asking[2] ?? '' };
    // A refused click does not answer the window's question; keep the original hint.
    if (/^Not done:/i.test(text)) continue;
    return null;
  }
  return null;
}

// Sent along with their next message: a small model follows this far better than the earlier result.
export const questionHint = ({ program, buttons }) =>
  `(${program} is still asking${buttons ? `: ${buttons}` : ' its question'}. If they chose, press that button with the click tool.)`;

/** A short answer to such a question, which is then carried out with a tool rather than talked about. */
export const answersQuestion = (text) =>
  /^\s*(no|nope|yes|yeah|yep|save|don'?t save|do not save|discard|cancel)\b[^?]{0,40}$/i.test(text.replaceAll('’', "'"));

const REFUSED = "[neutral] Okay, I'll leave it as it is.";

/**
 * One reply, running the tools it asks for along the way. New messages are pushed onto
 * `added` as they happen, so an interrupted turn still records what was done.
 * With `useTool`, the reply must start with a tool call.
 */
export async function converse(messages, { added, tools, runTool, signal, onText, useTool }) {
  for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
    let said = '';
    const step = { role: 'assistant', content: '' };
    added.push(step);
    const { toolCalls } = await ask([...messages, ...added.slice(0, -1)], {
      slot: CHAT_SLOT,
      maxTokens: tools?.length ? 500 : 300,
      temperature: tools?.length ? 0.7 : 0.9,
      signal,
      tools,
      toolChoice: useTool && round === 0 ? 'required' : undefined,
      onText(piece) {
        said += piece;
        step.content = said;
        onText?.(piece);
      },
    });
    if (!toolCalls.length) return;
    step.tool_calls = toolCalls.map((call, index) => ({ ...call, id: call.id || `call_${Date.now()}_${index}` }));
    onText?.('\n');
    let refused = 0;
    for (const call of step.tool_calls) {
      signal?.throwIfAborted();
      let result;
      if (round === MAX_TOOL_ROUNDS) result = 'Not run: too many steps in one reply. Tell them where you got to.';
      else result = await runTool(call);
      if (String(result).startsWith('Not done:')) refused++;
      added.push({ role: 'tool', tool_call_id: call.id, content: String(result).slice(0, 3000) });
    }
    // Left to answer a "No", a small model may claim it did it anyway, so the answer is fixed.
    if (refused === step.tool_calls.length) {
      signal?.throwIfAborted();
      added.push({ role: 'assistant', content: REFUSED });
      onText?.(REFUSED);
      return;
    }
  }
}

/** After a stop, every tool call needs an answer, or the model's template rejects the history. */
export function tidy(added) {
  const answered = new Set(added.filter((m) => m.role === 'tool').map((m) => m.tool_call_id));
  const tidied = [];
  for (const message of added) {
    if (message.role === 'assistant' && !message.content && !message.tool_calls) continue;
    tidied.push(message);
    for (const call of message.tool_calls ?? []) {
      if (!answered.has(call.id)) tidied.push({ role: 'tool', tool_call_id: call.id, content: 'Stopped before it finished.' });
    }
  }
  return tidied;
}

/** Have the model read the conversation ahead of time, so the next reply starts sooner. */
export const warmUp = (messages, options) => ask(messages, { slot: CHAT_SLOT, maxTokens: 1, ...options });

// A small model sometimes answers the instruction instead of following it. Better to stay silent then.
const NOT_WORTH_SAYING = /^["'*(]*(silent\b|sorry|i'?m sorry|my apologies|okay, i|understood|sure[,.!])|\bSILENT\b|\b(this|a|the) (note|message|instruction)\b|quiet time/i;

const GOODBYE = /\b(good ?night|bye|goodbye|see (you|ya)|talk (to you )?later|going to (bed|sleep)|gotta go|brb)\b/i;

/** After a silence: one sentence worth saying, or null. Never after a goodbye. */
export async function speakUp(character, chat, minutes, { tools, signal } = {}) {
  if (GOODBYE.test(chat.history.findLast((message) => message.role === 'user' && !message.hidden)?.content ?? '')) return null;
  const note = `${stamp()} ${character.quiet.replace('{minutes}', minutes)}`;
  const messages = [...chatMessages(character, chat), { role: 'user', content: note }];
  const { text } = await ask(messages, { slot: CHAT_SLOT, maxTokens: 80, signal, tools });
  const said = plainText(text).trim();
  if (said && !NOT_WORTH_SAYING.test(said)) return { note, text };
  console.debug(`Stayed quiet: ${JSON.stringify(text)}`);
  return null;
}

const SECRET = /password|passcode|\botp\b|\bpin\b|api[ _-]?key|secret|\d{8,}/i;
// Small models like to note down what was asked; those are not facts about the person.
const NOT_A_FACT = /^(they|the (user|person)|user|[A-Z][a-z]+) (has )?(asked|wanted to know|said hello|said goodbye|went to sleep|greeted)/i;

/**
 * Apply the model's "new: …", "3: …" and "3: FORGET" lines to the notes. The model also likes to
 * note what it said itself, or take its own name for theirs; `name` and what they said catch that.
 */
export function changeNotes(notes, answer, { name = '', said = '' } = {}) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const theirName = new RegExp(`\\b(my name is|call me|i am|i'?m) ${escaped}\\b`, 'i').test(said);
  const aboutMe = name && !theirName ? new RegExp(`^${escaped}\\b|\\bname is ${escaped}\\b`, 'i') : null;
  const next = [...notes];
  const forgotten = new Set();
  for (const raw of answer.split('\n')) {
    const line = raw.trim().replace(/^[-*]\s*/, '');
    const added = line.match(/^new\s*:\s*(.+)$/i);
    const changed = line.match(/^(\d+)\s*:\s*(.+)$/);
    const fact = (added?.[1] ?? changed?.[2] ?? '').trim().slice(0, 150);
    if (!fact || /^none\.?$/i.test(fact) || NOT_A_FACT.test(fact) || aboutMe?.test(fact)) continue;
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

/** At most `limit` characters, ending with a sentence, or else with a whole word. */
function shorten(text, limit) {
  if (text.length <= limit) return text;
  const sentences = text.slice(0, limit + 1).match(/^[\s\S]*[.!?…](?=\s)/)?.[0];
  if (sentences && sentences.length > limit / 3) return sentences;
  return `${text.slice(0, limit - 1).replace(/[\s,;:]+\S*$/, '')}…`;
}

export function readDiary(answer, limit) {
  const mood = answer.match(/^\s*mood\s*:\s*\[?([a-z]+)/im)?.[1]?.toLowerCase() ?? 'neutral';
  const entry = plainText(answer.replace(/^\s*mood\s*:[\s\S]*$/im, ''))
    .replace(/^\s*(diary entry|thought|diary|entry)\s*:\s*/i, '')
    .trim();
  return entry ? { entry: shorten(entry, limit), mood } : null;
}

// A small model notes a request as something that happened ("They deleted the folder"), even when it
// was refused. So requests that used the PC are left out of what it takes notes from.
function withoutPcTurns(history) {
  const turns = [[]];
  for (const message of history) {
    if (message.role === 'user') turns.push([]);
    turns.at(-1).push(message);
  }
  return turns.filter((turn) => !turn.some((message) => message.tool_calls)).flat();
}

/** When the chat goes quiet: update the notes about you, then write a diary entry. */
export async function reflect(character, chat, signal) {
  const unread = chat.history.slice(chat.reflected);
  const script = (messages) =>
    messages
      .filter((message) => !message.hidden && (message.role === 'user' || (message.role === 'assistant' && message.content)))
      .map((m) => (m.role === 'user' ? `Them: ${m.content}` : `${character.name}: ${plainText(m.content)}`))
      .join('\n');
  const transcript = script(unread);
  const talk = script(withoutPcTurns(unread));
  const numbered = chat.notes.map((note, i) => `${i + 1}. ${note}`).join('\n') || '(none yet)';
  const notes = talk.includes('Them: ')
    ? await ask(
        [
          { role: 'system', content: character.memory },
          { role: 'user', content: `Your numbered notes:\n${numbered}\n\nNew messages:\n${talk}` },
        ],
        { slot: SIDE_SLOT, maxTokens: 200, temperature: 0.2, signal },
      )
    : { text: 'NONE' };
  const diary = await ask(
    [
      { role: 'system', content: `${character.persona}\n\n${character.diary}` },
      { role: 'user', content: transcript },
    ],
    { slot: SIDE_SLOT, maxTokens: 140, temperature: 0.7, signal },
  );
  return {
    notes: changeNotes(chat.notes, notes.text, {
      name: character.name,
      said: unread.filter((m) => m.role === 'user' && !m.hidden).map((m) => m.content).join('\n'),
    }),
    entry: readDiary(diary.text, character.body.diary.max_entry_characters),
  };
}
