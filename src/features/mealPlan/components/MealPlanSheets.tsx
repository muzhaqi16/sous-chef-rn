import React from 'react';
import type { MealType } from '#entities/mealPlan/domain/mealPlan';
import { AddMealSheet } from '#features/mealPlan/components/AddMealSheet';
import { DuplicatePlanSheet } from '#features/mealPlan/components/DuplicatePlanSheet';
import { GenerateShoppingListSheet } from '#features/mealPlan/components/GenerateShoppingListSheet';
import { MealPlanSettingsSheet } from '#features/mealPlan/components/MealPlanSettingsSheet';
import { SaveAsTemplateSheet } from '#features/mealPlan/components/SaveAsTemplateSheet';
import { TemplateSheets } from '#features/mealPlan/components/TemplateSheets';
import { useDuplicateMealPlan } from '#features/mealPlan/hooks/useDuplicateMealPlan';
import { useGenerateShoppingList } from '#features/mealPlan/hooks/useGenerateShoppingList';
import { useMealPlanActions } from '#features/mealPlan/hooks/useMealPlanActions';
import type { MealPlanFigures } from '#features/mealPlan/hooks/useMealPlanFigures';
import type { useMealPlanPermissions } from '#features/mealPlan/hooks/useMealPlanPermissions';
import { useMealTemplateActions } from '#features/mealPlan/hooks/useMealTemplateActions';
import type { ActiveMealPlan } from '#features/mealPlan/hooks/useActiveMealPlan';
import type { MealPlanItemHandlers } from '#features/mealPlan/hooks/useMealPlanItemHandlers';
import { PlannedMealCook } from '#features/mealPlan/ui/PlannedMealCook';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import type { ActiveSheet } from '#hooks/ui/useActiveSheet';
import { useHeldHome } from '#features/home/hooks/useHeldHome';
import { NutritionGoalsSheet } from '#features/profile/ui/NutritionGoalsSheet';

export type MealPlanSheet =
  /** `day` is the day it adds to, as a `YYYY-MM-DD` key. */
  | { type: 'addMeal'; day: string; mealType?: MealType }
  | { type: 'saveTemplate' }
  | { type: 'templates' }
  | { type: 'shoppingList' }
  | { type: 'settings' }
  | { type: 'duplicate' };

interface MealPlanSheetsProps {
  sheets: ActiveSheet<MealPlanSheet>;
  plan: ActiveMealPlan;
  figures: MealPlanFigures;
  permissions: ReturnType<typeof useMealPlanPermissions>;
  items: MealPlanItemHandlers;
  /** The person's nutrition goals are open, over the plan or its settings. */
  settingGoals: boolean;
  onSetGoals: () => void;
  onCloseGoals: () => void;
  /** Opens the week planner from the plan's menu; absent where it is not offered. */
  onPlanDinners?: () => void;
}

/** Every sheet the meal plan screen opens, and the writes only they make. */
export const MealPlanSheets: React.FC<MealPlanSheetsProps> = ({
  sheets: { active, open, close },
  plan,
  figures,
  permissions,
  items,
  settingGoals,
  onSetGoals,
  onCloseGoals,
  onPlanDinners,
}) => {
  const { toShoppingListMain } = useAppNavigation();
  const { activePlanId, mealPlan } = plan;
  const homeName = useHeldHome(mealPlan?.homeId ?? null)?.name;
  const { createTemplateFromPlan, creatingTemplate } = useMealTemplateActions();
  const { generateShoppingList, loading: generating } =
    useGenerateShoppingList(activePlanId);
  const { duplicatePlan, loading: duplicating } = useDuplicateMealPlan();
  const { deleteMealPlan, deleting } = useMealPlanActions();
  const adding = active?.type === 'addMeal' ? active : null;

  return (
    <>
      <AddMealSheet
        visible={adding !== null}
        onClose={() => close('addMeal')}
        initialMealType={adding?.mealType}
        day={adding?.day}
        onAddRecipe={(recipeId, mealType) => {
          if (adding) items.addRecipe(recipeId, mealType, adding.day);
        }}
        onAddCustomMeal={(name, mealType) => {
          if (adding) items.addCustomMeal(name, mealType, adding.day);
        }}
      />

      <SaveAsTemplateSheet
        visible={active?.type === 'saveTemplate'}
        mealPlanId={activePlanId}
        // Both from the ACTIVE plan: the SELECTED one is what
        // `useActiveMealPlan` falls back from when it is deleted or unshared,
        // so naming from it labels one plan's template with another's name.
        mealPlanName={mealPlan?.name}
        homeName={homeName}
        onClose={() => close('saveTemplate')}
        onSave={async input => {
          if (await createTemplateFromPlan(input)) close('saveTemplate');
        }}
        saving={creatingTemplate}
      />

      <TemplateSheets
        browserVisible={active?.type === 'templates'}
        onCloseBrowser={() => close('templates')}
      />

      <GenerateShoppingListSheet
        visible={active?.type === 'shoppingList'}
        onClose={() => close('shoppingList')}
        onGenerate={async options => {
          if (!(await generateShoppingList(options))) return;
          close('shoppingList');
          toShoppingListMain();
        }}
        loading={generating}
        homeName={homeName}
        generatedListIds={figures.generatedListIds}
      />

      <MealPlanSettingsSheet
        visible={active?.type === 'settings'}
        mealPlanId={activePlanId}
        figures={figures}
        permissions={permissions}
        onClose={() => close('settings')}
        onPlanDinners={onPlanDinners}
        onSetGoals={onSetGoals}
        onDuplicate={() => open({ type: 'duplicate' })}
        onSaveAsTemplate={() => open({ type: 'saveTemplate' })}
        onDelete={deleteMealPlan}
        deleting={deleting}
      />

      <DuplicatePlanSheet
        visible={active?.type === 'duplicate'}
        // The ACTIVE plan, whose settings opened this sheet: the SELECTED one
        // is a different plan once the active-plan fallback fires.
        mealPlan={mealPlan}
        onClose={() => close('duplicate')}
        onDuplicate={async input => {
          if (await duplicatePlan(input)) close('duplicate');
        }}
        loading={duplicating}
      />

      {/* Over the plan's settings, which show the progress once it is saved. */}
      <NutritionGoalsSheet visible={settingGoals} onClose={onCloseGoals} />

      <PlannedMealCook {...items.cook} />
    </>
  );
};
