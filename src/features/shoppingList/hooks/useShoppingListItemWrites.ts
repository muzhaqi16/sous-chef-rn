import { useEditedLine } from '#entities/shoppingList/shoppingListData';
import { retryRowRead } from '#features/shoppingList/offline/useRowListReads';
import type {
  LineEdit,
  LineRequest,
  NewLineShown,
  ShownLabels,
} from '#entities/shoppingList/domain/lineAdd';
import { useAddShoppingRows } from '#features/shoppingList/hooks/useAddShoppingRows';
import { useDataState } from '#hooks/app/useDataState';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { useTranslation } from '#i18n';
import { useEditLineFields } from '#features/shoppingList/offline/listWrites';

/**
 * The item an edit form loads, and its two writes. The create caches the row
 * before firing and leaves it, so it shows at once and survives an offline
 * queue. Each resolves `true` unless refused, the refusal already alerted.
 */
export function useShoppingListItemWrites(
  listId: string,
  itemId: string | undefined,
) {
  const { t } = useTranslation();

  // The line's row is whole: it opens offline with no read, and an edit made
  // elsewhere flows back in.
  const itemData = useEditedLine(itemId ?? null);
  const itemState = useDataState({
    loading: false,
    hasResult: itemData !== null,
    isEmpty: false,
  });

  const { addRow } = useAddShoppingRows();

  const editLine = useEditLineFields();

  const createItem = async (row: NewLineShown, line: LineRequest) => {
    const created = await addRow({
      listId,
      row,
      line,
      fallback: t('shoppingListScreens.serverNotUpdated', {
        action: t('shoppingListScreens.added'),
      }),
    });
    if (created.failure) {
      alertService.alert(created.failure.title, created.failure.body);
      return false;
    }
    if (created.wasPackageSizeCleared) {
      toastService.info(t('shoppingListScreens.packageSizeCleared'));
    }
    return created.outcome === 'kept';
  };

  // A refusal naming a field gets that field's copy: this mutation carries
  // brand, net weight, unit and storage in one call.
  const updateItem = (
    lineId: string,
    input: LineEdit,
    labels: ShownLabels,
    onConflictRefresh: () => void,
  ): Promise<boolean> => editLine(lineId, input, labels, onConflictRefresh);

  return {
    itemData,
    itemState,
    retryItem: retryRowRead,
    createItem,
    updateItem,
  };
}
