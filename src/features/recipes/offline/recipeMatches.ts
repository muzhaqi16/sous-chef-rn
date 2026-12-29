import { useEffect, useState } from 'react';
import type { ApolloClient } from '@apollo/client';
import { useApolloClient } from '@apollo/client/react';
import { rawQuery } from '#apollo/feed/rowFeedParts';
import { useScreening } from '#entities/account/accountData';
import { useSharedNeedsAt } from '#entities/home/homeData';
import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';
import { usePantryItemsIn } from '#entities/pantryItem/pantryItemData';
import { dishLinesNow } from '#entities/recipe/recipeData';
import { foodNameKey } from '#domain/sameFood';
import type { PantryMatch } from '#features/recipes/domain/pantryMatch';
import { useToday } from '#hooks/app/useToday';
import { errorService } from '#services/errorService';
import { useIsApiUnavailable } from '#store/useAppStore';
import { dedupeById } from '#utils/dedupeById';
import {
  OwnRecipeMatchesDocument,
  SavedRecipeMatchesDocument,
  type SavedRecipeMatchesQuery,
  type SavedRecipeMatchesQueryVariables,
} from './recipeMatches.generated';

/** The most the API answers in one page. */
const PAGE_SIZE = 100;

/** By recipe; null for one that could not be judged. */
type Matches = ReadonlyMap<string, PantryMatch | null>;

const NO_MATCHES: Matches = new Map();

/** Which of the person's recipes are judged: the ones they saved, or wrote. */
export type RecipeLibrary = 'saved' | 'own';

/** The pantry a library is judged against, and for how many. */
export interface LibraryAsked {
  readonly pantryId: string;
  /** Null judges each recipe at its own servings. */
  readonly servings: number | null;
}

type SavesPage = NonNullable<
  SavedRecipeMatchesQuery['me']
>['savedRecipesConnection'];
type JudgedRecipe = NonNullable<SavesPage['edges'][number]['node']['recipe']>;
type MatchAnswer = NonNullable<JudgedRecipe['pantryMatch']>;

/** One page of a library, whichever connection lists it. */
interface LibraryPage {
  readonly recipes: readonly JudgedRecipe[];
  readonly pageInfo: SavesPage['pageInfo'];
}

/**
 * Each ingredient once: cornstarch for the slurry and for the sauce is one
 * thing to buy. A line linked to no item is known by its name.
 */
const namesOf = (lines: MatchAnswer['shortIngredients']): string[] =>
  dedupeById(
    lines.map(({ name, item }) => ({
      id: item?.id ?? foodNameKey(name),
      name,
    })),
  ).map(line => line.name);

/**
 * An uncertain line that names an item is one the pantry holds, in an amount
 * nobody can tell. One that names none was matched to nothing held, so it is
 * still needed, as the recipe's page and a suggestion count it.
 */
function toPantryMatch(recipeId: string, answer: MatchAnswer): PantryMatch {
  const uncertain = answer.uncertainIngredients;
  const needed = [
    ...answer.shortIngredients,
    ...uncertain.filter(line => !line.item),
  ];
  const lines = dishLinesNow(recipeId);
  // The answer judges no optional line.
  const held =
    lines.filter(line => !line.isOptional).length -
    needed.length -
    answer.untrackedBasics.length;
  return {
    servings: answer.servingsToCook,
    held: lines.length > 0 ? Math.max(0, held) : null,
    toBuy: namesOf(needed),
    unsure: namesOf(uncertain.filter(line => line.item)),
    pastDate: namesOf(answer.expiredIngredients),
    breaksDiet: answer.hasDietaryConflict,
  };
}

const matchesOn = ({ recipes }: LibraryPage): [string, PantryMatch | null][] =>
  recipes.map(({ id, pantryMatch }) => [
    id,
    pantryMatch && toPantryMatch(id, pantryMatch),
  ]);

/**
 * Sent raw: what a pantry covers moves with its stock, and the recipes are the
 * device's own rows, so Apollo's cache keeps neither.
 */
const ASK_PAGE: Record<
  RecipeLibrary,
  (
    client: ApolloClient,
    variables: SavedRecipeMatchesQueryVariables,
  ) => Promise<{ page?: LibraryPage; error?: unknown }>
> = {
  saved: async (client, variables) => {
    const { data, error } = await rawQuery(
      client,
      SavedRecipeMatchesDocument,
      variables,
    );
    const saves = data?.me?.savedRecipesConnection;
    if (!saves) return { error };
    // An unpublished recipe's save has none to judge.
    const recipes = saves.edges.flatMap(({ node }) => node.recipe ?? []);
    return { page: { recipes, pageInfo: saves.pageInfo } };
  },
  own: async (client, variables) => {
    const { data, error } = await rawQuery(
      client,
      OwnRecipeMatchesDocument,
      variables,
    );
    const own = data?.me?.recipesConnection;
    if (!own) return { error };
    const recipes = own.edges.map(({ node }) => node);
    return { page: { recipes, pageInfo: own.pageInfo } };
  },
};

