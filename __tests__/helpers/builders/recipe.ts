/**
 * Recipes in the app's terms. A test states only what it turns on: a recipe is
 * Ana's draft for four, written in the app, untimed, unrated, with no diet,
 * photo, provider or pending edit; a line is required, unmeasured, unphotographed
 * and matched to no catalog item. Every other field is the server's.
 */
import type { Unmasked } from '@apollo/client/masking';
import type { Money } from '#domain/money';
import type {
  CatalogFetchStatus,
  RecipeStatus,
  RevisionStatus,
} from '#entities/recipe/domain/recipe';
import type { RecipeCategory } from '#entities/recipe/domain/recipeCategories';
import type {
  GetRecipeQuery,
  GetRecipeReviewsQuery,
} from '#features/recipes/graphql/recipe.generated';
import type { SearchRecipesConnectionQuery } from '#features/recipes/hooks/useRecipeSearch.generated';
import {
  ExternalSource,
  StoreDepartment,
  SyncScopeKind,
  type Diet,
  type Intolerance,
} from '#graphql/generated/schemaTypes';
import {
  RECIPE_REVIEW_TABLE,
  RECIPE_TABLE,
  type RecipeIngredientRow,
  type RecipeReviewRow,
  type RecipeRow,
} from '#entities/recipe/recipeRows.generated';
import {
  DISMISSED_RECIPE_TABLE,
  REVIEW_HELPFUL_TABLE,
} from '#entities/recipe/savedRecipeRows.generated';
import { heldReplica, heldReplicaWrites } from '#replica/heldReplica';
import { reachOf } from '#replica/localReplica';
import type { MockPart } from '../apolloMockProvider';
import {
  recipeIngredientRead,
  recipeLineRow,
  recipeRead,
  recipeReviewRow,
  recipeRow,
  savedRow,
} from '../fixtures/recipeFixtures';
import { holdScopes, landListRows, reachScopes } from '../listRowSeed';
import { namedUnit } from './reference';
import type { Seed } from './seed';
import { statedMoney } from '../fixtures/money';

export interface RecipeLineSeed {
  id: string;
  name: string;
  quantity?: number | null;
  /** Its unit, by symbol (its id is `unit-<symbol>`). */
  unit?: string | null;
  isOptional?: boolean;
  /** The line's own photo. */
  photo?: string | null;
  /**
   * The catalog item it names, with its photo, where a shop shelves it and the
   * broader item it is a kind of.
   */
  item?: {
    id: string;
    photo?: string | null;
    department?: StoreDepartment;
    kindOf?: { id: string; department?: StoreDepartment };
  } | null;
}

export interface RecipeSeed {
  id: string;
  name?: string;
  description?: string | null;
  /** What kind of dish it makes; a main course unless said. */
  category?: RecipeCategory;
  photo?: string | null;
  servings?: number;
  prepTimeMinutes?: number | null;
  cookTimeMinutes?: number | null;
  /** Its own statement: it can count resting time the other two do not. */
  totalTimeMinutes?: number | null;
  healthScore?: number | null;
  diets?: readonly Diet[];
  freeOf?: readonly Intolerance[];
  /** What its author or source flags it for. */
  intolerances?: readonly Intolerance[];
  status?: RecipeStatus;
  /** The server's version, which an edit sends as its lock; 1 unless said. */
  version?: number;
  /** A catalog recipe, fetched from its provider this far. */
  catalog?: CatalogFetchStatus;
  source?: string | null;
  /** The page it was read from. */
  sourceUrl?: string | null;
  tags?: readonly string[];
  originalAuthor?: string | null;
  /** The author's edit to it waits for review. */
  pendingEdit?: boolean;
  /** Where the author's last edit stands, and the moderator's note on it. */
  lastEdit?: { status: RevisionStatus; note?: string | null } | null;
  lines?: readonly RecipeLineSeed[];
  /** The person who wrote it; Ana (`author-1`) unless said. */
  author?: { id: string; name?: string };
  /** The stars of every review the server counts; unrated unless said. */
  ratings?: readonly number[];
  /** The catalog's score, 0 to 100, and its likes; stated by neither unless said. */
  catalogScore?: number | null;
  likes?: number | null;
}

