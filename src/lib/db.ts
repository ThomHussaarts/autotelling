import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Telling } from './types';

interface Schema extends DBSchema {
  tellingen: { key: string; value: Telling; indexes: { tijd: number } };
  fotos: { key: string; value: { id: string; blob: Blob } };
  thumbs: { key: string; value: { id: string; blob: Blob } };
}

let dbPromise: Promise<IDBPDatabase<Schema>> | null = null;

export function db(): Promise<IDBPDatabase<Schema>> {
  dbPromise ??= openDB<Schema>('autotelling', 1, {
    upgrade(d) {
      const s = d.createObjectStore('tellingen', { keyPath: 'id' });
      s.createIndex('tijd', 'tijd');
      d.createObjectStore('fotos', { keyPath: 'id' });
      d.createObjectStore('thumbs', { keyPath: 'id' });
    },
  });
  return dbPromise;
}

export async function alleTellingen(): Promise<Telling[]> {
  return (await db()).getAllFromIndex('tellingen', 'tijd');
}

/** Slaat een telling met foto en thumbnail op in één transactie: alles of niets. */
export async function bewaarTelling(t: Telling, foto?: Blob, thumb?: Blob): Promise<void> {
  const d = await db();
  const tx = d.transaction(['tellingen', 'fotos', 'thumbs'], 'readwrite');
  await Promise.all([
    tx.objectStore('tellingen').put(t),
    foto ? tx.objectStore('fotos').put({ id: t.id, blob: foto }) : Promise.resolve(),
    thumb ? tx.objectStore('thumbs').put({ id: t.id, blob: thumb }) : Promise.resolve(),
    tx.done,
  ]);
}

export async function updateTelling(t: Telling): Promise<void> {
  await (await db()).put('tellingen', t);
}

export async function verwijderTelling(id: string): Promise<void> {
  const d = await db();
  const tx = d.transaction(['tellingen', 'fotos', 'thumbs'], 'readwrite');
  await Promise.all([tx.objectStore('tellingen').delete(id), tx.objectStore('fotos').delete(id), tx.objectStore('thumbs').delete(id), tx.done]);
}

export async function haalFoto(id: string): Promise<Blob | undefined> {
  return (await (await db()).get('fotos', id))?.blob;
}

export async function haalThumb(id: string): Promise<Blob | undefined> {
  return (await (await db()).get('thumbs', id))?.blob;
}

export async function markeerGeexporteerd(ids: string[]): Promise<void> {
  const d = await db();
  const tx = d.transaction('tellingen', 'readwrite');
  for (const id of ids) {
    const t = await tx.store.get(id);
    if (t && !t.geexporteerd) await tx.store.put({ ...t, geexporteerd: true });
  }
  await tx.done;
}

export interface OpslagInfo { fotos: number; bytes: number; persistent: boolean | null }

export async function opslagInfo(): Promise<OpslagInfo> {
  const d = await db();
  let bytes = 0;
  let fotos = 0;
  let cursor = await d.transaction('fotos').store.openCursor();
  while (cursor) {
    fotos++;
    bytes += cursor.value.blob.size;
    cursor = await cursor.continue();
  }
  const persistent = navigator.storage?.persisted ? await navigator.storage.persisted() : null;
  return { fotos, bytes, persistent };
}