/**
 * Reads the library page after page, handing over each as it lands. Resolves
 * whether every page was read; stops at one that fails or once `signal` aborts.
 */
async function readLibrary(
  client: ApolloClient,
  askPage: (typeof ASK_PAGE)[RecipeLibrary],
  asked: Omit<SavedRecipeMatchesQueryVariables, 'first' | 'after'>,
  signal: AbortSignal,
  onPage: (matches: [string, PantryMatch | null][]) => void,
): Promise<boolean> {
  let after: string | null = null;
  do {
    const { page, error } = await askPage(client, {
      ...asked,
      first: PAGE_SIZE,
      after,
    });
    if (signal.aborted) return false;
    if (!page) {
      errorService.reportError(error, {
        operation: 'Match recipes to a pantry',
      });
      return false;
    }
    onPage(matchesOn(page));
    after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
  } while (after);
  return true;
}

/** What a match depends on in the pantry: a note or a picture asks for nothing. */
const stockKeyOf = (stacks: readonly PantryItem[]): string =>
  JSON.stringify(
    stacks.map(stack => [
      stack.id,
      stack.itemId,
      stack.name,
      stack.quantity,
      stack.unitId,
      stack.netWeight,
      stack.netWeightUnit?.id,
      stack.heldQuantity,
      stack.remainingNetWeight,
      stack.portionsPerTrackingUnit,
      stack.portionUnitId,
      stack.activeBatchCount,
      stack.expiresOn,
      stack.expiryKind,
    ]),
  );

/**
 * What a pantry covers of every recipe in a library, as the server judges it
 * now: asked page by page, and again when the pantry's stock, the diets it
 * screens by or the day changes, or `recipes` gains a value: an id, or a
 * recipe's own value where an edit to it is to be judged. Null asks nothing.
 */
export function useRecipeMatches(
  which: RecipeLibrary,
  asked: LibraryAsked | null,
  recipes: readonly unknown[],
) {
  const client = useApolloClient();
  const today = useToday();
  const offline = useIsApiUnavailable();
  const pantryId = asked?.pantryId ?? null;
  const servings = asked?.servings ?? null;
  const stacks = usePantryItemsIn(pantryId);
  const stock = stacks && stockKeyOf(stacks);
  const [attempt, setAttempt] = useState(0);

  // Grows only: a recipe taken off the list asks for nothing again.
  const [known, setKnown] = useState<ReadonlySet<unknown>>(
    () => new Set(recipes),
  );
  if (recipes.some(recipe => !known.has(recipe))) {
    setKnown(new Set([...known, ...recipes]));
  }

  // The diets are part of the question: a match read before one was added says
  // nothing of it, so it never stands while the library is judged again.
  const own = useScreening();
  const shared = useSharedNeedsAt(pantryId);
  const library = JSON.stringify([pantryId, servings, today, own, shared]);
  const [found, setFound] = useState({
    library,
    stock,
    matches: NO_MATCHES,
    /** Judged on the stock as it was before, for what is not read again yet. */
    before: NO_MATCHES,
  });
  const ofLibrary = found.library === library;
  const ofStock = ofLibrary && found.stock === stock;
  const [ended, setEnded] = useState<{
    library: string;
    stock: typeof stock;
    known: typeof known;
    attempt: number;
    whole: boolean;
  } | null>(null);

  useEffect(() => {
    if (pantryId === null || offline) return undefined;
    const reading = new AbortController();
    const { signal } = reading;
    void readLibrary(
      client,
      ASK_PAGE[which],
      { pantryId, servingsToCook: servings, today },
      signal,
      page => {
        setFound(last => {
          if (last.library !== library) {
            const matches = new Map(page);
            return { library, stock, matches, before: NO_MATCHES };
          }
          return last.stock === stock
            ? { ...last, matches: new Map([...last.matches, ...page]) }
            : { ...last, stock, matches: new Map(page), before: last.matches };
        });
      },
    ).then(whole => {
      if (!signal.aborted) {
        setEnded({ library, stock, known, attempt, whole });
      }
    });
    return () => reading.abort();
  }, [
    client,
    which,
    library,
    pantryId,
    servings,
    today,
    offline,
    stock,
    known,
    attempt,
  ]);

  const active = pantryId !== null && !offline;
  const settled =
    ended !== null &&
    ended.library === library &&
    ended.stock === stock &&
    ended.known === known &&
    ended.attempt === attempt;

  const reading = active && !settled;
  const current = active && ofStock ? found.matches : NO_MATCHES;
  const before = ofStock ? found.before : found.matches;

  return {
    /** The server is asked: some pantry was given, and it is in reach. */
    active,
    // What the stock was before answers only until the read ends: one that fails
    // leaves no recipe judged on stock since used.
    matches: reading && ofLibrary ? new Map([...before, ...current]) : current,
    /** Some recipe is still to be judged, or judged again. */
    reading,
    /** It ended with some recipe not judged. */
    failed: active && settled && !ended.whole,
    readAgain: () => setAttempt(last => last + 1),
  };
}