/** The person's save of a recipe; filed in Favorites, never cooked, unless said. */
export interface SaveSeed {
  recipeId: string;
  folder?: string | null;
  tags?: readonly string[];
  notes?: string | null;
  personalRating?: number | null;
  cookedCount?: number;
  lastCookedAt?: string | null;
  /** When it was saved: the Saved list shows the newest first. */
  savedAt?: string;
  /**
   * What the save copies of a recipe the device does not hold: a recipe for
   * four named "Recipe" unless said; null once the recipe is unpublished.
   */
  card?: CardSeed | null;
}

export interface CardSeed {
  name?: string;
  description?: string | null;
  photo?: string | null;
  servings?: number;
  totalTimeMinutes?: number | null;
}

/** A line's amount: one stated with no unit is a count, in pieces. */
const quantityOf = ({
  quantity,
  unit,
}: RecipeLineSeed): RecipeIngredientRow['quantity'] =>
  quantity == null
    ? null
    : {
        __typename: 'Quantity',
        value: quantity,
        unit: namedUnit(unit ?? 'pc'),
      };

const itemOf = (item: RecipeLineSeed['item']): RecipeIngredientRow['item'] =>
  item
    ? {
        __typename: 'Item',
        id: item.id,
        version: 1,
        name: item.id,
        imageUrl: item.photo ?? null,
        storeDepartment: item.department ?? StoreDepartment.Other,
        ancestors: item.kindOf
          ? [
              {
                __typename: 'Item',
                id: item.kindOf.id,
                version: 1,
                storeDepartment:
                  item.kindOf.department ?? StoreDepartment.Other,
              },
            ]
          : [],
      }
    : null;

/** A recipe's own columns, as its row and an answer both state them. */
const recipeFields = (
  seed: RecipeSeed,
): Pick<
  RecipeRow,
  | 'id'
  | 'name'
  | 'description'
  | 'statedCategory'
  | 'imageUrl'
  | 'servings'
  | 'prepTimeMinutes'
  | 'cookTimeMinutes'
  | 'totalTimeMinutes'
  | 'healthScore'
  | 'diets'
  | 'freeOf'
  | 'intolerances'
  | 'status'
  | 'version'
  | 'isExternal'
  | 'sourceMapping'
  | 'sourceName'
  | 'sourceUrl'
  | 'tags'
  | 'originalAuthor'
  | 'pendingRevision'
  | 'latestRevision'
  | 'averageRating'
  | 'catalogScore'
  | 'likes'
  | 'totalReviews'
  | 'rating1Count'
  | 'rating2Count'
  | 'rating3Count'
  | 'rating4Count'
  | 'rating5Count'
> => ({
  id: seed.id,
  name: seed.name ?? 'Recipe',
  description: seed.description ?? null,
  statedCategory: seed.category ?? 'MAIN_COURSE',
  imageUrl: seed.photo ?? null,
  servings: seed.servings ?? 4,
  prepTimeMinutes: seed.prepTimeMinutes ?? null,
  cookTimeMinutes: seed.cookTimeMinutes ?? null,
  totalTimeMinutes: seed.totalTimeMinutes ?? null,
  healthScore: seed.healthScore ?? null,
  diets: [...(seed.diets ?? [])],
  freeOf: [...(seed.freeOf ?? [])],
  intolerances: [...(seed.intolerances ?? [])],
  status: seed.status ?? 'DRAFT',
  version: seed.version ?? 1,
  isExternal: !!seed.catalog,
  sourceMapping: seed.catalog
    ? {
        __typename: 'RecipeSourceMapping',
        id: `mapping-${seed.id}`,
        syncStatus: seed.catalog,
      }
    : null,
  sourceName: seed.source ?? null,
  sourceUrl: seed.sourceUrl ?? null,
  tags: [...(seed.tags ?? [])],
  originalAuthor: seed.originalAuthor ?? null,
  pendingRevision: seed.pendingEdit
    ? {
        __typename: 'RecipeRevision',
        id: `edit-${seed.id}`,
        version: 1,
        proposed: null,
      }
    : null,
  latestRevision: seed.lastEdit
    ? {
        __typename: 'RecipeRevision',
        id: `edit-${seed.id}`,
        version: 1,
        status: seed.lastEdit.status,
        reviewNote: seed.lastEdit.note ?? null,
      }
    : null,
  ...countsOf(seed.ratings ?? []),
  catalogScore: seed.catalogScore ?? null,
  likes: seed.likes ?? null,
});

