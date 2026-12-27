import { useTranslation } from '#i18n';
import type { ShoppingListPermissions } from './useShoppingListPermissions';

/**
 * Why the person cannot add to the list, or undefined when they can. Only a
 * KNOWN refusal says there is no permission: while the answer is unresolved
 * that is a claim the app cannot make yet, even to the list's owner.
 */
export function useAddRefusal({
  canAddItems,
  resolved,
}: ShoppingListPermissions): string | undefined {
  const { t } = useTranslation('shoppingList');
  if (canAddItems) return undefined;
  return resolved
    ? t('shoppingListScreen.noAddPermission')
    : t('labels.loading');
}

/** Why the person cannot edit the list's items, as `useAddRefusal` says it. */
export function useEditRefusal({
  canEditItems,
  resolved,
}: ShoppingListPermissions): string | undefined {
  const { t } = useTranslation('shoppingList');
  if (canEditItems) return undefined;
  return resolved
    ? t('shoppingListScreen.noEditPermission')
    : t('labels.loading');
}
