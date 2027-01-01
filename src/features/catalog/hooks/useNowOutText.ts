import { foodsOutNow } from '#entities/pantryItem/pantryItemData';
import { useTranslation } from '#i18n';
import { useUsesWithoutAccount } from '#store/useAppStore';

/**
 * Where a food is found once a change used up its stacks, for the message that
 * names it; null while the home still has some.
 */
export function useNowOutText() {
  const { t } = useTranslation('catalog');
  const byName = useUsesWithoutAccount();
  return (pantryItemIds: readonly string[]): string | null =>
    foodsOutNow(pantryItemIds, { byName }).length > 0
      ? t('stockChange.nowOutOfStock')
      : null;
}
