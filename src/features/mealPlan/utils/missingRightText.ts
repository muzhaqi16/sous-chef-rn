import type { MealPlanPermissions } from '#features/mealPlan/domain/mealPlanPermissions';
import type { Translate } from '#i18n/types';

/**
 * Why an action on a plan can't run: the role it needs, or `notRead` until the
 * device holds what decides the person's role.
 */
export function missingRightText(
  right: keyof MealPlanPermissions,
  permissions: MealPlanPermissions & { known: boolean },
  notRead: string,
  t: Translate<'mealPlan'>,
): string | undefined {
  if (permissions[right]) return undefined;
  if (!permissions.known) return notRead;
  return right === 'canDelete'
    ? t('mealPlanSettings.deleteNeedsRole')
    : t('mealPlanSettings.editNeedsRole');
}
