import { useState } from 'react';
import { useCreateShoppingList } from '#features/shoppingList/hooks/useCreateShoppingList';
import { toastService } from '#services/toastService';
import { useTranslation } from '#i18n';
import type {
  AddToList,
  StackToRestock,
} from '#features/pantry/hooks/useAddPantryItemToShoppingList';

/** What the picker will add once a list is chosen. */
type PickerTarget = { kind: 'all' } | { kind: 'row'; row: StackToRestock };

interface Options {
  addToList: AddToList;
  /** The rows on screen. The button adds what the person is looking at. */
  rows: () => readonly StackToRestock[];
  homeId: string | undefined;
}

/**
 * Adds rows of the pantry to a shopping list the person picks, one local-first
 * `addToList` per row, so it works offline.
 */
export function useLowStockListPicker({ addToList, rows, homeId }: Options) {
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

  const addTo = async (listId: string, picked: PickerTarget) => {
    const targets = picked.kind === 'row' ? [picked.row] : rows();
    if (targets.length === 0) return;

    setBusy(true);
    let kept = 0;
    for (const row of targets) {
      const { outcome } = await addToList(listId, row);
      if (outcome === 'kept') kept += 1;
    }
    setBusy(false);

    if (kept === 0) {
      toastService.error(t('filteredPantry.addToShoppingFailed'));
      return;
    }
    toastService.success(t('toasts.addedItems', { count: kept }));
  };

  const handleListSelected = (listId: string) => {
    const picked = target;
    setTarget(null);
    if (picked) void addTo(listId, picked);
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
      await addTo(created.shoppingList.id, picked);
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
