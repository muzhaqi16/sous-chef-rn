import { errorService } from '#services/errorService';
import { useQuery, useFragment } from '@apollo/client/react';
import {
  GetItemForEditDocument,
  UseItemForEdit_ItemFragmentDoc,
} from '#features/catalog/hooks/useItemForEdit.generated';
import { editableItemOf } from '#features/catalog/offline/itemEditData';
import type { EditableItemSnapshot } from '#domain/items/suggestItemChanges';
import { useUnitIndex } from '#entities/unit/unitData';

export interface UseItemForEditResult {
  /** null until the cache holds every field the diff needs. */
  snapshot: EditableItemSnapshot | null;
  loading: boolean;
  error: unknown;
  /** Re-runs the query. `error` alone strands the caller on a spinner. */
  refetch: () => void;
}

/**
 * Loads the canonical pre-edit snapshot of a catalog item. Withheld entirely
 * until the read is complete: a partial read reports absent fields as
 * user-cleared values, and lies about `canEdit`.
 */
export function useItemForEdit(itemId: string): UseItemForEditResult {
  const { loading, error, refetch } = useQuery(GetItemForEditDocument, {
    variables: { id: itemId },
  });

  // Read through the fragment rather than `data.item`: under dataMasking the
  // query's `item` is just { __typename, id }, and reading the cache entity by
  // key means UpdateItem's write-through refreshes this without a refetch.
  const result = useFragment({
    fragment: UseItemForEdit_ItemFragmentDoc,
    fragmentName: 'useItemForEdit_item',
    from: { __typename: 'Item', id: itemId },
  });
  const units = useUnitIndex();

  return {
    snapshot: result.complete ? editableItemOf(result.data, units) : null,
    loading,
    error,
    refetch: () => {
      void refetch().catch(error =>
        errorService.reportError(error, { operation: 'ItemForEdit.refetch' }),
      );
    },
  };
}
