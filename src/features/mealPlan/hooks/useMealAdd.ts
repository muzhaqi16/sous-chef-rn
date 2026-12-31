import type { DataState } from '#hooks/app/useDataState';
import { useTranslation } from '#i18n';

interface MealAddOptions {
  /** Whether the person may add to the plan on screen. */
  canEdit: boolean;
  /** Whether the device holds that plan. */
  isPlanHeld: boolean;
  plansState: DataState;
}

interface MealAdd {
  /** There is no plan, so adding a meal starts with making one. */
  needsPlan: boolean;
  /** The plan is still being read, so an add asked for now waits for it. */
  pending: boolean;
  /** Why no meal can be added. */
  disabledReason?: string;
}

/** Whether a meal can be added to the plan on screen, and what to say when not. */
export function useMealAdd({
  canEdit,
  isPlanHeld,
  plansState,
}: MealAddOptions): MealAdd {
  const { t } = useTranslation('mealPlan');
  const needsPlan = plansState === 'empty';
  const settled = { needsPlan, pending: false };
  if (canEdit || needsPlan) return settled;
  if (isPlanHeld) {
    return { ...settled, disabledReason: t('mealPlan.noAddPermission') };
  }
  if (plansState === 'error' || plansState === 'offline') {
    return { ...settled, disabledReason: t('mealPlan.needsThePlan') };
  }
  return { needsPlan, pending: true, disabledReason: t('labels.loading') };
}
