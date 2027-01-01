import { useTranslation } from '#i18n';
import { toastService } from '#services/toastService';

/** Says the person's lists are still being read, to one picking among them. */
export function useSayListsLoading(): () => void {
  const { t } = useTranslation('shoppingList');
  return () => toastService.info(t('shoppingListPicker.loadingLists'));
}
