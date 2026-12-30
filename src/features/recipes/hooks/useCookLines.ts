import { useEffect, useState } from 'react';
import { skipToken, useQuery } from '@apollo/client/react';
import { useTranslation } from '#i18n';
import type { Amount } from '#domain/measure';
import { RECIPE_INGREDIENTS_PAGE_SIZE } from '#domain/recipeIngredientsPaging';
import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';
import { usePantryItems } from '#entities/pantryItem/pantryItemData';
import { shownUnitOf } from '#entities/recipe/domain/recipe';
import { kitchenAmount } from '#entities/unit/domain/kitchenAmount';
import { useUnitIndex } from '#entities/unit/unitData';
import {
  atServings,
  cookLineOf,
  coversAlone,
  firstDrawn,
  givingWayTo,
  matchesOnPhone,
  pickedOption,
  rememberedOnce,
  stackOptionsOf,
  withChange,
  type CookLine,
  type CookSubstitute,
  type LineChange,
  type LineChoice,
  type LineMatch,
} from '#features/recipes/domain/cookReview';
import {
  RecipeIngredientMatchesDocument,
  type RecipeIngredientMatchesQuery,
} from '#features/recipes/graphql/recipe.generated';
import { usePhonePantry } from '#features/recipes/offline/phoneCook';
import { useRecipeRead } from '#features/recipes/offline/recipeData';
import type { CookPantry } from '#features/recipes/types';
import { RecipeIngredientStockState } from '#graphql/generated/schemaTypes';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { useDebouncedValue } from '#hooks/utils/useDebouncedValue';
import { useUsesWithoutAccount } from '#store/useAppStore';
import { logger } from '#utils/environment';
import { formatQuantityWithUnit } from '#utils/formatQuantity';
import {
  RecipeSubstitutesDocument,
  type RecipeSubstitutesQuery,
} from './useRecipeSubstitutes.generated';

type MatchAnswer =
  RecipeIngredientMatchesQuery['recipeIngredientMatches'][number];

const amountOf = (
  figure: { value: number; unitId: string } | null,
): Amount | null => figure && { quantity: figure.value, unitId: figure.unitId };

const toLineMatch = ({
  ingredient,
  suggestedQuantity,
  stock,
}: MatchAnswer): LineMatch => ({
  ingredientId: ingredient.id,
  foodId: ingredient.item?.rootId ?? null,
  needed: amountOf(suggestedQuantity),
  stacks: stock.stacks.map(
    ({ pantryItem, heldQuantity, estimatedUse, isChosen }) => ({
      id: pantryItem.id,
      held: amountOf(heldQuantity),
      estimated: amountOf(estimatedUse),
      isChosen,
    }),
  ),
  isCovered: stock.state === RecipeIngredientStockState.Covered,
  isUntrackedBasic: stock.state === RecipeIngredientStockState.UntrackedBasic,
});

/** What the server last answered, and what it was asked. */
interface LinesRead {
  readonly recipeId: string;
  readonly pantryId: string;
  readonly servingsToCook: number;
  readonly answered: readonly MatchAnswer[];
}

type SubstituteOption = NonNullable<
  RecipeSubstitutesQuery['recipe']
>['ingredientsConnection']['edges'][number]['node']['substitutes'][number];

/** Servings typed digit by digit settle before the server is asked. */
const SERVINGS_SETTLE_MS = 300;

/** `unavailable`: nobody can say which stacks the cook would draw. */
export type CookLinesStatus = 'loading' | 'shown' | 'unavailable';

/**
 * A recipe's lines at the servings cooked, each with what the cook takes for
 * it from the pantry. The person's choices are kept by line, so they
 * stand when the servings or the stock change.
 */
