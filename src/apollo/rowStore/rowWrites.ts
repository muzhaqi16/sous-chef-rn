import type { ApolloCache, OperationVariables } from '@apollo/client';
import type { SqlRow, SqlValue } from '#platform/ports';
import type { LocalInputs, PendingWrite } from '#apollo/pendingWrites/types';
import { isRecord } from '#utils/isRecord';
import type { RowStore, RowWriter } from './rowStore';
import {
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
  read<TRow>(table: RowTable<TRow>, id: string): TRow | null;
  /** Rows of `table` that `where` selects, with `params` bound. */
  select<TRow>(
    table: RowTable<TRow>,
    where: string,
    params?: readonly SqlValue[],
  ): TRow[];
  put<TRow>(
    table: RowTable<TRow>,
    row: Readonly<Record<string, unknown>> & { id: string },
  ): void;
  patch<TRow>(
    table: RowTable<TRow>,
    id: string,
    fields: Readonly<Record<string, unknown>>,
  ): void;
  remove<TRow>(table: RowTable<TRow>, id: string): void;
}

/** What a mutator reads before its write is made. */
export type RowRead = Pick<RowEdit, 'read' | 'select'>;

/**
 * One operation's change on the device, the row store's counterpart of a
 * `LocalWrite`'s `apply` and `capture`. `apply` runs again over the server's
 * newer rows, so it gives the same result from the same variables, inputs and
 * rows; `capture` runs once, as the write is made.
 */
/**
 * What a write is made with besides the rows: the caller's inputs, and the
 * client's cache for reference data the row store does not hold.
 */
export interface CaptureContext<TInputs extends LocalInputs = LocalInputs> {
  given: Partial<TInputs>;
  reference: ApolloCache;
}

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
   */
  removes?: (write: PendingWrite<TInputs>) => readonly RowKey[];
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
  /** More to write in the same transaction, such as a scope's position. */
  also?: (tx: RowWriter) => void;
}

const keyOf = (table: string, id: string) => `${table}\u0000${id}`;

/**
 * The writes the row store shows ahead of the server, and the server's rows
 * under them. A written row keeps the server's copy in `row_shadow` (`NULL`
 * where the server holds no such row) until no pending write touches it. A
 * server row for a shadowed row lands in its shadow, and the writes run again
 * over it.
 */
export class RowWrites {
  private writes: PendingWrite[] = [];
  private readonly byName = new Map<string, RowTable<unknown>>();
  private readonly byTypename = new Map<string, RowTable<unknown>>();

  constructor(
    private readonly store: RowStore,
    tables: readonly RowTable<unknown>[],
    private readonly mutators: RowMutatorTable,
  ) {
    for (const table of tables) {
      this.byName.set(table.name, table);
      this.byTypename.set(table.typename, table);
    }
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

  /** A new write: it shows at once, over the writes before it. */
  begin(write: PendingWrite): void {
    this.writes = [...this.writes, write];
    this.store.transaction(tx => {
      this.apply(tx, write, new Set());
    });
  }

  /** The server has it: its answer lands, and the write's change goes. */
  confirm(id: string, data?: unknown): void {
    const answered = this.get(id);
    const removed = answered
      ? this.mutators[answered.operationName]?.removes?.(answered) ?? []
      : [];
    this.store.transaction(tx => {
      this.landRows(tx, this.rowsIn(data), removed);
      this.writes = this.writes.filter(write => write.id !== id);
      this.rebuild(tx);
    });
  }

  /** Refused, superseded or withdrawn: the rows end on the server's copy. */
  drop(id: string): void {
    if (!this.holds(id)) return;
    this.writes = this.writes.filter(write => write.id !== id);
    this.store.transaction(tx => this.rebuild(tx));
  }

  /** Writes a stored queue carries, over whatever rows the store holds. */
  restore(writes: readonly PendingWrite[]): void {
    this.writes = [...writes];
    this.store.transaction(tx => this.rebuild(tx));
  }

  /** Writes sent back by the person: they show again, after the rest. */
  reopen(writes: readonly PendingWrite[]): void {
    this.writes = [...this.writes, ...writes];
    this.store.transaction(tx => this.rebuild(tx));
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
    this.writes = this.writes.map(write =>
      write.id === id
        ? { ...write, inputs: { ...write.inputs, ...inputs } }
        : write,
    );
    this.store.transaction(tx => this.rebuild(tx));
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
    this.writes = this.writes
      .filter(write => !gone.includes(write.id))
      .map(write => ({
        ...write,
        variables: carried.get(write.id) ?? write.variables,
      }));
    this.store.transaction(tx => this.rebuild(tx));
  }

  /** Rewrites each write's variables, as a merged create moves its followers. */
  mapVariables(move: (write: PendingWrite) => OperationVariables): void {
    this.writes = this.writes.map(write => ({
      ...write,
      variables: move(write),
    }));
    this.store.transaction(tx => this.rebuild(tx));
  }

  clear(): void {
    this.writes = [];
    this.store.transaction(tx => this.rebuild(tx));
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
      );
      change.also?.(tx);
      if (shadowed) this.rebuild(tx);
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
        // The same row by its key: each field merges on its own.
        const merged: Record<string, unknown> = isRecord(known)
          ? { ...known }
          : {};
        for (const [key, value] of Object.entries(row)) {
          merged[key] = mergeDeep(merged[key], value);
        }
        rows.push({ table, row: { ...merged, id: row.id } });
      }
      if (rows.length > 0 && this.landRows(tx, rows, [])) this.rebuild(tx);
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

  private tableNamed(name: string): RowTable<unknown> {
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
  ): boolean {
    let shadowed = false;
    for (const { table, row } of rows) {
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
  private rebuild(tx: RowWriter): void {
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
    for (const write of this.writes) this.apply(tx, write, touched);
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

  private apply(tx: RowWriter, write: PendingWrite, touched: Set<string>) {
    const mutator = this.mutators[write.operationName];
    if (!mutator) return;
    const touch = (table: string, id: string) => {
      const key = keyOf(table, id);
      if (touched.has(key)) return;
      touched.add(key);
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
        tx.remove(table.name, id);
      },
    };
    mutator.apply(edit, write);
  }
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
