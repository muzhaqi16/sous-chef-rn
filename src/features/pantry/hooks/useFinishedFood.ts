import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';
import {
  foodsOutNow,
  pantryItemsNow,
} from '#entities/pantryItem/pantryItemData';
import { useTranslation } from '#i18n';
import { useUsesWithoutAccount } from '#store/useAppStore';
import { cappedNames } from '#utils/cappedNames';

/**
 * The finished food a stack is of, read as it is asked. One row stands for all
 * its stacks under Out of stock, so a delete takes every one of them.
 */
export function useFinishedFood() {
  const { t } = useTranslation('pantry');
  const byName = useUsesWithoutAccount();

  /** Its stacks; none while the pantry still has some of the food. */
  const stacksOf = (itemId: string): readonly PantryItem[] =>
    foodsOutNow([itemId], { byName })[0] ?? [];

  /** What its other stacks go by; null when they share the stack's own name. */
  const otherNamesOf = (itemId: string): string | null => {
    const stacks = stacksOf(itemId);
    const own = stacks.find(({ id }) => id === itemId)?.name;
    const names = new Set(stacks.map(({ name }) => name));
    if (own) names.delete(own);
    const { shown, remainder } = cappedNames([...names]);
    if (!shown) return null;
    return remainder > 0
      ? t('dietaryAlerts.andMore', { label: shown, count: remainder })
      : shown;
  };

  /**
   * What deleting a stack takes with it, read while its rows are here and said
   * once they have gone. Null for one the device does not hold.
   */
  const deletedWords = (itemId: string) => {
    const [stack] = pantryItemsNow([itemId]);
    if (!stack) return null;
    const names = otherNamesOf(itemId);
    return {
      title: t('deleteItem.done', { name: stack.name }),
      detail: names
        ? t('deleteItem.withOthers', { names })
        : t('deleteItem.withIt'),
    };
  };

  return { stacksOf, otherNamesOf, deletedWords };
}
