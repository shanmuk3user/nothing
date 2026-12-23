// What the app remembers between visits: the chosen character, your own characters,
// and for each one its chat, notes and diary. (Window and PC settings are kept by the
// desktop part, and your 3D models as files next to them.)

const KEY = 'companion.v2';
const empty = () => ({ current: 'nova', custom: [], voices: {}, muted: false, handsFree: false, chats: {} });

export function loadStore() {
  try {
    return { ...empty(), ...JSON.parse(localStorage.getItem(KEY)) };
  } catch {
    return empty();
  }
}

export function chatOf(store, id) {
  return (store.chats[id] ??= { history: [], notes: [], diary: [], reflected: 0 });
}

export function saveStore(store) {
  localStorage.setItem(KEY, JSON.stringify(store));
}
