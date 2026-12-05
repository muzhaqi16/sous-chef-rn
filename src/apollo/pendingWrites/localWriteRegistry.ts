import type { DocumentNode } from 'graphql';
import { byOperation } from '#apollo/utils/documentOperation';
import {
  FEATURE_LOCAL_WRITES,
  FEATURE_ROW_WRITES,
} from '#features/registry.data';
import type { RowMutatorTable } from '#replica/rowWrites';
import { rowMutatorsOf } from './defineRowWrite';
import { SHARED_ROW_WRITES } from './sharedWrites';
import type { LocalWriteTable, RegisteredWrite } from './types';

/**
 * Every local write, keyed by the operation its document declares: the
 * kernel's own over the shared documents, then each feature's. Derived from
 * the bindings, so a sender and the table name the same write.
 */
export const LOCAL_WRITES: LocalWriteTable = byOperation<RegisteredWrite>(
  [...SHARED_ROW_WRITES, ...FEATURE_LOCAL_WRITES, ...FEATURE_ROW_WRITES].map(
    ({ document, write }): readonly [DocumentNode, RegisteredWrite] => [
      document,
      write,
    ],
  ),
);

/** Every row mutator, keyed by operation, for the replica's one engine. */
export const ROW_MUTATORS: RowMutatorTable = rowMutatorsOf([
  ...SHARED_ROW_WRITES,
  ...FEATURE_ROW_WRITES,
]);
