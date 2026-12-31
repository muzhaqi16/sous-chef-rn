import React, { useState } from 'react';
import { Controller } from 'react-hook-form';
import { useTranslation } from '#i18n';
import type { StaticScreenProps } from '@react-navigation/native';
import { FormScreen } from '#components/templates/FormScreen';
import { SubScreen } from '#components/templates/SubScreen';
import { DataStateView } from '#components/organisms/DataStateView';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useFormScreenExit } from '#hooks/navigation/useFormScreenExit';
import { useRecipeEditSession } from '#features/recipes/hooks/useRecipeEditSession';
import { useRecipeForm } from '#features/recipes/hooks/useRecipeForm';
import { RecipeBasicFields } from '#features/recipes/components/recipeForm/RecipeBasicFields';
import { RecipeCategoryFields } from '#features/recipes/components/recipeForm/RecipeCategoryFields';
import { RecipeIngredientList } from '#features/recipes/components/recipeForm/RecipeIngredientList';
import { useCaptureReview } from '#features/recipes/hooks/useCaptureReview';
import { useCaptureSources } from '#features/recipes/hooks/useCaptureSources';
import { useIngredientPasteSheet } from './useIngredientPasteSheet';
import { MAX_RECIPE_INGREDIENTS } from '#domain/recipeIngredientsPaging';
import { RecipeIngredientEditor } from '#features/recipes/components/recipeForm/RecipeIngredientEditor';
import { RecipeStepList } from '#features/recipes/components/recipeForm/RecipeStepList';
import { RecipeStepEditor } from '#features/recipes/components/recipeForm/RecipeStepEditor';
import { RecipeTagsSection } from '#features/recipes/components/recipeForm/RecipeTagsSection';
import type { IngredientFormState, StepFormState } from '../../types';
import { useScreenTransition } from '#hooks/performance/useScreenTransition';
import { recipesTestIDs } from '#features/recipes/testIDs';

export const RecipeFormScreen: React.FC<
  StaticScreenProps<{ recipeId?: string; captureId?: string } | undefined>
> = ({ route }) => {
  useScreenTransition('RecipeForm');
  const recipeId = route.params?.recipeId;
  const captureId = route.params?.captureId;
  const isEditMode = !!recipeId;

  const { t } = useTranslation('recipes');
  const { goBack } = useAppNavigation();
  // The editors open on what they edit: absent, a new line.
  const [ingredientEditor, setIngredientEditor] = useState<{
    ingredient?: IngredientFormState;
  } | null>(null);
  const [stepEditor, setStepEditor] = useState<{
    step?: StepFormState;
  } | null>(null);

  const form = useRecipeForm();

  const { unsavedChanges, leave } = useFormScreenExit(form.isDirty);

  const { save, saving, recipeState, retryRecipe, draftState, retryDraft } =
    useRecipeEditSession({ form, recipeId, captureId, onSaved: leave });

  // Ingredient handlers
  const handleEditIngredient = (ingredient: IngredientFormState) => {
    setIngredientEditor({ ingredient });
  };

  const handleAddIngredient = () => {
    setIngredientEditor({});
  };

  const paste = useIngredientPasteSheet({
    room: Math.max(0, MAX_RECIPE_INGREDIENTS - form.state.ingredients.length),
    onPasted: form.appendIngredients,
  });
  // A captured recipe's unlinked lines offer the items its capture proposed.
  const captureSources = useCaptureSources();
  const { review: captureReview } = useCaptureReview(
    captureSources.any ? recipeId : undefined,
  );

  const handleSaveIngredient = (ingredient: IngredientFormState) => {
    // Check if this is an existing ingredient being edited
    const existing = form.state.ingredients.find(i => i.id === ingredient.id);
    if (existing) {
      form.updateIngredient(ingredient.id, ingredient);
    } else {
      form.addIngredient(ingredient);
    }
  };

  // Step handlers
  const handleEditStep = (step: StepFormState) => {
    setStepEditor({ step });
  };

  const handleAddStep = () => {
    setStepEditor({});
  };

  const handleSaveStep = (step: StepFormState) => {
    const existing = form.state.steps.find(s => s.id === step.id);
    if (existing) {
      form.updateStep(step.id, step);
    } else {
      form.addStep(step);
    }
  };

  // A blank form here would read as a capture that found nothing.
  if (draftState === 'error' || draftState === 'offline') {
    return (
      <SubScreen
        title={t('recipes.createRecipe')}
        testID={recipesTestIDs.recipeFormScreen}
        scroll="none"
      >
        <DataStateView state={draftState} onRetry={retryDraft} />
      </SubScreen>
    );
  }

  // A blank form here would save over the recipe it failed to read.
  if (recipeState === 'error' || recipeState === 'offline') {
    return (
      <SubScreen
        title={t('recipes.editRecipe')}
        testID={recipesTestIDs.recipeFormScreen}
        scroll="none"
      >
        <DataStateView state={recipeState} onRetry={retryRecipe} />
      </SubScreen>
    );
  }

  return (
    <>
      <FormScreen
        title={isEditMode ? t('recipes.editRecipe') : t('recipes.createRecipe')}
        onClose={goBack}
        onSave={save}
        loading={saving}
        unsavedChanges={unsavedChanges}
        testID={recipesTestIDs.recipeFormScreen}
      >
        {/* Basic fields */}
        <RecipeBasicFields control={form.control} />

        {/* Category fields */}
        <RecipeCategoryFields
          state={form.state}
          updateField={form.updateField}
        />

        {/* Ingredients */}
        <Controller
          control={form.control}
          name="ingredients"
          render={({ field }) => (
            <RecipeIngredientList
              ref={field.ref}
              ingredients={form.state.ingredients}
              error={form.errors.ingredients?.message}
              onEditIngredient={handleEditIngredient}
              onRemoveIngredient={form.removeIngredient}
              onAddIngredient={handleAddIngredient}
              onPasteIngredients={paste?.open}
            />
          )}
        />

        {/* Steps */}
        <Controller
          control={form.control}
          name="steps"
          render={({ field }) => (
            <RecipeStepList
              ref={field.ref}
              steps={form.state.steps}
              error={form.errors.steps?.message}
              onEditStep={handleEditStep}
              onRemoveStep={form.removeStep}
              onAddStep={handleAddStep}
            />
          )}
        />

        {/* Tags */}
        <RecipeTagsSection
          diets={form.state.diets}
          healthGoals={form.state.healthGoals}
          intolerances={form.state.intolerances}
          onDietsChange={form.setDiets}
          onHealthGoalsChange={form.setHealthGoals}
          onIntolerancesChange={form.setIntolerances}
        />
      </FormScreen>

      {/* Bottom sheet editors */}
      <RecipeIngredientEditor
        visible={ingredientEditor !== null}
        ingredient={ingredientEditor?.ingredient}
        onDismiss={() => setIngredientEditor(null)}
        onSave={handleSaveIngredient}
        candidatesFor={captureReview?.candidatesFor}
      />
      <RecipeStepEditor
        visible={stepEditor !== null}
        step={stepEditor?.step}
        lastSection={form.state.steps.at(-1)?.section}
        onDismiss={() => setStepEditor(null)}
        onSave={handleSaveStep}
      />
      {paste?.sheet}
    </>
  );
};
