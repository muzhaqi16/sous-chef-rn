import { useRef, useState } from 'react';
import { useTranslation, type TranslateFn } from '#i18n';
import { useApolloClient, useLazyQuery } from '@apollo/client/react';
import {
  RecipeIngredientMatchesDocument,
  RecipeCookUsesDocument,
  type RecipeIngredientMatchesQuery,
} from '#features/recipes/graphql/recipe.generated';
import type {
  IngredientMatch,
  RecipeIngredient,
} from '#entities/recipe/domain/recipe';
import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';
import {
  holdsPantryItem,
  useInTrackingUnit,
  usePantryItems,
} from '#entities/pantryItem/pantryItemData';
import {
  coversAlone,
  firstDrawn,
  getAvailabilityStatus,
  matchSummaryOf,
  type CookSubstitute,
  type CookUsage,
  type EditableMatch,
  type MatchUpdate,
} from '#features/recipes/domain/cookReview';
import { useRecipeRead } from '#features/recipes/offline/recipeData';
import {
  ErrorCode,
  RecipeIngredientStockState,
  type IngredientUsageInput,
} from '#graphql/generated/schemaTypes';
import type { SettledFailure } from '#apollo/utils/settleMutation';
import {
  cookOutcome,
  type CookDraw,
  type CookOutcome,
  type RecordedUse,
} from '#features/recipes/utils/cookOutcome';
import { skippedCopy } from '#features/recipes/utils/skippedCopy';
import { phoneMatches, phoneUses } from '#features/recipes/offline/phoneCook';
import { cappedNames } from '#utils/cappedNames';
import { usesWithoutAccount } from '#store/accessors';
import { useSelectedHomeId, useSelectedPantryId } from '#store/useAppStore';
import { RECIPE_INGREDIENTS_PAGE_SIZE } from '#domain/recipeIngredientsPaging';
import { formatQuantityWithUnit, formatReading } from '#utils/formatQuantity';
import {
  RecipeSubstitutesDocument,
  type RecipeSubstitutesQuery,
} from './useRecipeSubstitutes.generated';
import { toastService } from '#services/toastService';
import { Telemetry } from '#services/telemetry';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import type {
  CookDrawInputs,
  CookRecipeInputs,
} from '#features/recipes/offline/localWrites';
import { emitTutorialEvent } from '#domain/tutorialEvents';
import { generateEntityId } from '#utils/generateEntityId';
import { appliedPayload } from '#apollo/utils/mutationPayload';
import { logger } from '#utils/environment';
import { errorService } from '#services/errorService';
import { markRecipeAsCookedWrite } from '#features/recipes/offline/localWrites';
import { completingMeal } from '#features/recipes/offline/cookReplay';
import { type UnitIndex, useUnitIndex } from '#entities/unit/unitData';
import { heldEntry } from '#utils/heldEntry';
import { insideOf } from '#entities/pantryItem/domain/stackAmount';
import { type Amount, readingOf } from '#domain/measure';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';

type MatchAnswer =
  RecipeIngredientMatchesQuery['recipeIngredientMatches'][number];

const amountOf = (
  figure: { value: number; unitId: string } | null,
): Amount | null => figure && { quantity: figure.value, unitId: figure.unitId };

const toIngredientMatch = (
  { ingredient, suggestedQuantity, stock }: MatchAnswer,
  units: UnitIndex,
): IngredientMatch => {
  const stacks = stock.stacks.map(({ pantryItem, heldQuantity }) => ({
    id: pantryItem.id,
    held: amountOf(heldQuantity),
  }));
  const drawn = firstDrawn(stacks);
  return {
    ingredientId: ingredient.id,
    isAvailable: coversAlone(
      stock.state === RecipeIngredientStockState.Covered,
      drawn,
      amountOf(suggestedQuantity),
    ),
    suggestedQuantity: suggestedQuantity?.value ?? null,
    suggestedUnit: heldEntry(units, suggestedQuantity?.unit),
    matchedStackId: drawn?.id ?? null,
    alternativeStackIds: stacks
      .filter(stack => stack !== drawn)
      .map(stack => stack.id),
  };
};

