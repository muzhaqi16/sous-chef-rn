import { useMealPlanCopies } from '#features/mealPlan/offline/mealPlanCopies';
import { toastService } from '#services/toastService';
import { Telemetry } from '#services/telemetry';
import { translateIn } from '#i18n';

const t = translateIn('mealPlan');

export interface DuplicateMealPlanOptions {
  mealPlanId: string;
  newName: string;
  /** The copy's first and last day, as `LocalDate` keys. */
  newStartDate: string;
  newEndDate: string;
}

/** Copies a plan the device holds onto new dates, offline too, and says how it went. */
export function useDuplicateMealPlan() {
  const { copyPlan, creatingPlan } = useMealPlanCopies();

  const duplicate = async (options: DuplicateMealPlanOptions) => {
    const copy = await copyPlan(options.mealPlanId, {
      name: options.newName,
      startsOn: options.newStartDate,
      endsOn: options.newEndDate,
    });
    if (copy.status === 'unheld') {
      toastService.error(t('mealPlan.needsThePlan'));
      return null;
    }
    if (copy.status === 'duration-differs') {
      toastService.error(t('duplicatePlan.durationDiffers'));
      return null;
    }
    // A refused create has already been reported.
    if (copy.status === 'failed') return null;

    if (copy.failedMeal) {
      toastService.error(copy.failedMeal.body);
    } else {
      toastService.success(t('toasts.mealPlanDuplicated'));
    }
    if (copy.skipped > 0) {
      toastService.info(
        t('duplicatePlan.someSkipped', { count: copy.skipped }),
      );
    }
    Telemetry.trackEvent('meal_plan_duplicated', {
      meal_plan_id: options.mealPlanId,
      copied_meals: copy.copied,
      skipped_meals: copy.skipped,
    });

    return { mealPlanId: copy.id, mealCount: copy.copied };
  };

  return {
    duplicatePlan: duplicate,
    loading: creatingPlan,
  };
}
