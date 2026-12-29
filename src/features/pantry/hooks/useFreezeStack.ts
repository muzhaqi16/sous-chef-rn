import { readFreeze } from '#features/pantry/offline/freezeData';
import { useUpdatePantryItem } from '#features/pantry/offline/pantryData';
import { useTranslation } from '#i18n';
import { toastService } from '#services/toastService';

/** Moves a whole stack to the freezer; resolves whether it stands. */
export function useMoveToFreezer(): (pantryItemId: string) => Promise<boolean> {
  const { updatePantryItem } = useUpdatePantryItem();

  return async pantryItemId => {
    const freeze = readFreeze(pantryItemId);
    return freeze !== null && updatePantryItem(pantryItemId, freeze.into);
  };
}

/** Moves a whole stack to the freezer, and offers to put it back as it was. */
export function useFreezeStack(): (pantryItemId: string) => Promise<void> {
  const { t } = useTranslation('pantry');
  const { updatePantryItem } = useUpdatePantryItem();

  return async pantryItemId => {
    const freeze = readFreeze(pantryItemId);
    if (!freeze) return;
    const { name, into, back, datesBefore } = freeze;
    if (!(await updatePantryItem(pantryItemId, into))) return;
    toastService.success(t('freeze.done', { name }), {
      action: {
        label: t('labels.undo'),
        onPress: () => {
          void updatePantryItem(pantryItemId, back, { datesBefore });
        },
      },
    });
  };
}
