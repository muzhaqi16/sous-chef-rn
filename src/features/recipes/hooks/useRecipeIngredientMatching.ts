import { useApolloClient } from '@apollo/client/react';
import { atHeldMealVersion } from '#features/recipes/offline/cookReplay';
import type {
  CookDrawInputs,
  CookRecipeInputs,
} from '#features/recipes/offline/localWrites';
import { markRecipeAsCookedWrite } from '#features/recipes/offline/localWrites';
import { phoneUses } from '#features/recipes/offline/phoneCook';
import { RecipeCookUsesDocument } from '#features/recipes/graphql/recipe.generated';
import {
  drawsOf,
  droppedChoices,
  isLeftOut,
  type ChoiceReach,
  type CookUsage,
} from '#features/recipes/domain/cookReview';
import type { CookConfirmOutcome, CookPantry } from '#features/recipes/types';
import {
  cookOutcome,
  type CookDraw,
  type CookOutcome,
  type RecordedUse,
} from '#features/recipes/utils/cookOutcome';
import { skippedCopy } from '#features/recipes/utils/skippedCopy';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { appliedPayload } from '#apollo/utils/mutationPayload';
import type { SettledFailure } from '#apollo/utils/settleMutation';
import { readingOf, type Amount } from '#domain/measure';
import { emitTutorialEvent } from '#domain/tutorialEvents';
import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';
import { insideOf } from '#entities/pantryItem/domain/stackAmount';
import { leftAsRead } from '#entities/pantryItem/domain/stockDisplay';
import { useInTrackingUnit } from '#entities/pantryItem/pantryItemData';
import { type UnitIndex, useUnitIndex } from '#entities/unit/unitData';
import {
  ErrorCode,
  IngredientChoiceScope,
  type IngredientUsageInput,
  type QuantityInput,
} from '#graphql/generated/schemaTypes';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';
import { useTranslation, type TranslateFn } from '#i18n';
import { errorService } from '#services/errorService';
import { useRanOutText } from '#features/catalog/hooks/useRanOutText';
import { toastService } from '#services/toastService';
import { usesWithoutAccount } from '#store/accessors';
import { useUsesWithoutAccount } from '#store/useAppStore';
import { cappedNames } from '#utils/cappedNames';
import { logger } from '#utils/environment';
import { formatQuantityWithUnit, formatReading } from '#utils/formatQuantity';
import { generateEntityId } from '#utils/generateEntityId';
import { heldEntry } from '#utils/heldEntry';
import { countCook, type CookStart } from './countCook';
import { useCookLines } from './useCookLines';

/** What the cook entered beside its lines: the cooking log records it. */
export interface CookEntry {
  servings: number;
  notes?: string;
}

/** The planned meal a cook completes with it. */
interface PlannedMeal {
  readonly id: string;
}

export interface CookContext {
  startedFrom: CookStart;
  /** What the cook draws on. */
  pantry: CookPantry;
  plannedMeal?: PlannedMeal | null;
  /** Shows the meal as it now stands: changed, or cooked by someone else. */
  onMealChanged?: () => void;
}

/**
 * How a planned meal's cook is refused: the meal changed since it was read, or
 * another cook completed it. Either way the meal is shown as it now stands.
 */
export const plannedMealSettle = (
  t: TranslateFn<'recipes'>,
  { plannedMeal, onMealChanged }: Omit<CookContext, 'startedFrom' | 'pantry'>,
) =>
  plannedMeal
    ? {
        onVersionConflict: onMealChanged,
        copy: {
          CONFLICT: {
            title: t('labels.error'),
            body: t('recipes.mealAlreadyCooked'),
          },
        },
        ...(onMealChanged && { on: { CONFLICT: onMealChanged } }),
      }
    : {};

// Widened to `string`: a failure's code is read off an untyped channel.
const MEAL_ALREADY_COOKED: string = ErrorCode.Conflict;

/**
 * A planned meal another cook completed refuses every retry, so the cook ends
 * there under the "already cooked" message; any other refusal keeps the sheet,
 * whose next confirm reads the meal as it now stands.
 */
export const refusalEndsCook = (
  failure: SettledFailure,
  plannedMeal: PlannedMeal | null | undefined,
): boolean => !!plannedMeal && failure.code === MEAL_ALREADY_COOKED;

/** A cook row as the answer and the page read state it. */
interface CookedUseRow {
  quantityUsed: { value: number; unit: { id: string } };
  /** The stack drawn, with what it holds after the cook where the answer says. */
  pantryItem: { id: string; quantity?: { value: number } } | null;
}

