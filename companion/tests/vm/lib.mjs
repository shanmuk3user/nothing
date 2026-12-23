// For test scripts that run inside the virtual machine. The companion must have been started with
// --remote-debugging-port=9222, so that the page can be read. Clicks, keys, sound and pictures come
// from outside the machine, as they would from a person.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const HOST = 'http://10.0.2.2:8123';
export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
export const log = (...parts) => console.log(...parts);

export function ps(command) {
  const wrapped = `$ProgressPreference='SilentlyContinue'; [Console]::OutputEncoding=[Text.Encoding]::UTF8\n${command}`;
  return execFileSync('powershell', ['-NoProfile', '-EncodedCommand', Buffer.from(wrapped, 'utf16le').toString('base64')], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

export async function ctl(...args) {
  const response = await fetch(`${HOST}/ctl`, { method: 'POST', body: JSON.stringify(args), signal: AbortSignal.timeout(620000) });
  const text = (await response.text()).trim();
  if (!response.ok) throw new Error(text);
  return text;
}
export const shot = (name) => ctl('shot', name);
export const click = (x, y, kind = 'left') => ctl('click', Math.round(x), Math.round(y), kind);
export const move = (x, y) => ctl('move', Math.round(x), Math.round(y));
export const keys = (...chords) => ctl('keys', ...chords);
export const typeText = (text) => ctl('type', text);

/** A sentence spoken by a Windows voice, saved on the machine outside, ready to say into the microphone. */
export async function makeSpeech(name, text, { voice = 'Microsoft David Desktop', lead = 0.6, tail = 1.2 } = {}) {
  const file = path.join(tmpdir(), name);
  ps(`Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
try { $s.SelectVoice('${voice}') } catch {}
$format = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(48000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
$s.SetOutputToWaveFile('${file}', $format)
$p = New-Object System.Speech.Synthesis.PromptBuilder
$p.AppendBreak([TimeSpan]::FromSeconds(${lead}))
$p.AppendText('${text.replaceAll("'", "''")}')
$p.AppendBreak([TimeSpan]::FromSeconds(${tail}))
$s.Speak($p)
$s.Dispose()`);
  await fetch(`${HOST}/say/${name}`, { method: 'POST', body: readFileSync(file) });
  return name;
}
export const upload = (name, data) => fetch(`${HOST}/upload/${name}`, { method: 'POST', body: data });

export async function connect({ wait = 120 } = {}) {
  let browser;
  for (let i = 0; i < wait && !browser; i++) {
    browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null, protocolTimeout: 1800000 }).catch(() => null);
    if (!browser) await sleep(1000);
  }
  if (!browser) throw new Error('No companion with a debugging port.');
  let page;
  for (let i = 0; i < wait && !page; i++) {
    page = (await browser.pages()).find((candidate) => candidate.url().startsWith('app://companion'));
    if (!page) await sleep(1000);
  }
  if (!page) throw new Error('The companion window did not appear.');
  page.on('console', (message) => log(`console.${message.type()}: ${message.text()}`));
  page.on('pageerror', (error) => log(`pageerror: ${error.message}`));
  return { browser, page };
}

export async function until(page, fn, label, ms = 600000, ...args) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await page.evaluate(fn, ...args).catch(() => null);
    if (value) return value;
    if (Date.now() > end) throw new Error(`timed out waiting for ${label}`);
    await sleep(250);
  }
}

/** Where an element is, in the screen's own pixels (also with display scaling). */
export const onScreen = (page, selector, fx = 0.5, fy = 0.5) =>
  page.evaluate(
    (selector, fx, fy) => {
      const box = document.querySelector(selector).getBoundingClientRect();
      const scale = window.devicePixelRatio;
      return [Math.round((window.screenX + box.left + box.width * fx) * scale), Math.round((window.screenY + box.top + box.height * fy) * scale)];
    },
    selector,
    fx,
    fy,
  );

