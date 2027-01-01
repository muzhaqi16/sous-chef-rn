import type { OperationVariables, TypedDocumentNode } from '@apollo/client';
import type { DocumentNode } from 'graphql';
import type { LocalInputs, PendingWrite } from '#replica/pendingWrite';
import type { Typename } from '#apollo/utils/entityKey';
import type { RowFields } from './conflictRead';

/**
 * The row a write's input names, where it is not `input.id` as a
 * `Create|Update|Delete<Type>Input` names it.
 */
export interface WriteSubject {
  /** The input field naming it; a list names one row per entry. */
  key?: string;
  /** The field naming each listed entry's row; `id` unless stated. */
  rowKey?: string;
  /**
   * The device mints it, as it does a `Create*Input.id`. A choice's name says
   * that each listed entry is an `@oneOf`, holding its row's fields under the
   * choice it states, and that this one mints.
   */
  mints?: true | string;
  /**
   * The write deletes it, as a `Delete*Input` does, in place of the unsent
   * writes to it; `afterChanges` for one that goes behind them, as it states
   * what they leave.
   */
  deletes?: true | 'afterChanges';
  /** Whose version the input states, where not its own: the row `orderedBy` names. */
  versionOf?: 'orderedBy';
  /**
   * The input field listing the rows' versions, where the list names them by id
   * alone. The server refuses a write with one for a row it does not name.
   */
  versions?: string;
}

/**
 * A write the server refused for good, as it went out: a store a check-in
 * waited for is in these variables, not in those it was first shown with.
 */
export interface Refusal {
  variables: OperationVariables;
  /** The input it was refused on, where the server named one. */
  field?: string;
}

/** Settles what a refused write left beyond its rows. */
export type RefusalSettler = (refusal: Refusal) => void;

/**
 * How the queue holds one operation's write: what it stays in order behind,
 * how a stale or refused one settles, and how a resend converges. What it
 * changes on the device is its row mutator's (`defineRowWrite`). Members are
 * properties, not methods, so a write's inputs are checked strictly where it
 * is bound.
 */
export interface LocalWrite<TInputs extends LocalInputs = LocalInputs> {
  /** What the queue reads as the write's row, where the input's name does not say. */
  subject?: WriteSubject;
  /**
   * What the write stays in order behind, on its way and in the queue, when it
   * changes something its input names no row for, such as a list answered
   * whole. Else its subject orders it.
   */
  orderedBy?: (write: PendingWrite<TInputs>) => string | undefined;
  /**
   * The rows it makes that its input names nowhere, such as the meals of a
   * copied plan: a later write naming one waits for this, as for its subject.
   */
  makes?: (inputs: TInputs) => readonly string[];
  /**
   * The rows its result turns on that its input names nowhere, such as the
   * lines of a list it moves: an earlier write on one goes first, whatever
   * becomes of it.
   */
  reads?: (inputs: TInputs) => readonly string[];
  /**
   * The writes whose result this one carries on at the server: one refused on a
   * row this names takes this, or a batch's elements naming the row, with it
   * unsent. One made since the refusal is the person's answer to it, and goes.
   */
  restsOn?: readonly DocumentNode[];
  /** False when a refusal hands it back to a retry of its own, so none holds it. */
  recoverable?: false;
  /**
   * Whether a refusal is an answer the write asks for, such as a delete meant
   * only for an empty list: its rows go back, with nothing said or kept. Its
   * `code` is the queue's (`QueueError`), a refusal's typename.
   */
  isAnswer?: (variables: OperationVariables, code: string) => boolean;
  /** How a stale write learns what became of it; absent, the person decides. */
  conflict?: ConflictRead<TInputs>;
  /**
   * Changes one row and needs nothing from its answer, so a pull confirming
   * that row settles it: the page has already put the row where the server has
   * it. Off, a confirmed write replays and converges, which costs only a send.
   */
  settlesFromFeed?: true;
  /**
   * For a write whose last value stands: what an unsent write of the same
   * operation, queued before this one, still sends. The earlier write itself
   * when this one replaces none of it; null when it replaces all of it.
   */
  narrowsEarlier?: (
    earlier: WriteBody<TInputs>,
    later: OperationVariables,
  ) => WriteBody<TInputs> | null;
}

/** What a queued write sends, and what it shows until the server has it. */
export type WriteBody<TInputs extends LocalInputs = LocalInputs> = Pick<
  PendingWrite<TInputs>,
  'variables' | 'inputs'
>;

/** The row a stale write is compared with, on the device and on the server. */
export interface ConflictRead<TInputs extends LocalInputs = LocalInputs> {
  typename: Typename;
  /** Asks the server for the row, by `id`: its one root field is the row. */
  query: DocumentNode;
  /** What the write changed, by the names `row` states it under. */
  changed: (inputs: TInputs, row: RowFields) => RowFields;
  /**
   * The server's row to compare, where a write changes more than its fields. A
   * method, so its row can be typed as `query` states it.
   */
  compared?(row: RowFields): RowFields;
}

/** Where a conflict's row is read from, which is all the kernel asks of it. */
export type ConflictRow = Pick<ConflictRead, 'typename' | 'query'>;

/**
 * A write as the kernel holds it, whatever its inputs. Its members are methods,
 * which TypeScript checks bivariantly, so every bound `LocalWrite` fits here
 * with no cast; its binding typed the inputs when it was sent.
 */
export interface RegisteredWrite {
  subject?: WriteSubject;
  orderedBy?(write: PendingWrite): string | undefined;
  makes?(inputs: LocalInputs): readonly string[];
  reads?(inputs: LocalInputs): readonly string[];
  restsOn?: readonly DocumentNode[];
  recoverable?: false;
  isAnswer?(variables: OperationVariables, code: string): boolean;
  conflict?: RegisteredConflict;
  settlesFromFeed?: true;
  narrowsEarlier?(
    earlier: WriteBody,
    later: OperationVariables,
  ): WriteBody | null;
}

/** A conflict read as the kernel holds it, whatever its inputs. */
export interface RegisteredConflict extends ConflictRow {
  changed(inputs: LocalInputs, row: RowFields): RowFields;
  compared?(row: RowFields): RowFields;
}

export type LocalWriteTable = Record<string, RegisteredWrite>;

/**
 * A document bound to the local write it sends as. A sender holds the binding,
 * so its variables, inputs and answer are all checked against the one write.
 */
export interface LocalWriteBinding<
  TData,
  TVariables extends OperationVariables,
  TInputs extends LocalInputs,
> {
  readonly document: TypedDocumentNode<TData, TVariables>;
  readonly write: LocalWrite<TInputs>;
}
