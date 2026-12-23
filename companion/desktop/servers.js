// The two local engines: llama.cpp for chat and whisper.cpp for speech.
'use strict';
const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs');

/** The lines that say why, out of a program's last words: not its warnings. */
const complaints = (lines) =>
  lines.filter((line) => /error|fail|cannot|can't|unable|not found|out of memory|denied|no space/i.test(line) && !/\bwarn/i.test(line)).slice(-2);

/**
 * One server program. start() launches it unless something already answers on its port,
 * and resolves when it is ready; the last lines it printed are kept for error messages.
 * onExit hears of it stopping by itself after it was ready.
 */
function createServer({ command, args, port, logFile, cwd, onExit }) {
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
    let ready = false;
    const running = spawn(command, args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    child = running;
    running.stdout.on('data', keep);
    running.stderr.on('data', keep);
    running.on('error', (error) => (exit = error.message));
    running.on('exit', (code) => {
      exit = `exit code ${code}`;
      if (child !== running) return; // stop() ended it
      child = null;
      if (ready) onExit?.(exit);
    });
    for (;;) {
      if (await healthy()) return (ready = true);
      if (exit) throw new Error(`It stopped (${exit}). ${complaints(tail).join(' ')}`.trim());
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
