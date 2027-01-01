import type { OperationVariables } from '@apollo/client';
import type { SQL } from 'drizzle-orm';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';
import type { SqlRow, SqlValue } from '#platform/ports';
import {
  inSendOrder,
  type CaptureContext,
  type CaptureSource,
  type LocalEffects,
  type LocalInputs,
  type PendingWrite,
} from './pendingWrite';
import { errorService } from '#services/errorService';
import { isRecord } from '#utils/isRecord';
import { markDuration } from '#utils/measureMarks';
import { rowDb } from './rowDb';
import { replicaNow } from './replicaClock';
import type { RowStore, RowWriter } from './rowStore';
import {
  decodeRow,
  encodeColumns,
  encodeWritten,
  encodeWrittenRow,
  joinHeldRecords,
  type RowTable,
} from './rowTables';

/** What names a row in an answer, and the version it is at, without stating it. */
const KEY_FIELDS: ReadonlySet<string> = new Set([
  '__typename',
  'id',
  'version',
]);

const statesRow = (row: Readonly<Record<string, unknown>>): boolean =>
  Object.keys(row).some(field => !KEY_FIELDS.has(field));

/** Whether an answer states every column a row holds. */
const statesWhole = (
  table: RowTable<unknown, unknown>,
  row: Readonly<Record<string, unknown>>,
): boolean => table.columns.every(column => column.name in row);

/**
 * What a mutator changes rows through: in each table's GraphQL shape, as a
 * document answers it. Every row it touches is shadowed first, so the server's
 * copy is kept until the write is answered.
 */
export interface RowEdit {
  read<TRow>(table: RowTable<TRow, unknown>, id: string): TRow | null;
  /** Rows of a query table that `where` selects, as the write has left them. */
  select<TTable extends SQLiteTable>(
    rows: TTable,
    where?: SQL,
  ): TTable['$inferSelect'][];
  /** Writes a whole row in its table's answer shape; lifted columns follow it. */
  put<TRow, TFields extends { id: string }>(
    table: RowTable<TRow, TFields>,
    row: NoInfer<TFields>,
  ): void;
  /** Writes some fields of a held row; a field its table lacks fails to compile. */
  patch<TRow, TFields>(
    table: RowTable<TRow, TFields>,
    id: string,
    fields: NoInfer<Partial<TFields>>,
  ): void;
  remove<TRow>(table: RowTable<TRow, unknown>, id: string): void;
}

/** What a mutator reads before its write is made. */
export type RowRead = Pick<RowEdit, 'read' | 'select'>;

/** A row as the server holds it, whatever pending writes show over it. */
export type ServerRead = Pick<RowEdit, 'read'>;

/**
 * One operation's change on the device's rows. `apply` runs again over the
 * server's newer rows, so it gives the same result from the same variables,
 * inputs and rows (`sous-chef/local-write-is-deterministic`); `capture` runs
 * once, as the write is made.
 */
export interface RowMutator<TInputs extends LocalInputs = LocalInputs> {
  capture?: (
    read: RowRead,
    variables: OperationVariables,
    context: CaptureContext<TInputs>,
  ) => Partial<TInputs>;
  apply: (edit: RowEdit, write: PendingWrite<TInputs>) => void;
  /**
   * The rows the server has taken away once it answers: a removal answers
   * only their keys, so its answer alone would leave the server's old copy.
   * The rows its last apply removed are taken away with them.
   */
  removes?: (write: PendingWrite<TInputs>) => readonly RowKey[];
  /**
   * The rows an answer refused to take away, such as a batch's failed lines:
   * the write took them from view, and the server still holds them.
   */
  keeps?: (write: PendingWrite<TInputs>, data: unknown) => readonly RowKey[];
  /**
   * The held rows an answer stating a whole list leaves out: the server holds
   * none of them, as a response that states the list settles it. A row a
   * pending write still holds is left to that write.
   */
  leftOut?: (
    read: RowRead,
    write: PendingWrite<TInputs>,
    data: unknown,
  ) => readonly RowKey[];
  /**
   * The inputs `capture` fills. A write restored without one was made before
   * the replica bound its operation, and is captured again as it is restored.
   */
  captures?: readonly (keyof TInputs & string)[];
  /**
   * What the answer does not state, as the server now holds it: rows (whole or
   * some of their columns) landed as the server's once the answer has landed.
   * It runs once, and reads the server's copy, so a later pending write's edit
   * is not landed with it.
   */
  commit?: (
    read: ServerRead,
    write: PendingWrite<TInputs>,
    data: unknown,
  ) => readonly ServerRow[];
}

