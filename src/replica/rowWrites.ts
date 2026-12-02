import type { OperationVariables } from '@apollo/client';
import type { SqlRow, SqlValue } from '#platform/ports';
import type {
  CaptureContext,
  LocalEffects,
} from '#apollo/pendingWrites/localEffects';
import type { LocalInputs, PendingWrite } from '#apollo/pendingWrites/types';
import { errorService } from '#services/errorService';
import { isRecord } from '#utils/isRecord';
import { markDuration } from '#utils/measureMarks';
import type { RowStore, RowWriter } from './rowStore';
import {
  absentFieldsOf,
  decodeRow,
  encodeColumns,
  encodeRow,
  type RowTable,
} from './rowTables';

/**
 * What a mutator changes rows through: in each table's GraphQL shape, as a
 * document answers it. Every row it touches is shadowed first, so the server's
 * copy is kept until the write is answered.
 */
export interface RowEdit {
  read<TRow>(table: RowTable<TRow, unknown>, id: string): TRow | null;
  /** Rows of `table` that `where` selects, with `params` bound. */
  select<TRow>(
    table: RowTable<TRow, unknown>,
    where: string,
    params?: readonly SqlValue[],
  ): TRow[];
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

/**
 * One operation's change on the device, the row store's counterpart of a
 * `LocalWrite`'s `apply` and `capture`. `apply` runs again over the server's
 * newer rows, so it gives the same result from the same variables, inputs and
 * rows; `capture` runs once, as the write is made.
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
   * The inputs `capture` fills. A write restored without one was made before
   * the replica bound its operation, and is captured again as it is restored.
   */
  captures?: readonly (keyof TInputs & string)[];
  /**
   * What the answer does not state, as the server now holds it: rows (whole or
   * some of their columns) landed as the server's once the answer has landed,
   * as a `LocalWrite`'s `commit` writes what its answer leaves out.
   */
  commit?: (
    read: RowRead,
    write: PendingWrite<TInputs>,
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
  captures?: readonly string[];
  commit?(read: RowRead, write: PendingWrite): readonly ServerRow[];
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

export interface ServerChange {
  rows?: readonly ServerRow[];
  removed?: readonly { table: string; id: string }[];
  /**
   * When the read that carried these rows was sent. A row read before a
   * removal the person made is not brought back by it.
   */
  readAt?: number;
  /** More to write in the same transaction, such as a scope's position. */
  also?: (tx: RowWriter) => void;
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
  /** The rows each write's last apply took away; its confirm removes them. */
  private readonly removedBy = new Map<string, ReadonlySet<string>>();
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
    // No read sent a day ago is still on its way.
    store.transaction(tx =>
      tx.read('DELETE FROM row_tombstone WHERE removed_at < ?', [
        Date.now() - TOMBSTONE_LIFETIME_MS,
      ]),
    );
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

  /** The server has it: its answer lands, and the write's change goes. */
  confirm(id: string, data?: unknown): void {
    const answered = this.get(id);
    const named = answered
      ? this.mutators[answered.operationName]?.removes?.(answered) ?? []
      : [];
    const removed = uniqueKeys([
      ...named,
      ...[...(this.removedBy.get(id) ?? [])].map(rowKeyOf),
    ]);
    const next = this.writes.filter(write => write.id !== id);
    const landed = this.rowsIn(data);
    this.store.transaction(tx => {
      this.landRows(tx, landed, removed);
      const settled = answered
        ? this.mutators[answered.operationName]?.commit?.(
            this.reader(tx),
            answered,
          ) ?? []
        : [];
      if (settled.length > 0) this.landRows(tx, settled, []);
      const removedAt = Date.now();
      for (const { table, id: rowId } of removed) {
        tx.read(
          'INSERT OR REPLACE INTO row_tombstone (table_name, id, removed_at) VALUES (?, ?, ?)',
          [table, rowId, removedAt],
        );
      }
      this.rebuild(tx, next);
    });
    this.writes = next;
    this.removedBy.delete(id);
    this.noteAnswered(landed);
  }

  private noteAnswered(rows: readonly ServerRow[]): void {
    const now = Date.now();
    for (const [key, at] of this.answeredAt) {
      if (at < now - TOMBSTONE_LIFETIME_MS) this.answeredAt.delete(key);
    }
    for (const { table, row } of rows) {
      this.answeredAt.set(keyOf(table, row.id), now);
    }
  }

  /** The server refused it for good: the rows end on the server's copy. */
  refuse(id: string): void {
    this.drop(id);
  }

  /** Refused, superseded or withdrawn: the rows end on the server's copy. */
  drop(id: string): void {
    if (!this.holds(id)) return;
    this.replaceWrites(this.writes.filter(write => write.id !== id));
  }

  /** Writes a stored queue carries, over whatever rows the store holds. */
  restore(writes: readonly PendingWrite[]): void {
    const restoring = performance.now();
    this.replaceWrites([...writes]);
    markDuration(
      `replicaRestore ${writes.length} pending`,
      performance.now() - restoring,
    );
  }

  /** Writes sent back by the person: they show again, after the rest. */
  reopen(writes: readonly PendingWrite[]): void {
    this.replaceWrites([...this.writes, ...writes]);
  }

  /** What the write reads as it is made, such as the row the person saw. */
  capture(
    operationName: string,
    variables: OperationVariables,
    context: CaptureContext,
  ): LocalInputs {
    const mutator = this.mutators[operationName];
    if (!mutator?.capture) return {};
    let captured: LocalInputs = {};
    this.store.transaction(tx => {
      captured = mutator.capture?.(this.reader(tx), variables, context) ?? {};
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
      const shadowed = this.landRows(
        tx,
        change.rows ?? [],
        change.removed ?? [],
        change.readAt,
      );
      change.also?.(tx);
      // A write restored before its rows arrived shows once they land.
      if (shadowed || this.writes.length > 0) this.rebuild(tx);
    });
  }

  /**
   * A read's answer from outside the feed refreshes the rows the store holds
   * and adds none, as no read selects a table's whole row. A nested object
   * merges into the held one for the same reason.
   */
  refresh(data: unknown): void {
    this.store.transaction(tx => {
      const rows: ServerRow[] = [];
      for (const { table, row } of this.rowsIn(data)) {
        const shadow = this.shadowOf(tx, table, row.id);
        const held = shadow ? shadow.row : this.visibleRow(tx, table, row.id);
        if (!held) continue;
        const known = decodeRow(this.tableNamed(table), held);
        // The same row by its key: each field merges on its own. A field the
        // store never held stays empty, not its type's default written back.
        const absent: ReadonlySet<string> = isRecord(known)
          ? absentFieldsOf(known)
          : new Set();
        const merged: Record<string, unknown> = isRecord(known)
          ? Object.fromEntries(
              Object.entries(known).filter(([key]) => !absent.has(key)),
            )
          : {};
        for (const [key, value] of Object.entries(row)) {
          merged[key] = mergeDeep(merged[key], value);
        }
        rows.push({ table, row: { ...merged, id: row.id } });
      }
      if (rows.length === 0) return;
      const shadowed = this.landRows(tx, rows, []);
      if (shadowed || this.writes.length > 0) this.rebuild(tx);
    });
  }

  /** The table rows an answer carries, wherever they sit in it. */
  private rowsIn(data: unknown): ServerRow[] {
    const found: ServerRow[] = [];
    const visit = (value: unknown) => {
      if (Array.isArray(value)) {
        value.forEach(visit);
        return;
      }
      if (!isRecord(value)) return;
      const { __typename: typename, id } = value;
      const table =
        typeof typename === 'string' ? this.byTypename.get(typename) : null;
      if (table && typeof id === 'string') {
        found.push({ table: table.name, row: { ...value, id } });
      }
      Object.values(value).forEach(visit);
    };
    visit(data);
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
      const encoded = encodeColumns(this.tableNamed(table), row);
      const shadow = this.shadowOf(tx, table, row.id);
      if (shadow) {
        shadowed = true;
        const merged = merge(shadow.row, encoded, row.id);
        if (merged) this.writeShadow(tx, table, row.id, merged);
        continue;
      }
      const held = this.visibleRow(tx, table, row.id);
      const merged = merge(held, encoded, row.id);
      if (merged) tx.put(table, { ...merged, id: row.id });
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

  /** The writes become `next`, shown over the server's rows once they commit. */
  private replaceWrites(next: PendingWrite[]): void {
    this.store.transaction(tx => this.rebuild(tx, next));
    this.writes = next;
    const kept = new Set(next.map(write => write.id));
    for (const id of this.removedBy.keys()) {
      if (!kept.has(id)) this.removedBy.delete(id);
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
      select: (table, where, params = []) =>
        tx
          .read(`SELECT * FROM ${table.name} WHERE ${where}`, params)
          .map(row => decodeRow(table, row)),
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
    const removing = new Set<string>();
    const touch = (table: string, id: string) => {
      const key = keyOf(table, id);
      if (touched.has(key) || mine.has(key)) return;
      mine.add(key);
      if (!this.shadowOf(tx, table, id)) {
        this.writeShadow(tx, table, id, this.visibleRow(tx, table, id));
      }
    };
    const edit: RowEdit = {
      ...this.reader(tx),
      put: (table, row) => {
        touch(table.name, row.id);
        tx.put(table.name, encodeRow(table, row));
      },
      patch: (table, id, fields) => {
        if (!this.visibleRow(tx, table.name, id)) return;
        touch(table.name, id);
        tx.patch(table.name, id, encodeColumns(table, fields));
      },
      remove: (table, id) => {
        touch(table.name, id);
        removing.add(keyOf(table.name, id));
        tx.remove(table.name, id);
      },
    };
    tx.read('SAVEPOINT write_apply');
    try {
      mutator.apply(edit, write);
    } catch (error) {
      tx.read('ROLLBACK TO write_apply');
      tx.read('RELEASE write_apply');
      reportApplyFailed(write, error);
      return;
    }
    tx.read('RELEASE write_apply');
    mine.forEach(key => touched.add(key));
    this.removedBy.set(write.id, removing);
  }
}

/**
 * A write the rows could not show: it is still sent, and the failure counted
 * in `app_errors_total` under its operation, as a layer's failed apply is.
 */
function reportApplyFailed(write: PendingWrite, error: unknown): void {
  errorService.reportError(error, {
    operation: `Apply ${write.operationName}`,
  });
}

/**
 * `incoming` over `held`: the same nested object merged; a list, or an object
 * for another entity, taken whole, as Apollo keys a nested entity by its id.
 */
function mergeDeep(held: unknown, incoming: unknown): unknown {
  if (
    Array.isArray(incoming) ||
    Array.isArray(held) ||
    !isRecord(held) ||
    !isRecord(incoming) ||
    held.__typename !== incoming.__typename ||
    held.id !== incoming.id
  ) {
    return incoming;
  }
  const merged: Record<string, unknown> = { ...held };
  for (const [key, value] of Object.entries(incoming)) {
    merged[key] = mergeDeep(held[key], value);
  }
  return merged;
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
