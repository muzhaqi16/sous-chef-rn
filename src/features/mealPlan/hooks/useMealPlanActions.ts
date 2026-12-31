import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { useTranslation } from '#i18n';
import { deleteMealPlanWrite } from '#features/mealPlan/offline/localWrites';
import { useUpdateMealPlan } from '#features/mealPlan/offline/mealPlanWrites';
import { toastService } from '#services/toastService';
import { unselectMealPlan } from '#store/accessors';

export function useMealPlanActions() {
  const { t } = useTranslation('mealPlan');
  const { updatePlan } = useUpdateMealPlan();

  const deletePlan = useLocalWrite(deleteMealPlanWrite, {
    fallback: t('mealPlanMain.deleteMealPlanFailed'),
    removal: true,
  });

  const deleteMealPlan = async (id: string) => {
    const settled = await deletePlan.send({ input: { id } });
    if (settled.status === 'failed') return;
    toastService.success(t('mealPlanMain.mealPlanDeleted'));
    // Its scope stays in reach until the server answers, so nothing else does.
    unselectMealPlan(id);
  };

  return {
    updateMealPlan: updatePlan,
    deleteMealPlan,
    deleting: deletePlan.sending,
  };
}