const recordedUses = (
  rows: readonly { node: CookedUseRow }[],
  drawnOn: ReadonlyMap<string, PantryItem>,
  units: UnitIndex,
) =>
  rows.flatMap(({ node }): RecordedUse[] =>
    node.pantryItem
      ? [
          {
            pantryItemId: node.pantryItem.id,
            quantityUsed: node.quantityUsed.value,
            unit: heldEntry(units, node.quantityUsed.unit),
            // A later page names its stack by key alone: as the review read
            // it, which is what the device holds until the feed brings the cook.
            stackLeft:
              node.pantryItem.quantity?.value ??
              drawnOn.get(node.pantryItem.id)?.quantity ??
              0,
          },
        ]
      : [],
  );

const CHOICE_SCOPES: Record<ChoiceReach, IngredientChoiceScope> = {
  cook: IngredientChoiceScope.ThisCook,
  household: IngredientChoiceScope.Household,
};

const quantityInputOf = ({ quantity, unitId }: Amount): QuantityInput => ({
  value: quantity,
  unit: { id: unitId },
});

/**
 * A reviewed draw as the cook sends it, each amount in the unit it names. An
 * estimate goes beside the recipe's amount, which the use keeps.
 */
const usageInputOf = ({
  actualQuantity,
  actualUnitId,
  estimateFor,
  reach,
  ...usage
}: CookUsage): IngredientUsageInput => {
  const drawn = quantityInputOf({
    quantity: actualQuantity,
    unitId: actualUnitId,
  });
  return {
    ...usage,
    ...(reach && { choice: CHOICE_SCOPES[reach] }),
    ...(estimateFor
      ? {
          actualQuantity: quantityInputOf(estimateFor),
          estimatedQuantity: drawn,
        }
      : { actualQuantity: drawn }),
  };
};

// Each page is a request; a cook draws far fewer stacks than this many pages hold.
const MAX_USE_PAGES = 5;

/**
 * The cook of a recipe's lines as the sheet shows them: every draw stated,
 * recorded in one write, and reported by what it recorded.
 */
