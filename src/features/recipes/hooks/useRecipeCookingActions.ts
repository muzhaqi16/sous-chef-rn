import { useRef } from 'react';
import { useTranslation } from '#i18n';
import {
  plannedMealSettle,
  refusalEndsCook,
  useRecipeIngredientMatching,
  type CookContext,
  type CookEntry,
} from '#features/recipes/hooks/useRecipeIngredientMatching';
import { useRanOutText } from '#features/catalog/hooks/useRanOutText';
import { toastService } from '#services/toastService';
import { errorService } from '#services/errorService';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import type { CookRecipeInputs } from '#features/recipes/offline/localWrites';
import { emitTutorialEvent } from '#domain/tutorialEvents';
import { askForReviewAfterSuccess } from '#services/telemetry/reviewPrompt';
import { generateEntityId } from '#utils/generateEntityId';
import { appliedPayload } from '#apollo/utils/mutationPayload';
import { awaitsServer } from '#apollo/utils/settleMutation';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { logger } from '#utils/environment';
import { usesWithoutAccount } from '#store/accessors';
import {
  skippedCopy,
  type SkippedDeductions,
} from '#features/recipes/utils/skippedCopy';
import type { CookConfirmOutcome } from '#features/recipes/types';
import { markRecipeAsCookedWrite } from '#features/recipes/offline/localWrites';
import { atHeldMealVersion } from '#features/recipes/offline/cookReplay';
import { countCook } from './countCook';

interface UseRecipeCookingActionsOptions extends CookContext {
  recipeId: string;
  /** The servings entered now, which the lines are shown for. */
  servings: number;
}

interface FireMarkCookedVars extends CookEntry {
  shouldDeductFromPantry: boolean;
}

/** The pantry a deducting cook draws on; omitted, the server picks a default. */
const deductingFrom = (
  shouldDeductFromPantry: boolean,
  pantryId: string | null | undefined,
) => (shouldDeductFromPantry && pantryId ? { pantryId } : {});

/**
 * The one way a recipe is cooked: from a planned meal, whose cook completes it
 * in the same write, so it is cooked once.
 */
