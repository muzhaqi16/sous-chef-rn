import { useSayLeftOut } from '#features/mealPlan/hooks/useSayLeftOut';
import { useMealPlanCopies } from '#features/mealPlan/offline/mealPlanCopies';
import { toastService } from '#services/toastService';
import { Telemetry } from '#services/telemetry';
import { translateIn } from '#i18n';

const t = translateIn('mealPlan');

export interface DuplicateMealPlanOptions {
  mealPlanId: string;
  newName: string;
  /** The copy's first day, as a `LocalDate` key. */
  newStartDate: string;
}

/** Copies a plan the device holds onto new dates, offline too, and says how it went. */
export function useDuplicateMealPlan() {
  const { copyPlan, creatingPlan } = useMealPlanCopies();
  const sayLeftOut = useSayLeftOut();

  const duplicate = async (options: DuplicateMealPlanOptions) => {
    const copy = await copyPlan(options.mealPlanId, {
      name: options.newName,
      startsOn: options.newStartDate,
    });
    if (copy.status === 'unheld') {
      toastService.error(t('mealPlan.needsThePlan'));
      return null;
    }
    // A refused create has already been reported.
    if (copy.status === 'failed') return null;

    toastService.success(t('toasts.mealPlanDuplicated'));
    sayLeftOut(copy.leftOut);
    Telemetry.trackEvent('meal_plan_duplicated', {
      meal_plan_id: options.mealPlanId,
      copied_meals: copy.copied,
      skipped_meals: copy.leftOut.length,
    });

    return { mealPlanId: copy.id, mealCount: copy.copied };
  };

  return {
    duplicatePlan: duplicate,
    loading: creatingPlan,
  };
}
