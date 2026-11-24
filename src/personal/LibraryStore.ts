/** One revision covers all linked rows. IndexedDB serializes the compare and put
 * in one read/write transaction; a failed or interrupted put leaves the prior revision. */
export const PERSONAL_DB = 'navgenome.personal-garage.v1';
const STORE = 'garage';
const KEY = 'collection';
export interface StoredGarage { revision: number; json: string }
export interface LibraryStore {
  read(): Promise<StoredGarage | null>;
  commit(expected: number, next: StoredGarage, previous: string | null): Promise<void>;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(PERSONAL_DB, 1);
    let blocked = false;
    request.onblocked = () => {
      blocked = true;
      reject(new Error('The Garage database is blocked. Close other Garage tabs, then reload.'));
    };
    request.onupgradeneeded = () => { request.result.createObjectStore(STORE); };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) { db.close(); return; }
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

export class IndexedGarageStore implements LibraryStore {
  async read(): Promise<StoredGarage | null> {
    const db = await openDatabase();
    try {
      return await new Promise<StoredGarage | null>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readonly');
        const read = tx.objectStore(STORE).get(KEY);
        tx.oncomplete = () => resolve(read.result === undefined ? null : read.result);
        tx.onabort = () => reject(tx.error ?? new Error('Garage read interrupted.'));
      });
    } finally { db.close(); }
  }
  async commit(expected: number, next: StoredGarage, previous: string | null): Promise<void> {
    const db = await openDatabase();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        const store = tx.objectStore(STORE);
        const read = store.get(KEY);
        let reason = '';
        read.onsuccess = () => {
          if (read.result === undefined ? expected !== 0 || previous !== null : read.result?.revision !== expected || read.result?.json !== previous) {
            reason = 'Another tab changed this Garage. Export your pending work, then reload.';
            tx.abort();
            return;
          }
          try { store.put(next, KEY); }
          catch (e) {
            reason = e instanceof Error ? e.message : 'Could not store the Garage collection.';
            tx.abort();
          }
        };
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(new Error(reason || tx.error?.message || 'Garage transaction interrupted.'));
      });
    } finally { db.close(); }
  }
}
