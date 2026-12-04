import type { OperationVariables, TypedDocumentNode } from '@apollo/client';
import type { DocumentNode } from 'graphql';
import type {
  RefusedRowsNarrower,
  ReplayReconciler,
} from '#apollo/offlineQueue/types';
import type { ReplayPreparer } from '#apollo/offlineQueue/replayPreparation';
import type {
  RegisteredRowMutator,
  RowMutator,
  RowMutatorTable,
} from '#replica/rowWrites';
import { operationNameOf } from '#apollo/utils/documentOperation';
import type { LocalWrite, LocalWriteBinding, RegisteredWrite } from './types';
import type { LocalInputs } from '#replica/pendingWrite';

/** The parts of a local write that change Apollo's cache. */
type ApolloPart = 'capture' | 'apply' | 'commit' | 'refused' | 'online';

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
  refusedRows?: RefusedRowsNarrower;
  /**
   * Overwrites the quantity a merged create combined, so moved onto the
   * surviving row it is withdrawn as a conflict: always, or only when its
   * input sets a quantity or unit. A delta (a usage, a restock) moves.
   */
  overwritesQuantity?: 'always' | 'whenSet';
}

/** Everything one write of a replica scope is, in one place. */
export interface RowWriteDeclaration<TInputs extends LocalInputs>
  extends Omit<LocalWrite<TInputs>, ApolloPart>,
    ReplayHooks {
  /** What the write changes in the replica's rows. */
  rows: RowMutator<TInputs>;
  /** What it still changes in Apollo's cache, for data held only there. */
  apollo?: Partial<Pick<LocalWrite<TInputs>, ApolloPart>>;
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

// Where the replica did not open, nothing holds its scopes: the write shows
// nowhere and waits in the queue alone.
const showsNowhere = (): void => undefined;

/** Declares a replica scope's write: its queue settings, rows and replay hooks. */
export const defineRowWrite = <
  TData,
  TVariables extends OperationVariables,
  TInputs extends LocalInputs,
>(
  document: TypedDocumentNode<TData, TVariables>,
  {
    rows,
    apollo,
    prepare,
    mergeReporter,
    settled,
    converged,
    gone,
    refusedRows,
    overwritesQuantity,
    ...queue
  }: RowWriteDeclaration<TInputs>,
): RowWrite<TData, TVariables, TInputs> => ({
  document,
  write: { ...queue, ...apollo, apply: apollo?.apply ?? showsNowhere },
  rows,
  replay: {
    prepare,
    mergeReporter,
    settled,
    converged,
    gone,
    refusedRows,
    overwritesQuantity,
  },
});

/** The row mutators of a list of row writes, by operation name. */
export const rowMutatorsOf = (
  writes: readonly RegisteredRowWrite[],
): RowMutatorTable =>
  Object.fromEntries(
    writes.map(({ document, rows }) => [operationNameOf(document), rows]),
  );
