import type { OperationVariables, TypedDocumentNode } from '@apollo/client';
import type { DocumentNode } from 'graphql';
import type {
  BatchNarrower,
  ReplayFollowUp,
  ReplayReconciler,
} from '#apollo/offlineQueue/types';
import type { ReplayPreparer } from '#apollo/offlineQueue/replayPreparation';
import type {
  RegisteredRowMutator,
  RowMutator,
  RowMutatorTable,
} from '#replica/rowWrites';
import { operationNameOf } from '#apollo/utils/documentOperation';
import type { QueueableMutationField } from '#graphql/generated/mutationDocuments.generated';
import type {
  LocalWrite,
  LocalWriteBinding,
  RefusalSettler,
  RegisteredWrite,
} from './types';
import type { LocalInputs } from '#replica/pendingWrite';
import type {
  NeverQueuedReference,
  ParentReferenceKey,
  SetApartIdKey,
  SubjectIdKey,
} from '#apollo/offlineQueue/queuedSubject';

/** The `*Id` keys of a write's variables, its input's fields and one level below. */
type IdKeysOf<T, Depth extends 0[]> = 0 extends 1 & T
  ? never
  : T extends readonly (infer E)[]
  ? IdKeysOf<E, Depth>
  : T extends object
  ? {
      [K in keyof T & string]-?:
        | (K extends `${string}Id` ? K : never)
        | (Depth extends [0, ...infer Rest extends 0[]]
            ? IdKeysOf<NonNullable<T[K]>, Rest>
            : never);
    }[keyof T & string]
  : never;

/** An `*Id` input the drain does not know what to do with. */
type UnclassifiedId<TVariables> = Exclude<
  IdKeysOf<TVariables, [0, 0]>,
  SubjectIdKey | ParentReferenceKey | SetApartIdKey | NeverQueuedReference
>;

/**
 * `unknown` while the drain knows each `*Id` a write sends: its own row, one it
 * sets apart, a parent an earlier queued write may mint (so it waits), or never
 * queued.
 */
type ClassifiedIds<TVariables> = [UnclassifiedId<TVariables>] extends [never]
  ? unknown
  : {
      readonly 'classify in queuedSubject.ts': UnclassifiedId<TVariables>;
    };

/** How the queue restates and settles a write's replay. */
export interface ReplayHooks {
  /** Restates a replay the queue sends without a `localFirst` opt-in. */
  prepare?: ReplayPreparer;
  /** A replay whose answer may name a row merged since it was queued. */
  mergeReporter?: ReplayReconciler;
  /** Settles what the answer settles beyond the write's rows. */
  settled?: ReplayReconciler;
  /** A replay an earlier send already committed. */
  converged?: ReplayReconciler;
  /** A replay a `NotFoundError` makes moot. */
  gone?: ReplayReconciler;
  /** A batch whose refused rows become a write of their own. */
  refusedRows?: BatchNarrower;
  /** What the answer leaves to send, which goes before what waits on its rows. */
  followUp?: ReplayFollowUp;
  /**
   * Overwrites the quantity a merged create combined, so moved onto the
   * surviving row it is withdrawn as a conflict: always, or only when its
   * input sets a quantity or unit. A delta (a usage, a restock) moves.
   */
  overwritesQuantity?: 'always' | 'whenSet';
  /**
   * The server refused the write for good: what it settles beyond the rows,
   * which go back to the server's copy by themselves.
   */
  refused?: RefusalSettler;
}

/** Everything one write of a replica scope is, in one place. */
export interface RowWriteDeclaration<TInputs extends LocalInputs>
  extends LocalWrite<TInputs>,
    ReplayHooks {
  /** What the write changes in the replica's rows. */
  rows: RowMutator<TInputs>;
}

/** A sender's binding, with the rows and replay hooks the kernel registers. */
export interface RowWrite<
  TData,
  TVariables extends OperationVariables,
  TInputs extends LocalInputs,
> extends LocalWriteBinding<TData, TVariables, TInputs> {
  readonly rows: RowMutator<TInputs>;
  readonly replay: ReplayHooks;
}

/** A row write as the kernel's list holds it, its types erased. */
export interface RegisteredRowWrite {
  readonly document: DocumentNode;
  readonly write: RegisteredWrite;
  readonly rows: RegisteredRowMutator;
  readonly replay: ReplayHooks;
}

/** A local write's answer: only fields the API lets a client queue (`offline-classes.json`). */
type QueueableAnswer<TData> = {
  [K in keyof TData]: K extends QueueableMutationField | '__typename'
    ? TData[K]
    : never;
};

/** Declares a replica scope's write: its queue settings, rows and replay hooks. */
export const defineRowWrite = <
  TData extends QueueableAnswer<TData>,
  TVariables extends OperationVariables,
  TInputs extends LocalInputs,
>(
  document: TypedDocumentNode<TData, TVariables> & ClassifiedIds<TVariables>,
  {
    rows,
    prepare,
    mergeReporter,
    settled,
    converged,
    gone,
    refusedRows,
    followUp,
    overwritesQuantity,
    refused,
    ...queue
  }: RowWriteDeclaration<TInputs>,
): RowWrite<TData, TVariables, TInputs> => ({
  document,
  write: queue,
  rows,
  replay: {
    prepare,
    mergeReporter,
    settled,
    converged,
    gone,
    refusedRows,
    followUp,
    overwritesQuantity,
    refused,
  },
});

/** The row mutators of a list of row writes, by operation name. */
export const rowMutatorsOf = (
  writes: readonly RegisteredRowWrite[],
): RowMutatorTable =>
  Object.fromEntries(
    writes.map(({ document, rows }) => [operationNameOf(document), rows]),
  );
