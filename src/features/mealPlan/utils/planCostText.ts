import type { Money } from '#domain/money';
import type { Translate } from '#i18n/types';

interface PlanCost {
  budget: Money | null;
  /** What was spent; null when none is recorded, which is not a spend of zero. */
  actualCost: Money | null;
}

/** A plan's budget and what was spent of it; null when there is neither. */
export function planCostText(
  { budget, actualCost }: PlanCost,
  t: Translate<'mealPlan'>,
  money: (amount: Money) => string,
): string | null {
  if (budget && actualCost) {
    return t('mealPlanSettings.budgetSpent', {
      spent: money(actualCost),
      budget: money(budget),
    });
  }
  if (budget) {
    return t('mealPlanSettings.budgetOnly', { budget: money(budget) });
  }
  return actualCost && actualCost.amount > 0
    ? t('mealPlanSettings.spentAmount', { spent: money(actualCost) })
    : null;
}
