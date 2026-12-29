import type { TemplateCut } from '#features/mealPlan/utils/templateFromPlan';
import type { PlanLaying } from '#features/mealPlan/utils/planFromTemplate';
import { useMealPlanCopies } from '#features/mealPlan/offline/mealPlanCopies';
import { toastService } from '#services/toastService';
import { Telemetry } from '#services/telemetry';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { useTranslation } from '#i18n';
import { deleteMealTemplateWrite } from '#features/mealPlan/offline/localWrites';

/** What a plan made from a template states; its meals come from the template's rows. */
export interface PlanFromTemplateInput extends PlanLaying {
  templateId: string;
}

/** What a template cut from a plan states; its meals come from the plan's rows. */
export interface TemplateFromPlanInput extends TemplateCut {
  mealPlanId: string;
}

export function useMealTemplateActions() {
  const { t } = useTranslation('mealPlan');
  const {
    layTemplate,
    cutTemplate,
    copyTemplate,
    creatingPlan,
    creatingTemplate,
  } = useMealPlanCopies();

  const removeTemplate = useLocalWrite(deleteMealTemplateWrite, {
    fallback: t('mealTemplateActions.deleteFailed'),
    removal: true,
  });

  const reportSkipped = (skipped: number, crowdedOut = 0) => {
    const said = [
      ...(skipped > 0
        ? [t('duplicatePlan.someSkipped', { count: skipped })]
        : []),
      ...(crowdedOut > 0
        ? [t('mealTemplateActions.crowdedOut', { count: crowdedOut })]
        : []),
    ];
    if (said.length > 0) toastService.info(said.join(' '));
  };

  const createPlanFromTemplate = async ({
    templateId,
    ...laying
  }: PlanFromTemplateInput) => {
    const laid = await layTemplate(templateId, laying);
    if (laid.status === 'unheld') {
      toastService.error(t('mealPlan.needsTheTemplate'));
      return null;
    }
    if (laid.status === 'failed') return null;

    // One message for the batch: the plan exists, so a meal that did not land
    // replaces the success toast rather than following it.
    if (laid.failedMeal) {
      toastService.error(laid.failedMeal.body);
    } else {
      toastService.success(t('mealTemplateActions.planCreated'));
    }
    reportSkipped(laid.skipped);
    Telemetry.trackEvent('meal_plan_created_from_template', {
      template_id: templateId,
      copied_meals: laid.copied,
    });
    return { mealPlanId: laid.id };
  };

  const createTemplateFromPlan = async ({
    mealPlanId,
    ...cut
  }: TemplateFromPlanInput) => {
    const made = await cutTemplate(mealPlanId, cut);
    if (made.status === 'unheld') {
      toastService.error(t('mealPlan.needsThePlan'));
      return null;
    }
    if (made.status === 'failed') return null;

    toastService.success(t('mealTemplateActions.savedAsTemplate'));
    reportSkipped(made.skipped, made.crowdedOut);
    Telemetry.trackEvent('template_created_from_meal_plan', {
      meal_plan_id: mealPlanId,
      copied_meals: made.copied,
    });
    return { mealTemplateId: made.id };
  };

  const deleteTemplate = async (id: string) => {
    const settled = await removeTemplate.send({ input: { id } });
    if (settled.status === 'failed') return false;

    toastService.success(t('mealTemplateActions.templateDeleted'));
    return true;
  };

  const duplicateTemplate = async (id: string, newName: string) => {
    const copy = await copyTemplate(id, newName);
    if (copy.status === 'unheld') {
      toastService.error(t('mealPlan.needsTheTemplate'));
      return null;
    }
    if (copy.status === 'failed') return null;

    toastService.success(t('mealTemplateActions.templateDuplicated'));
    reportSkipped(copy.skipped);
    return { mealTemplateId: copy.id };
  };

  return {
    createPlanFromTemplate,
    createTemplateFromPlan,
    deleteTemplate,
    duplicateTemplate,
    creatingFromTemplate: creatingPlan,
    creatingTemplate,
    duplicating: creatingTemplate,
  };
}
