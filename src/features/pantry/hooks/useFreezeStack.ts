import { readFreeze } from '#features/pantry/offline/freezeData';
import { useUpdatePantryItem } from '#features/pantry/offline/pantryData';
import { useTranslation } from '#i18n';
import { toastService } from '#services/toastService';

/** A stack now in the freezer, and what puts it back as it was. */
export interface FrozenStack {
  readonly id: string;
  readonly name: string;
  readonly undo: () => void;
}

/**
 * Moves a whole stack to the freezer; resolves null where it does not stand,
 * which the write has said itself.
 */
export function useMoveToFreezer(): (
  pantryItemId: string,
) => Promise<FrozenStack | null> {
  const { updatePantryItem } = useUpdatePantryItem();

  return async pantryItemId => {
    const freeze = readFreeze(pantryItemId);
    const stands = await updatePantryItem(
      pantryItemId,
      freeze?.into ?? { storageState: 'FROZEN' },
    );
    if (!freeze || !stands) return null;
    const { name, back, datesBefore } = freeze;
    return {
      id: pantryItemId,
      name,
      undo: () => {
        void updatePantryItem(pantryItemId, back, { datesBefore });
      },
    };
  };
}

/** Moves a whole stack to the freezer, and offers to put it back as it was. */
export function useFreezeStack(): (pantryItemId: string) => Promise<void> {
  const { t } = useTranslation('pantry');
  const moveToFreezer = useMoveToFreezer();

  return async pantryItemId => {
    const frozen = await moveToFreezer(pantryItemId);
    if (!frozen) return;
    toastService.success(t('freeze.done', { name: frozen.name }), {
      action: { label: t('labels.undo'), onPress: frozen.undo },
    });
  };
}