/** A recipe's counts over its reviews, as the server works them out. */
const countsOf = (ratings: readonly number[]) => {
  const rated = (stars: number) =>
    ratings.filter(rating => rating === stars).length;
  return {
    averageRating:
      ratings.length === 0
        ? null
        : ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length,
    totalReviews: ratings.length,
    rating1Count: rated(1),
    rating2Count: rated(2),
    rating3Count: rated(3),
    rating4Count: rated(4),
    rating5Count: rated(5),
  };
};

const authoredBy = ({
  id,
  name,
}: NonNullable<RecipeSeed['author']>): Pick<
  RecipeRow,
  'createdBy' | 'createdById'
> => ({
  createdBy: {
    __typename: 'User',
    id,
    displayName: name ?? null,
    profile: null,
  },
  createdById: id,
});

const reachedRecipes = (): readonly string[] => {
  const store = heldReplica();
  return [...((store && reachOf(store, SyncScopeKind.Recipe)) ?? [])];
};

/**
 * A recipe the device holds whole, with its lines in the order given, beside
 * any other a test seeds. Landed again, it is the server's newer copy.
 */
export const aRecipe = (seed: RecipeSeed): Seed => ({
  land() {
    const reached = reachedRecipes();
    const author = seed.author ? authoredBy(seed.author) : {};
    landListRows([
      {
        table: 'recipe',
        row: { ...recipeRow({ ...recipeFields(seed), ...author }) },
      },
      ...(seed.lines ?? []).map((line, sortOrder) => ({
        table: 'recipe_ingredient',
        row: {
          ...recipeLineRow({
            id: line.id,
            name: line.name,
            recipeId: seed.id,
            sortOrder,
            quantity: quantityOf(line),
            isOptional: line.isOptional ?? false,
            imageUrl: line.photo ?? null,
            item: itemOf(line.item),
          }),
        },
      })),
    ]);
    holdScopes(SyncScopeKind.Recipe, [...reached, seed.id]);
  },
});

/**
 * A recipe the device deleted: its scope is held, and its row is gone, removed
 * as the feed removes it, so a reader already mounted hears it.
 */
export const aRemovedRecipe = (id: string): Seed => ({
  land() {
    holdScopes(SyncScopeKind.Recipe, [...reachedRecipes(), id]);
    heldReplicaWrites()?.applyServer({
      removed: [{ table: RECIPE_TABLE.name, id }],
    });
  },
});

/**
 * The person's saves, the account's whole list of them, as its feed lands it.
 * Landed again, it is the list the server holds now.
 */
export const theSaves = (...saves: readonly SaveSeed[]): Seed => ({
  land() {
    landListRows(
      saves.map(
        ({ tags = [], folder = 'Favorites', savedAt, card, ...save }) => {
          const row = savedRow({
            ...save,
            folder,
            tags: [...tags],
            ...(savedAt ? { createdAt: savedAt, updatedAt: savedAt } : {}),
          });
          const copy =
            card === undefined || !row.recipe
              ? row.recipe
              : card && {
                  ...row.recipe,
                  name: card.name ?? row.recipe.name,
                  description: card.description ?? null,
                  imageUrl: card.photo ?? null,
                  servings: card.servings ?? row.recipe.servings,
                  totalTimeMinutes: card.totalTimeMinutes ?? null,
                };
          return { table: 'saved_recipe', row: { ...row, recipe: copy } };
        },
      ),
    );
    holdScopes(SyncScopeKind.User, ['user-1']);
  },
});