export const state = (page) =>
  page.evaluate(() => ({
    panel: !document.getElementById('panel').hidden,
    card: document.getElementById('card').hidden ? null : `${document.getElementById('card-title').textContent} | ${document.getElementById('card-detail').textContent} | ${document.getElementById('card-note').textContent}`,
    buttons: document.getElementById('card').hidden ? [] : [...document.querySelectorAll('#card-buttons button')].map((b) => b.textContent),
    status: document.getElementById('status').textContent,
    bubble: document.getElementById('bubble').hidden ? '' : document.getElementById('bubble-text').textContent,
    busy: document.querySelector('#form [type=submit]').textContent === 'Stop',
    listening: document.querySelector('.on') !== null,
  }));

export const press = (page, label) =>
  page.evaluate((label) => [...document.querySelectorAll('button')].find((b) => b.textContent === label && !b.closest('[hidden]'))?.click(), label);

export const chatNow = (page) =>
  page.evaluate(() => {
    const store = JSON.parse(localStorage.getItem('companion.v2'));
    return store.chats[store.current];
  });

export async function modelReady(page) {
  await until(page, async () => (await fetch('http://127.0.0.1:8713/health').catch(() => null))?.ok, 'the model server', 900000);
  await until(page, () => document.getElementById('status').textContent === '', 'the model to be ready', 900000);
}

/** Type a message, wait for the whole turn and report what happened. `answer` presses a button on a question. */
export async function send(page, text, { answer = 'Allow', limit = 900 } = {}) {
  await page.evaluate(() => document.getElementById('panel').hidden && document.getElementById('open-chat').click());
  await page.evaluate(() => document.getElementById('chat-view').hidden && document.querySelector('[data-back]:not([hidden] *)')?.click());
  await sleep(400);
  const began = Date.now();
  const earlier = await page.evaluate(() => [...document.querySelectorAll('#log li.assistant')].filter((li) => li.textContent).length);
  await page.evaluate(() => (document.getElementById('input').value = ''));
  await page.type('#input', text);
  await page.keyboard.press('Enter');
  let first = null;
  let asked = null;
  for (;;) {
    const now = await page.evaluate(() => ({
      busy: document.querySelector('#form [type=submit]').textContent === 'Stop',
      card: document.getElementById('card').hidden ? null : `${document.getElementById('card-detail').textContent} [${document.getElementById('card-note').textContent}]`,
      replies: [...document.querySelectorAll('#log li.assistant')].filter((li) => li.textContent).length,
    }));
    if (first === null && now.replies > earlier) first = (Date.now() - began) / 1000;
    if (now.card && !asked) {
      asked = now.card;
      if (answer) await press(page, answer);
    }
    if (!now.busy) break;
    if (Date.now() > began + limit * 1000) {
      await page.keyboard.press('Escape');
      break;
    }
    await sleep(200);
  }
  return report(page, text, { began, first, asked });
}

/** What the last turn said and did, from the saved chat. */
export async function report(page, text, { began, first, asked } = {}) {
  const { history } = await chatNow(page);
  const from = text ? history.findLastIndex((m) => m.role === 'user' && m.shown === text) : history.findLastIndex((m) => m.role === 'user' && !m.hidden);
  const turn = from < 0 ? [] : history.slice(from + 1);
  const calls = turn.flatMap((m) => (m.tool_calls ?? []).map((c) => `${c.function.name}(${c.function.arguments})`));
  const reply = turn.filter((m) => m.role === 'assistant' && m.content).map((m) => m.content).join(' / ');
  const results = turn.filter((m) => m.role === 'tool').map((m) => m.content.replace(/\s+/g, ' ').slice(0, 400));
  log(`\nTHEM: ${text ?? history[from]?.shown}${asked ? `\n  asked to allow: ${asked}` : ''}`);
  calls.forEach((call, i) => log(`  tool: ${call}\n    -> ${results[i] ?? '(no result)'}`));
  const status = reply ? '' : await page.evaluate(() => document.getElementById('status').textContent);
  log(`REPLY [first ${first?.toFixed(1) ?? '-'} s, all ${began ? ((Date.now() - began) / 1000).toFixed(1) : '-'} s]: ${reply || `(none) ${status}`}`);
  return { calls, reply, asked, results, first };
}

export function check(name, ok, detail = '') {
  log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${String(detail).slice(0, 300)})` : ''}`);
  return ok;
}
