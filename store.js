// store.js: saves everything on the phone, in IndexedDB.
//
// Claude's note: all your data is one record, written whole every time. That
// sounds wasteful, but years of lifting is still small, and it means a save
// either fully happens or doesn't. You can't end up with half a workout.

const open = () => new Promise((resolve, reject) => {
  const req = indexedDB.open('lift-log', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('kv');
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

let db;

export async function load() {
  db = await open();
  // Ask the phone not to clear this when storage runs low. It may say no,
  // which is one more reason the backup button exists.
  navigator.storage?.persist?.().catch(() => {});
  return new Promise((resolve, reject) => {
    const req = db.transaction('kv').objectStore('kv').get('state');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function write(state) {
  // iPhones sometimes drop the connection while an app is in the background,
  // so reconnect once before giving up.
  for (let attempt = 0; ; attempt++) {
    try {
      db ||= await open();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction('kv', 'readwrite');
        tx.objectStore('kv').put(state, 'state');
        tx.oncomplete = resolve;
        tx.onerror = tx.onabort = () => reject(tx.error);
      });
    } catch (err) {
      db = null;
      if (attempt) throw err;
    }
  }
}

// Saves run one after another, so an older one can never land on a newer one.
let queue = Promise.resolve();
export function save(state) {
  const copy = structuredClone(state);
  queue = queue.catch(() => {}).then(() => write(copy));
  return queue;
}
