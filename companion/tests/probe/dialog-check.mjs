// Temporary: only the "Change 3D model" dialog, without waiting for the chat model.
import puppeteer from 'puppeteer-core';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const { RESULTS: results, COMPANION: companion } = process.env;
const out = [];
const log = (line) => {
  out.push(line);
  console.log(line);
  writeFileSync(`${results}/checks.txt`, out.join('\n'));
};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const run = (script, ...args) => execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(companion, 'tests', script), ...args], { env: { ...process.env, RESULTS: results }, encoding: 'utf8' }).trim();

const windows = readFileSync(path.join(companion, 'tests', 'windows.mjs'), 'utf8');
const source = windows.slice(windows.indexOf('function tinted('), windows.indexOf('const models = path.join'));
const tinted = new Function('readFileSync', 'writeFileSync', `${source}; return tinted;`)(readFileSync, writeFileSync);

const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null });
let page;
for (let i = 0; i < 120 && !page; i++) {
  page = (await browser.pages()).find((candidate) => candidate.url().startsWith('app://companion'));
  if (!page) await sleep(1000);
}
const $ = (fn) => page.evaluate(fn);
await page.waitForFunction(() => !document.getElementById('card').hidden, { timeout: 120000 });
await $(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Just chat').click());
await sleep(3000);
const models = path.join(homedir(), 'MyModels');
mkdirSync(models, { recursive: true });
tinted(path.join(companion, 'runtime', 'sample.vrm'), path.join(models, 'red.vrm'), [1, 0.2, 0.2]);
const saved = path.join(process.env.APPDATA, 'Companion', 'models', 'default.vrm');
log(`model saved before: ${existsSync(saved)}`);
log(`window: ${JSON.stringify(await $(() => [window.screenX, window.screenY, window.innerWidth, window.innerHeight]))}`);
await $(() => document.getElementById('open-chat').click());
await sleep(1000);
await $(() => document.getElementById('open-settings').click());
await sleep(1000);
await $(() => document.getElementById('model-all').click());
await sleep(5000);
run('screen.ps1', '1-dialog');
try {
  const [x, y, focus] = run('dialog.ps1', 'Choose a 3D model (.vrm)').split(' ');
  run('mouse.ps1', 'move', x, y);
  await sleep(1500);
  const under = run('mouse.ps1', 'under', x, y);
  log(`${under.includes('#32770') ? 'PASS' : 'FAIL'}  the file dialog is not covered  (Open button ${x},${y}; ${focus}; ${under})`);
  run('dialog.ps1', 'Choose a 3D model (.vrm)', path.join(models, 'red.vrm'));
  await sleep(8000);
  const same = existsSync(saved) && readFileSync(saved).equals(readFileSync(path.join(models, 'red.vrm')));
  const card = await $(() => (document.getElementById('card').hidden ? '' : document.getElementById('card-title').textContent));
  log(`${same && !card ? 'PASS' : 'FAIL'}  the chosen file is loaded  (copied ${same}; card "${card}")`);
} catch (error) {
  log(`FAIL  ${error.message}`);
}
run('screen.ps1', '2-chosen');
log(`dialog open afterwards: ${run('mouse.ps1', 'windows', 'electron').includes('#32770')}`);
await browser.disconnect();
