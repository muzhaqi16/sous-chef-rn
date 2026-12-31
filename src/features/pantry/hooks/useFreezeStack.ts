import {
  readFreeze,
  useUndoableFreeze,
} from '#features/pantry/offline/freezeData';
import { useUpdatePantryItem } from '#features/pantry/offline/pantryData';
import { useTranslation } from '#i18n';
import { toastService } from '#services/toastService';

/** Moves a whole stack to the freezer, and offers to put it back as it was. */
export function useFreezeStack(): (pantryItemId: string) => Promise<void> {
  const { t } = useTranslation('pantry');
  const { updatePantryItem } = useUpdatePantryItem();
  const undoable = useUndoableFreeze();

  return async pantryItemId => {
    const freeze = readFreeze(pantryItemId);
    const stands = await updatePantryItem(
      pantryItemId,
      freeze?.into ?? { storageState: 'FROZEN' },
    );
    if (!freeze || !stands) return;
    const { name, undo } = undoable(freeze);
    toastService.success(t('freeze.done', { name }), {
      action: { label: t('labels.undo'), onPress: undo },
    });
  };
}