/** A mutator as the engine holds it, whatever its inputs. */
export interface RegisteredRowMutator {
  capture?(
    read: RowRead,
    variables: OperationVariables,
    context: CaptureContext,
  ): LocalInputs;
  apply(edit: RowEdit, write: PendingWrite): void;
  removes?(write: PendingWrite): readonly RowKey[];
  keeps?(write: PendingWrite, data: unknown): readonly RowKey[];
  leftOut?(
    read: RowRead,
    write: PendingWrite,
    data: unknown,
  ): readonly RowKey[];
  captures?: readonly string[];
  commit?(
    read: ServerRead,
    write: PendingWrite,
    data: unknown,
  ): readonly ServerRow[];
}

/** A row by its table and id. */
export interface RowKey {
  table: string;
  id: string;
}

export type RowMutatorTable = Readonly<Record<string, RegisteredRowMutator>>;

/** A row the server answered or a pull carried, in its table's GraphQL shape. */
export interface ServerRow {
  table: string;
  row: Readonly<Record<string, unknown>> & { id: string };
}

/** A row whose server copy holds a write of this device's. */
export interface ReachedRow extends RowKey {
  writeId: string;
  /** The version the write left it at: a copy older than it lacks the write. */
  version?: number | null;
}

export interface ServerChange {
  rows?: readonly ServerRow[];
  /**
   * The rows these copies show a write in already, its answer still to come:
   * the write leaves them alone, or a relative one would count twice.
   */
  reached?: readonly ReachedRow[];
  removed?: readonly { table: string; id: string }[];
  /**
   * When the read that carried these rows was sent. A row read before a
   * removal the person made is not brought back by it.
   */
  readAt?: number;
  /** More to write in the same transaction, such as a scope's position. */
  also?: (tx: RowWriter) => void;
}

/** What a write did as it was last applied. */
interface Applied {
  /** The ids of the rows whose versions it raises (`RowTable.raises`). */
  raised: ReadonlySet<string>;
  /** The rows it took away, which its confirm removes. */
  removed: ReadonlySet<string>;
}

const keyOf = (table: string, id: string) => `${table}\u0000${id}`;

const rowKeyOf = (key: string): RowKey => {
  const [table = '', id = ''] = key.split('\u0000');
  return { table, id };
};

const uniqueKeys = (keys: readonly RowKey[]): RowKey[] => [
  ...new Map(keys.map(key => [keyOf(key.table, key.id), key])).values(),
];

/** How long a removal is kept against older reads: none outlives a day. */
const TOMBSTONE_LIFETIME_MS = 24 * 60 * 60 * 1000;

/** How long a reached row is kept for a write nothing settled. */
const REACHED_LIFETIME_MS = 90 * 24 * 60 * 60 * 1000;

/**
 * The writes the row store shows ahead of the server, and the server's rows
 * under them. A written row keeps the server's copy in `row_shadow` (`NULL`
 * where the server holds no such row) until no pending write touches it. A
 * server row for a shadowed row lands in its shadow, and the writes run again
 * over it.
 */
