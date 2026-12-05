import type { TypedDocumentNode } from '@apollo/client';
import type { useFragment } from '@apollo/client/react';
import {
  PANTRY_ITEM_BATCH_TABLE,
  PANTRY_ITEM_TABLE,
} from '#entities/pantryItem/pantryRows.generated';
import { useRowFragment } from '#replica/useRowFragment';

interface ByIdOptions<TData> {
  fragment: TypedDocumentNode<TData>;
  fragmentName: string;
  id: string | null;
}

/** A stack read by its own fragment, from Apollo's cache or the replica's row. */
export const useStackFragment = <TData>(
  options: ByIdOptions<TData>,
): useFragment.Result<TData> => useRowFragment(PANTRY_ITEM_TABLE, options);

/** A batch read by its own fragment, from Apollo's cache or the replica's row. */
export const useBatchFragment = <TData>(
  options: ByIdOptions<TData>,
): useFragment.Result<TData> =>
  useRowFragment(PANTRY_ITEM_BATCH_TABLE, options);
