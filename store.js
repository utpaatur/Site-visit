// Saved visits, in IndexedDB on this phone. One record per visit.

let opening;
let last = Promise.resolve();
let askedToPersist = false;

function open() {
  return opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('site-visit', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('visits', { keyPath: 'id' });
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      db.onclose = () => { opening = undefined; };
      db.onversionchange = () => { db.close(); opening = undefined; };
      resolve(db);
    };
  });
}

async function attempt(mode, work) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('visits', mode);
    const request = work(transaction.objectStore('visits'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
  });
}

// One at a time and in order. iOS can drop the connection while the app is in the
// background, so a failed attempt is made once more on a new connection.
function run(mode, work) {
  const result = last.then(() => attempt(mode, work)).catch(() => {
    opening = undefined;
    return attempt(mode, work);
  });
  last = result.catch(() => {});
  return result;
}

export const allVisits = () => run('readonly', (visits) => visits.getAll());

export const deleteVisit = (id) => run('readwrite', (visits) => visits.delete(id));

export function saveVisit(visit) {
  if (!askedToPersist) {
    askedToPersist = true;
    navigator.storage?.persist?.().catch(() => {});
  }
  return run('readwrite', (visits) => visits.put(visit));
}
