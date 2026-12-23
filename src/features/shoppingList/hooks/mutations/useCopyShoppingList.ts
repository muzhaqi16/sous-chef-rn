/**
 * Applies what a copy derive produced: one local-first create carrying the
 * first 50 lines, then batch adds for the rest, each line under a client-minted
 * id. All are queued, so a copy made offline shows immediately and replays
 * parent-before-children.
 */

import { toastService } from '#services/toastService';
import { readCopyableList } from '#features/shoppingList/cache/copySource';
import { useCreateShoppingList } from '#features/shoppingList/hooks/useCreateShoppingList';
import type {
  CopyableList,
  DerivedList,
} from '#features/shoppingList/utils/listFromTemplate';
import { translateIn } from '#i18n';

const t = translateIn('shoppingList');

export function useCopyShoppingList(fallbackErrorMessage: string) {
  const { createShoppingList, loading } =
    useCreateShoppingList(fallbackErrorMessage);

  /**
   * The list a copy starts from, whole as the device holds it. Null once the
   * person is told it is not on the device.
   */
  const loadSource = (id: string): CopyableList | null => {
    const source = readCopyableList(id);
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
    const created = await createShoppingList(
      {
        ...derived.list,
        ...(overrides.homeId !== undefined && { homeId: overrides.homeId }),
      },
      derived.lines,
    );
    if (created.status === 'failed') {
      toastService.error(created.body);
      return null;
    }
    if (created.refusedLines) toastService.error(created.refusedLines);
    return created.shoppingList.id;
  };

  return {
    loadSource,
    copyList,
    copying: loading,
  };
}
