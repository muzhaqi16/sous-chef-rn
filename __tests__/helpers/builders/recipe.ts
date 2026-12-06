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
import type { GetRecipeQuery } from '#features/recipes/graphql/recipe.generated';
import {
  SyncScopeKind,
  type Diet,
  type Intolerance,
} from '#graphql/generated/schemaTypes';
import type {
  RecipeIngredientRow,
  RecipeRow,
} from '#entities/recipe/recipeRows.generated';
import { heldReplica } from '#replica/heldReplica';
import { reachOf } from '#replica/localReplica';
import type { MockPart } from '../apolloMockProvider';
import {
  recipeIngredientRead,
  recipeLineRow,
  recipeRead,
  recipeRow,
  savedRow,
} from '../fixtures/recipeFixtures';
import { asAbbreviation } from '../fixtures/unitLabels';
import { holdScopes, landListRows } from '../listRowSeed';
import type { Seed } from './seed';

export interface RecipeLineSeed {
  id: string;
  name: string;
  quantity?: number | null;
  /** Its unit, by symbol (its id is `unit-<symbol>`). */
  unit?: string | null;
  isOptional?: boolean;
  /** The line's own photo. */
  photo?: string | null;
  /** The catalog item it names, and that item's photo. */
  item?: { id: string; photo?: string | null } | null;
}

export interface RecipeSeed {
  id: string;
  name?: string;
  description?: string | null;
  photo?: string | null;
  servings?: number;
  totalTimeMinutes?: number | null;
  healthScore?: number | null;
  diets?: readonly Diet[];
  freeOf?: readonly Intolerance[];
  status?: RecipeStatus;
  /** A catalog recipe, fetched from its provider this far. */
  catalog?: CatalogFetchStatus;
  source?: string | null;
  originalAuthor?: string | null;
  /** The author's edit to it waits for review. */
  pendingEdit?: boolean;
  /** Where the author's last edit stands, and the moderator's note on it. */
  lastEdit?: { status: RevisionStatus; note?: string | null } | null;
  lines?: readonly RecipeLineSeed[];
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
}

const unitOf = (symbol: string) =>
  asAbbreviation({
    __typename: 'Unit',
    id: `unit-${symbol}`,
    name: symbol,
    symbol,
  });

const itemOf = (item: RecipeLineSeed['item']): RecipeIngredientRow['item'] =>
  item
    ? {
        __typename: 'Item',
        id: item.id,
        version: 1,
        name: item.id,
        imageUrl: item.photo ?? null,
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
  | 'imageUrl'
  | 'servings'
  | 'totalTimeMinutes'
  | 'healthScore'
  | 'diets'
  | 'freeOf'
  | 'status'
  | 'isExternal'
  | 'sourceMapping'
  | 'source'
  | 'originalAuthor'
  | 'pendingRevision'
  | 'latestRevision'
> => ({
  id: seed.id,
  name: seed.name ?? 'Recipe',
  description: seed.description ?? null,
  imageUrl: seed.photo ?? null,
  servings: seed.servings ?? 4,
  totalTimeMinutes: seed.totalTimeMinutes ?? null,
  healthScore: seed.healthScore ?? null,
  diets: [...(seed.diets ?? [])],
  freeOf: [...(seed.freeOf ?? [])],
  status: seed.status ?? 'DRAFT',
  isExternal: !!seed.catalog,
  sourceMapping: seed.catalog
    ? {
        __typename: 'RecipeSourceMapping',
        id: `mapping-${seed.id}`,
        syncStatus: seed.catalog,
      }
    : null,
  source: seed.source ?? null,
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
    landListRows([
      { table: 'recipe', row: { ...recipeRow(recipeFields(seed)) } },
      ...(seed.lines ?? []).map((line, sortOrder) => ({
        table: 'recipe_ingredient',
        row: {
          ...recipeLineRow({
            id: line.id,
            name: line.name,
            recipeId: seed.id,
            sortOrder,
            quantity: line.quantity ?? null,
            unit: line.unit ? unitOf(line.unit) : null,
            isOptional: line.isOptional ?? false,
            image: line.photo ?? null,
            item: itemOf(line.item),
          }),
        },
      })),
    ]);
    holdScopes(SyncScopeKind.Recipe, [...reached, seed.id]);
  },
});

/** A recipe the device deleted: its scope is held, and its row is gone. */
export const aRemovedRecipe = (id: string): Seed => ({
  land() {
    holdScopes(SyncScopeKind.Recipe, [...reachedRecipes(), id]);
  },
});

/**
 * The person's saves, the account's whole list of them, as its feed lands it.
 * Landed again, it is the list the server holds now.
 */
export const theSaves = (...saves: readonly SaveSeed[]): Seed => ({
  land() {
    landListRows(
      saves.map(({ tags = [], folder = 'Favorites', ...save }) => ({
        table: 'saved_recipe',
        row: { ...savedRow({ ...save, folder, tags: [...tags] }) },
      })),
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
        quantity: line.quantity ?? null,
        unit: line.unit ? unitOf(line.unit) : null,
        isOptional: line.isOptional ?? false,
        image: line.photo ?? null,
        item: itemOf(line.item),
        estimatedPrice: prices[line.id] ?? null,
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
