import type { OperationVariables, TypedDocumentNode } from '@apollo/client';
import { requireApolloClient } from '#apollo/clientRegistry';
import { operationNameOf } from '#apollo/utils/documentOperation';
import type { SqlRow } from '#platform/ports';
import { decodeRow, type RowTable } from '#replica/rowTables';
import type { PhoneMadeTable } from '#replica/tableShapes.generated';

/** Which account receives the phone's rows: a new one takes its settings too. */
export type UploadAccount = 'new' | 'existing';

/** A row by its table's name and its id, as an upload names what it sent or refused. */
export interface UploadedRowRef {
  table: string;
  id: string;
}

/** What a send answered: the payload, else the error it failed with. */
export interface UploadAnswer {
  data?: unknown;
  error?: unknown;
  /** The account already holds what the send would state: nothing was sent. */
  settled?: true;
}

/** One mutation a row is sent as; its pair stays typed inside `run`. */
export interface UploadSend {
  operation: string;
  run(context: Record<string, unknown>): Promise<UploadAnswer>;
}

export interface UploadContext {
  account: UploadAccount;
  /** Every row of `table` the phone holds, for a create that carries them. */
  rowsOf<TRow>(table: RowTable<TRow, unknown>): readonly TRow[];
}

interface TableUploadSpec<TRow> {
  /** The tables whose rows this table's rows name, sent first. */
  after: readonly PhoneMadeTable[];
  /** The mutations that put the row in the account; none to leave it out. */
  sends(row: TRow, context: UploadContext): readonly UploadSend[];
  /** What the row states once every table is sent: a state its children come before. */
  finish?(row: TRow): readonly UploadSend[];
  /** The rows this row names: refused, they keep it from being sent. */
  needs?(row: TRow): readonly UploadedRowRef[];
  /** The row this one is a part of: refused, it is named for them both. */
  partOf?(row: TRow): UploadedRowRef;
  /** What the person calls the row, should it not be added; empty when it has no name. */
  label(row: TRow, context: UploadContext): string;
}

/** A table's upload, its row type held inside it. */
export interface TableUpload {
  kind: 'sent';
  table: RowTable<unknown, unknown>;
  after: readonly PhoneMadeTable[];
  sends(row: SqlRow, context: UploadContext): readonly UploadSend[];
  finish(row: SqlRow): readonly UploadSend[];
  needs(row: SqlRow): readonly UploadedRowRef[];
  partOf(row: SqlRow): UploadedRowRef | null;
  label(row: SqlRow, context: UploadContext): string;
}

/** A table the upload leaves out, and why no account needs its rows. */
export interface TableLeftOut {
  kind: 'leftOut';
  why: string;
}

/** Each feature's part: the phone-made tables it sends or leaves out. */
export type DeviceUploads = {
  readonly [T in PhoneMadeTable]?: TableUpload | TableLeftOut;
};

/** Every phone-made table, sent or left out: a new table fails to compile until named. */
export type AllDeviceUploads = {
  readonly [T in PhoneMadeTable]: TableUpload | TableLeftOut;
};

/** `table`'s upload: `spec` reads its rows as the table's row type. */
export function uploadOf<TRow>(
  table: RowTable<TRow, unknown>,
  spec: TableUploadSpec<TRow>,
): TableUpload {
  const read = (row: SqlRow): TRow => decodeRow(table, row);
  return {
    kind: 'sent',
    table,
    after: spec.after,
    sends: (row, context) => spec.sends(read(row), context),
    finish: row => spec.finish?.(read(row)) ?? [],
    needs: row => spec.needs?.(read(row)) ?? [],
    partOf: row => spec.partOf?.(read(row)) ?? null,
    label: (row, context) => spec.label(read(row), context),
  };
}

export const leftOut = (why: string): TableLeftOut => ({
  kind: 'leftOut',
  why,
});

/** A mutation an upload sends, with nothing cached: the feed reads the account after. */
export function sendOf<TData, TVariables extends OperationVariables>(
  document: TypedDocumentNode<TData, TVariables>,
  variables: TVariables,
): UploadSend {
  return {
    operation: operationNameOf(document),
    run: context =>
      requireApolloClient().mutate({
        mutation: document,
        variables,
        fetchPolicy: 'no-cache',
        errorPolicy: 'all',
        context,
      }),
  };
}

/** The account's copy of a row, read raw so it lands nowhere on the phone. */
export type HeldRead<THeld> = () => Promise<{ data?: THeld; error?: unknown }>;

/**
 * A mutation stating a row's state at the version the account holds it,
 * read first; none is sent when `variablesOf` finds the state already held.
 */
export function sendAtHeldVersion<
  THeld,
  TData,
  TVariables extends OperationVariables,
>(
  read: HeldRead<THeld>,
  document: TypedDocumentNode<TData, TVariables>,
  variablesOf: (held: THeld) => TVariables | null,
): UploadSend {
  return {
    operation: operationNameOf(document),
    run: async context => {
      const { data, error } = await read();
      if (!data) return { error: error ?? new Error('The read had no answer') };
      const variables = variablesOf(data);
      if (!variables) return { settled: true };
      return requireApolloClient().mutate({
        mutation: document,
        variables,
        fetchPolicy: 'no-cache',
        errorPolicy: 'all',
        context,
      });
    },
  };
}
