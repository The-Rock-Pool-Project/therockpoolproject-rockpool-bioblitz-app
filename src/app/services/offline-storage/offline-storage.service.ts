import { Injectable } from '@angular/core';
import { DBSchema, IDBPDatabase, openDB } from 'idb';

const DB_NAME = 'rockpool-offline';
const DB_VERSION = 1;

interface RockpoolDB extends DBSchema {
  // Pending observation uploads, keyed by auto-increment.
  syncQueue: { key: number; value: unknown };
  // One-off flags (e.g. the localStorage migration marker), keyed by string.
  meta: { key: string; value: unknown };
}

/** A syncQueue record paired with its IndexedDB key (for targeted deletes). */
export interface QueueEntry<T = unknown> {
  key: number;
  value: T;
}

/**
 * Thin IndexedDB wrapper (via `idb`) for offline data that must survive page
 * reloads — currently the pending-upload `syncQueue` plus a `meta` store for
 * one-off flags. Replaces the previous `localStorage` queue, which was
 * synchronous and capped at 5-10MB.
 */
@Injectable({ providedIn: 'root' })
export class OfflineStorageService {
  private dbPromise?: Promise<IDBPDatabase<RockpoolDB>>;

  private getDB(): Promise<IDBPDatabase<RockpoolDB>> {
    if (!this.dbPromise) {
      this.dbPromise = openDB<RockpoolDB>(DB_NAME, DB_VERSION, {
        upgrade(db) {
          if (!db.objectStoreNames.contains('syncQueue')) {
            db.createObjectStore('syncQueue', { autoIncrement: true });
          }
          if (!db.objectStoreNames.contains('meta')) {
            db.createObjectStore('meta');
          }
        },
      });
    }
    return this.dbPromise;
  }

  /** Append a value to the sync queue; resolves with its generated key. */
  async queueAdd<T>(value: T): Promise<number> {
    const db = await this.getDB();
    return db.add('syncQueue', value);
  }

  /** Every queued record, paired with its key. */
  async queueEntries<T>(): Promise<QueueEntry<T>[]> {
    const db = await this.getDB();
    const [keys, values] = await Promise.all([
      db.getAllKeys('syncQueue'),
      db.getAll('syncQueue'),
    ]);
    return keys.map((key, index) => ({ key, value: values[index] as T }));
  }

  /** Remove one queued record by key. */
  async queueDelete(key: number): Promise<void> {
    const db = await this.getDB();
    await db.delete('syncQueue', key);
  }

  /** Read a value from the meta store. */
  async metaGet<T>(key: string): Promise<T | undefined> {
    const db = await this.getDB();
    return (await db.get('meta', key)) as T | undefined;
  }

  /** Write a value to the meta store. */
  async metaSet<T>(key: string, value: T): Promise<void> {
    const db = await this.getDB();
    await db.put('meta', value, key);
  }
}
