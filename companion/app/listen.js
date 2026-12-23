// The microphone: finds where you start and stop speaking and hands over that piece
// as a 16 kHz WAV file. "once" listens for one thing you say; "always" keeps going.

const RATE = 16000;
const FRAME = 320; // 20 ms
const START_FRAMES = 3; // this many loud frames in a row count as speech
const END_FRAMES = 45; // 0.9 s of quiet ends it
const BEFORE = 15; // keep 0.3 s from before the first loud frame
const LONGEST = (30 * RATE) / FRAME;
const PATIENCE = (8 * RATE) / FRAME; // "once" gives up after 8 s of silence

/** Splits a stream of 20 ms frames into things said. Kept separate from the microphone to test it. */
export function createSpeechDetector({ onSpeech, onStart, onGiveUp, once }) {
  let floor = 0.004; // the room's noise level
  let loud = 0;
  let quiet = 0;
  let waited = 0;
  let speaking = false;
  let said = [];
  const before = [];

  const finish = () => {
    speaking = false;
    loud = 0;
    quiet = 0;
    const samples = new Float32Array(said.length * FRAME);
    said.forEach((frame, i) => samples.set(frame, i * FRAME));
    said = [];
    onSpeech(samples);
  };

  return {
    push(frame) {
      let power = 0;
      for (const sample of frame) power += sample * sample;
      const level = Math.sqrt(power / frame.length);
      const threshold = Math.max(0.012, floor * 3);
      if (!speaking) {
        floor = level < floor ? level * 0.3 + floor * 0.7 : floor * 0.98 + Math.min(level, floor * 2) * 0.02;
        before.push(frame);
        if (before.length > BEFORE) before.shift();
        loud = level > threshold ? loud + 1 : 0;
        if (loud >= START_FRAMES) {
          speaking = true;
          said = before.splice(0);
          onStart?.();
        } else if (once && ++waited >= PATIENCE) {
          waited = 0;
          onGiveUp?.();
        }
      } else {
        said.push(frame);
        quiet = level < threshold * 0.7 ? quiet + 1 : 0;
        if (quiet >= END_FRAMES || said.length >= LONGEST) finish();
      }
      return level;
    },
    /** End what is being said now, for a second press of the button. */
    flush() {
      if (speaking) finish();
    },
    reset() {
      speaking = false;
      loud = 0;
      quiet = 0;
      waited = 0;
      said = [];
      before.length = 0;
    },
  };
}

/** A 16-bit mono WAV file. */
export function wav(samples, rate = RATE) {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at, value) => [...value].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 0x7fff, true));
  return view.buffer;
}

export function createListener({ onWav, onState }) {
  let mode = null; // null, 'once' or 'always'
  let paused = false;
  let audio = null; // { context, stream, node }
  let pending = new Float32Array(0);
  let detector = null;

  function stop() {
    if (audio) {
      audio.node.port.onmessage = null;
      audio.stream.getTracks().forEach((track) => track.stop());
      audio.context.close();
      audio = null;
    }
    mode = null;
    paused = false;
    pending = new Float32Array(0);
    onState?.('off');
  }

  async function start(wanted) {
    if (mode) stop();
    mode = wanted;
    detector = createSpeechDetector({
      once: wanted === 'once',
      onStart: () => onState?.('hearing'),
      onGiveUp: stop,
      onSpeech(samples) {
        if (mode === 'once') stop();
        else onState?.('listening');
        if (samples.length > RATE * 0.35) onWav(wav(samples));
      },
    });
    onState?.('starting');
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      });
    } catch (error) {
      stop();
      throw new Error(
        error.name === 'NotFoundError' ? 'No microphone found.' : `Cannot use the microphone (${error.message}). Check Windows privacy settings.`,
      );
    }
    if (mode !== wanted) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    const context = new AudioContext({ sampleRate: RATE });
    await context.audioWorklet.addModule('app/mic-worklet.js');
    const node = new AudioWorkletNode(context, 'capture');
    context.createMediaStreamSource(stream).connect(node);
    audio = { context, stream, node };
    node.port.onmessage = ({ data }) => {
      if (paused) return;
      const joined = new Float32Array(pending.length + data.length);
      joined.set(pending);
      joined.set(data, pending.length);
      let at = 0;
      for (; at + FRAME <= joined.length && mode; at += FRAME) detector.push(joined.slice(at, at + FRAME));
      pending = joined.slice(at);
    };
    onState?.('listening');
  }

  return {
    start,
    stop,
    /** The button again: send what was said so far, or stop listening. */
    finish() {
      if (mode === 'once') detector.flush();
      if (mode) stop();
    },
    /** Do not listen while the companion itself is talking. */
    pause(value) {
      if (value === paused || !mode) return;
      paused = value;
      pending = new Float32Array(0);
      detector.reset();
      onState?.(paused ? 'paused' : 'listening');
    },
    get mode() {
      return mode;
    },
  };
}
