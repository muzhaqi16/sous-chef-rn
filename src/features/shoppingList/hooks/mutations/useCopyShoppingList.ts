/**
 * Applies what a copy derive produced: one local-first create carrying the
 * first 50 lines, then batch adds for the rest, each line under a client-minted
 * id. All are queued, so a copy made offline shows immediately and replays
 * parent-before-children.
 */

import { useState } from 'react';
import { useApolloClient } from '@apollo/client/react';
import { toastService } from '#services/toastService';
import { loadCopyableList } from '#features/shoppingList/cache/copySource';
import { useAddShoppingRows } from '#features/shoppingList/hooks/useAddShoppingRows';
import { createLocalShoppingListItem } from '#entities/shoppingList/items';
import { useCreateShoppingList } from '#features/shoppingList/hooks/useCreateShoppingList';
import type {
  CopyableList,
  DerivedList,
} from '#features/shoppingList/utils/listFromTemplate';
import { t } from '#i18n';

export function useCopyShoppingList(fallbackErrorMessage: string) {
  const { createShoppingList, loading: creating } =
    useCreateShoppingList(fallbackErrorMessage);
  const { addRows, adding } = useAddShoppingRows();
  const client = useApolloClient();
  const [loadingSource, setLoadingSource] = useState(false);

  /**
   * The list a copy starts from, whole: what the device lacks loads while the
   * API can be reached. Null once the person is told it is not on the device.
   */
  const loadSource = async (id: string): Promise<CopyableList | null> => {
    setLoadingSource(true);
    const source = await loadCopyableList(client, id);
    setLoadingSource(false);
    if (source.coverage !== 'complete') {
      toastService.error(t('shoppingListScreens.copySourceNotLoaded'));
      return null;
    }
    return source.list;
  };

  /**
   * The new list's id, or null when the create could not be made. A refused
   * line batch is reported here and taken back; the list stands without it.
   */
  const copyList = async (
    derived: DerivedList,
    overrides: { homeId?: string | null } = {},
  ): Promise<string | null> => {
    const input = {
      ...derived.list,
      ...(overrides.homeId !== undefined && {
        homeId: overrides.homeId ?? undefined,
      }),
    };

    const created = await createShoppingList(input, {
      items: derived.items,
      rowOf: (line, listId) => rowOf(line.id, listId, derived),
    });
    if (created.status === 'failed') {
      toastService.error(created.body);
      return null;
    }
    const listId = created.shoppingList.id;

    const failure = await addRows(
      listId,
      created.unsent,
      line => rowOf(line.id, listId, derived),
      fallbackErrorMessage,
    );
    if (failure) toastService.error(failure.body);

    return listId;
  };

  function rowOf(
    lineId: string | null | undefined,
    listId: string,
    derived: DerivedList,
  ) {
    const display = lineId ? derived.display.get(lineId) : undefined;
    if (!lineId || !display) return null;
    return createLocalShoppingListItem(lineId, {
      shoppingListId: listId,
      itemName: display.itemName || t('labels.item'),
      quantity: display.quantity,
      quantityInput: display.quantityInput,
      unitName: display.unitName,
      category: display.category,
      itemId: display.itemId,
      unitId: display.unitId,
      sortOrder: display.sortOrder,
    });
  }

  return {
    loadSource,
    copyList,
    copying: creating || adding || loadingSource,
  };
}
