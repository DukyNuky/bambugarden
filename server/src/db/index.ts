import Database from 'better-sqlite3';
import { config } from '../config.js';
import { SCHEMA } from './schema.js';

export const db = new Database(config.dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

db.exec(SCHEMA);

/**
 * Platz für spätere Migrationen: `user_version` hochzählen und pro Schritt
 * ein `db.exec(...)` ergänzen. Neuinstallationen bekommen das Schema oben
 * bereits vollständig.
 */
const CURRENT_VERSION = 1;
const version = db.pragma('user_version', { simple: true }) as number;
if (version < CURRENT_VERSION) {
  db.pragma(`user_version = ${CURRENT_VERSION}`);
}

export type UserRow = {
  id: number;
  username: string;
  display_name: string;
  password_hash: string;
  role: 'admin' | 'user';
  created_at: string;
};
