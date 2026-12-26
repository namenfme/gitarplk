/**
 * Keeps an unpublished tab in the browser: a file dropped on the home page
 * travels to /new this way, and a half-written tab survives a reload.
 *
 *   { name, bytes }                         a Guitar Pro file as it came
 *   { title, artist, score, edited: true }  written or changed in the editor
 */

const open = () =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open('gitarplk', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('drafts');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

async function store(mode, run) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction('drafts', mode);
      const request = run(transaction.objectStore('drafts'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

export const saveDraft = (draft) => store('readwrite', (drafts) => drafts.put(draft, 'tab'));
export const readDraft = () => store('readonly', (drafts) => drafts.get('tab'));
export const dropDraft = () => store('readwrite', (drafts) => drafts.delete('tab'));
