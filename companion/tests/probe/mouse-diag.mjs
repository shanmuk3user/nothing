// Why does a real click not reach the character on Windows? Temporary diagnostic.
import puppeteer from 'puppeteer-core';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';

const { RESULTS: results, COMPANION: companion } = process.env;
const out = [];
const log = (line) => {
  out.push(line);
  console.log(line);
  writeFileSync(`${results}/mouse.txt`, out.join('\n'));
};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const script = (name, ...args) =>
  execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(companion, 'tests', name), ...args.map(String)], {
    encoding: 'utf8',
    env: { ...process.env, RESULTS: results },
  }).trim();
const input = (...args) => script('mouse.ps1', ...args);

const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9222', defaultViewport: null });
let page;
for (let i = 0; i < 120 && !page; i++) {
  page = (await browser.pages()).find((candidate) => candidate.url().startsWith('app://companion'));
  if (!page) await sleep(1000);
}
page.on('console', (message) => log(`console.${message.type()}: ${message.text()}`));
page.on('pageerror', (error) => log(`pageerror: ${error.message}`));
await page.waitForFunction(() => !document.getElementById('card').hidden, { timeout: 600000 });
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Just chat').click());
await sleep(5000);

const state = () =>
  page.evaluate(async () => {
    let frames = 0;
    const count = () => {
      frames++;
      if (frames < 1000) requestAnimationFrame(count);
    };
    requestAnimationFrame(count);
    await new Promise((done) => setTimeout(done, 1000));
    return `frames/s ${frames}; dock ${document.getElementById('dock').hidden ? 'hidden' : 'shown'}; panel ${document.getElementById('panel').hidden ? 'closed' : 'open'}; ratio ${devicePixelRatio}`;
  });
const centre = await page.evaluate(() => {
  const box = document.getElementById('view').getBoundingClientRect();
  return [Math.round(window.screenX + box.left + box.width * 0.5), Math.round(window.screenY + box.top + box.height * 0.45)];
});
const where = await page.evaluate(() => `window ${window.screenX},${window.screenY} ${innerWidth}x${innerHeight}`);
log(`${where}; character at ${centre}`);
log(`electron windows:\n${input('windows', 'electron')}`);
log(`before moving: ${await state()}`);
log(`under the point before moving: ${input('under', ...centre)}`);

input('move', ...centre);
await sleep(2500);
log(`cursor over the character: ${await state()}`);
log(`under: ${input('under', ...centre)}`);
input('move', centre[0] + 6, centre[1] + 6);
input('move', ...centre);
await sleep(1500);
log(`after moving a little: ${await state()}`);
log(`under: ${input('under', ...centre)}`);
log(`electron windows:\n${input('windows', 'electron')}`);
input('click', ...centre);
await sleep(2500);
log(`after a click: ${await state()}; front ${input('front')}`);
script('screen.ps1', 'mouse-diag');
await browser.disconnect();
