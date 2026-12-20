import { STORAGE_PREFIX } from './config';

export interface KeyValueStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

export const browserStore: KeyValueStore = {
  get(key) {
    try { return localStorage.getItem(STORAGE_PREFIX + key); } catch { return null; }
  },
  set(key, value) {
    try { localStorage.setItem(STORAGE_PREFIX + key, value); } catch { /* quota / private mode */ }
  },
  remove(key) {
    try { localStorage.removeItem(STORAGE_PREFIX + key); } catch { /* ignore */ }
  },
};

export function memoryStore(): KeyValueStore {
  const map = new Map<string, string>();
  return {
    get: (k) => map.get(k) ?? null,
    set: (k, v) => { map.set(k, v); },
    remove: (k) => { map.delete(k); },
  };
}

export function loadJson<T>(store: KeyValueStore, key: string, fallback: T): T {
  const raw = store.get(key);
  if (!raw) return fallback;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}

export function saveJson(store: KeyValueStore, key: string, value: unknown): void {
  store.set(key, JSON.stringify(value));
}

export interface MemoryNote {
  id: string;
  text: string;
  createdAt: number;
}

export class MemoryNotes {
  constructor(private store: KeyValueStore) {}

  list(): MemoryNote[] {
    return loadJson<MemoryNote[]>(this.store, 'memory-notes', []);
  }

  save(text: string): MemoryNote {
    const note: MemoryNote = {
      id: `note-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      text: text.trim(),
      createdAt: Date.now(),
    };
    const notes = this.list();
    notes.push(note);
    saveJson(this.store, 'memory-notes', notes);
    return note;
  }

  delete(id: string): boolean {
    const notes = this.list();
    const next = notes.filter((n) => n.id !== id);
    if (next.length === notes.length) return false;
    saveJson(this.store, 'memory-notes', next);
    return true;
  }
}
