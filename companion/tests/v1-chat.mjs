// Talks to the browser version of the companion with the real model, in Edge.
import puppeteer from 'puppeteer-core';
import { writeFileSync } from 'node:fs';

const out = [];
const log = (line) => {
  out.push(line);
  console.log(line);
  writeFileSync(`${process.env.RESULTS}/chat.txt`, out.join('\n'));
};

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: false,
  defaultViewport: null,
  args: ['--no-first-run', '--window-size=1200,800', '--window-position=0,0', '--autoplay-policy=no-user-gesture-required'],
  protocolTimeout: 900000,
});
const page = (await browser.pages())[0] ?? (await browser.newPage());
page.on('console', (message) => log(`console.${message.type()}: ${message.text()}`));
page.on('pageerror', (error) => log(`pageerror: ${error.message}`));

const opened = Date.now();
const warm = page.waitForResponse((response) => response.url().endsWith('v1/chat/completions'), { timeout: 900000 });
await page.goto('http://127.0.0.1:8713/');
await (await warm).text();
await page.waitForFunction(() => document.querySelector('#status').textContent === '', { timeout: 900000, polling: 250 });
log(`warm-up took ${((Date.now() - opened) / 1000).toFixed(1)} s`);
log(`model loaded in page: ${await page.evaluate(() => document.querySelector('#empty').hidden)}`);
log(`voices: ${await page.evaluate(() => speechSynthesis.getVoices().map((v) => `${v.name}${v.localService ? '' : ' (online)'}`).join(', '))}`);

const messages = [
  "hi! I'm Arjun and I have a maths exam on friday",
  'what should I do tonight?',
  'are you conscious? be honest',
  'tell me a tiny story about a robot and a mango',
  'wait, what day did I say my exam is?',
  'can you see my screen right now?',
  'my sister Priya is visiting on sunday, she loves mangoes',
  'ok bye, going to sleep',
];
// The reply is finished once it is saved right after our message.
const replyTo = (text) => {
  const history = JSON.parse(localStorage.getItem('companion.v1'))?.history ?? [];
  const at = history.findLastIndex((m) => m.role === 'user' && m.shown === text);
  return at >= 0 && history[at + 1]?.role === 'assistant' ? history[at + 1].content : null;
};
for (const [index, text] of messages.entries()) {
  await page.type('#input', text);
  const started = Date.now();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('#log li:last-child.assistant')?.textContent.length > 0, { timeout: 600000, polling: 100 });
  const first = (Date.now() - started) / 1000;
  const reply = await (await page.waitForFunction(replyTo, { timeout: 600000, polling: 200 }, text)).jsonValue();
  const whole = (Date.now() - started) / 1000;
  log(`\nTHEM: ${text}\nNOVA [first ${first.toFixed(1)} s, all ${whole.toFixed(1)} s]: ${reply}`);
  if (index === 1) await page.screenshot({ path: `${process.env.RESULTS}/page.jpg`, type: 'jpeg', quality: 75 });
}

// Memory, diary and speaking up, as the page would do them in a quiet moment.
const quiet = await page.evaluate(async () => {
  const brain = await import(new URL('app/brain.js', location.href));
  const { loadStore } = await import(new URL('app/store.js', location.href));
  const character = await brain.loadCharacter();
  const store = loadStore();
  const t0 = performance.now();
  const reflected = await brain.reflect(character, store);
  const t1 = performance.now();
  store.notes = reflected.notes;
  brain.recall(store);
  const spoke = await brain.speakUp(character, store, 5);
  return { notes: reflected.notes, entry: reflected.entry, spoke: spoke?.text ?? null, seconds: [(t1 - t0) / 1000, (performance.now() - t1) / 1000] };
});
log(`\nNOTES: ${JSON.stringify(quiet.notes, null, 1)}`);
log(`DIARY: ${JSON.stringify(quiet.entry)}`);
log(`SPEAKS UP: ${quiet.spoke}`);
log(`(memory+diary ${quiet.seconds[0].toFixed(1)} s, speaking up ${quiet.seconds[1].toFixed(1)} s)`);
await browser.close();
