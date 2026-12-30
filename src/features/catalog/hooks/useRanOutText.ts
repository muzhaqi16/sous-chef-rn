import { foodsOutNow } from '#entities/pantryItem/pantryItemData';
import { useTranslation } from '#i18n';
import { useUsesWithoutAccount } from '#store/useAppStore';

/**
 * How many foods ran out with a change to several stacks, for the one message
 * about it; null while the home still has some of each.
 */
export function useRanOutText() {
  const { t } = useTranslation('catalog');
  const byName = useUsesWithoutAccount();
  return (pantryItemIds: readonly string[]): string | null => {
    const count = foodsOutNow(pantryItemIds, { byName }).length;
    return count > 0 ? t('stockChange.ranOut', { count }) : null;
  };
}
