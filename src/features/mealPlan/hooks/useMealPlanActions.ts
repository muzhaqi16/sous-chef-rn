import type { CreatePlanInputs } from '#features/mealPlan/offline/localWrites';
import type { CreateMealPlanInput } from '#graphql/generated/schemaTypes';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import type { SettledFailure } from '#apollo/utils/settleMutation';
import { generateEntityId } from '#utils/generateEntityId';
import { useUser } from '#store/useAppStore';
import { useTranslation } from '#i18n';
import {
  createMealPlanWrite,
  deleteMealPlanWrite,
} from '#features/mealPlan/offline/localWrites';
import { useUpdateMealPlan } from '#features/mealPlan/offline/mealPlanWrites';

/** A plan create as its caller acts on it; `failure` is what to show. */
export type MealPlanCreateOutcome =
  | { status: 'applied' | 'queued' }
  | { status: 'failed'; failure: SettledFailure };

interface CreateMealPlanOptions {
  /** `'none'` leaves the failure to the caller, e.g. to show on a form field. */
  present?: 'alert' | 'none';
}

export function useMealPlanActions() {
  const user = useUser();
  const { t } = useTranslation();

  const createPlan = useLocalWrite(createMealPlanWrite, {
    fallback: t('mealPlan.failedToCreate'),
  });

  const { updatePlan } = useUpdateMealPlan();

  const deletePlan = useLocalWrite(deleteMealPlanWrite, {
    fallback: t('mealPlanMain.deleteMealPlanFailed'),
    removal: true,
  });

  const createMealPlan = async (
    input: CreateMealPlanInput,
    { present }: CreateMealPlanOptions = {},
  ): Promise<MealPlanCreateOutcome> => {
    // A caller deriving a plan mints it first, since its items name it as parent.
    const plan = { ...input, id: input.id ?? generateEntityId() };
    const inputs: CreatePlanInputs = {
      plan,
      creatorId: user?.id,
      now: new Date().toISOString(),
    };

    const settled = await createPlan.send({ input: plan }, inputs, {
      settle: { ...(present && { present }) },
    });

    if (settled.failure) return { status: 'failed', failure: settled.failure };
    return { status: settled.status === 'queued' ? 'queued' : 'applied' };
  };

  const deleteMealPlan = async (id: string) => {
    const settled = await deletePlan.send({ input: { id } });
    return settled.status !== 'failed';
  };

  return {
    createMealPlan,
    updateMealPlan: updatePlan,
    deleteMealPlan,
    creating: createPlan.sending,
    deleting: deletePlan.sending,
  };
}
