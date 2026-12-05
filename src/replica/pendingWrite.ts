import type { OperationVariables } from '@apollo/client';
import type { DocumentNode } from 'graphql';
import type { CompletedEntity, LocalEntity } from './localEntity';

/** What a write read outside its variables when made. Queued with it, so JSON. */
export type LocalInputs = Readonly<Record<string, unknown>>;

/** A change the server has not taken yet. */
export interface PendingWrite<TInputs extends LocalInputs = LocalInputs> {
  id: string;
  operationName: string;
  document: DocumentNode;
  variables: OperationVariables;
  inputs: TInputs;
}

/** Reference data a write reads as it is made, from the online tier. */
export interface ReferenceReader {
  /**
   * An entity a create makes, complete for its fragment: each field is what the
   * create knows, else what the online tier holds (a catalog item's image, a
   * user's profile), else its schema neutral. A row's snapshot of an online-only
   * entity is taken this way.
   */
  complete<TData>(entity: LocalEntity<TData>): CompletedEntity<TData>;
}

/** What a write is made with besides the rows: the caller's inputs and reference data. */
export interface CaptureContext<TInputs extends LocalInputs = LocalInputs> {
  given: Partial<TInputs>;
  reference: ReferenceReader;
}

/**
 * What holds a waiting write until the server has it: the local replica's
 * rows, or, before it opens, nothing that shows it. The queue reaches either
 * through `PendingWrites`, which hands each write to the one that binds it.
 */
export interface LocalEffects {
  /** Whether this store shows `operationName`'s writes. */
  binds(operationName: string): boolean;
  holds(id: string): boolean;
  get(id: string): PendingWrite | undefined;
  pending(): readonly PendingWrite[];
  /** What the write reads as it is made, such as the row the person saw. */
  capture(
    operationName: string,
    variables: OperationVariables,
    context: CaptureContext,
  ): LocalInputs;
  /** A new write: it shows at once, over the writes before it. */
  begin(write: PendingWrite): void;
  /** Inputs known only after the write was made. */
  amend(id: string, inputs: LocalInputs): void;
  /**
   * The server has it; `data` is its answer, undefined for a removal. `sentAt`
   * is when the request carrying it was sent.
   */
  confirm(id: string, data?: unknown, sentAt?: number): void;
  /** The server refused it for good. */
  refuse(id: string): void;
  /** Superseded or withdrawn: the screen ends on what is under it. */
  drop(id: string): void;
  /** Writes the person sent back: they show again. */
  reopen(writes: readonly PendingWrite[]): void;
  /** Rewrites each write's variables, as a merged create moves its followers. */
  mapVariables(move: (write: PendingWrite) => OperationVariables): void;
  /** The queue's view: these variables are what it will send, `gone` it let go. */
  follow(
    carried: ReadonlyMap<string, OperationVariables>,
    gone: readonly string[],
  ): void;
  /** The writes a stored queue carries, over data that shows none. */
  restore(writes: readonly PendingWrite[]): void;
  clear(): void;
}