export function useCookLines(
  recipeId: string | undefined,
  servings: number,
  { homeId, pantryId }: CookPantry,
) {
  const { t } = useTranslation('recipes');
  const units = useUnitIndex();
  const withoutAccount = useUsesWithoutAccount();
  const phonePantry = usePhonePantry(withoutAccount ? pantryId : null);
  // The answers name lines by id: the recipe's own, as its page shows them.
  const {
    recipe,
    lines: recipeLines,
    linesUnread,
    loading: recipeLoading,
  } = useRecipeRead(recipeId);
  const [choices, setChoices] = useState<ReadonlyMap<string, LineChoice>>(
    new Map(),
  );

  const [heldQuestions, setHeldQuestions] = useState<readonly string[]>([]);
  /** The lines being cooked: their draws leave the pantry as they are sent. */
  const [confirmed, setConfirmed] = useState<readonly CookLine[] | null>(null);

  const settledServings = useDebouncedValue(servings, SERVINGS_SETTLE_MS);
  const cooked = withoutAccount ? servings : settledServings;
  // As the cook scales every amount: servings / Recipe.servings.
  const written = recipe?.servings ?? 0;
  const scale = written > 0 ? cooked / written : 1;

  const asked =
    recipeId && pantryId && !withoutAccount
      ? { recipeId, pantryId, servingsToCook: cooked }
      : null;
  const answer = useQuery(
    RecipeIngredientMatchesDocument,
    // The stock as it stands: an answer held from an earlier cook is not it.
    asked ? { variables: asked, fetchPolicy: 'network-only' } : skipToken,
  );
  useApolloErrorLogger(RecipeIngredientMatchesDocument, answer.error);

  // Lines held beside an error are not the stock as it stands.
  const answered =
    answer.loading || answer.error
      ? undefined
      : answer.data?.recipeIngredientMatches;
  const [read, setRead] = useState<LinesRead | null>(null);
  if (
    asked &&
    answered &&
    (answered !== read?.answered ||
      asked.servingsToCook !== read.servingsToCook)
  ) {
    setRead({ ...asked, answered });
  }
  // The lines last read stay, at the servings entered now, while others are
  // read and when they can't be.
  const serverMatches = (): LineMatch[] | null =>
    asked &&
    read?.recipeId === asked.recipeId &&
    read.pantryId === asked.pantryId
      ? read.answered.map(line =>
          atServings(toLineMatch(line), cooked / read.servingsToCook),
        )
      : null;
  const matches = withoutAccount
    ? phonePantry && matchesOnPhone(recipeLines, scale, phonePantry)
    : serverMatches();

  const isReading =
    recipeLoading ||
    (asked !== null && (answer.loading || cooked !== servings));
  const status: CookLinesStatus = isReading
    ? 'loading'
    : // A recipe nobody could read, or read whole, has lines the sheet can't show.
    matches && recipe && !linesUnread
    ? 'shown'
    : 'unavailable';

  const lineOf = new Map(recipeLines.map(line => [line.id, line]));
  // A line the page does not show yet (an edit still to sync) is not drawn.
  const shownMatches = status === 'unavailable' ? [] : matches ?? [];
  const known = shownMatches.flatMap(match => {
    const ingredient = lineOf.get(match.ingredientId);
    return ingredient ? [{ match, ingredient }] : [];
  });
  const dropped =
    status === 'shown' ? (matches?.length ?? 0) - known.length : 0;
  useEffect(() => {
    if (dropped === 0) return;
    logger.warn('[useCookLines] matches name lines the recipe does not show', {
      recipeId,
      dropped,
    });
  }, [dropped, recipeId]);

  const isUncovered = (
    match: LineMatch,
    stackOf: (id: string) => PantryItem | undefined,
  ) =>
    !match.isUntrackedBasic &&
    !coversAlone(
      match.isCovered,
      firstDrawn(stackOptionsOf(match, stackOf)),
      match.needed,
    );

  // The stacks the answers and the person name, live: what each holds as they decide.
  const namedStacks = new Map(
    usePantryItems([
      ...new Set([
        ...known.flatMap(({ match }) => match.stacks.map(s => s.id)),
        ...[...choices.values()].flatMap(({ stackId }) => stackId ?? []),
      ]),
    ]).map(stack => [stack.id, stack]),
  );
  const uncovered = new Set(
    known
      .filter(({ match }) => isUncovered(match, id => namedStacks.get(id)))
      .map(({ ingredient }) => ingredient.id),
  );

  // Only the server knows what stands in for a food.
  const swapsAsked =
    asked && homeId && uncovered.size > 0 && !confirmed
      ? {
          recipeId: asked.recipeId,
          homeId,
          pantryId: asked.pantryId,
          ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE,
        }
      : null;
  const swapsAnswer = useQuery(
    RecipeSubstitutesDocument,
    swapsAsked
      ? { variables: swapsAsked, fetchPolicy: 'network-only' }
      : skipToken,
  );
  useApolloErrorLogger(RecipeSubstitutesDocument, swapsAnswer.error);
  const swapNodes = swapsAnswer.error
    ? []
    : (swapsAnswer.data?.recipe?.ingredientsConnection.edges ?? []).flatMap(
        ({ node }) => (uncovered.has(node.id) ? [node] : []),
      );
  const swapStacks = new Map(
    usePantryItems([
      ...new Set(
        swapNodes.flatMap(({ substitutes }) =>
          substitutes.flatMap(({ parts }) =>
            parts.flatMap(part => part.pantryItem?.id ?? []),
          ),
        ),
      ),
    ]).map(stack => [stack.id, stack]),
  );

  /** A swap at the amount cooked; none where the pantry holds none of its parts. */
  const heldSwap = (
    { substitute, isScaled, parts }: SubstituteOption,
    ingredientId: string,
  ): CookSubstitute[] => {
    const ingredient = lineOf.get(ingredientId);
    const shownIn = ingredient && shownUnitOf(ingredient)?.id;
    // Scaled parts are for the recipe as written.
    const ratio = isScaled ? scale : 1;
    const worded = parts.map(
      ({ quantity: { value, unit }, item, pantryItem }) => {
        const quantity = value * ratio;
        const shown = kitchenAmount(
          { quantity, unitId: unit.id },
          units,
          isScaled ? shownIn : null,
        );
        return {
          key: item.id,
          text: t('recipes.substitutes.part', {
            amount: formatQuantityWithUnit(
              shown.quantity,
              units.get(shown.unitId),
            ),
            name: item.name,
          }),
          stack: pantryItem ? swapStacks.get(pantryItem.id) : undefined,
          quantity,
          unitId: unit.id,
        };
      },
    );
    const held = worded.flatMap(({ stack, ...part }) =>
      stack && stack.heldQuantity > 0 ? [{ ...part, stack }] : [],
    );
    return held.length === 0
      ? []
      : [
          {
            id: substitute.id,
            label: worded.map(({ text }) => text).join(', '),
            parts: held,
          },
        ];
  };
  const swapsOf = new Map(
    swapNodes.map(({ id, substitutes }) => [
      id,
      substitutes.flatMap(option => heldSwap(option, id)),
    ]),
  );

  const shown = known.map(({ match, ingredient }): CookLine => {
    const choice = choices.get(ingredient.id);
    const line = cookLineOf(
      match,
      ingredient,
      stackOptionsOf(match, id => namedStacks.get(id)),
      swapsOf.get(ingredient.id) ?? [],
      choice,
      choice?.stackId
        ? pickedOption(namedStacks.get(choice.stackId), match.needed, units)
        : null,
    );
    return heldQuestions.includes(ingredient.id)
      ? { ...line, place: 'look' }
      : line;
  });
  const lines = confirmed ?? rememberedOnce(shown);

  /** Keeps each question where it is asked, for an answer that changes the stock. */
  const holdQuestions = () =>
    setHeldQuestions(
      lines.flatMap(({ place, ingredient }) =>
        place === 'look' ? [ingredient.id] : [],
      ),
    );

  const change = (ingredientId: string, made: LineChange) => {
    const line = lines.find(({ ingredient }) => ingredient.id === ingredientId);
    const remembersOwn = 'isRemembered' in made && made.isRemembered;
    const givingWay = line && remembersOwn ? givingWayTo(line, lines) : [];
    setChoices(before => {
      const after = new Map(before).set(
        ingredientId,
        withChange(before.get(ingredientId) ?? {}, made, line?.needed ?? null),
      );
      for (const id of givingWay) {
        after.set(id, { ...after.get(id), isRemembered: false });
      }
      return after;
    });
  };

  /** Keeps the lines as confirmed while their cook is on its way. */
  const holdLines = () => setConfirmed(lines);
  const releaseLines = () => setConfirmed(null);

  /** Reads the lines again, once the stock behind them was put right. */
  const reread = () => {
    if (asked) void answer.refetch();
  };

  return {
    lines,
    status,
    change,
    holdQuestions,
    reread,
    holdLines,
    releaseLines,
    isEdited: lines.some(({ isChanged }) => isChanged),
    /** The pantry could not be read again: the lines are as last read. */
    isOutdated: status === 'shown' && answer.error !== undefined,
  };
}
