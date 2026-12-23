// Speaks sentences one after another with the voices built into the browser,
// and works out mouth shapes from the letters being spoken.

const synth = window.speechSynthesis;
const VOWELS = { a: 'aa', e: 'ee', i: 'ih', o: 'oh', u: 'ou', y: 'ih' };
const CLOSED = /[\s.,;:!?…\-—mbp]/;

export function createVoice({ onStart, onIdle }) {
  let preferred = []; // parts of voice names this character likes
  const queue = [];
  let current = null; // { text, rate, anchorChar, anchorTime, finish }
  let voiceName = '';
  let muted = false;

  const voices = () => (synth ? synth.getVoices() : []);

  function pickVoice() {
    const all = voices();
    const language = navigator.language.toLowerCase();
    const local = all.filter((v) => v.localService);
    return (
      all.find((v) => v.name === voiceName) ||
      preferred.map((name) => local.find((v) => v.name.toLowerCase().includes(name))).find(Boolean) ||
      all.find((v) => v.localService && v.lang.toLowerCase() === language) ||
      all.find((v) => v.localService && v.lang.toLowerCase().startsWith('en')) ||
      all.find((v) => v.lang.toLowerCase().startsWith('en')) ||
      all[0]
    );
  }

  function next() {
    if (current) return;
    const item = queue.shift();
    if (!item) {
      onIdle?.();
      return;
    }
    onStart?.(item);
    if (!item.text) {
      next();
      return;
    }

    const state = { text: item.text.toLowerCase(), rate: 14, anchorChar: 0, anchorTime: performance.now() };
    let timer = 0;
    state.finish = () => {
      clearTimeout(timer);
      if (current !== state) return;
      current = null;
      next();
    };
    current = state;

    const voice = muted ? null : pickVoice();
    if (!voice) {
      // Muted or no voice installed: move the mouth for about as long as reading takes.
      timer = setTimeout(state.finish, Math.max(900, (item.text.length / state.rate) * 1000));
      return;
    }
    const utterance = new SpeechSynthesisUtterance(item.text);
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.onstart = () => {
      state.anchorTime = performance.now();
    };
    utterance.onboundary = (event) => {
      state.anchorChar = event.charIndex;
      state.anchorTime = performance.now();
    };
    utterance.onend = state.finish;
    utterance.onerror = state.finish;
    state.utterance = utterance; // Chrome drops the events of utterances that get garbage collected
    // Some browsers never report the end; do not wait for ever.
    timer = setTimeout(state.finish, (item.text.length / state.rate) * 2500 + 4000);
    synth.speak(utterance);
  }

  return {
    say(item) {
      queue.push(item);
      next();
    },
    stop() {
      queue.length = 0;
      const state = current;
      current = null;
      synth?.cancel();
      if (state?.utterance) state.utterance.onend = state.utterance.onerror = null;
      onIdle?.();
    },
    get busy() {
      return current !== null || queue.length > 0;
    },
    /** Mouth weights for this instant, or null when not speaking. */
    mouth() {
      if (!current) return null;
      const elapsed = (performance.now() - current.anchorTime) / 1000;
      const at = Math.floor(current.anchorChar + elapsed * current.rate);
      const letter = current.text[at];
      if (!letter || CLOSED.test(letter)) return {};
      const vowel = VOWELS[letter];
      return vowel ? { [vowel]: 0.75 } : { ih: 0.25 };
    },
    voices,
    setPreferred(names) {
      preferred = names;
    },
    setVoice(name) {
      voiceName = name;
    },
    setMuted(value) {
      muted = value;
      if (value) synth?.cancel();
    },
    onVoicesChanged(listener) {
      synth?.addEventListener?.('voiceschanged', listener);
    },
  };
}
