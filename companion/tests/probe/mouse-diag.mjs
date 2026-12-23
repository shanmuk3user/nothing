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
const session = () =>
  execFileSync('powershell', ['-NoProfile', '-Command', "(Get-Process electron,explorer,node -ErrorAction SilentlyContinue | ForEach-Object { '{0}:{1}' -f $_.ProcessName, $_.SessionId } | Sort-Object -Unique) -join ' '; query session"], { encoding: 'utf8' }).trim();

// The desktop part, through Node's inspector (electron was started with --inspect=9229).
let inspector = null;
async function main(expression) {
  try {
    if (!inspector) {
      const [target] = await (await fetch('http://127.0.0.1:9229/json/list')).json();
      const socket = new WebSocket(target.webSocketDebuggerUrl);
      await new Promise((done, failed) => ((socket.onopen = done), (socket.onerror = failed)));
      const waiting = new Map();
      socket.onmessage = (event) => {
        const message = JSON.parse(event.data);
        waiting.get(message.id)?.(message);
      };
      let id = 0;
      inspector = (method, params) =>
        new Promise((done) => {
          waiting.set(++id, done);
          socket.send(JSON.stringify({ id, method, params }));
        });
    }
    const answer = await inspector('Runtime.evaluate', { expression: expression.replace('require(', 'process.mainModule.require('), returnByValue: true });
    return answer.result?.result?.value ?? JSON.stringify(answer.result?.exceptionDetails?.exception?.description ?? answer);
  } catch (error) {
    return `no inspector: ${error.message}`;
  }
}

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
await page.evaluate(() => document.getElementById('walk').checked && document.getElementById('walk').click());
await sleep(8000);

await page.evaluate(() => {
  window.seen = [];
  window.desktop.onCursor((x, y) => window.seen.push([x, y]));
});

/** The opaque part of the drawn picture, and what is at one point, read right after a frame is drawn. */
const picture = (px, py) =>
  page.evaluate(
    (px, py) =>
      new Promise((done) => {
        const canvas = document.getElementById('view');
        const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
        const { width, height } = canvas;
        const pixels = new Uint8Array(width * height * 4);
        const ratio = width / canvas.clientWidth;
        let tries = 0;
        const read = () => {
          gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
          let count = 0;
          const box = [width, height, 0, 0];
          for (let y = 0; y < height; y++)
            for (let x = 0; x < width; x++)
              if (pixels[(y * width + x) * 4 + 3] > 20) {
                count++;
                const top = height - 1 - y;
                box[0] = Math.min(box[0], x);
                box[1] = Math.min(box[1], top);
                box[2] = Math.max(box[2], x);
                box[3] = Math.max(box[3], top);
              }
          if (!count && ++tries < 60) return requestAnimationFrame(read);
          const at = (Math.round(height - py * ratio) * width + Math.round(px * ratio)) * 4 + 3;
          done(`canvas ${width}x${height} (css ${canvas.clientWidth}x${canvas.clientHeight}); opaque pixels ${count} in box ${box}; alpha at point ${pixels[at]}; error ${gl.getError()}; frames waited ${tries}`);
        };
        requestAnimationFrame(read);
      }),
    px,
    py,
  );

const state = async (label, screenPoint) => {
  const info = await page.evaluate(() => ({
    messages: window.seen.length,
    last: window.seen.at(-1) ?? null,
    dock: document.getElementById('dock').hidden ? 'hidden' : 'shown',
    panel: document.getElementById('panel').hidden ? 'closed' : 'open',
    origin: [window.screenX, window.screenY],
  }));
  log(`${label}: cursor messages ${info.messages}, last ${info.last}; dock ${info.dock}; panel ${info.panel}; window at ${info.origin}; under: ${input('under', ...screenPoint)}`);
  log(`  window style: ${input('windows', 'electron')}`);
  log(`  pointer: ${input('cursor')}; electron sees: ${await main('JSON.stringify(require("electron").screen.getCursorScreenPoint())')}`);
  log(`  sessions: ${session()}`);
};

const where = await page.evaluate(() => {
  const box = document.getElementById('view').getBoundingClientRect();
  return { x: window.screenX, y: window.screenY, left: box.left, top: box.top, width: box.width, height: box.height, ratio: devicePixelRatio };
});
const local = [where.width * 0.5, where.height * 0.45];
const centre = [Math.round(where.x + where.left + local[0]), Math.round(where.y + where.top + local[1])];
log(`${JSON.stringify(where)}; point ${centre}`);
log(await picture(...local));
await state('before moving', centre);

input('move', ...centre);
await sleep(2500);
await state('cursor over the character', centre);
log(await picture(...local));
input('move', centre[0] + 6, centre[1] + 6);
await sleep(300);
input('move', ...centre);
await sleep(1500);
await state('after moving a little', centre);

await page.evaluate(() => window.desktop.ignoreMouse(false));
await sleep(800);
await state('told not to ignore the mouse', centre);
input('click', ...centre);
await sleep(2000);
await state('after a click', centre);
script('screen.ps1', 'mouse-diag');
await browser.disconnect();
