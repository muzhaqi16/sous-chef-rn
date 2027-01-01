import { useTranslation } from '#i18n';
import type { ItemRight } from '#features/shoppingList/domain/shoppingListPermissions';
import type { ShoppingListPermissions } from './useShoppingListPermissions';

/**
 * Why the list has to be restored before `right` can be used on its items;
 * undefined for whoever restoring it would not let use it either.
 */
export function useRestoreRefusal(
  permissions: ShoppingListPermissions,
  right: ItemRight,
): string | undefined {
  const { t } = useTranslation('shoppingList');
  const { inArchive, whenRestored, canEditList } = permissions;
  if (!inArchive || !whenRestored[right]) return undefined;
  if (!canEditList) return t('shoppingListScreen.restoreByEditor');
  return right === 'canAddItems'
    ? t('shoppingListScreen.restoreToAdd')
    : t('shoppingListScreen.restoreToChange');
}

/**
 * Why the person cannot add to the list, or undefined when they can. Only a
 * KNOWN refusal says there is no permission: while the answer is unresolved
 * that is a claim the app cannot make yet, even to the list's owner.
 */
export function useAddRefusal(
  permissions: ShoppingListPermissions,
): string | undefined {
  const { t } = useTranslation('shoppingList');
  const restoreFirst = useRestoreRefusal(permissions, 'canAddItems');
  if (permissions.canAddItems) return undefined;
  if (!permissions.resolved) return t('labels.loading');
  return restoreFirst ?? t('shoppingListScreen.noAddPermission');
}

/** Why the person cannot edit the list's items, as `useAddRefusal` says it. */
export function useEditRefusal(
  permissions: ShoppingListPermissions,
): string | undefined {
  const { t } = useTranslation('shoppingList');
  const restoreFirst = useRestoreRefusal(permissions, 'canEditItems');
  if (permissions.canEditItems) return undefined;
  if (!permissions.resolved) return t('labels.loading');
  return restoreFirst ?? t('shoppingListScreen.noEditPermission');
}