/**
 * A recipe no held scope reaches, as the server answers `GetRecipe` for it,
 * its lines priced where `prices` names them; `more` marks a recipe over the
 * ingredient limit, whose answer holds only its first page.
 */
export const aRecipeAnswer = (
  seed: RecipeSeed,
  {
    prices = {},
    more = false,
  }: { prices?: Readonly<Record<string, Money>>; more?: boolean } = {},
): MockPart<Unmasked<GetRecipeQuery>> => {
  const recipe = recipeRead({
    ...recipeFields(seed),
    ingredients: (seed.lines ?? []).map((line, sortOrder) =>
      recipeIngredientRead(line.id, line.name, {
        sortOrder,
        quantity: quantityOf(line),
        isOptional: line.isOptional ?? false,
        imageUrl: line.photo ?? null,
        item: itemOf(line.item),
        estimatedTotal: statedMoney(prices[line.id]),
      }),
    ),
  });
  return {
    recipe: {
      ...recipe,
      ingredientsConnection: {
        ...recipe.ingredientsConnection,
        pageInfo: { hasNextPage: more, endCursor: more ? 'more' : null },
      },
    },
  };
};

/**
 * Recipes the person reaches that the feed has not read yet. Seeded after any
 * `aRecipe`, which marks every recipe reached by then as read.
 */
export const unreadRecipes = (...ids: readonly string[]): Seed => ({
  land() {
    reachScopes(SyncScopeKind.Recipe, [...reachedRecipes(), ...ids]);
  },
});

/**
 * The device has read every recipe the person reaches: those a test seeds with
 * `aRecipe`, and none else.
 */
export const noOtherRecipes = (): Seed => ({
  land() {
    holdScopes(SyncScopeKind.Recipe, reachedRecipes());
  },
});

/** A review: Ana's four stars, uncommented, unvoted and unverified unless said. */
export interface ReviewSeed {
  id: string;
  recipeId: string;
  /** Who wrote it; null once they deleted their account. */
  author?: { id: string; name?: string | null; avatar?: string | null } | null;
  rating?: number;
  comment?: string | null;
  helpfulCount?: number;
  verified?: boolean;
  writtenAt?: string;
  /** The server's version, which an edit sends as its lock; 1 unless said. */
  version?: number;
}

const reviewOf = ({
  id,
  recipeId,
  author,
  rating,
  comment,
  helpfulCount,
  verified,
  writtenAt,
  version,
}: ReviewSeed): RecipeReviewRow =>
  recipeReviewRow({
    id,
    recipeId,
    ...(author === undefined
      ? {}
      : {
          userId: author?.id ?? null,
          user: author && {
            __typename: 'User',
            id: author.id,
            displayName: author.name ?? null,
            profile: author.avatar
              ? {
                  __typename: 'UserProfile',
                  id: `profile-${author.id}`,
                  displayName: null,
                  avatar: author.avatar,
                }
              : null,
          },
        }),
    ...(rating === undefined ? {} : { rating }),
    ...(comment === undefined ? {} : { comment }),
    ...(helpfulCount === undefined ? {} : { helpful: helpfulCount }),
    ...(verified === undefined ? {} : { verified }),
    ...(writtenAt ? { createdAt: writtenAt, updatedAt: writtenAt } : {}),
    ...(version === undefined ? {} : { version }),
  });

/**
 * Reviews of recipes the device holds (`aRecipe`), as their scopes land them.
 * Landed again, each is the server's newer copy.
 */
export const theReviews = (...reviews: readonly ReviewSeed[]): Seed => ({
  land() {
    landListRows(
      reviews.map(review => ({
        table: RECIPE_REVIEW_TABLE.name,
        row: { ...reviewOf(review) },
      })),
    );
  },
});

