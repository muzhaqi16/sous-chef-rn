import { useEffect, useRef, useState } from 'react';
import { useRecipeCaptureActions } from '#features/recipes/store/recipeCaptureStore';
import { refusedRecipeField } from '#features/recipes/utils/recipeFormConfig';
import { useTranslation } from '#i18n';
import { alertService } from '#services/alertService';
import { localizedErrorMessage } from '#services/errorService';
import { presentFailure } from '#utils/errors/presentFailure';
import { reportValidationErrors } from '#utils/validation/common';
import { useCaptureDraft } from './useCaptureDraft';
import type { useRecipeForm } from './useRecipeForm';
import {
  useRecipeFormWrites,
  type RecipeWriteFailure,
} from './useRecipeFormWrites';

interface RecipeEditSessionOptions {
  form: ReturnType<typeof useRecipeForm>;
  /** The recipe it edits; absent, it makes a new one. */
  recipeId: string | undefined;
  /** The incomplete capture a new recipe starts from. */
  captureId: string | undefined;
  onSaved: () => void;
}

/**
 * What fills the recipe form, its save, and where a refusal shows: on its
 * field, or as an alert.
 */
export function useRecipeEditSession({
  form,
  recipeId,
  captureId,
  onSaved,
}: RecipeEditSessionOptions) {
  const { t } = useTranslation('recipes');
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

  // A refusal naming a field the form renders a message for lands on it. An
  // edit made elsewhere since the form loaded offers to reload the form from it.
  const reportFailure = (failure: RecipeWriteFailure) => {
    const field = refusedRecipeField(failure.field);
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
    // `?.`/`??`/ternary inside a try body bails the hook out of the React
    // Compiler.
    const runSave = async () => {
      const outcome = recipeId
        ? await updateRecipe(recipeId, form.buildRecipeEdit())
        : await createRecipe(form.buildNewRecipe());
      if (outcome.status !== 'ok') {
        reportFailure(outcome.failure);
        return;
      }
      // The capture a new recipe finished leaves the Recipes tab.
      if (!recipeId && captureId) settleCapture(captureId);
      onSaved();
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

  return {
    // A field the user can fix is reported ON the field: the list sections
    // carry their own message, and the basic fields render theirs under the
    // input.
    save: form.handleSubmit(onValid, reportValidationErrors),
    saving,
    recipeState,
    retryRecipe,
    /** Whether the capture's draft is read. */
    draftState,
    retryDraft,
  };
}