export function useRecipeCookingActions({
  recipeId,
  servings,
  startedFrom,
  pantry,
  plannedMeal,
  onMealChanged,
}: UseRecipeCookingActionsOptions) {
  const { t } = useTranslation('recipes');
  const { cookLines, reportsLines, holdLines, releaseLines, ...matching } =
    useRecipeIngredientMatching(recipeId, servings, {
      startedFrom,
      pantry,
      plannedMeal,
      onMealChanged,
    });
  const { pantryId } = pantry;
  const ranOutText = useRanOutText();

  const markCooked = useLocalWrite(markRecipeAsCookedWrite, {
    fallback: t('recipes.markCookedFailed'),
    present: 'toast',
    ...plannedMealSettle(t, { plannedMeal, onMealChanged }),
  });

  /**
   * Logs the cook under a minted id, so a replay cannot re-deduct the pantry.
   * `failure` is shown for a refused or failed write; `skipped` names
   * ingredients NOT deducted, which a bare success toast hides.
   */
  const fireMarkCooked = async (vars: FireMarkCookedVars) => {
    const id = generateEntityId();
    // The server picks the stacks, so the device draws none until it answers.
    const inputs: CookRecipeInputs = {
      draws: [],
      now: new Date().toISOString(),
      ...(plannedMeal && { meal: { id: plannedMeal.id, cookingLogId: id } }),
    };
    const settled = await markCooked.send(
      {
        input: {
          id,
          recipeId,
          servingsCooked: vars.servings,
          shouldDeductFromPantry: vars.shouldDeductFromPantry,
          notes: vars.notes,
          ...deductingFrom(vars.shouldDeductFromPantry, pantryId),
          mealPlanItemId: plannedMeal?.id,
        },
      },
      inputs,
      { run: atHeldMealVersion },
    );

    // Replay diagnostics: `converged: true` means this client-minted cooking-log
    // id already existed (an idempotent replay), not a fresh cook.
    const payload = appliedPayload(settled.data);
    if (payload?.converged) {
      logger.info('markRecipeAsCooked converged — replay of a committed cook', {
        recipeId,
        cookingLogId: id,
      });
    }

    // A line stating no amount ("salt, to taste") has nothing to deduct, so
    // its skip is the recipe as written, not something for the user to fix.
    const skippedIngredients = (payload?.skippedIngredients ?? []).filter(
      item => item.code !== ErrorCode.UnstatedAmount,
    );
    const skipped = {
      count: skippedIngredients.length,
      // Which lines, so the user knows what to fix. A blank name would read as
      // a gap in the list, so it drops out and the count still covers it.
      names: skippedIngredients
        .map(item => item.itemName)
        .filter(name => name.trim() !== ''),
      // The one cause the copy can name: no conversion reaches the stack's
      // unit. Reported only when it accounts for EVERY skip, since a mixed
      // batch has no single reason to state.
      allUnitConversion:
        skippedIngredients.length > 0 &&
        skippedIngredients.every(item => item.code === ErrorCode.UnitInvalid),
    };

    // The stacks it recorded a draw on: a draw stops at what a stack holds,
    // and an ingredient no stack serves draws nothing and is not skipped.
    const drawnOn = new Set(
      (payload?.cookingLog.pantryItemsUsedConnection.edges ?? []).map(
        // A stack deleted since still counts as drawn on.
        ({ node }) => node.pantryItem?.id ?? node.id,
      ),
    );
    const queued = awaitsServer(settled);

    if (settled.status !== 'failed') {
      emitTutorialEvent('recipe.cooked');
      askForReviewAfterSuccess();
      countCook(recipeId, {
        pantry_id: pantryId,
        started_from: startedFrom,
        state: queued ? 'queued' : 'recorded',
        // Queued, a deducting cook has yet to say what it took.
        ...(!(queued && vars.shouldDeductFromPantry) && {
          consumed_count: drawnOn.size,
          failed_count: skipped.count,
        }),
      });
    }
    return { failure: settled.failure, queued, skipped, drawnOn };
  };

  /** A queued cook is not taken yet: it says so, never that it deducted. */
  const queuedToast = (deducting: boolean) =>
    toastService.info(
      t(deducting ? 'recipes.cookedQueued' : 'recipes.cookedQueuedNotDeducted'),
    );

  /**
   * What a deducting cook recorded, never what it asked for: the lines it
   * skipped, else how many stacks it drew on, or that it drew on none; and how
   * many foods ran out with it.
   */
  const deductionToast = (
    skipped: SkippedDeductions,
    drawnOn: ReadonlySet<string>,
  ) => {
    const ranOut = ranOutText([...drawnOn]);
    if (skipped.count > 0) {
      toastService.warning(t('recipes.markedCooked'), {
        detail: [skippedCopy(t, skipped), ranOut].filter(Boolean).join(' '),
      });
      return;
    }
    toastService.success(
      drawnOn.size > 0
        ? t('recipes.markedCookedDeducted', { count: drawnOn.size })
        : t('recipes.markedCookedNotDeducted'),
      ranOut ? { detail: ranOut } : undefined,
    );
  };

  /** The cook with no line stated: the server picks the stacks it draws on. */
  const cookAsWritten = async (
    entry: CookEntry,
  ): Promise<CookConfirmOutcome> => {
    const { failure, queued, skipped, drawnOn } = await fireMarkCooked({
      ...entry,
      shouldDeductFromPantry: true,
    });
    // Refused: the sheet keeps what was entered, under the failure toast.
    if (failure)
      return refusalEndsCook(failure, plannedMeal) ? 'done' : 'retry';
    if (queued) queuedToast(true);
    else deductionToast(skipped, drawnOn);
    return 'done';
  };

  /** The cook alone, saying the pantry was left as it was. */
  const recordWithoutDeducting = async (
    entry: CookEntry,
  ): Promise<CookConfirmOutcome> => {
    const { failure, queued } = await fireMarkCooked({
      ...entry,
      shouldDeductFromPantry: false,
    });
    if (failure)
      return refusalEndsCook(failure, plannedMeal) ? 'done' : 'retry';
    if (queued) queuedToast(false);
    else toastService.success(t('recipes.markedCookedNotDeducted'));
    return 'done';
  };

  // One cook at a time: a tap while one is in flight is the same cook.
  const cooking = useRef(false);

  /** A send that throws: the sheet stays as entered, and says so. */
  const runCook = async (
    cook: () => Promise<CookConfirmOutcome>,
  ): Promise<CookConfirmOutcome> => {
    if (cooking.current) return 'retry';
    cooking.current = true;
    holdLines();
    let outcome: CookConfirmOutcome = 'retry';
    try {
      outcome = await cook();
    } catch (error) {
      errorService.reportError(error, { operation: 'Mark recipe cooked' });
      toastService.error(t('recipes.markCookedFailed'));
    }
    cooking.current = false;
    // A cook that is done closes the sheet, its lines still as confirmed.
    if (outcome === 'retry') releaseLines();
    return outcome;
  };

  /**
   * Cooks the lines the sheet shows, or the cook alone where none has a say.
   * With the lines unavailable the server picks the stacks, which nothing
   * does without an account.
   */
  const cook = (entry: CookEntry): Promise<CookConfirmOutcome> =>
    runCook(async () => {
      if (matching.status === 'loading') return 'retry';
      if (matching.status === 'shown' && reportsLines) return cookLines(entry);
      return matching.status === 'shown' || usesWithoutAccount()
        ? recordWithoutDeducting(entry)
        : cookAsWritten(entry);
    });

  const recordOnly = (entry: CookEntry): Promise<CookConfirmOutcome> =>
    runCook(() => recordWithoutDeducting(entry));

  return { ...matching, cook, recordOnly };
}