/** The helpful votes `voterId` holds on the reviews named. */
export const theHelpfulVotes = (
  voterId: string,
  ...reviewIds: readonly string[]
): Seed => ({
  land() {
    landListRows(
      reviewIds.map(reviewId => ({
        table: REVIEW_HELPFUL_TABLE.name,
        row: { id: `user:${voterId}:${reviewId}`, reviewId, isHelpful: true },
      })),
    );
  },
});

/** The recipes `userId` asked not to be suggested, as their account feed lands them. */
export const theDismissedRecipes = (
  userId: string,
  ...recipeIds: readonly string[]
): Seed => ({
  land() {
    landListRows(
      recipeIds.map(recipeId => ({
        table: DISMISSED_RECIPE_TABLE.name,
        row: {
          id: `user:${userId}:${recipeId}`,
          recipeId,
          createdAt: '2026-01-05T09:00:00.000Z',
        },
      })),
    );
    holdScopes(SyncScopeKind.User, [userId]);
  },
});

/** A recipe no held scope reaches, as the server answers `GetRecipeReviews`. */
export const aReviewsAnswer = (
  recipeId: string,
  reviews: readonly Omit<ReviewSeed, 'recipeId'>[],
): MockPart<Unmasked<GetRecipeReviewsQuery>> => ({
  recipe: {
    id: recipeId,
    reviewsConnection: {
      totalCount: reviews.length,
      edges: reviews.map(review => ({
        node: reviewOf({ ...review, recipeId }),
      })),
    },
  },
});

/**
 * A catalog recipe the API does not hold, by its provider's id: Spoonacular's,
 * for four, untimed, unliked, with no diet or photo unless said.
 */
export interface CatalogHitSeed {
  id: string;
  name?: string;
  provider?: ExternalSource;
  photo?: string | null;
  servings?: number;
  totalTimeMinutes?: number | null;
  diets?: readonly Diet[];
  freeOf?: readonly Intolerance[];
  likes?: number | null;
}

/** What a search lists: a recipe the API holds, or a catalog hit. */
export type SearchResultSeed = { recipe: RecipeSeed } | { hit: CatalogHitSeed };

type SearchAnswer = MockPart<Unmasked<SearchRecipesConnectionQuery>>;

type SearchNode = NonNullable<
  NonNullable<
    NonNullable<SearchAnswer['searchRecipesConnection']>['edges']
  >[number]
>['node'];

const searchNodeOf = (result: SearchResultSeed): SearchNode => {
  if ('recipe' in result) {
    const { recipe } = result;
    return {
      __typename: 'Recipe',
      id: recipe.id,
      name: recipe.name ?? 'Recipe',
      imageUrl: recipe.photo ?? null,
      servings: recipe.servings ?? 4,
      totalTimeMinutes: recipe.totalTimeMinutes ?? null,
      diets: [...(recipe.diets ?? [])],
      freeOf: [...(recipe.freeOf ?? [])],
    };
  }
  const { hit } = result;
  return {
    __typename: 'CatalogRecipeHit',
    provider: hit.provider ?? ExternalSource.Spoonacular,
    providerRecipeId: hit.id,
    name: hit.name ?? 'Recipe',
    imageUrl: hit.photo ?? null,
    servings: hit.servings ?? 4,
    totalTimeMinutes: hit.totalTimeMinutes ?? null,
    diets: [...(hit.diets ?? [])],
    freeOf: [...(hit.freeOf ?? [])],
    likes: hit.likes ?? null,
  };
};

/**
 * One page of the server's answer to `SearchRecipes`, listing `results` in
 * order: the last unless `more`, `after` its end cursor, the catalog asked
 * unless `isCatalogAvailable` is false.
 */
export const aSearchAnswer = (
  results: readonly SearchResultSeed[],
  {
    after = null,
    more = false,
    isCatalogAvailable = true,
  }: {
    after?: string | null;
    more?: boolean;
    isCatalogAvailable?: boolean;
  } = {},
): SearchAnswer => ({
  searchRecipesConnection: {
    edges: results.map(result => ({ node: searchNodeOf(result) })),
    pageInfo: { endCursor: after, hasNextPage: more },
    isCatalogAvailable: isCatalogAvailable,
  },
});