export class RowWrites implements LocalEffects {
  private writes: PendingWrite[] = [];
  /**
   * When each row last landed from a write's answer, for this process: a read
   * sent before it did not see the row, so its removal of it is not taken.
   */
  private readonly answeredAt = new Map<string, number>();
  /** What each applied write did to the rows, none included. */
  private readonly applied = new Map<string, Applied>();
  /** Writes the phone settled itself, until those made before them settle. */
  private readonly kept = new Set<string>();
  private readonly byName = new Map<string, RowTable<unknown, unknown>>();
  private readonly byTypename = new Map<string, RowTable<unknown, unknown>>();

  constructor(
    private readonly store: RowStore,
    tables: readonly RowTable<unknown, unknown>[],
    private readonly mutators: RowMutatorTable,
  ) {
    for (const table of tables) {
      this.byName.set(table.name, table);
      this.byTypename.set(table.typename, table);
    }
    store.transaction(tx => {
      // No read sent a day ago is still on its way.
      tx.read('DELETE FROM row_tombstone WHERE removed_at < ?', [
        Date.now() - TOMBSTONE_LIFETIME_MS,
      ]);
      tx.read('DELETE FROM row_reached WHERE reached_at < ?', [
        Date.now() - REACHED_LIFETIME_MS,
      ]);
    });
  }

  get ownsRows(): boolean {
    return this.store.ownsRows;
  }

  /** Whether this engine shows `operationName`'s writes. */
  binds(operationName: string): boolean {
    return operationName in this.mutators;
  }

  holds(id: string): boolean {
    return this.writes.some(write => write.id === id);
  }

  get(id: string): PendingWrite | undefined {
    return this.writes.find(write => write.id === id);
  }

  pending(): readonly PendingWrite[] {
    return this.writes;
  }

  /**
   * A held row as the server last stated it, under any pending write (a
   * delete has already taken it from view), else as it shows: by its type and
   * id, or by id alone from whichever table holds it.
   */
  heldRow(
    id: string,
    typename: string | null,
  ): Readonly<Record<string, unknown>> | null {
    const named = typename ? this.byTypename.get(typename) : undefined;
    const tables = typename
      ? named
        ? [named]
        : []
      : [...this.byName.values()];
    for (const table of tables) {
      const [shadow] = this.store.read(
        'SELECT row FROM row_shadow WHERE table_name = ? AND id = ?',
        [table.name, id],
      );
      const stated =
        typeof shadow?.row === 'string'
          ? (JSON.parse(shadow.row) as SqlRow)
          : null;
      const [shown] = stated
        ? []
        : this.store.read(`SELECT * FROM ${table.name} WHERE id = ?`, [id]);
      const row = stated ?? shown;
      if (!row) continue;
      const decoded = decodeRow(table, row);
      if (isRecord(decoded)) return decoded;
    }
    return null;
  }

  /** A new write: it shows at once, over the writes before it. */
  begin(write: PendingWrite): void {
    this.store.transaction(tx => {
      this.apply(tx, write, new Set());
    });
    this.writes = [...this.writes, write];
  }

  /** Whether `write` lacks an input its mutator's capture fills. */
  uncaptured(write: PendingWrite): boolean {
    const captures = this.mutators[write.operationName]?.captures ?? [];
    return captures.some(key => !(key in write.inputs));
  }

