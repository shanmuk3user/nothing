// What stays on this computer between visits, all inside the browser:
// the chat, the notes and diary (localStorage) and your 3D model (IndexedDB).

const KEY = 'companion.v1';
const empty = () => ({ history: [], notes: [], diary: [], reflected: 0, voice: '', muted: false });

export function loadStore() {
  try {
    return { ...empty(), ...JSON.parse(localStorage.getItem(KEY)) };
  } catch {
    return empty();
  }
}

export function saveStore(store) {
  localStorage.setItem(KEY, JSON.stringify(store));
}

function models(mode, run) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('companion', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('files');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const transaction = open.result.transaction('files', mode);
      const request = run(transaction.objectStore('files'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => reject(transaction.error);
    };
  });
}

export const saveModelFile = (file) => models('readwrite', (files) => files.put(file, 'model'));
export const readModelFile = () => models('readonly', (files) => files.get('model'));
