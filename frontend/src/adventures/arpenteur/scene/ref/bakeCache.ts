// Textures fabriquées gardées sur l'ordinateur du joueur.
//
// Les matériaux du navire et du décor (materials.ts) sont calculés texel par
// texel à partir des photos : une vingtaine de secondes sur une machine
// moyenne, refaites à chaque ouverture de la page. Le résultat ne dépend que
// du code de fabrication et des photos : on le garde dans IndexedDB (environ
// 45 Mo) et les ouvertures suivantes le relisent en une fraction de seconde.
//
// La clé contient une empreinte de ces fichiers, calculée au build
// (vite.config.ts, __REF_MATERIALS_REV__) : une modification des matériaux
// invalide d'elle-même l'ancienne version.

export interface BakedTex {
  data: Uint8Array<ArrayBuffer>;
  size: number;
  color: boolean;
}

/** Fabrication en cours : on enregistre, ou on relit ce qui a été enregistré. */
interface BakeSession {
  mode: 'record' | 'replay';
  items: BakedTex[];
  /** Prochaine texture à relire. */
  next: number;
  /** Les textures relues ne correspondent pas à ce que le code demande. */
  broken: boolean;
}

let session: BakeSession | null = null;

/** Mode relecture : les photos et les calculs sont inutiles. */
export function replaying(): boolean {
  return session?.mode === 'replay';
}

/** Note une texture fabriquée (mode enregistrement). */
export function recordBaked(
  data: Uint8Array<ArrayBuffer>,
  size: number,
  color: boolean
) {
  if (session?.mode === 'record') session.items.push({ data, size, color });
}

/** Rend les `n` textures suivantes (mode relecture), ou null si incohérent. */
export function takeBaked(n: number, size: number): BakedTex[] | null {
  const s = session;
  if (!s || s.mode !== 'replay') return null;
  const out = s.items.slice(s.next, s.next + n);
  s.next += n;
  if (out.length !== n || out.some((t) => t.size !== size)) {
    s.broken = true;
    return null;
  }
  return out;
}

// --- IndexedDB -------------------------------------------------------------------

const DB = 'jdr-cache';
const STORE = 'baked-textures';

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve(null);
    let req: IDBOpenDBRequest;
    try {
      req = indexedDB.open(DB, 1);
    } catch {
      return resolve(null);
    }
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
}

async function read(key: string): Promise<BakedTex[] | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const req = db.transaction(STORE).objectStore(STORE).get(key);
      req.onsuccess = () => {
        db.close();
        const v = req.result as BakedTex[] | undefined;
        resolve(Array.isArray(v) && v.length ? v : null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

/**
 * Écrit (ou efface si `items` est null) l'entrée `key`, et supprime celles
 * d'une autre version des matériaux.
 */
async function write(key: string, items: BakedTex[] | null): Promise<void> {
  const db = await openDb();
  if (!db) return;
  const rev = key.slice(0, key.indexOf('|') + 1);
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      const keys = store.getAllKeys();
      keys.onsuccess = () => {
        for (const k of keys.result)
          if (typeof k !== 'string' || !k.startsWith(rev)) store.delete(k);
      };
      if (items) store.put(items, key);
      else store.delete(key);
      tx.oncomplete = tx.onerror = tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
  db.close();
}

// --- Fabrication ------------------------------------------------------------------

declare const __REF_MATERIALS_REV__: string;
const REV =
  typeof __REF_MATERIALS_REV__ === 'string' ? __REF_MATERIALS_REV__ : '';

let queue: Promise<unknown> = Promise.resolve();

/**
 * Lance `build` (qui fabrique les textures via textures.ts) en relisant la
 * version gardée si elle existe, sinon en enregistrant le résultat. Une seule
 * fabrication à la fois : l'enregistrement ne doit pas mélanger deux scènes.
 */
export function withBakeCache<T>(
  name: string,
  build: (fromCache: boolean) => Promise<T>
): Promise<[T, boolean]> {
  const run = async (): Promise<[T, boolean]> => {
    // Pas d'empreinte (serveur de développement) : on calcule toujours.
    if (!REV) return [await build(false), false];
    const key = `${REV}|${name}`;
    const stored = await read(key).catch(() => null);
    if (stored) {
      session = { mode: 'replay', items: stored, next: 0, broken: false };
      try {
        const out = await build(true);
        const ok = !session.broken && session.next === stored.length;
        session = null;
        if (ok) return [out, true];
      } catch {
        // relecture impossible : on refabrique ci-dessous
      }
      session = null;
      await write(key, null).catch(() => {});
    }
    session = { mode: 'record', items: [], next: 0, broken: false };
    try {
      const out = await build(false);
      const items = session.items;
      session = null;
      // Copie faite par IndexedDB au moment de l'écriture ; sans attendre.
      void write(key, items).catch(() => {});
      return [out, false];
    } finally {
      session = null;
    }
  };
  const p = queue.then(run, run);
  queue = p.catch(() => {});
  return p;
}
