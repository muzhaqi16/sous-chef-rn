import type { OperationVariables, TypedDocumentNode } from '@apollo/client';
import type { LocalInputs, LocalWrite, LocalWriteBinding } from './types';

/** Binds a document to the local write it sends as; does nothing at runtime. */
export const bindLocalWrite = <
  TData,
  TVariables extends OperationVariables,
  TInputs extends LocalInputs,
>(
  document: TypedDocumentNode<TData, TVariables>,
  write: LocalWrite<TInputs>,
): LocalWriteBinding<TData, TVariables, TInputs> => ({ document, write });

/** What the queue reads of a write the local replica alone shows. */
type ReplicaHeld<TInputs extends LocalInputs> = Omit<
  LocalWrite<TInputs>,
  'capture' | 'apply' | 'commit' | 'refused' | 'online'
>;

// Where the replica did not open, nothing holds its scopes: the write shows
// nowhere and waits in the queue alone.
const showsNowhere = (): void => undefined;

/**
 * A write whose change only the replica's mutator makes (`ROW_MUTATORS`): it
 * changes nothing in Apollo's cache. `TInputs` is what its sender passes.
 */
export const replicaOnly = <TInputs extends LocalInputs = LocalInputs>(
  write: ReplicaHeld<TInputs> = {},
): LocalWrite<TInputs> => ({ ...write, apply: showsNowhere });
