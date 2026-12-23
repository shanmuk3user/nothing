// The two local engines: llama.cpp for chat and whisper.cpp for speech.
'use strict';
const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs');

/**
 * One server program. start() launches it unless something already answers on its port,
 * and resolves when it is ready; the last lines it printed are kept for error messages.
 */
function createServer({ command, args, port, logFile, cwd }) {
  let child = null;
  let starting = null;
  const tail = [];

  const healthy = async () => {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(2000) });
      return response.ok;
    } catch {
      return false;
    }
  };

  async function launch() {
    if (await healthy()) return; // already running
    if (!fs.existsSync(command)) throw new Error(`Missing ${command}. Run start.bat again.`);
    const log = fs.createWriteStream(logFile);
    const keep = (chunk) => {
      log.write(chunk);
      tail.push(...String(chunk).split(/\r?\n/).filter(Boolean));
      tail.splice(0, Math.max(0, tail.length - 30));
    };
    let exit = null;
    child = spawn(command, args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    child.on('error', (error) => (exit = error.message));
    child.on('exit', (code) => {
      exit = `exit code ${code}`;
      child = null;
    });
    for (;;) {
      if (await healthy()) return;
      if (exit) throw new Error(`It stopped (${exit}). ${tail.slice(-3).join(' ')}`);
      await new Promise((done) => setTimeout(done, 500));
    }
  }

  return {
    healthy,
    start() {
      starting ??= launch().finally(() => (starting = null));
      return starting;
    },
    stop() {
      if (!child) return Promise.resolve();
      const stopping = child;
      child = null;
      return new Promise((done) => {
        if (process.platform === 'win32') execFile('taskkill', ['/pid', String(stopping.pid), '/t', '/f'], { windowsHide: true }, () => done());
        else {
          stopping.kill();
          done();
        }
      });
    },
    get tail() {
      return tail.slice();
    },
  };
}

module.exports = { createServer };