/** What the cook entered before the review: the cooking log records it. */
export interface CookEntry {
  servings: number;
  notes?: string;
}

/** The planned meal a cook completes with it. */
interface PlannedMeal {
  readonly id: string;
}

export interface CookContext {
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
  { plannedMeal, onMealChanged }: CookContext,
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

type SubstituteOptionData = NonNullable<
  RecipeSubstitutesQuery['recipe']
>['ingredientsConnection']['edges'][number]['node']['substitutes'][number];

/** A swap as the answer offers it, each part by the stack it is drawn from. */
interface OfferedSwap {
  id: string;
  label: string;
  parts: {
    key: string;
    text: string;
    stackId: string | null;
    quantity: number;
    unitId: string;
  }[];
}

/**
 * A line under review: the server's match, and what the cook made of it. A
 * choice left null is the default the line's stacks give, as they stand now.
 */
interface ReviewLine {
  match: IngredientMatch;
  ingredient: RecipeIngredient;
  selectedStackId: string | null;
  adjustedQuantity: number | null;
  adjustedUnitId: string | null;
  included: boolean | null;
  swaps: OfferedSwap[];
  selectedSwapId: string | null;
  includedBeforeSwap: boolean | null;
}

/** The stacks a review names: each line's picks and its swaps' parts. */
const stacksNamed = (review: readonly ReviewLine[]): string[] => [
  ...new Set(
    review.flatMap(({ match, swaps }) => [
      ...(match.matchedStackId === null ? [] : [match.matchedStackId]),
      ...match.alternativeStackIds,
      ...swaps.flatMap(swap => swap.parts.flatMap(part => part.stackId ?? [])),
    ]),
  ),
];

/**
 * A swap's parts the pantry holds, each on its stack; null with none, since a
 * swap the pantry holds none of has nothing to draw.
 */
const heldSwap = (
  swap: OfferedSwap,
  stackOf: (id: string | null) => PantryItem | null,
): CookSubstitute | null => {
  const parts = swap.parts.flatMap(({ stackId, ...part }) => {
    const stack = stackOf(stackId);
    return stack ? [{ ...part, stack }] : [];
  });
  return parts.length === 0 ? null : { id: swap.id, label: swap.label, parts };
};

/** A line as the review shows it, on the stacks the pantry holds now. */
const editableOf = (
  line: ReviewLine,
  stackOf: (id: string | null) => PantryItem | null,
): EditableMatch => {
  const { match, ingredient } = line;
  const matchedStack = stackOf(match.matchedStackId);
  const status = getAvailabilityStatus({ match, matchedStack });
  // An empty stack would only fail the deduction; picking another stack
  // includes the line. One stating no amount has nothing to deduct until the
  // cook states it.
  const isIncluded =
    line.included ??
    (match.suggestedQuantity !== null &&
      !ingredient.isOptional &&
      (status === 'available' || status === 'partial'));
  const substitutes = line.swaps.flatMap(swap => heldSwap(swap, stackOf) ?? []);
  return {
    match,
    ingredient,
    matchedStack,
    stackOptions: matchedStack
      ? [
          matchedStack,
          ...match.alternativeStackIds.flatMap(id => stackOf(id) ?? []),
        ]
      : [],
    selectedStack: stackOf(line.selectedStackId),
    adjustedQuantity: line.adjustedQuantity,
    adjustedUnitId: line.adjustedUnitId,
    isIncluded,
    substitutes,
    selectedSubstitute:
      substitutes.find(swap => swap.id === line.selectedSwapId) ?? null,
    includedBeforeSubstitute: line.includedBeforeSwap ?? isIncluded,
  };
};

/** A line with the cook's change: a stack or a swap is kept by its id. */
const updatedLine = (line: ReviewLine, update: MatchUpdate): ReviewLine => ({
  ...line,
  ...(update.adjustedQuantity !== undefined && {
    adjustedQuantity: update.adjustedQuantity,
  }),
  ...(update.isIncluded !== undefined && { included: update.isIncluded }),
  ...(update.selectedStack !== undefined && {
    selectedStackId: update.selectedStack?.id ?? null,
  }),
  ...(update.selectedSubstitute !== undefined && {
    selectedSwapId: update.selectedSubstitute?.id ?? null,
  }),
  ...(update.includedBeforeSubstitute !== undefined && {
    includedBeforeSwap: update.includedBeforeSubstitute,
  }),
});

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

/** A reviewed draw as the cook sends it, its amount in the unit it names. */
const usageInputOf = ({
  actualQuantity,
  actualUnitId,
  ...usage
}: CookUsage): IngredientUsageInput => ({
  ...usage,
  actualQuantity: { value: actualQuantity, unit: { id: actualUnitId } },
});

// Each page is a request; a cook draws far fewer stacks than this many pages hold.
const MAX_USE_PAGES = 5;

export function useRecipeIngredientMatching(
  recipeId: string | undefined,
  { plannedMeal, onMealChanged }: CookContext = {},
) {
  const { t } = useTranslation('recipes');
  const units = useUnitIndex();
  const readingSystem = useReadingSystem();
  const pantryId = useSelectedPantryId();
  const homeId = useSelectedHomeId();
  const client = useApolloClient();
  // The answers name lines by id: the recipe's own, as its page shows them.
  const { recipe, lines } = useRecipeRead(recipeId);
  const [review, setReview] = useState<ReviewLine[]>([]);
  const [isSheetVisible, setIsSheetVisible] = useState(false);
  // The stacks the review names, live: what each holds as the cook decides.
  const stacks = usePantryItems(stacksNamed(review));
  const toStackUnit = useInTrackingUnit();
  const stackById = new Map(stacks.map(stack => [stack.id, stack]));
  const stackOf = (id: string | null): PantryItem | null =>
    id === null ? null : stackById.get(id) ?? null;
  const editableMatches = review.map(line => editableOf(line, stackOf));

  const [loadMatchesQuery] = useLazyQuery(
    RecipeIngredientMatchesDocument,
    // Matches read current pantry stock, so a reopened flow must ask again;
    // a re-execute otherwise inherits the client's `cache-first`.
    {
      fetchPolicy: 'network-only',
      nextFetchPolicy: 'network-only',
    },
  );

  // Substitutes read the same pantry stock, so a reopened review asks again.
  const [loadSubstitutesQuery] = useLazyQuery(RecipeSubstitutesDocument, {
    fetchPolicy: 'network-only',
    nextFetchPolicy: 'network-only',
  });
  // The newest review's read: a slower one from an earlier open, scaled to
  // its servings, never lands on a later review.
  const substitutesRead = useRef(0);

  /** A swap at the amount cooked: scaled parts are for the recipe as written. */
  const offeredSwap = (
    option: SubstituteOptionData,
    servingsRatio: number,
  ): OfferedSwap => {
    const ratio = option.isScaled ? servingsRatio : 1;
    const parts = option.parts.map(part => {
      const quantity = part.quantity.value * ratio;
      const { unit } = part.quantity;
      return {
        key: part.item.id,
        text: t('recipes.substitutes.part', {
          amount: formatQuantityWithUnit(quantity, heldEntry(units, unit)),
          name: part.item.name,
        }),
        stackId: part.pantryItem?.id ?? null,
        quantity,
        unitId: unit.id,
      };
    });
    return {
      id: option.substitute.id,
      label: parts.map(part => part.text).join(', '),
      parts,
    };
  };

  /**
   * Offers swaps on the rows the server says the pantry does not cover, once
   * the review is open: a failed read leaves the rows as they are.
   */
  const loadSubstitutes = async (
    uncovered: ReadonlySet<string>,
    servings: number,
  ) => {
    substitutesRead.current += 1;
    const read = substitutesRead.current;
    if (!recipeId || !homeId || !pantryId || uncovered.size === 0) return;
    let result;
    try {
      result = await loadSubstitutesQuery({
        variables: {
          recipeId,
          homeId,
          pantryId,
          ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE,
        },
      });
    } catch (error) {
      errorService.reportError(error, {
        operation: 'Load recipe substitutes error:',
      });
    }
    const answered = result?.error ? null : result?.data?.recipe;
    if (!answered || read !== substitutesRead.current) return;
    const ratio = scaleFor(servings);
    const swaps = new Map<string, OfferedSwap[]>();
    for (const { node } of answered.ingredientsConnection.edges) {
      if (!uncovered.has(node.id) || node.substitutes.length === 0) continue;
      swaps.set(
        node.id,
        node.substitutes.map(option => offeredSwap(option, ratio)),
      );
    }
    if (swaps.size === 0) return;
    setReview(prev =>
      prev.map(line => {
        const offered = swaps.get(line.ingredient.id);
        return offered ? { ...line, swaps: offered } : line;
      }),
    );
  };

  // The reviewed cook is the quick cook's own write with `shouldUseExactStacks`: one
  // transaction, so it deducts every stack stated or none. Held as a pending
  // layer that draws what it states.
  const reviewedCook = useLocalWrite(markRecipeAsCookedWrite, {
    fallback: t('recipes.markCookedFailed'),
    // The review sheet reports the cook as a toast and stays open to retry.
    present: 'toast',
    ...plannedMealSettle(t, { plannedMeal, onMealChanged }),
  });
  const cooking = useRef(false);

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

  /** As the cook scales every amount: servings / Recipe.servings. */
  const scaleFor = (servings: number): number => {
    const written = recipe?.servings ?? 0;
    return written > 0 ? servings / written : 1;
  };

  /** Each line's draw as the server matches it; null when it could not say. */
  const serverMatches = async (
    servings: number,
    from: { recipeId: string; pantryId: string },
  ): Promise<IngredientMatch[] | null> => {
    let result;
    try {
      result = await loadMatchesQuery({
        variables: { ...from, servingsToCook: servings },
      });
    } catch (error) {
      errorService.reportError(error, {
        operation: 'Load recipe matches error:',
      });
    }
    // A read that failed (offline) is not an empty answer, and the matches held
    // from before it are not the stock as it stands.
    if (result?.error) return null;
    return (
      result?.data?.recipeIngredientMatches.map(answer =>
        toIngredientMatch(answer, units),
      ) ?? null
    );
  };

  /**
   * Opens the review over the recipe's draws: `empty` for a recipe with no
   * ingredient to draw, `unavailable` when the review could not be read.
   */
  const loadMatches = async (
    servings: number,
  ): Promise<'loaded' | 'empty' | 'unavailable'> => {
    if (!recipeId || !pantryId) {
      toastService.error(t('recipes.recipeOrPantryUnavailable'));
      return 'unavailable';
    }

    const withoutAccount = usesWithoutAccount();
    const matches = withoutAccount
      ? phoneMatches(lines, scaleFor(servings), pantryId)
      : await serverMatches(servings, { recipeId, pantryId });
    if (!matches) return 'unavailable';
    if (matches.length === 0) return 'empty';

    const lineOf = new Map(lines.map(line => [line.id, line]));
    const reviewed = matches.flatMap((match): ReviewLine[] => {
      // A line the page does not show (an edit the server has not taken yet)
      // is surfaced, not drawn from.
      const ingredient = lineOf.get(match.ingredientId);
      if (!ingredient) {
        logger.warn(
          '[useRecipeIngredientMatching] a match names a line the recipe does not show; dropping it',
          { recipeId, ingredientId: match.ingredientId },
        );
        return [];
      }
      return [
        {
          match,
          ingredient,
          selectedStackId: match.matchedStackId,
          adjustedQuantity: match.suggestedQuantity,
          adjustedUnitId:
            match.suggestedUnit?.id ?? ingredient.unit?.id ?? null,
          included: null,
          swaps: [],
          selectedSwapId: null,
          includedBeforeSwap: null,
        },
      ];
    });

    setReview(reviewed);
    setIsSheetVisible(true);
    // Only the server knows what stands in for a food.
    if (withoutAccount) return 'loaded';
    void loadSubstitutes(
      new Set(
        reviewed
          .filter(
            // As the line reads: a stack the device does not hold is missing.
            ({ match }) =>
              !match.isAvailable ||
              match.matchedStackId === null ||
              !holdsPantryItem(match.matchedStackId),
          )
          .map(({ ingredient }) => ingredient.id),
      ),
      servings,
    );
    return 'loaded';
  };

  const updateMatch = (index: number, updates: MatchUpdate) => {
    setReview(prev =>
      prev.map((line, at) =>
        at === index ? updatedLine(line, updates) : line,
      ),
    );
  };

  const confirmConsumption = async (cook?: CookEntry) => {
    if (!recipeId || !pantryId) return;

    // Each entry keeps its stack's name and unit: a skip reports it by them.
    // Its ask in the stack's own unit is what the device can draw at once.
    const entry = (stack: PantryItem, usage: CookUsage): CookDraw => ({
      stackName: stack.name,
      stackUnitId: stack.unitId,
      usage,
      inStackUnit: toStackUnit(
        stack.id,
        usage.actualQuantity,
        usage.actualUnitId,
      ),
    });
    const entries: CookDraw[] = editableMatches.flatMap(em => {
      const swap = em.selectedSubstitute;
      if (swap) {
        if (!em.isIncluded) return [];
        // Its parts are drawn instead; the ingredient's own stacks are not.
        return swap.parts.map(part =>
          entry(part.stack, {
            recipeIngredientId: em.ingredient.id,
            pantryItemId: part.stack.id,
            actualQuantity: part.quantity,
            actualUnitId: part.unitId,
            substituteId: swap.id,
          }),
        );
      }
      const pantryItem = em.selectedStack;
      const quantity = em.adjustedQuantity;
      // Stated in the line's unit, else the server's, else the stack's own; a
      // stack whose unit the server has not named yet has none to state.
      const unitId =
        em.adjustedUnitId ?? em.match.suggestedUnit?.id ?? pantryItem?.unitId;
      if (
        !em.isIncluded ||
        !pantryItem ||
        quantity === null ||
        quantity <= 0 ||
        !unitId
      ) {
        return [];
      }
      return [
        entry(pantryItem, {
          recipeIngredientId: em.ingredient.id,
          pantryItemId: pantryItem.id,
          actualQuantity: quantity,
          actualUnitId: unitId,
        }),
      ];
    });
    const ingredientsUsed = entries.map(({ usage }) => usage);

    if (ingredientsUsed.length === 0) {
      toastService.info(t('recipes.noIngredientsForDeduction'));
      return;
    }

    // One cooking-log id per confirmed cook, queued with it, so a replay
    // converges on the same log instead of deducting again. A tap while it is
    // in flight is the same cook.
    if (cooking.current) return;
    cooking.current = true;
    // What the device can prove moves at once, as a use does; the rest waits.
    const draws = entries.map(
      ({ usage, inStackUnit }): CookDrawInputs => ({
        pantryItemId: usage.pantryItemId,
        delta: inStackUnit === null ? null : -inStackUnit,
        stated: { amount: usage.actualQuantity, unitId: usage.actualUnitId },
      }),
    );
    // What each drawn stack held as the cook confirmed.
    const drawnOn = new Map(
      editableMatches
        .flatMap(({ selectedStack, selectedSubstitute }) => [
          ...(selectedStack ? [selectedStack] : []),
          ...(selectedSubstitute?.parts.map(part => part.stack) ?? []),
        ])
        .map((stack): [string, PantryItem] => [stack.id, stack]),
    );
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
        servingsCooked: cook?.servings,
        notes: cook?.notes,
      },
    };
    const inputs: CookRecipeInputs = {
      draws,
      now: new Date().toISOString(),
      ...(plannedMeal && { meal: { id: plannedMeal.id, cookingLogId } }),
    };
    const completing = completingMeal(plannedMeal?.id);
    // A send that throws releases the guard too, or every later confirm is lost.
    let settled: Awaited<ReturnType<typeof reviewedCook.send>>;
    try {
      settled = await reviewedCook.send(variables, inputs, completing);
    } catch (error) {
      cooking.current = false;
      errorService.reportError(error, { operation: 'Record reviewed cook' });
      toastService.error(t('recipes.markCookedFailed'));
      return;
    }
    cooking.current = false;
    // Applied and queued both succeed; a queued cook replays later.
    if (settled.failure) {
      if (refusalEndsCook(settled.failure, plannedMeal)) {
        setIsSheetVisible(false);
        setReview([]);
      }
      return;
    }
    emitTutorialEvent('recipe.cooked');
    setIsSheetVisible(false);
    setReview([]);

