import { useMovePantryItem } from '#features/pantry/offline/pantryData';
import { useTranslation } from '#i18n';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';

interface Relink {
  stackId: string;
  onDismiss: () => void;
  /** Re-reads the stack after a version conflict. */
  onConflictRefresh: () => void;
  onOpenExisting: (pantryItemId: string) => void;
}

/** Moves the stack onto the item picked for it, and says how that went. */
export function useRelinkItem({
  stackId,
  onDismiss,
  onConflictRefresh,
  onOpenExisting,
}: Relink) {
  const { t } = useTranslation('pantry');
  const { moveToItem, moving } = useMovePantryItem();

  const pick = async (picked: { id: string; name: string }) => {
    const outcome = await moveToItem(stackId, picked, onConflictRefresh);
    if (outcome.status === 'failed') return;
    onDismiss();
    if (outcome.status === 'moved') {
      toastService.success(
        outcome.wasReceiptCorrectionRecorded
          ? t('relinkItem.movedLearned', { name: picked.name })
          : t('relinkItem.moved', { name: picked.name }),
      );
      return;
    }
    // Refused, not merged: the stack already there is where its stock goes.
    alertService.alert(
      t('duplicateItem.title'),
      t('relinkItem.duplicateBody', { name: picked.name }),
      [
        { text: t('labels.cancel'), style: 'cancel' },
        {
          text: t('relinkItem.openExisting'),
          onPress: () => onOpenExisting(outcome.existingPantryItemId),
        },
      ],
    );
  };

  return { pick, moving };
}
