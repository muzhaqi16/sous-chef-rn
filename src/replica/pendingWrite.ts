import type { ApolloCache, OperationVariables } from '@apollo/client';
import type { DocumentNode } from 'graphql';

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

/**
 * `held` with `reopened` among them, each right behind the last one the queue
 * sends before it, so a later change still shows over it. One the queue does not
 * hold goes last.
 */
export function inSendOrder(
  held: readonly PendingWrite[],
  reopened: readonly PendingWrite[],
  sendOrder: readonly string[],
): PendingWrite[] {
  const ordered = [...held];
  for (const write of reopened) {
    const at = sendOrder.indexOf(write.id);
    const before = new Set(sendOrder.slice(0, at));
    const behind =
      at < 0
        ? ordered.length
        : ordered.reduce(
            (last, { id }, i) => (before.has(id) ? i + 1 : last),
            0,
          );
    ordered.splice(behind, 0, write);
  }
  return ordered;
}

/**
 * What a write is made with besides the rows: the caller's inputs, and Apollo's
 * cache, the online tier a create reads the entities it names from (a catalog
 * item, a unit, a user's profile).
 */
export interface CaptureSource<TInputs extends LocalInputs = LocalInputs> {
  given: Partial<TInputs>;
  cache: ApolloCache;
}

/** A write's source, and whether this phone settles it with no server to ask. */
export interface CaptureContext<TInputs extends LocalInputs = LocalInputs>
  extends CaptureSource<TInputs> {
  /** The rows are only on this phone, so the write works out what the server would. */
  ownsRows: boolean;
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
    context: CaptureSource,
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
  /** The ids of the rows whose versions the write raises, as last applied. */
  raisedBy(id: string): readonly string[];
  /** Writes to send after all: each shows again in its place in `sendOrder`. */
  reopen(writes: readonly PendingWrite[], sendOrder: readonly string[]): void;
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
