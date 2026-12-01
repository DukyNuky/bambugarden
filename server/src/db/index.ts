import Database from 'better-sqlite3';
import { config } from '../config.js';
import { SCHEMA } from './schema.js';

export const db = new Database(config.dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

db.exec(SCHEMA);

/**
 * Spalten nachrüsten, die es in älteren Installationen noch nicht gab.
 * `CREATE TABLE IF NOT EXISTS` oben fasst bestehende Tabellen nicht an.
 */
function addColumnIfMissing(table: string, column: string, definition: string): void {
  const columns = db.pragma(`table_info(${table})`) as { name: string }[];
  if (columns.some((c) => c.name === column)) return;
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

addColumnIfMissing('printers', 'cloud_uid', 'TEXT');
// Letzte Version, deren Neuigkeiten der Benutzer gesehen hat.
addColumnIfMissing('users', 'changelog_seen', 'TEXT');

const CURRENT_VERSION = 3;
const version = db.pragma('user_version', { simple: true }) as number;
if (version < 3) {
  // Lokale Drucke trugen "0" als Auftrags-ID ein; ein zweiter davon verletzte
  // den Unique-Index. Seit Version 3 steht dort NULL.
  db.prepare("UPDATE prints SET subtask_id = NULL WHERE subtask_id IN ('0', '')").run();
}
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