  /**
   * The server has it: its answer lands, and the write's change goes. The
   * answer is checked against a removal as a read sent at `sentAt` would be.
   */
  confirm(id: string, data?: unknown, sentAt?: number): void {
    const answered = this.get(id);
    const mutator = answered ? this.mutators[answered.operationName] : null;
    const namedGone = answered ? mutator?.removes?.(answered) ?? [] : [];
    const landed = this.rowsIn(data);
    // A row the answer states is the server's, unless the write names it gone:
    // a removal may answer the row it removed.
    const stated = new Set(
      landed
        .filter(({ row }) => statesRow(row))
        .map(({ table, row }) => keyOf(table, row.id)),
    );
    for (const { table, id: rowId } of namedGone)
      stated.delete(keyOf(table, rowId));
    const kept = new Set(
      (answered ? mutator?.keeps?.(answered, data) ?? [] : []).map(
        ({ table, id: rowId }) => keyOf(table, rowId),
      ),
    );
    const next = this.writes.filter(write => write.id !== id);
    this.store.transaction(tx => {
      const reached = this.reachedBy(tx, id);
      const taken = [
        ...namedGone,
        ...[...(this.applied.get(id)?.removed ?? [])].map(rowKeyOf),
        // The copy held is from after the removal: someone put the row back.
      ].filter(
        key =>
          !reached.has(keyOf(key.table, key.id)) ||
          !this.serverCopy(tx, key.table, key.id),
      );
      const left = answered
        ? (mutator?.leftOut?.(this.reader(tx), answered, data) ?? []).filter(
            key => !this.written(key.table, key.id),
          )
        : [];
      const removed = uniqueKeys([...taken, ...left]).filter(key => {
        const rowKey = keyOf(key.table, key.id);
        return !stated.has(rowKey) && !kept.has(rowKey);
      });
      this.landRows(tx, landed, [], sentAt);
      this.landRows(tx, [], removed);
      const settled = answered
        ? this.mutators[answered.operationName]?.commit?.(
            this.serverReader(tx),
            answered,
            data,
          ) ?? []
        : [];
      if (settled.length > 0) this.landRows(tx, settled, [], sentAt);
      const removedAt = replicaNow();
      for (const { table, id: rowId } of removed) {
        tx.read(
          'INSERT OR REPLACE INTO row_tombstone (table_name, id, removed_at) VALUES (?, ?, ?)',
          [table, rowId, removedAt],
        );
      }
      this.forgetReached(tx, id);
      this.rebuild(tx, next);
    });
    this.writes = next;
    this.applied.delete(id);
    this.noteAnswered(landed);
  }

  /**
   * No server is to have it: the rows as it shows them become the ones held,
   * with no copy kept under them. One made before it and still waiting lands
   * first, as the later change is the one that stands. False where the rows
   * could not show it: nothing else holds it, so it must not read as done.
   */
  keep(id: string): boolean {
    if (!this.applied.has(id)) return false;
    this.kept.add(id);
    this.landKept();
    return true;
  }

  /** Lands the writes kept, up to the first that still waits. */
  private landKept(): void {
    const waiting = this.writes.findIndex(write => !this.kept.has(write.id));
    const landing = this.writes.slice(0, waiting < 0 ? undefined : waiting);
    if (landing.length === 0) return;
    const next = this.writes.slice(landing.length);
    this.store.transaction(tx => {
      // Alone, they already show over the rows held.
      if (next.length > 0) this.rebuild(tx, landing);
      tx.read('DELETE FROM row_shadow');
      for (const write of next) this.apply(tx, write, new Set());
    });
    this.writes = next;
    for (const { id } of landing) {
      this.kept.delete(id);
      this.applied.delete(id);
    }
  }

  private noteAnswered(rows: readonly ServerRow[]): void {
    const now = replicaNow();
    for (const [key, at] of this.answeredAt) {
      if (at < now - TOMBSTONE_LIFETIME_MS) this.answeredAt.delete(key);
    }
    for (const { table, row } of rows) {
      this.answeredAt.set(keyOf(table, row.id), now);
    }
  }

  raisedBy(id: string): readonly string[] {
    return [...(this.applied.get(id)?.raised ?? [])];
  }

  /** The server refused it for good: the rows end on the server's copy. */
  refuse(id: string): void {
    this.drop(id);
  }

  /** Refused, superseded or withdrawn: the rows end on the server's copy. */
  drop(id: string): void {
    if (!this.holds(id)) return;
    this.replaceWrites(this.writes.filter(write => write.id !== id));
    this.store.transaction(tx => this.forgetReached(tx, id));
    this.landKept();
  }

