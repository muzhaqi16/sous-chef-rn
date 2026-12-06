import type { OperationVariables } from '@apollo/client';
import type { DocumentNode } from 'graphql';
import { byOperation } from '#apollo/utils/documentOperation';
import { FEATURE_ROW_WRITES } from '#features/registry.data';
import type { RowMutatorTable } from '#replica/rowWrites';
import { rowMutatorsOf, type RegisteredRowWrite } from './defineRowWrite';
import { SHARED_ROW_WRITES } from './sharedWrites';
import type { LocalWriteTable, RegisteredWrite } from './types';

const ROW_WRITES: readonly RegisteredRowWrite[] = [
  ...SHARED_ROW_WRITES,
  ...FEATURE_ROW_WRITES,
];

/**
 * Every local write, keyed by the operation its document declares: the
 * kernel's own over the shared documents, then each feature's. Derived from
 * the bindings, so a sender and the table name the same write.
 */
export const LOCAL_WRITES: LocalWriteTable = byOperation<RegisteredWrite>(
  ROW_WRITES.map(
    ({ document, write }): readonly [DocumentNode, RegisteredWrite] => [
      document,
      write,
    ],
  ),
);

/** Every row mutator, keyed by operation, for the replica's one engine. */
export const ROW_MUTATORS: RowMutatorTable = rowMutatorsOf(ROW_WRITES);

/** What each write settles beyond its rows when the server refuses it for good. */
export const REFUSED_WRITES: Readonly<
  Record<string, (variables: OperationVariables) => void>
> = byOperation(
  ROW_WRITES.flatMap(
    ({
      document,
      replay: { refused },
    }): (readonly [DocumentNode, (variables: OperationVariables) => void])[] =>
      refused ? [[document, refused]] : [],
  ),
);