    if (usesWithoutAccount()) {
      reportPhoneCook(entries, phoneUses(pantryId, drawnOn), drawnOn);
      return;
    }
    // Queued, nothing is deducted yet: the server has not taken it.
    if (settled.status === 'queued') {
      toastService.info(t('recipes.cookedQueued'));
      return;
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
    const outcome = cookOutcome(
      entries,
      data?.skippedIngredients ?? [],
      [...recordedUses(page?.edges ?? [], drawnOn, units), ...(rest ?? [])],
      { complete: !!page && rest !== null },
    );
    const failed = outcome.undeducted.size;
    const deductedCount = Math.max(
      0,
      new Set(ingredientsUsed.map(usage => usage.recipeIngredientId)).size -
        failed -
        outcome.unconfirmed.size,
    );
    reportCook(deductedCount, failed, outcome, drawnOn);

    Telemetry.trackEvent('recipe_consumption_confirmed', {
      recipe_id: recipeId,
      pantry_id: pantryId,
      consumed_count: deductedCount,
      failed_count: failed,
    });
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
    const skipped = editableMatches.filter(
      ({ ingredient, match, selectedStack }) =>
        outcome.undeducted.has(ingredient.id) ||
        (!selectedStack &&
          !ingredient.isOptional &&
          match.suggestedQuantity !== null),
    );
    Telemetry.trackEvent('recipe_consumption_confirmed', {
      recipe_id: recipeId,
      pantry_id: pantryId,
      consumed_count: asked.size - outcome.undeducted.size,
      failed_count: skipped.length,
    });
    if (skipped.length === 0) {
      reportCook(asked.size, 0, outcome, drawnOn);
      return;
    }
    toastService.warning(t('recipes.markedCooked'), {
      detail: skippedCopy(t, {
        count: skipped.length,
        names: skipped.map(({ ingredient }) => ingredient.name),
        allUnitConversion: skipped.every(
          ({ ingredient }) => asked.get(ingredient.id)?.inStackUnit === null,
        ),
      }),
    });
  };