  /**
   * Writes a stored queue carries, over whatever rows the store holds. Rows a
   * phone owns stay as the last process showed them: no queue holds a change
   * it ended before keeping.
   */
  restore(writes: readonly PendingWrite[]): void {
    const restoring = performance.now();
    if (this.store.ownsRows) {
      this.store.transaction(tx => tx.read('DELETE FROM row_shadow'));
    }
    this.replaceWrites([...writes]);
    markDuration(
      `replicaRestore ${writes.length} pending`,
      performance.now() - restoring,
    );
  }

  /** Writes to send after all: each shows again where the queue sends it. */
  reopen(writes: readonly PendingWrite[], sendOrder: readonly string[]): void {
    this.replaceWrites(inSendOrder(this.writes, writes, sendOrder));
  }

  /** What the write reads as it is made, such as the row the person saw. */
  capture(
    operationName: string,
    variables: OperationVariables,
    context: CaptureSource,
  ): LocalInputs {
    const mutator = this.mutators[operationName];
    if (!mutator?.capture) return {};
    let captured: LocalInputs = {};
    this.store.transaction(tx => {
      captured =
        mutator.capture?.(this.reader(tx), variables, {
          ...context,
          ownsRows: this.store.ownsRows,
        }) ?? {};
    });
    return captured;
  }

  /** Adds what was known only after the write was made. */
  amend(id: string, inputs: LocalInputs): void {
    this.replaceWrites(
      this.writes.map(write =>
        write.id === id
          ? { ...write, inputs: { ...write.inputs, ...inputs } }
          : write,
      ),
    );
  }

  /**
   * The queue moved writes onto other rows (`carried`), or let some go
   * (`gone`). A write still on its way is not in the queue, so only what the
   * caller names leaves.
   */
  follow(
    carried: ReadonlyMap<string, OperationVariables>,
    gone: readonly string[],
  ): void {
    this.replaceWrites(
      this.writes
        .filter(write => !gone.includes(write.id))
        .map(write => ({
          ...write,
          variables: carried.get(write.id) ?? write.variables,
        })),
    );
  }

  /** Rewrites each write's variables, as a merged create moves its followers. */
  mapVariables(move: (write: PendingWrite) => OperationVariables): void {
    this.replaceWrites(
      this.writes.map(write => ({ ...write, variables: move(write) })),
    );
  }

  clear(): void {
    this.replaceWrites([]);
  }

  /**
   * Server rows land: each only when it is as new as the copy held, or newer,
   * in the shadow when a write holds the row. The writes then run again.
   */
  applyServer(change: ServerChange): void {
    this.store.transaction(tx => {
      const removed = change.removed ?? [];
      const shadowed = this.landRows(
        tx,
        change.rows ?? [],
        removed,
        change.readAt,
      );
      const taken = new Set(removed.map(({ table, id }) => keyOf(table, id)));
      for (const row of change.reached ?? []) {
        if (this.holds(row.writeId)) this.noteReached(tx, row, taken);
      }
      change.also?.(tx);
      // A write restored before its rows arrived shows once they land.
      if (shadowed || this.writes.length > 0) this.rebuild(tx);
    });
  }

  /**
   * A read's rows land over the server's copies held: a read states only the
   * fields it selects, so a row not held waits for the feed's whole one.
   */
  landRead(data: unknown): void {
    const rows = this.rowsIn(data).filter(({ table, row }) =>
      this.holdsServerRow(table, row.id),
    );
    if (rows.length > 0) this.applyServer({ rows });
  }

  private holdsServerRow(table: string, id: string): boolean {
    const [shadow] = this.store.read(
      'SELECT row FROM row_shadow WHERE table_name = ? AND id = ?',
      [table, id],
    );
    if (shadow) return shadow.row !== null;
    return (
      this.store.read(`SELECT id FROM ${table} WHERE id = ?`, [id]).length > 0
    );
  }

  /** Whether a pending write has touched the row, a new one included. */
  private written(table: string, id: string): boolean {
    return (
      this.store.read(
        'SELECT id FROM row_shadow WHERE table_name = ? AND id = ?',
        [table, id],
      ).length > 0
    );
  }

