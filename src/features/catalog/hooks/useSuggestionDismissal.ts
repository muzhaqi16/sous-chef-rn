import { useTranslation } from '#i18n';
import { toastService } from '#services/toastService';
import { useDismissSuggestion } from '#entities/dismissedSuggestion/dismissedSuggestionData';
import type { SuggestionSurface } from '#entities/dismissedSuggestion/domain/dismissal';

interface DismissTarget {
  itemId: string;
  name: string;
}

/**
 * Dismisses catalog items from a suggestion surface, saying so with an Undo
 * that offers the item again.
 */
export function useSuggestionDismissal(surface: SuggestionSurface) {
  const { t } = useTranslation('catalog');
  const { dismiss } = useDismissSuggestion(surface, {
    dismissFailed: t('addItemSheet.dismissFailed'),
    undoFailed: t('addItemSheet.undoFailed'),
  });

  const dismissSuggestion = ({ itemId, name }: DismissTarget) => {
    const undo = dismiss(itemId);
    if (!undo) return;
    toastService.success(t('addItemSheet.dismissed', { name }), {
      action: {
        label: t('labels.undo'),
        onPress: () => {
          void undo();
        },
      },
    });
  };

  return { dismissSuggestion };
}
