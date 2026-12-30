import { useEffect, useState } from 'react';
import type { ApolloClient, Unmasked } from '@apollo/client';
import { useApolloClient } from '@apollo/client/react';
import { sha256 } from 'js-sha256';
import { rawQuery } from '#apollo/feed/rowFeedParts';
import { useScreening } from '#entities/account/accountData';
import { useSharedNeedsAt } from '#entities/home/homeData';
import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';
import { usePantryItemsIn } from '#entities/pantryItem/pantryItemData';
import { rowFirstNow } from '#entities/recipe/heldRecipes';
import { foodNameKey } from '#domain/sameFood';
import type { PantryMatch } from '#features/recipes/domain/pantryMatch';
import { useToday } from '#hooks/app/useToday';
import { errorService } from '#services/errorService';
import { useIsApiUnavailable } from '#store/useAppStore';
import { dedupeById } from '#utils/dedupeById';
import {
  OwnRecipeMatchesDocument,
  SavedRecipeMatchesDocument,
  UseRecipeMatches_RecipeFragmentDoc,
  type SavedRecipeMatchesQuery,
  type SavedRecipeMatchesQueryVariables,
  type UseRecipeMatches_RecipeFragment,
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

/** A recipe as the cache keeps it and a page answers it. */
type JudgedRecipe = Unmasked<UseRecipeMatches_RecipeFragment>;
type MatchAnswer = NonNullable<JudgedRecipe['pantryMatch']>;

type PageInfo = NonNullable<
  SavedRecipeMatchesQuery['me']
>['savedRecipesConnection']['pageInfo'];

/** What a match is asked with, whichever page answers it. */
type MatchAsked = Omit<SavedRecipeMatchesQueryVariables, 'first' | 'after'>;

/** What an answer is kept under: the question, and the diets it was judged by. */
interface MatchKept extends MatchAsked {
  readonly screenedBy: string;
}

/** A recipe of the library: its id, or its own value where an edit is judged. */
export type ListedRecipe = string | { readonly id: string };

/** One page of a library, whichever connection lists it. */
interface LibraryPage {
  readonly recipes: readonly JudgedRecipe[];
  readonly pageInfo: PageInfo;
}

/**
 * Each ingredient once: cornstarch for the slurry and for the sauce is one
 * thing to buy. A line linked to no item is known by its name, which its held
 * row says first.
 */
const namesOf = (
  lines: MatchAnswer['shortIngredients'],
  heldNames: ReadonlyMap<string, string>,
): string[] =>
  dedupeById(
    lines.map(({ id, name: answered, item }) => {
      const name = heldNames.get(id) ?? answered;
      return { id: item?.id ?? foodNameKey(name), name };
    }),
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
  const lines =
    rowFirstNow(
      recipeId,
      (_recipe, held) => held,
      () => undefined,
    ) ?? [];
  const names = new Map(lines.map(line => [line.id, line.name]));
  const notHeld = new Set(
    [...needed, ...answer.untrackedBasics].map(({ id }) => id),
  );
  // The answer judges no optional line.
  const held = lines.filter(line => !line.isOptional && !notHeld.has(line.id));
  return {
    servings: answer.servingsToCook,
    held: lines.length > 0 ? held.length : null,
    toBuy: namesOf(needed, names),
    unsure: namesOf(
      uncertain.filter(line => line.item),
      names,
    ),
    pastDate: namesOf(answer.expiredIngredients, names),
    breaksDiet: answer.hasDietaryConflict,
  };
}

type Judged = [string, PantryMatch | null];

const judgedOf = ({ id, pantryMatch }: JudgedRecipe): Judged => [
  id,
  pantryMatch && toPantryMatch(id, pantryMatch),
];

/** Keeps each recipe's answer for the next visit to open with. */
const keepAnswers = (
  { cache }: ApolloClient,
  recipes: readonly JudgedRecipe[],
  variables: MatchKept,
): void =>
  cache.batch({
    update: open => {
      for (const data of recipes) {
        open.writeFragment({
          fragment: UseRecipeMatches_RecipeFragmentDoc,
          data,
          variables,
        });
      }
    },
  });

/** What the last visit was answered of these recipes by the same diets, on whichever day. */
const keptAnswers = (
  { cache }: ApolloClient,
  recipes: readonly ListedRecipe[],
  variables: MatchKept,
): Matches =>
  new Map(
    recipes.flatMap(recipe => {
      const kept = cache.readFragment({
        fragment: UseRecipeMatches_RecipeFragmentDoc,
        from: {
          __typename: 'Recipe',
          id: typeof recipe === 'string' ? recipe : recipe.id,
        },
        variables,
      });
      return kept ? [judgedOf(kept)] : [];
    }),
  );

/**
 * Sent raw: the library's list is the device's own rows, so Apollo's cache
 * keeps each recipe's answer alone.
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
  asked: MatchAsked,
  signal: AbortSignal,
  onPage: (recipes: readonly JudgedRecipe[]) => void,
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
    onPage(page.recipes);
    after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
  } while (after);
  return true;
}

/** What is known of a library, for one question and the stock it was asked of. */
interface Found {
  readonly library: string;
  readonly stock: string | null;
  readonly matches: Matches;
  /** Answered before, on this visit or the last, for what is not read again yet. */
  readonly before: Matches;
}

const allOf = ({ before, matches }: Found): Matches =>
  new Map([...before, ...matches]);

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
 * screens by or the day changes, or `recipes` gains a value. Null asks nothing.
 * The last visit's answers show at once, until these replace them.
 */
export function useRecipeMatches(
  which: RecipeLibrary,
  asked: LibraryAsked | null,
  recipes: readonly ListedRecipe[],
) {
  const client = useApolloClient();
  const today = useToday();
  const offline = useIsApiUnavailable();
  const pantryId = asked?.pantryId ?? null;
  const servings = asked?.servings ?? null;
  const stacks = usePantryItemsIn(pantryId);
  const stock = stacks ? stockKeyOf(stacks) : null;
  const [attempt, setAttempt] = useState(0);

  // Grows only: a recipe taken off the list asks for nothing again.
  const [known, setKnown] = useState<ReadonlySet<ListedRecipe>>(
    () => new Set(recipes),
  );
  if (recipes.some(recipe => !known.has(recipe))) {
    setKnown(new Set([...known, ...recipes]));
  }

  // The diets are part of the question: a match read before one was added says
  // nothing of it, so it never stands while the library is judged again.
  const own = useScreening();
  const shared = useSharedNeedsAt(pantryId);
  const screenedBy = sha256(JSON.stringify([own, shared])).slice(0, 16);
  const library = JSON.stringify([pantryId, servings, today, screenedBy]);
  const [found, setFound] = useState<Found | null>(null);
  // Read once, for the first question; a later one opens with nothing.
  if (found === null && pantryId !== null) {
    const kept = { pantryId, servingsToCook: servings, today, screenedBy };
    const before = keptAnswers(client, recipes, kept);
    setFound({ library, stock, matches: NO_MATCHES, before });
  }
  const ofLibrary = found?.library === library ? found : null;
  const ofStock = ofLibrary?.stock === stock ? ofLibrary : null;
  const [ended, setEnded] = useState<{
    library: string;
    stock: string | null;
    known: typeof known;
    attempt: number;
    whole: boolean;
  } | null>(null);

  useEffect(() => {
    if (pantryId === null || offline) return undefined;
    const reading = new AbortController();
    const { signal } = reading;
    const asks = { pantryId, servingsToCook: servings, today };
    void readLibrary(client, ASK_PAGE[which], asks, signal, judged => {
      keepAnswers(client, judged, { ...asks, screenedBy });
      const page = judged.map(judgedOf);
      setFound(last => {
        if (last?.library !== library) {
          const matches = new Map(page);
          return { library, stock, matches, before: NO_MATCHES };
        }
        return last.stock === stock
          ? { ...last, matches: new Map([...last.matches, ...page]) }
          : { library, stock, matches: new Map(page), before: allOf(last) };
      });
    }).then(whole => {
      if (!signal.aborted) {
        setEnded({ library, stock, known, attempt, whole });
      }
    });
    return () => reading.abort();
  }, [
    client,
    which,
    library,
    screenedBy,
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
  const current = active && ofStock ? ofStock.matches : NO_MATCHES;

  return {
    /** The server is asked: some pantry was given, and it is in reach. */
    active,
    // An answer from before stands only until the read ends: one that fails
    // leaves no recipe judged on stock since used.
    matches: reading && ofLibrary ? allOf(ofLibrary) : current,
    /** Some recipe is still to be judged, or judged again. */
    reading,
    /** It ended with some recipe not judged. */
    failed: active && settled && !ended.whole,
    readAgain: () => setAttempt(last => last + 1),
  };
}
