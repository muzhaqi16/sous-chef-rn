import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { useTranslation } from '#i18n';
import { deleteMealPlanWrite } from '#features/mealPlan/offline/localWrites';
import { useUpdateMealPlan } from '#features/mealPlan/offline/mealPlanWrites';

export function useMealPlanActions() {
  const { t } = useTranslation('mealPlan');
  const { updatePlan } = useUpdateMealPlan();

  const deletePlan = useLocalWrite(deleteMealPlanWrite, {
    fallback: t('mealPlanMain.deleteMealPlanFailed'),
    removal: true,
  });

  const deleteMealPlan = async (id: string) => {
    const settled = await deletePlan.send({ input: { id } });
    return settled.status !== 'failed';
  };

  return {
    updateMealPlan: updatePlan,
    deleteMealPlan,
    deleting: deletePlan.sending,
  };
}