export function useRecipeIngredientMatching(
  recipeId: string | undefined,
  servings: number,
  { startedFrom, pantry, plannedMeal, onMealChanged }: CookContext,
) {
  const { t } = useTranslation('recipes');
  const units = useUnitIndex();
  const readingSystem = useReadingSystem();
  const { pantryId } = pantry;
  const withoutAccount = useUsesWithoutAccount();
  const ranOutText = useRanOutText();
  const client = useApolloClient();
  const cookSheet = useCookLines(recipeId, servings, pantry);
  const { lines } = cookSheet;
  const dropped = droppedChoices(lines);
  const toStackUnit = useInTrackingUnit();

  // The reviewed cook is the quick cook's own write with `shouldUseExactStacks`: one
  // transaction, so it deducts every stack stated or none. Held as a pending
  // layer that draws what it states.
  const reviewedCook = useLocalWrite(markRecipeAsCookedWrite, {
    fallback: t('recipes.markCookedFailed'),
    // The sheet reports the cook as a toast and stays open to retry.
    present: 'toast',
    ...plannedMealSettle(t, { plannedMeal, onMealChanged }),
  });

  /**
   * The rows a cook recorded past its answer's page, read while it is still the
   * recipe's newest log; null when they could not all be read.
   */
  const remainingUses = async (
    cookingLogId: string,
    after: string | null | undefined,
    drawnOn: ReadonlyMap<string, PantryItem>,
  ): Promise<RecordedUse[] | null> => {
    if (!recipeId) return null;
    const uses: RecordedUse[] = [];
    let cursor = after;
    for (let page = 0; page < MAX_USE_PAGES; page++) {
      if (!cursor) return uses;
      let result;
      try {
        result = await client.query({
          query: RecipeCookUsesDocument,
          variables: { recipeId, after: cursor },
          fetchPolicy: 'network-only',
        });
      } catch (error) {
        errorService.reportError(error, { operation: 'Read cook uses' });
      }
      if (result?.error) return null;
      const [edge] = result?.data?.recipeCookingLogsConnection.edges ?? [];
      if (edge?.node.id !== cookingLogId) return null;
      const connection = edge.node.pantryItemsUsedConnection;
      uses.push(...recordedUses(connection.edges, drawnOn, units));
      cursor = connection.pageInfo.hasNextPage
        ? connection.pageInfo.endCursor
        : null;
    }
    return cursor ? null : uses;
  };

  /** Each draw the sheet shows, under the stack it is taken from. */
  const drawsShown = (): { entry: CookDraw; stack: PantryItem }[] =>
    lines.flatMap(line => {
      const stacks = new Map(
        [
          ...line.options,
          ...line.substitutes.flatMap(({ parts }) => parts),
        ].map(({ stack }) => [stack.id, stack]),
      );
      return drawsOf(line).flatMap(usage => {
        const stack = stacks.get(usage.pantryItemId);
        if (!stack) return [];
        return [
          {
            stack,
            // A skip is reported by its stack's name and unit; the ask in the
            // stack's own unit is what the device can draw at once.
            entry: {
              stackName: stack.name,
              stackUnitId: stack.unitId,
              usage,
              inStackUnit: toStackUnit(
                stack.id,
                usage.actualQuantity,
                usage.actualUnitId,
              ),
            },
          },
        ];
      });
    });

  /**
   * Counts the cook, with how much of the sheet was a question and how much
   * the person changed; queued, nothing has said what it took.
   */
  const countReviewed = (
    cooked: { consumed_count: number; failed_count: number } | null,
  ) => {
    if (!recipeId) return;
    countCook(recipeId, {
      pantry_id: pantryId,
      started_from: startedFrom,
      state: cooked ? 'recorded' : 'queued',
      ...cooked,
      looked_count: lines.filter(({ place }) => place === 'look').length,
      changed_count: lines.filter(({ isChanged }) => isChanged).length,
    });
  };

  /** Records the cook with the draws shown; a refusal says so and keeps them. */
  const cookLines = async (cook: CookEntry): Promise<CookConfirmOutcome> => {
    if (!recipeId || !pantryId) return 'retry';
    const shown = drawsShown();
    const entries = shown.map(({ entry }) => entry);
    const ingredientsUsed = entries.map(({ usage }) => usage);
    // What the device can prove moves at once, as a use does; the rest waits.
    const draws = entries.map(
      ({ usage, inStackUnit }): CookDrawInputs => ({
        pantryItemId: usage.pantryItemId,
        delta: inStackUnit === null ? null : -inStackUnit,
        stated: { amount: usage.actualQuantity, unitId: usage.actualUnitId },
      }),
    );
    // What each drawn stack held as the cook confirmed.
    const drawnOn = new Map(shown.map(({ stack }) => [stack.id, stack]));
    // One cooking-log id per confirmed cook, queued with it, so a replay
    // converges on the same log instead of deducting again.
    const cookingLogId = generateEntityId();
    const variables = {
      input: {
        id: cookingLogId,
        recipeId,
        pantryId,
        shouldDeductFromPantry: true,
        // Each entry draws on the stack it names and no other; an
        // ingredient with no entry is left alone.
        shouldUseExactStacks: true,
        ingredientsUsed: ingredientsUsed.map(usageInputOf),
        ...(dropped.length > 0 && { droppedChoiceIngredientIds: dropped }),
        servingsCooked: cook.servings,
        notes: cook.notes,
        mealPlanItemId: plannedMeal?.id,
      },
    };
    const inputs: CookRecipeInputs = {
      draws,
      now: new Date().toISOString(),
      ...(plannedMeal && { meal: { id: plannedMeal.id, cookingLogId } }),
    };
    const settled = await reviewedCook.send(variables, inputs, {
      run: atHeldMealVersion,
    });
    // Applied and queued both succeed; a queued cook replays later.
    if (settled.failure) {
      return refusalEndsCook(settled.failure, plannedMeal) ? 'done' : 'retry';
    }
    emitTutorialEvent('recipe.cooked');

    if (usesWithoutAccount()) {
      reportPhoneCook(entries, phoneUses(pantryId, drawnOn), drawnOn);
      return 'done';
    }
    // Queued, nothing is deducted yet: the server has not taken it.
    if (settled.status === 'queued') {
      countReviewed(null);
      toastService.info(t('recipes.cookedQueued'));
      return 'done';
    }
    const data = appliedPayload(settled.data);
    // Replay diagnostics: `converged: true` means this client-minted cooking-log
    // id already existed (an idempotent replay), not a fresh cook.
    if (data?.converged) {
      logger.info('markRecipeAsCooked converged — replay of a reviewed cook', {
        recipeId,
      });
    }
    // What each stack recorded, not what was asked: another use may have left
    // a stack shorter than the review saw. The toast counts ingredients, and a
    // swap's parts are entries of one.
    const page = data?.cookingLog.pantryItemsUsedConnection;
    const rest = page?.pageInfo.hasNextPage
      ? await remainingUses(cookingLogId, page.pageInfo.endCursor, drawnOn)
      : [];
    const uses = [
      ...recordedUses(page?.edges ?? [], drawnOn, units),
      ...(rest ?? []),
    ];
    const outcome = cookOutcome(entries, data?.skippedIngredients ?? [], uses, {
      complete: !!page && rest !== null,
    });
    const failed = outcome.undeducted.size;
    const deductedCount = Math.max(
      0,
      new Set(ingredientsUsed.map(usage => usage.recipeIngredientId)).size -
        failed -
        outcome.unconfirmed.size,
    );
    reportCook(deductedCount, failed, outcome, uses, drawnOn);

    countReviewed({ consumed_count: deductedCount, failed_count: failed });
    return 'done';
  };

  /**
   * What a cook drew with no server to say: each ingredient the pantry gave
   * nothing for is named. One the cook switched off, or that states no amount,
   * asked for nothing.
   */
  const reportPhoneCook = (
    entries: readonly CookDraw[],
    uses: readonly RecordedUse[],
    drawnOn: ReadonlyMap<string, PantryItem>,
  ): void => {
    const outcome = cookOutcome(entries, [], uses, { complete: true });
    const asked = new Map(
      entries.map(entry => [entry.usage.recipeIngredientId, entry]),
    );
    const skipped = lines.filter(
      line => outcome.undeducted.has(line.ingredient.id) || isLeftOut(line),
    );
    countReviewed({
      consumed_count: asked.size - outcome.undeducted.size,
      failed_count: skipped.length,
    });
    if (skipped.length === 0) {
      reportCook(asked.size, 0, outcome, uses, drawnOn);
      return;
    }
    const undrawn = skippedCopy(t, {
      count: skipped.length,
      names: skipped.map(({ ingredient }) => ingredient.name),
      allUnitConversion: skipped.every(
        ({ option }) => option !== null && !option.held,
      ),
    });
    toastService.warning(t('recipes.markedCooked'), withRanOut(undrawn, uses));
  };

  /** What a cook's message adds: its own detail, and what ran out with it. */
  const withRanOut = (
    detail: string | null,
    uses: readonly RecordedUse[],
  ): { detail: string } | undefined => {
    const drawn = uses.filter(({ quantityUsed }) => quantityUsed > 0);
    const ranOut = ranOutText(drawn.map(({ pantryItemId }) => pantryItemId));
    const said = [detail, ranOut].filter(Boolean).join(' ');
    return said ? { detail: said } : undefined;
  };

  /** What the cook drew, stated from what it recorded. */
  const reportCook = (
    count: number,
    failed: number,
    { short, unconfirmed }: CookOutcome,
    uses: readonly RecordedUse[],
    drawnOn: ReadonlyMap<string, PantryItem>,
  ) => {
    if (unconfirmed.size > 0) {
      toastService.info(t('recipes.cookedUnconfirmed'));
      return;
    }
    if (count === 0 && failed === 0) {
      toastService.success(t('recipes.markedCookedNotDeducted'));
      return;
    }
    const drawn =
      failed > 0
        ? t('recipes.deductedFromPantryFailed', { count, failed })
        : t('recipes.deductedFromPantry', { count });
    if (short.length === 0) {
      toastService.success(drawn, withRanOut(null, uses));
      return;
    }
    const { shown, remainder } = cappedNames(
      short.map(draw => {
        const stack = drawnOn.get(draw.stackId);
        const inside =
          stack && stack.unitId === draw.unit?.id
            ? insideOf(draw.recorded, stack)
            : null;
        return t('recipes.substitutes.part', {
          amount: inside
            ? formatReading(readingOf(inside, readingSystem))
            : formatQuantityWithUnit(
                leftAsRead(draw.recorded, draw.unit?.type),
                draw.unit,
              ),
          name: draw.stackName,
        });
      }),
    );
    toastService.warning(
      drawn,
      withRanOut(
        remainder > 0
          ? t('recipes.onlyLeftMore', { left: shown, count: remainder })
          : t('recipes.onlyLeft', { left: shown, count: short.length }),
        uses,
      ),
    );
  };

  return {
    ...cookSheet,
    /**
     * Whether the cook has lines to report: one it takes from, one whose
     * remembered choice it drops, or, with no server to say, one it takes
     * nothing for.
     */
    reportsLines:
      dropped.length > 0 ||
      lines.some(
        line => drawsOf(line).length > 0 || (withoutAccount && isLeftOut(line)),
      ),
    cookLines,
  };
}
