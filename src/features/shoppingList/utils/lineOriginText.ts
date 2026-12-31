import type { Translate } from '#i18n/types';
import type { LineOrigin } from '#entities/shoppingList/domain/listLine';

/**
 * The flow that put a line on the list. Null for a line someone typed, for a
 * meal-plan line (its own row says so) and for an origin this build predates.
 */
export function addedFromText(
  origin: LineOrigin,
  t: Translate<'shoppingList'>,
): string | null {
  switch (origin) {
    case 'EXPIRING':
      return t('shoppingListScreens.addedFromSource.expiring');
    case 'LOW_STOCK':
      return t('shoppingListScreens.addedFromSource.lowStock');
    case 'PANTRY_MISSING':
      return t('shoppingListScreens.addedFromSource.pantryMissing');
    case 'FROM_RECIPE':
      return t('shoppingListScreens.addedFromSource.recipe');
    case 'RECURRING':
      return t('shoppingListScreens.addedFromSource.recurring');
    case 'SUGGESTED':
      return t('shoppingListScreens.addedFromSource.suggested');
    case 'FROM_MEAL_PLAN':
    case 'MANUAL':
    default:
      return null;
  }
}