  /**
   * The table rows an answer states, wherever they sit in it; one naming only
   * its key, as a removal's does, states nothing, and its version alone only
   * moves a held row. A column's copy of a row it names lands over a held row,
   * never makes one: only that row's scope feed does. A table held only where
   * reached gets a row stated whole, as a fork's copy or a write's row; some
   * columns, such as a recipe's counts, only move a held row.
   */
  private rowsIn(data: unknown): ServerRow[] {
    const found: ServerRow[] = [];
    const visit = (value: unknown, inCopy: boolean) => {
      if (Array.isArray(value)) {
        value.forEach(entry => visit(entry, inCopy));
        return;
      }
      if (!isRecord(value)) return;
      const { __typename: typename, id } = value;
      const table =
        typeof typename === 'string' ? this.byTypename.get(typename) : null;
      if (!table || typeof id !== 'string') {
        Object.values(value).forEach(entry => visit(entry, inCopy));
        return;
      }
      // Its version alone, as its key alone, makes no row.
      const states = statesRow(value);
      const makes =
        states &&
        !inCopy &&
        (!table.partial ||
          statesWhole(table, value) ||
          this.written(table.name, id));
      const lands =
        makes ||
        ((states || 'version' in value) && this.holdsServerRow(table.name, id));
      if (lands) {
        found.push({ table: table.name, row: { ...value, id } });
      }
      const columns = new Set(table.columns.map(column => column.name));
      for (const [field, entry] of Object.entries(value)) {
        visit(entry, inCopy || columns.has(field));
      }
    };
    visit(data, false);
    return found;
  }

  private tableNamed(name: string): RowTable<unknown, unknown> {
    const table = this.byName.get(name);
    if (!table) throw new Error(`The row store holds no table ${name}`);
    return table;
  }

  private shadowOf(tx: RowWriter, table: string, id: string) {
    const [held] = tx.read(
      'SELECT row FROM row_shadow WHERE table_name = ? AND id = ?',
      [table, id],
    );
    if (!held) return undefined;
    return {
      row:
        typeof held.row === 'string' ? (JSON.parse(held.row) as SqlRow) : null,
    };
  }

  private writeShadow(
    tx: RowWriter,
    table: string,
    id: string,
    row: SqlRow | null,
  ): void {
    tx.read(
      'INSERT OR REPLACE INTO row_shadow (table_name, id, row) VALUES (?, ?, ?)',
      [table, id, row ? JSON.stringify(row) : null],
    );
  }

  private visibleRow(tx: RowWriter, table: string, id: string) {
    const [held] = tx.read(`SELECT * FROM ${table} WHERE id = ?`, [id]);
    return held ?? null;
  }

  /** Lands server rows; true when one of them was shadowed. */
  private landRows(
    tx: RowWriter,
    rows: readonly ServerRow[],
    removed: readonly { table: string; id: string }[],
    readAt?: number,
  ): boolean {
    let shadowed = false;
    for (const { table, row } of rows) {
      if (!this.outlivesRemoval(tx, table, row.id, readAt)) continue;
      const shape = this.tableNamed(table);
      const shadow = this.shadowOf(tx, table, row.id);
      const held = shadow ? shadow.row : this.visibleRow(tx, table, row.id);
      const encoded = encodeColumns(shape, joinHeldRecords(shape, held, row));
      const merged = merge(held, encoded, row.id);
      if (shadow) {
        shadowed = true;
        if (merged) this.writeShadow(tx, table, row.id, merged);
      } else if (merged) {
        tx.put(table, { ...merged, id: row.id });
      }
    }
    for (const { table, id } of removed) {
      const answered = this.answeredAt.get(keyOf(table, id));
      if (readAt !== undefined && answered !== undefined && answered > readAt) {
        continue;
      }
      tx.read('DELETE FROM row_tombstone WHERE table_name = ? AND id = ?', [
        table,
        id,
      ]);
      if (this.shadowOf(tx, table, id)) {
        shadowed = true;
        this.writeShadow(tx, table, id, null);
      } else {
        tx.remove(table, id);
      }
    }
    return shadowed;
  }

