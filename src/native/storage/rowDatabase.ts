import { open, type DB as Database } from '@op-engineering/op-sqlite';
import type {
  RowDatabase,
  SqlConnection,
  SqlRow,
  SqlValue,
} from '#platform/ports';
import { isRecord } from '#utils/isRecord';
import { logger } from '#utils/environment';
import { DeviceKeyManager } from './deviceKey';
import { hkdfSha256 } from './hkdf';
import { isRecoveryStorage } from './mmkv';

/** SQLite's "file is not a database": how a file under another key reads. */
const SQLITE_NOTADB = 26;

const fileOf = (name: string) => `${name}.sqlite`;

/**
 * SQLCipher's raw-key form, 32 bytes as `x'…'`: the device key is random, so
 * the PBKDF2 stretching a passphrase gets on every open would add nothing.
 */
const rawKeyOf = (deviceKey: string) =>
  `x'${hkdfSha256(deviceKey, 'row-database')}'`;

/** SQLCipher's key check: the first read decrypts the first page. */
function readsUnderKey(database: Database): boolean {
  try {
    database.executeSync('SELECT count(*) FROM sqlite_master');
    return true;
  } catch (error) {
    if (isRecord(error) && error.code === SQLITE_NOTADB) return false;
    throw error;
  }
}

/**
 * SQLCipher under a key drawn from the one device storage opened with, so it
 * opens once storage is ready; none in storage's recovery state, where that
 * key could not be read and nothing secret is written. A file another key
 * wrote is made anew, as MMKV discards a file it cannot decrypt: its rows are
 * the server's, and the person's changes are in the queue.
 */
function openEncrypted(name: string): Database | null {
  if (isRecoveryStorage()) return null;
  const held = DeviceKeyManager.heldKey();
  if (!held) return null;
  const options = { name: fileOf(name), encryptionKey: rawKeyOf(held.key) };
  const database = open(options);
  if (readsUnderKey(database)) return database;
  logger.warn(`Row database "${name}" was under another key; made anew`);
  database.delete();
  return open(options);
}

const connectionOver = (database: Database): SqlConnection => ({
  run: (sql: string, params: readonly SqlValue[] = []): SqlRow[] =>
    // The store binds and reads only text, numbers and null.
    database.executeSync(sql, [...params]).rows as SqlRow[],
  close: () => database.close(),
});

/** The device's SQLite files, through op-sqlite built with SQLCipher. */
export const sqliteRowDatabase: RowDatabase = {
  open(name) {
    const database = openEncrypted(name);
    return database ? connectionOver(database) : null;
  },
  remove(name) {
    // Deleting reads nothing, so it needs no key.
    open({ name: fileOf(name) }).delete();
  },
};
