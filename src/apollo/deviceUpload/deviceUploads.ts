import type { OperationVariables, TypedDocumentNode } from '@apollo/client';
import { requireApolloClient } from '#apollo/clientRegistry';
import { operationNameOf } from '#apollo/utils/documentOperation';
import type { KeyUnder } from '#i18n';
import type { SqlRow } from '#platform/ports';
import { decodeRow, type RowTable } from '#replica/rowTables';
import type { PhoneMadeTable } from '#replica/tableShapes.generated';

/** Which account receives the phone's rows: a new one takes its settings too. */
export type UploadAccount = 'new' | 'existing';

/** A row by its table's name and its id, as an upload names what it sent or refused. */
export interface UploadedRowRef {
  table: PhoneMadeTable;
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
  /** The row a detail makes, where it is one of its own: refused, that row isn't added. */
  makes?: UploadedRowRef;
  /** `created` is what the row's create answered, the same on every resend. */
  run(
    context: Record<string, unknown>,
    created?: unknown,
  ): Promise<UploadAnswer>;
}

/** What puts a row in the account, and what is stated of it once it is there. */
export interface RowSends {
  /** The mutation that makes the row; null where none does. Refused, the row isn't added. */
  create: UploadSend | null;
  /** Each stands on its own: one refused keeps neither the row nor the others back. */
  details: readonly UploadSend[];
}

/** A row the upload leaves out. */
export const NOTHING_SENT: RowSends = { create: null, details: [] };

export interface UploadContext {
  account: UploadAccount;
  /** Every row of `table` the phone holds: a create may carry them, or name one. */
  rowsOf<TRow>(table: RowTable<TRow, unknown>): readonly TRow[];
  /** Whether the account holds a row sent earlier, with every detail of it. */
  isWhole(row: UploadedRowRef): boolean;
}

/** The kind of thing a table's row is, as the person calls it. */
export type UploadedKind = KeyUnder<'deviceUpload.kinds', 'common'>;

/** Why a detail stays on the phone, by its column or its path inside a JSON one. */
type LeavesOut<TRow> = Readonly<
  Partial<
    Record<(keyof TRow & string) | `${keyof TRow & string}.${string}`, string>
  >
>;

interface TableUploadSpec<TRow> {
  kindKey: UploadedKind;
  /** What isn't sent, why: `detailsAreSentOrExplained.test.ts` finds one in neither. */
  leavesOut: LeavesOut<TRow>;
  /** The tables whose rows this table's rows name, sent first. */
  after: readonly PhoneMadeTable[];
  sends(row: TRow, context: UploadContext): RowSends;
  /** The details a row states once every table is sent: a state its children come before. */
  finish?(row: TRow, context: UploadContext): readonly UploadSend[];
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
  kindKey: UploadedKind;
  leavesOut: Readonly<Record<string, string | undefined>>;
  table: RowTable<unknown, unknown>;
  after: readonly PhoneMadeTable[];
  sends(row: SqlRow, context: UploadContext): RowSends;
  finish(row: SqlRow, context: UploadContext): readonly UploadSend[];
  needs(row: SqlRow): readonly UploadedRowRef[];
  partOf(row: SqlRow): UploadedRowRef | null;
  label(row: SqlRow, context: UploadContext): string;
}

/** A table whose rows go inside another's create. */
interface TableSentInside {
  kind: 'sentInside';
  within: PhoneMadeTable;
  leavesOut: Readonly<Record<string, string | undefined>>;
  table: RowTable<unknown, unknown>;
}

/** A table the upload leaves out, and why no account needs its rows. */
export interface TableLeftOut {
  kind: 'leftOut';
  why: string;
}

type AnyTableUpload = TableUpload | TableSentInside | TableLeftOut;

/** Each feature's part: the phone-made tables it sends or leaves out. */
export type DeviceUploads = {
  readonly [T in PhoneMadeTable]?: AnyTableUpload;
};

/** Every phone-made table, sent or left out: a new table fails to compile until named. */
export type AllDeviceUploads = {
  readonly [T in PhoneMadeTable]: AnyTableUpload;
};

/** The row of `table` a row names, or none where it names none. */
export const rowNamed = (
  table: PhoneMadeTable,
  id: string | null | undefined,
): readonly UploadedRowRef[] => (id ? [{ table, id }] : []);

/** Whether `name` is a table of `uploads`: a stored position holds any text. */
export const isTableOf = (
  uploads: AllDeviceUploads,
  name: string,
): name is PhoneMadeTable => Object.hasOwn(uploads, name);

/** `table`'s upload: `spec` reads its rows as the table's row type. */
export function uploadOf<TRow>(
  table: RowTable<TRow, unknown>,
  spec: TableUploadSpec<TRow>,
): TableUpload {
  const read = (row: SqlRow): TRow => decodeRow(table, row);
  return {
    kind: 'sent',
    kindKey: spec.kindKey,
    leavesOut: spec.leavesOut,
    table,
    after: spec.after,
    sends: (row, context) => spec.sends(read(row), context),
    finish: (row, context) => spec.finish?.(read(row), context) ?? [],
    needs: row => spec.needs?.(read(row)) ?? [],
    partOf: row => spec.partOf?.(read(row)) ?? null,
    label: (row, context) => spec.label(read(row), context),
  };
}

/** `table`'s rows go inside the create of the `within` row they belong to. */
export const sentInside = <TRow>(
  table: RowTable<TRow, unknown>,
  within: PhoneMadeTable,
  leavesOut: LeavesOut<TRow>,
): TableSentInside => ({ kind: 'sentInside', within, leavesOut, table });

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

/** A detail of what the create answered; none is sent when that leaves nothing. */
export function sendAfterCreate<TData, TVariables extends OperationVariables>(
  document: TypedDocumentNode<TData, TVariables>,
  variablesOf: (created: unknown) => TVariables | null,
): UploadSend {
  return {
    operation: operationNameOf(document),
    run: (context, created) => {
      const variables = variablesOf(created);
      return variables
        ? sendOf(document, variables).run(context)
        : Promise.resolve({ settled: true });
    },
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