  /**
   * Every shadowed row goes back to the server's copy, the writes run again in
   * order, and a shadow no write touched any more is dropped.
   */
  private rebuild(
    tx: RowWriter,
    writes: readonly PendingWrite[] = this.writes,
  ): void {
    const shadows = tx.read('SELECT table_name, id, row FROM row_shadow');
    for (const shadow of shadows) {
      const table = String(shadow.table_name);
      const id = String(shadow.id);
      if (typeof shadow.row === 'string') {
        const row = JSON.parse(shadow.row) as SqlRow;
        tx.put(table, { ...row, id });
      } else {
        tx.remove(table, id);
      }
    }
    const touched = new Set<string>();
    for (const write of writes) this.apply(tx, write, touched);
    for (const shadow of shadows) {
      const table = String(shadow.table_name);
      const id = String(shadow.id);
      if (!touched.has(keyOf(table, id))) {
        tx.read('DELETE FROM row_shadow WHERE table_name = ? AND id = ?', [
          table,
          id,
        ]);
      }
    }
  }

  /** The server's copy of a row, under any pending write; null where it holds none. */
  private serverCopy(tx: RowWriter, table: string, id: string) {
    const shadow = this.shadowOf(tx, table, id);
    return shadow ? shadow.row : this.visibleRow(tx, table, id);
  }

  /** Keeps that the server's copy shows a write, unless the one held is from before it. */
  private noteReached(
    tx: RowWriter,
    { writeId, table, id, version }: ReachedRow,
    taken: ReadonlySet<string>,
  ): void {
    const copy = this.serverCopy(tx, table, id);
    if (copy) {
      // Stated gone, and still held: the removal was older than an answer.
      if (taken.has(keyOf(table, id))) return;
      const older =
        typeof version === 'number' &&
        typeof copy.version === 'number' &&
        copy.version < version;
      if (older) return;
    }
    tx.read(
      'INSERT OR REPLACE INTO row_reached (write_id, table_name, id, reached_at) VALUES (?, ?, ?, ?)',
      [writeId, table, id, Date.now()],
    );
  }

  /** The rows whose server copy holds the write already. */
  private reachedBy(tx: RowWriter, writeId: string): ReadonlySet<string> {
    return new Set(
      tx
        .read('SELECT table_name, id FROM row_reached WHERE write_id = ?', [
          writeId,
        ])
        .map(row => keyOf(String(row.table_name), String(row.id))),
    );
  }

  private forgetReached(tx: RowWriter, writeId: string): void {
    tx.read('DELETE FROM row_reached WHERE write_id = ?', [writeId]);
  }

  /** The writes become `next`, shown over the server's rows once they commit. */
  private replaceWrites(next: PendingWrite[]): void {
    this.store.transaction(tx => this.rebuild(tx, next));
    this.writes = next;
    const kept = new Set(next.map(write => write.id));
    for (const id of this.applied.keys()) {
      if (!kept.has(id)) this.applied.delete(id);
    }
  }

  /**
   * Whether a server row may land: one the person removed stays gone, unless
   * a read sent after the removal carries it again, as someone re-adding it.
   */
  private outlivesRemoval(
    tx: RowWriter,
    table: string,
    id: string,
    readAt: number | undefined,
  ): boolean {
    const [tombstone] = tx.read(
      'SELECT removed_at FROM row_tombstone WHERE table_name = ? AND id = ?',
      [table, id],
    );
    if (!tombstone) return true;
    const { removed_at: removedAt } = tombstone;
    if (readAt === undefined || typeof removedAt !== 'number') return false;
    if (readAt <= removedAt) return false;
    tx.read('DELETE FROM row_tombstone WHERE table_name = ? AND id = ?', [
      table,
      id,
    ]);
    return true;
  }

