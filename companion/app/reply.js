// Turns a reply that arrives piece by piece into sentences to speak,
// each with the mood and gesture tags that belong to it (see behaviour/body-tags.md).

export const MOODS = ['neutral', 'happy', 'sad', 'angry', 'surprised', 'relaxed'];

const STAMP = /^\d{4}-\d\d-\d\d \d\d:\d\d$/;
const TAG = /^[a-z][a-z _-]{0,19}$/;
// End of a sentence: punctuation followed by a space or a tag, or a new line.
const SENTENCE_END = /[.!?…।]+["'”’)*]*(?=\s|\[)|\n+/;

/** Remove every tag and date stamp, for showing a reply as text. */
export function plainText(reply) {
  return reply
    .replace(/\[([^\[\]\n]{0,24})\]/g, (all, inner) => {
      const word = inner.trim().toLowerCase();
      return TAG.test(word) || STAMP.test(word) ? '' : all;
    })
    .replace(/\[[^\]\n]{0,24}$/, '') // a tag that is still arriving
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/^\s+/, '');
}

/** What the voice reads: no emojis, markdown or *described actions*. */
export function speakable(text) {
  return text
    .replace(/\*[^*\n]{0,80}\*/g, ' ')
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '')
    .replace(/[*_#`~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function createReplyParser(gestureNames, onSentence) {
  const gestures = new Set(gestureNames);
  let buffer = '';
  let mood = null;
  let gesture = null;
  let gestureUsed = false; // one gesture per reply

  function emit(text) {
    const clean = speakable(text);
    if (!clean && !mood && !gesture) return;
    onSentence({ text: clean, mood, gesture });
    mood = null;
    gesture = null;
  }

  function takeTag(open, close) {
    const word = buffer.slice(open + 1, close).trim().toLowerCase();
    if (!TAG.test(word) && !STAMP.test(word)) return false;
    buffer = buffer.slice(0, open) + buffer.slice(close + 1);
    if (MOODS.includes(word)) mood = word;
    else if (gestures.has(word) && !gestureUsed) {
      gesture = word;
      gestureUsed = true;
    }
    return true;
  }

  function drain(final) {
    let from = 0; // where to look for the next "[" (skips brackets that are not tags)
    for (;;) {
      const open = buffer.indexOf('[', from);
      const match = SENTENCE_END.exec(buffer);
      const end = match ? match.index + match[0].length : -1;
      if (open !== -1 && (end === -1 || open < end)) {
        const close = buffer.indexOf(']', open);
        if (close === -1) {
          if (!final && buffer.length - open <= 24) return; // the tag is still arriving
          from = open + 1;
          continue;
        }
        if (!takeTag(open, close)) from = open + 1;
        continue;
      }
      if (end === -1) break;
      const sentence = buffer.slice(0, end);
      buffer = buffer.slice(end);
      from = 0;
      if (speakable(sentence)) emit(sentence);
    }
    if (final) {
      emit(buffer);
      buffer = '';
    }
  }

  return {
    push(piece) {
      buffer += piece;
      drain(false);
    },
    end() {
      drain(true);
    },
  };
}
