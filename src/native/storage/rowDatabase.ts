import { open, type DB as Database } from '@op-engineering/op-sqlite';
import type {
  OpenedDatabase,
  RowDatabase,
  SqlConnection,
  SqlRow,
  SqlValue,
} from '#platform/ports';
import { isRecord } from '#utils/isRecord';
import { logger } from '#utils/environment';
import { DeviceKeyManager } from './deviceKey';
import { hkdfSha256 } from './hkdf';

/**
 * The first read's failures that mean the file itself cannot be read: under
 * another key it reads as "not a database", and a damaged one as corrupt.
 */
const UNREADABLE_FILE = new Set([
  11, // SQLITE_CORRUPT
  26, // SQLITE_NOTADB
]);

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
    const code = isRecord(error) ? error.code : undefined;
    if (typeof code === 'number' && UNREADABLE_FILE.has(code)) return false;
    throw error;
  }
}

const connectionOver = (database: Database): SqlConnection => ({
  run: (sql: string, params: readonly SqlValue[] = []): SqlRow[] =>
    // The store binds and reads only text, numbers and null.
    database.executeSync(sql, [...params]).rows as SqlRow[],
  runRaw: (sql: string, params: readonly SqlValue[] = []): SqlValue[][] =>
    database.executeRawSync(sql, [...params]).rawRows as SqlValue[][],
  close: () => database.close(),
});

/** A database for this run only: nothing it holds reaches the disk. */
const inMemory = (name: string): OpenedDatabase => ({
  connection: connectionOver(open({ name, location: ':memory:' })),
  opening: 'memory',
});

/**
 * SQLCipher under a key drawn from the one device storage opened with. A file
 * another key wrote, or a damaged one, is made anew, as MMKV discards a file
 * it cannot decrypt: its rows are the server's, and the person's changes are
 * in the queue. The `onlyCopy` of its rows is never deleted.
 */
function openEncrypted(
  name: string,
  deviceKey: string,
  onlyCopy: boolean,
): OpenedDatabase {
  const options = { name: fileOf(name), encryptionKey: rawKeyOf(deviceKey) };
  const database = open(options);
  if (readsUnderKey(database)) {
    return { connection: connectionOver(database), opening: 'opened' };
  }
  if (onlyCopy) {
    database.close();
    throw new Error(`Row database "${name}" could not be read`);
  }
  logger.warn(`Row database "${name}" could not be read; made anew`);
  database.delete();
  return { connection: connectionOver(open(options)), opening: 'remade' };
}

/**
 * The device's SQLite files, through op-sqlite built with SQLCipher. In
 * storage's recovery state the key could not be read and nothing secret is
 * written, and a file that cannot be used must not stop the app: both run on
 * a database in memory, which the feed fills again. `isRecovery` is the
 * key-value store's.
 */
export const createSqliteRowDatabase = (
  isRecovery: () => boolean,
): RowDatabase => ({
  open(name, { onlyCopy = false } = {}) {
    const held = DeviceKeyManager.heldKey();
    if (isRecovery() || !held) {
      if (onlyCopy) throw new Error(`Row database "${name}" has no key`);
      return inMemory(name);
    }
    try {
      return openEncrypted(name, held.key, onlyCopy);
    } catch (error) {
      if (onlyCopy) throw error;
      logger.warn(`Row database "${name}" could not be used`, error);
      return inMemory(name);
    }
  },
  remove(name) {
    // Deleting reads nothing, so it needs no key.
    open({ name: fileOf(name) }).delete();
  },
});