  private reader(tx: RowWriter): RowRead {
    return {
      read: (table, id) => {
        const held = this.visibleRow(tx, table.name, id);
        return held ? decodeRow(table, held) : null;
      },
      select: (rows, where) =>
        rowDb(this.store).select().from(rows).where(where).all(),
    };
  }

  /** The server's copy: a row's shadow while a pending write shows over it. */
  private serverReader(tx: RowWriter): ServerRead {
    return {
      read: (table, id) => {
        const held = this.serverCopy(tx, table.name, id);
        return held ? decodeRow(table, { ...held, id }) : null;
      },
    };
  }

  /**
   * Runs one write over the rows, in a savepoint of its own: a write that
   * throws is rolled back alone and reported, and the others still show.
   */
  private apply(tx: RowWriter, write: PendingWrite, touched: Set<string>) {
    const mutator = this.mutators[write.operationName];
    if (!mutator) return;
    // Rows this write shadows count as touched only once it applied.
    const mine = new Set<string>();
    const removed = new Set<string>();
    const raised = new Set<string>();
    const reached = this.reachedBy(tx, write.id);
    const touch = (table: string, id: string) => {
      const key = keyOf(table, id);
      if (touched.has(key) || mine.has(key)) return;
      mine.add(key);
      if (!this.shadowOf(tx, table, id)) {
        this.writeShadow(tx, table, id, this.visibleRow(tx, table, id));
      }
    };
    // A row whose server copy already shows the write is raised by it too.
    const raise = (
      table: RowTable<unknown, unknown>,
      id: string,
      row: SqlRow | null,
    ) => {
      if (!table.raises) return;
      raised.add(id);
      for (const column of table.raises) {
        const other = row?.[column];
        if (typeof other === 'string') raised.add(other);
      }
    };
    const edit: RowEdit = {
      ...this.reader(tx),
      put: (table, row) => {
        const written = encodeWrittenRow(table, row);
        raise(table, row.id, written);
        if (reached.has(keyOf(table.name, row.id))) return;
        touch(table.name, row.id);
        tx.put(table.name, written);
      },
      patch: (table, id, fields) => {
        const row = this.visibleRow(tx, table.name, id);
        if (!row) return;
        raise(table, id, row);
        if (reached.has(keyOf(table.name, id))) return;
        touch(table.name, id);
        tx.patch(table.name, id, encodeWritten(table, fields));
      },
      remove: (table, id) => {
        raise(table, id, this.visibleRow(tx, table.name, id));
        if (reached.has(keyOf(table.name, id))) return;
        touch(table.name, id);
        removed.add(keyOf(table.name, id));
        tx.remove(table.name, id);
      },
    };
    tx.read('SAVEPOINT write_apply');
    try {
      mutator.apply(edit, write);
    } catch (error) {
      tx.read('ROLLBACK TO write_apply');
      tx.read('RELEASE write_apply');
      this.applied.delete(write.id);
      reportApplyFailed(write, error);
      return;
    }
    tx.read('RELEASE write_apply');
    mine.forEach(key => touched.add(key));
    this.applied.set(write.id, { raised, removed });
  }
}

/**
 * A write the rows could not show: it is still sent, and the failure counted
 * in `app_errors_total` under its operation.
 */
function reportApplyFailed(write: PendingWrite, error: unknown): void {
  errorService.reportError(error, {
    operation: `Apply ${write.operationName}`,
  });
}

/**
 * `held` with `incoming`'s columns over it, or null when `incoming` is older:
 * a row the server numbered newer is never replaced by an older copy.
 */
function merge(
  held: SqlRow | null,
  incoming: Readonly<Record<string, SqlValue>>,
  id: string,
): Record<string, SqlValue> | null {
  const heldVersion = held?.version;
  const incomingVersion = incoming.version;
  if (
    typeof heldVersion === 'number' &&
    typeof incomingVersion === 'number' &&
    incomingVersion < heldVersion
  ) {
    return null;
  }
  return { ...(held ?? {}), ...incoming, id };
}