  /** What the cook drew, stated from what it recorded. */
  const reportCook = (
    count: number,
    failed: number,
    { short, unconfirmed }: CookOutcome,
    drawnOn: ReadonlyMap<string, PantryItem>,
  ) => {
    if (unconfirmed.size > 0) {
      toastService.info(t('recipes.cookedUnconfirmed'));
      return;
    }
    const drawn =
      failed > 0
        ? t('recipes.deductedFromPantryFailed', { count, failed })
        : t('recipes.deductedFromPantry', { count });
    if (short.length === 0) {
      toastService.success(drawn);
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
            : formatQuantityWithUnit(draw.recorded, draw.unit),
          name: draw.stackName,
        });
      }),
    );
    toastService.warning(drawn, {
      detail:
        remainder > 0
          ? t('recipes.onlyLeftMore', { left: shown, count: remainder })
          : t('recipes.onlyLeft', { left: shown, count: short.length }),
    });
  };

  const closeSheet = () => {
    setIsSheetVisible(false);
  };

  return {
    loadMatches,
    editableMatches,
    updateMatch,
    matchSummary: matchSummaryOf(editableMatches),
    confirmConsumption,
    confirmLoading: reviewedCook.sending,
    isSheetVisible,
    closeSheet,
    hasPantry: !!pantryId,
  };
}
