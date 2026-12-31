import { useAccount } from '#entities/account/accountData';
import { useCreateMealPlan } from '#features/mealPlan/offline/mealPlanCreates';
import {
  newMealPlan,
  refusedPlanField,
  type CreateMealPlanFormValues,
  type RefusablePlanField,
} from '#features/mealPlan/utils/createMealPlanFormConfig';
import { usePreferredCurrency } from '#hooks/settings/useMoney';
import { useTranslation } from '#i18n';
import { alertService } from '#services/alertService';
import { localizedErrorMessage } from '#services/errorService';

/** What became of a new plan; a failure no field can show has been alerted. */
export type NewPlanOutcome =
  | { status: 'saved' }
  | { status: 'refused'; field: RefusablePlanField; body: string }
  | { status: 'failed' };

/** Makes the plan the create form states. */
export function useSaveNewMealPlan() {
  const { t } = useTranslation('mealPlan');
  const { createMealPlan, creating } = useCreateMealPlan();
  const { account } = useAccount();
  // A new plan's budget is in the account's currency.
  const currencyCode = usePreferredCurrency();

  const saveNewPlan = async (
    values: CreateMealPlanFormValues,
  ): Promise<NewPlanOutcome> => {
    const plan = newMealPlan(values, {
      currencyCode,
      dietaryProfileId: account?.dietaryProfile?.id ?? null,
    });
    // The schema requires a start day: this only narrows the type.
    if (!plan) return { status: 'failed' };

    let outcome;
    try {
      outcome = await createMealPlan(plan, { present: 'none' });
    } catch (error) {
      alertService.alert(
        t('labels.error'),
        localizedErrorMessage(error, t('mealPlan.failedToCreate')),
      );
      return { status: 'failed' };
    }

    if (outcome.status !== 'failed') return { status: 'saved' };
    const { failure } = outcome;
    const field = refusedPlanField(failure.field);
    if (field) return { status: 'refused', field, body: failure.body };
    alertService.alert(failure.title, failure.body);
    return { status: 'failed' };
  };

  return { saveNewPlan, saving: creating };
}
