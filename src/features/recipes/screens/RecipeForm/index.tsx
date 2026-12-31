import React, { useRef, useEffect, useState } from 'react';
import { Controller } from 'react-hook-form';
import { useTranslation } from '#i18n';
import { alertService } from '#services/alertService';
import type { StaticScreenProps } from '@react-navigation/native';
import { FormScreen } from '#components/templates/FormScreen';
import { SubScreen } from '#components/templates/SubScreen';
import { DataStateView } from '#components/organisms/DataStateView';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useFormScreenExit } from '#hooks/navigation/useFormScreenExit';
import {
  useRecipeFormWrites,
  type RecipeWriteFailure,
} from '#features/recipes/hooks/useRecipeFormWrites';
import { useRecipeForm } from '#features/recipes/hooks/useRecipeForm';
import { RecipeBasicFields } from '#features/recipes/components/recipeForm/RecipeBasicFields';
import { RecipeCategoryFields } from '#features/recipes/components/recipeForm/RecipeCategoryFields';
import { RecipeIngredientList } from '#features/recipes/components/recipeForm/RecipeIngredientList';
import { useCaptureDraft } from '#features/recipes/hooks/useCaptureDraft';
import { useCaptureReview } from '#features/recipes/hooks/useCaptureReview';
import { useCaptureSources } from '#features/recipes/hooks/useCaptureSources';
import { useRecipeCaptureActions } from '#features/recipes/store/recipeCaptureStore';
import { useIngredientPasteSheet } from './useIngredientPasteSheet';
import { MAX_RECIPE_INGREDIENTS } from '#domain/recipeIngredientsPaging';
import { RecipeIngredientEditor } from '#features/recipes/components/recipeForm/RecipeIngredientEditor';
import { RecipeStepList } from '#features/recipes/components/recipeForm/RecipeStepList';
import { RecipeStepEditor } from '#features/recipes/components/recipeForm/RecipeStepEditor';
import { RecipeTagsSection } from '#features/recipes/components/recipeForm/RecipeTagsSection';
import type {
  IngredientFormState,
  RecipeFormState,
  StepFormState,
} from '../../types';
import { localizedErrorMessage } from '#services/errorService';
import { useScreenTransition } from '#hooks/performance/useScreenTransition';
import { recipesTestIDs } from '#features/recipes/testIDs';
import { reportValidationErrors } from '#utils/validation/common';
import { presentFailure } from '#utils/errors/presentFailure';

/** The fields whose sections render their own validation message. */
const FIELDS_WITH_MESSAGES: ReadonlyArray<keyof RecipeFormState> = [
  'name',
  'description',
  'ingredients',
  'steps',
  'tips',
  'tags',
  'originalAuthor',
];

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

  const {
    editable,
    recipeState,
    retryRecipe,
    reloadRecipe,
    createRecipe,
    updateRecipe,
    saving,
  } = useRecipeFormWrites(recipeId);

  // The form fills once the recipe is read, and again only when asked to: a
  // row that changes while the person edits leaves what they typed.
  const { populateFromRecipe } = form;
  const [fillRound, setFillRound] = useState(0);
  const filledRound = useRef<number | null>(null);
  useEffect(() => {
    if (!editable || filledRound.current === fillRound) return;
    filledRound.current = fillRound;
    populateFromRecipe(editable);
  }, [editable, fillRound, populateFromRecipe]);

  // An incomplete capture fills a new recipe once, when its draft is read.
  const {
    draft: captureDraft,
    link: captureLink,
    draftState,
    retry: retryDraft,
  } = useCaptureDraft(captureId);
  const { populateFromCapture } = form;
  const filledFrom = useRef<string | null>(null);
  useEffect(() => {
    if (!captureId || !captureDraft || filledFrom.current === captureId) return;
    filledFrom.current = captureId;
    populateFromCapture(captureDraft, captureLink);
  }, [captureId, captureDraft, captureLink, populateFromCapture]);
  const { settle: settleCapture } = useRecipeCaptureActions();

  const { unsavedChanges, leave } = useFormScreenExit(form.isDirty);

  // A refusal naming a field the form renders a message for lands on it. An
  // edit made elsewhere since the form loaded offers to reload the form from it.
  const reportFailure = (failure: RecipeWriteFailure) => {
    const field = FIELDS_WITH_MESSAGES.find(name => name === failure.field);
    if (field) {
      form.setError(
        field,
        { type: 'server', message: failure.body },
        { shouldFocus: true },
      );
      return;
    }
    presentFailure(failure, {
      onConflictRefresh: () => {
        void reloadRecipe().then(read => {
          if (read && !read.error) {
            setFillRound(round => round + 1);
            return;
          }
          // The form keeps what was typed: resetting it to the copy the save
          // was refused against would lose the edit and conflict again.
          alertService.alert(
            t('recipes.loadFailed'),
            t('errors.codes.genericRetry'),
          );
        });
      },
    });
  };

  const onValid = async () => {
    // The save body is a local runner so the try holds one plain call: a
    // `?.`/`??`/ternary inside a try body bails the component out of the React
    // Compiler.
    const runSave = async () => {
      if (isEditMode && recipeId) {
        const outcome = await updateRecipe(recipeId, form.buildRecipeEdit());
        if (outcome.status === 'ok') {
          leave();
          return;
        }
        reportFailure(outcome.failure);
        return;
      }

      const outcome = await createRecipe(form.buildNewRecipe());
      if (outcome.status === 'ok') {
        // The capture it finished leaves the Recipes tab.
        if (captureId) settleCapture(captureId);
        leave();
        return;
      }
      reportFailure(outcome.failure);
    };

    try {
      await runSave();
    } catch (err: unknown) {
      alertService.alert(
        t('labels.error'),
        localizedErrorMessage(err, t('recipes.unexpectedError')),
      );
    }
  };

  // A field the user can fix is reported ON the field: the list sections carry
  // their own message, and the basic fields render theirs under the input.
  const handleSave = form.handleSubmit(onValid, reportValidationErrors);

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
        onSave={handleSave}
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
