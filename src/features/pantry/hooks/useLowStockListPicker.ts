import { useState } from 'react';
import { useCreateShoppingList } from '#features/shoppingList/hooks/useCreateShoppingList';
import { toastService } from '#services/toastService';
import { useTranslation } from '#i18n';
import type {
  AddAllToList,
  StackToRestock,
} from '#features/pantry/hooks/useAddPantryItemToShoppingList';

/** What the picker will add once a list is chosen. */
type PickerTarget = { kind: 'all' } | { kind: 'row'; row: StackToRestock };

interface Options {
  addAllToList: AddAllToList;
  /** The rows on screen. The button adds what the person is looking at. */
  rows: () => readonly StackToRestock[];
  /** The lists to pick from. */
  lists: readonly { readonly id: string; readonly name: string }[];
  homeId: string | undefined;
}

/**
 * Adds rows of the pantry to a shopping list the person picks, local-first, so
 * it works offline.
 */
export function useLowStockListPicker({
  addAllToList,
  rows,
  lists,
  homeId,
}: Options) {
  // One state, not a visible flag beside a pending row: the two were only ever
  // set together, and `null` says "closed" without a second way to disagree.
  const { t } = useTranslation('pantry');
  const [target, setTarget] = useState<PickerTarget | null>(null);
  const [busy, setBusy] = useState(false);

  const { createShoppingList } = useCreateShoppingList(
    t('errors.createShoppingListFailed'),
  );

  const openForAll = () => setTarget({ kind: 'all' });

  const openForRow = (row: StackToRestock) => setTarget({ kind: 'row', row });

  const addTo = async (
    list: Options['lists'][number],
    picked: PickerTarget,
  ) => {
    const targets = picked.kind === 'row' ? [picked.row] : rows();
    if (targets.length === 0) return;

    setBusy(true);
    const kept = await addAllToList(list.id, targets);
    setBusy(false);

    if (kept === 0) {
      toastService.error(t('filteredPantry.addToShoppingFailed'));
      return;
    }
    toastService.success(
      t('toasts.addedItemsToList', { count: kept, listName: list.name }),
    );
  };

  const handleListSelected = (listId: string) => {
    const picked = target;
    setTarget(null);
    const list = lists.find(({ id }) => id === listId);
    if (picked && list) void addTo(list, picked);
  };

  const handleCreateListAndAdd = (name: string) => {
    // The picker's schema refuses a blank name on its field.
    const trimmed = name.trim();
    const picked = target;
    setTarget(null);
    if (!picked) return;

    void (async () => {
      setBusy(true);
      // Mints the id, writes the list optimistically and fires local-first, so
      // offline the rows below have a list to name before the server has one.
      const created = await createShoppingList({ name: trimmed, homeId });
      setBusy(false);
      if (created.status === 'failed') {
        toastService.error(created.body);
        return;
      }
      await addTo({ id: created.shoppingList.id, name: trimmed }, picked);
    })();
  };

  return {
    pickerVisible: target !== null,
    busy,
    openForAll,
    openForRow,
    handleListSelected,
    handleCreateListAndAdd,
    dismissPicker: () => setTarget(null),
  };
}
