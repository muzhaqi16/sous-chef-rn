/**
 * What each recipe write changes on the device. A recipe, its lines and
 * reviews, the person's saves and votes, and a cook's draws are the replica's
 * rows, and their answers land as rows.
 */
import type { OperationVariables } from '@apollo/client';
import { eq } from 'drizzle-orm';
import type { ConflictRead } from '#apollo/pendingWrites/types';
import {
  Difficulty,
  RecipeStatus,
  type CreateRecipeInput,
  type RecipeIngredientInput,
  type RecipeStepInput,
  type UnitRefInput,
  type UpdateRecipeInput,
} from '#graphql/generated/schemaTypes';
import { firstNonBlank } from '#domain/firstNonBlank';
import { isRecord } from '#utils/isRecord';
import { parseFractionalInput } from '#utils/fractionUtils';
import { DEFAULT_RECIPE_FOLDER } from '#features/recipes/utils/folders';
import { isBadlyRated, liftsDismissal } from '#entities/recipe/domain/ratings';
import { MEAL_PLAN_ITEM_TABLE } from '#entities/mealPlan/mealPlanRows.generated';
import { PANTRY_ITEM_TABLE } from '#entities/pantryItem/pantryRows.generated';
import { drawPackages } from '#entities/pantryItem/packageRows';
import {
  bumpStockFields,
  drawInsideFields,
  stackUnitsIn,
} from '#entities/pantryItem/stockRows';
import { RecipeIngredient_ItemFragmentDoc } from '#entities/recipe/recipe.generated';
import {
  RECIPE_DEFAULTS,
  RECIPE_INGREDIENT_DEFAULTS,
  RECIPE_INGREDIENT_TABLE,
  RECIPE_REVIEW_TABLE,
  RECIPE_TABLE,
  recipeIngredientRows,
  recipeReviewRows,
  type RecipeFields,
  type RecipeIngredientFields,
  type RecipeReviewFields,
} from '#entities/recipe/recipeRows.generated';
import {
  savedCardOf,
  type SavedRecipeCopy,
} from '#entities/recipe/savedRecipeCard';
import {
  REVIEW_HELPFUL_TABLE,
  DISMISSED_RECIPE_TABLE,
  dismissedRecipeRows,
  type DismissedRecipeFields,
  SAVED_RECIPE_TABLE,
  savedRecipeRows,
  type SavedRecipeFields,
} from '#entities/recipe/savedRecipeRows.generated';
import { ACCOUNT_TABLE } from '#entities/account/accountRows.generated';
import { unitRef, unitsReadIn } from '#entities/unit/unitData';
import { cachedRecord } from '#replica/cachedRecord';
import { NEW_ROW_VERSION } from '#replica/rowDefaults';
import type { CaptureContext } from '#replica/pendingWrite';
import type { RowEdit, RowMutator, RowRead } from '#replica/rowWrites';
import { withCurrentMealVersion } from './cookReplay';
import {
  RecipeForConflictDocument,
  RecipeReviewForConflictDocument,
} from './recipeConflict.generated';
import { rowsOfRecipe } from './recipeRowFeed';
import { updateRecipeDismissalWrite } from '#entities/recipe/recipeDismissalWrites';
import {
  defineRowWrite,
  type RegisteredRowWrite,
} from '#apollo/pendingWrites/defineRowWrite';
import { inputIdOf } from '#apollo/pendingWrites/inputId';
import {
  deleteWithChildren,
  settleGone,
} from '#apollo/pendingWrites/rowRemovals';
import {
  AddRecipeToFavoritesDocument,
  CreateRecipeDocument,
  DeleteRecipeDocument,
  DeleteRecipeFolderDocument,
  ForkRecipeDocument,
  MarkRecipeAsCookedDocument,
  RemoveRecipeFromFavoritesDocument,
  UpdateFavoriteRecipeDocument,
  UpdateRecipeDocument,
} from '#features/recipes/graphql/recipe.generated';
import {
  CreateRecipeReviewDocument,
  DeleteRecipeReviewDocument,
  UpdateReviewHelpfulDocument,
  UpdateRecipeReviewDocument,
} from '#features/recipes/graphql/recipeReview.generated';

type Line = RecipeIngredientFields;
type Item = NonNullable<Line['item']>;
type Revision = NonNullable<RecipeFields['pendingRevision']>;
type Content = NonNullable<Revision['proposed']>;
type ProposedLine = Content['ingredients'][number];
/** The content fields an edit states; one it leaves out is unchanged. */
type StatedContent = Partial<Omit<Content, '__typename' | 'ingredients'>>;

/** A recipe's lines in their order, as the write has left them. */
const linesOf = (read: RowRead, recipeId: string): Line[] =>
  read
    .select(recipeIngredientRows, eq(recipeIngredientRows.recipeId, recipeId))
    .sort(
      (a, b) =>
        a.sortOrder - b.sortOrder || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );

/** The catalog items lines link, by id: an edited line keeps them until the answer states its own. */
type LineLinks = ReadonlyMap<string, Item>;

/**
 * The items `held` lines link, over those the write captured: a held line's
 * is the server's latest copy.
 */
function linksOf(
  held: readonly Pick<Line, 'item'>[],
  captured: readonly Item[] = [],
): LineLinks {
  const items = new Map<string, Item>();
  for (const item of captured) items.set(item.id, item);
  for (const { item } of held) if (item) items.set(item.id, item);
  return items;
}

/**
 * The item each line names, as a new line holds it: a held line's, else what
 * Apollo's cache holds whole of it, else the table's default under its id.
 */
function linkedItems(
  cache: CaptureContext['cache'],
  held: LineLinks,
  inputs: readonly RecipeIngredientInput[],
): Item[] {
  const ids = new Set<string>();
  for (const { itemId } of inputs) if (itemId) ids.add(itemId);
  return [...ids].map(
    id =>
      held.get(id) ??
      cachedRecord(cache, RecipeIngredient_ItemFragmentDoc, {
        ...RECIPE_INGREDIENT_DEFAULTS.records.item,
        id,
      }),
  );
}

/** The unit a line names, as the device holds it; one it lacks is unstated until the answer. */
function lineUnitId(read: RowRead, { id, symbol }: UnitRefInput): string {
  if (id) return id;
  const units = [...unitsReadIn(read).values()];
  return units.find(unit => unit.symbol === symbol)?.id ?? '';
}

/** A line's amount as its row holds it. */
function lineQuantity(
  read: RowRead,
  quantity: RecipeIngredientInput['quantity'],
): Line['quantity'] {
  if (!quantity) return null;
  const value =
    typeof quantity.value === 'string'
      ? parseFractionalInput(quantity.value)
      : quantity.value;
  return value === null
    ? null
    : {
        __typename: 'Quantity',
        value,
        unit: unitRef(lineUnitId(read, quantity.unit)),
      };
}

/** What a line states, shared by its row and a revision's copy of it. */
function lineContent(
  read: RowRead,
  input: RecipeIngredientInput,
  index: number,
  items: LineLinks,
): Omit<ProposedLine, '__typename'> {
  const { itemId } = input;
  return {
    name: input.name,
    quantity: lineQuantity(read, input.quantity),
    item: itemId ? items.get(itemId) ?? null : null,
    isOptional: input.isOptional ?? false,
    notes: input.notes ?? null,
    preparation: input.preparation ?? null,
    section: input.section ?? null,
    sortOrder: input.sortOrder ?? index,
  };
}

/** A line a write puts, under an id of its own until the server answers its lines. */
function lineRow(
  read: RowRead,
  recipeId: string,
  id: string,
  input: RecipeIngredientInput,
  index: number,
  links: LineLinks,
): Line {
  const content = lineContent(read, input, index, links);
  return {
    id,
    recipeId,
    // The server shows the catalog item's photo; no input sets a line's own.
    imageUrl: content.item?.imageUrl ?? null,
    originalText: input.originalText ?? null,
    ...content,
  };
}

/** A revision's line made live, as a recipe taken down folds it in. */
const lineFromProposed = (
  recipeId: string,
  id: string,
  line: ProposedLine,
): Line => ({
  id,
  recipeId,
  imageUrl: line.item?.imageUrl ?? null,
  originalText: null,
  name: line.name,
  quantity: line.quantity,
  item: line.item,
  isOptional: line.isOptional,
  notes: line.notes,
  preparation: line.preparation,
  section: line.section,
  sortOrder: line.sortOrder,
});

/** The recipe's lines become `next`, as a write that sends the whole list replaces them. */
function replaceLines(
  edit: RowEdit,
  held: readonly Line[],
  next: readonly Line[],
): void {
  for (const line of held) edit.remove(RECIPE_INGREDIENT_TABLE, line.id);
  for (const line of next) edit.put(RECIPE_INGREDIENT_TABLE, line);
}

// Numbered by their place, as the server numbers them.
const stepsOf = (
  steps: readonly RecipeStepInput[],
): RecipeFields['instructions'] =>
  steps.map((step, index) => ({
    __typename: 'RecipeStep',
    number: index + 1,
    text: step.text,
    section: step.section ?? null,
  }));

const totalOf = (prep: number | null, cook: number | null): number | null =>
  prep === null && cook === null ? null : (prep ?? 0) + (cook ?? 0);

/** The server's figures per serving, its calories the ones stated. */
function nutritionOf(
  held: RecipeFields['nutritionPerServing'],
  calories: number | null,
): RecipeFields['nutritionPerServing'] {
  if (held) return { ...held, calories };
  return calories === null
    ? null
    : {
        __typename: 'RecipeNutrition',
        calories,
        carbsGrams: null,
        dietaryFiberGrams: null,
        fatGrams: null,
        proteinGrams: null,
        sodiumMg: null,
        sugarsGrams: null,
      };
}

/** The signed-in account as a row names who wrote it: a recipe, or a review. */
function writerOf(read: RowRead, id: string): RecipeFields['createdBy'] {
  const account = read.read(ACCOUNT_TABLE, id);
  const profile = account?.profile;
  return {
    __typename: 'User',
    id,
    displayName: account?.displayName ?? null,
    profile: profile
      ? {
          __typename: 'UserProfile',
          id: profile.id,
          avatar: profile.avatar,
          displayName: profile.displayName,
        }
      : null,
  };
}

/** The status an author's edit leaves, as the server decides it; undefined leaves it. */
function editedStatus(
  current: RecipeStatus,
  requested: RecipeStatus | null | undefined,
): RecipeStatus | undefined {
  if (requested === RecipeStatus.Draft) return RecipeStatus.Draft;
  // An author never publishes: asking to submits the recipe for review.
  if (current === RecipeStatus.Published || !requested) return undefined;
  return RecipeStatus.PendingReview;
}

/** The content an edit states: null clears a field that may be empty, and is refused on one that may not. */
function statedContent(
  input: UpdateRecipeInput,
  photoUri: string | undefined,
): StatedContent {
  const { metadata, dietary, timing, nutrition } = input;
  const stated: StatedContent = {};
  const imageKey = input.media?.imageUploadKey;
  if (imageKey === null) stated.imageUrl = null;
  else if (imageKey && photoUri) stated.imageUrl = photoUri;
  if (typeof input.name === 'string') stated.name = input.name;
  if (input.description !== undefined) stated.description = input.description;
  if (input.notes !== undefined) stated.notes = input.notes;
  if (input.tips !== undefined) stated.tips = input.tips;
  if (input.tags) stated.tags = input.tags;
  if (input.instructions) stated.instructions = stepsOf(input.instructions);
  const videoUrl = input.media?.videoUrl;
  if (videoUrl !== undefined) stated.videoUrl = videoUrl;
  const originalAuthor = input.attribution?.originalAuthor;
  if (originalAuthor !== undefined) stated.originalAuthor = originalAuthor;
  const prep = timing?.prepTimeMinutes;
  const cook = timing?.cookTimeMinutes;
  if (prep !== undefined) stated.prepTimeMinutes = prep;
  if (cook !== undefined) stated.cookTimeMinutes = cook;
  const calories = nutrition?.caloriesPerServing;
  if (calories !== undefined) stated.caloriesPerServing = calories;
  if (metadata?.servings) stated.servings = metadata.servings;
  if (metadata?.difficulty) stated.difficulty = metadata.difficulty;
  if (metadata?.recipeCategory) stated.statedCategory = metadata.recipeCategory;
  if (metadata?.cuisines) stated.cuisines = metadata.cuisines;
  if (dietary?.diets) stated.diets = dietary.diets;
  if (dietary?.healthGoals) stated.healthGoals = dietary.healthGoals;
  if (dietary?.intolerances) stated.intolerances = dietary.intolerances;
  return stated;
}

/** What `content` leaves on the live row: the total time and calories worked out again, as the server works them. */
function livePatch(
  held: RecipeFields,
  input: UpdateRecipeInput,
  content: StatedContent,
): Partial<RecipeFields> {
  const patch: Partial<RecipeFields> = { ...content };
  const sourceName = input.attribution?.sourceName;
  const sourceUrl = input.attribution?.sourceUrl;
  if (sourceName !== undefined) patch.sourceName = sourceName;
  if (sourceUrl !== undefined) patch.sourceUrl = sourceUrl;
  const sentTotal = input.timing?.totalTimeMinutes;
  const { prepTimeMinutes: prep, cookTimeMinutes: cook } = content;
  if (typeof sentTotal === 'number') {
    patch.totalTimeMinutes = sentTotal;
  } else if (prep !== undefined || cook !== undefined) {
    patch.totalTimeMinutes = totalOf(
      prep === undefined ? held.prepTimeMinutes : prep,
      cook === undefined ? held.cookTimeMinutes : cook,
    );
  }
  if (content.caloriesPerServing !== undefined) {
    patch.nutritionPerServing = nutritionOf(
      held.nutritionPerServing,
      content.caloriesPerServing,
    );
  }
  return patch;
}

/** A recipe's content as its live row and lines hold it. */
const contentOf = (row: RecipeFields, lines: readonly Line[]): Content => ({
  __typename: 'RecipeContent',
  caloriesPerServing: row.caloriesPerServing,
  statedCategory: row.statedCategory,
  cookTimeMinutes: row.cookTimeMinutes,
  cuisines: row.cuisines,
  description: row.description,
  diets: row.diets,
  difficulty: row.difficulty,
  healthGoals: row.healthGoals,
  imageUrl: row.imageUrl,
  ingredients: lines.map(line => ({
    __typename: 'RecipeIngredientLine',
    isOptional: line.isOptional,
    item: line.item,
    name: line.name,
    notes: line.notes,
    preparation: line.preparation,
    quantity: line.quantity,
    section: line.section,
    sortOrder: line.sortOrder,
  })),
  instructions: row.instructions,
  intolerances: row.intolerances,
  name: row.name,
  notes: row.notes,
  originalAuthor: row.originalAuthor,
  prepTimeMinutes: row.prepTimeMinutes,
  servings: row.servings,
  tags: row.tags,
  tips: row.tips,
  videoUrl: row.videoUrl,
});

export type CreateRecipeInputs = {
  recipe: CreateRecipeInput;
  /** The signed-in account; absent, nobody would own the recipe, so none is shown. */
  creatorId?: string;
  /** Ids for the lines, in their order: the server's own land with its answer. */
  lineIds: readonly string[];
  /** The catalog items the lines link, as the device knew them when sent. */
  items?: readonly Item[];
  /** The picked photo's file, shown until the answer brings the stored image. */
  photoUri?: string;
};

/** The recipe a create makes, whole, by the account that made it. */
function createdRow(
  id: string,
  input: CreateRecipeInput,
  createdBy: RecipeFields['createdBy'],
  photoUri: string | undefined,
): RecipeFields {
  const prep = input.timing?.prepTimeMinutes ?? null;
  const cook = input.timing?.cookTimeMinutes ?? null;
  const calories = input.nutrition?.caloriesPerServing ?? null;
  return {
    ...RECIPE_DEFAULTS.fields,
    id,
    createdBy,
    name: input.name,
    description: input.description ?? null,
    imageUrl: input.media?.imageUploadKey ? photoUri ?? null : null,
    videoUrl: input.media?.videoUrl ?? null,
    servings: input.metadata?.servings ?? 4,
    prepTimeMinutes: prep,
    cookTimeMinutes: cook,
    totalTimeMinutes: input.timing?.totalTimeMinutes ?? totalOf(prep, cook),
    difficulty: input.metadata?.difficulty ?? Difficulty.Medium,
    statedCategory: input.metadata?.recipeCategory ?? null,
    cuisines: input.metadata?.cuisines ?? [],
    diets: input.dietary?.diets ?? [],
    healthGoals: input.dietary?.healthGoals ?? [],
    intolerances: input.dietary?.intolerances ?? [],
    notes: input.notes ?? null,
    caloriesPerServing: calories,
    nutritionPerServing: nutritionOf(null, calories),
    // A create asking to publish is held in review until a moderator approves.
    status:
      !input.status || input.status === RecipeStatus.Draft
        ? RecipeStatus.Draft
        : RecipeStatus.PendingReview,
    originalAuthor: input.attribution?.originalAuthor ?? null,
    sourceName: input.attribution?.sourceName ?? null,
    sourceUrl: input.attribution?.sourceUrl ?? null,
    tips: input.tips ?? null,
    tags: input.tags ?? [],
    instructions: stepsOf(input.instructions),
    forkedFrom: null,
    forkedFromId: null,
  };
}

const createRecipeRows: RowMutator<CreateRecipeInputs> = {
  captures: ['items'],
  capture: (_read, _variables, { given: { recipe }, cache }) => ({
    items: recipe ? linkedItems(cache, linksOf([]), recipe.ingredients) : [],
  }),
  apply: (
    edit,
    { variables, inputs: { recipe, creatorId, lineIds, items, photoUri } },
  ) => {
    const id = inputIdOf(variables);
    if (!id || !creatorId || edit.read(RECIPE_TABLE, id)) return;
    edit.put(
      RECIPE_TABLE,
      createdRow(id, recipe, writerOf(edit, creatorId), photoUri),
    );
    const links = linksOf([], items);
    recipe.ingredients.forEach((line, index) => {
      const lineId = lineIds[index];
      if (lineId) {
        edit.put(
          RECIPE_INGREDIENT_TABLE,
          lineRow(edit, id, lineId, line, index, links),
        );
      }
    });
  },
};

export type ForkRecipeInputs = {
  /** The copy's name as the device shows it, until the server names it. */
  name: string;
  /** The signed-in account; absent, nobody would own the copy, so none is shown. */
  creatorId?: string;
};

const forkIdOf = ({ input }: OperationVariables): string | undefined => {
  const value: unknown = input;
  return isRecord(value) && typeof value.newRecipeId === 'string'
    ? value.newRecipeId
    : undefined;
};

/** The copy a fork makes of a held recipe: a draft of the forker's, naming its source. */
function forkedRow(
  source: RecipeFields,
  id: string,
  name: string,
  createdBy: RecipeFields['createdBy'],
): RecipeFields {
  return {
    ...RECIPE_DEFAULTS.fields,
    id,
    createdBy,
    name,
    description: source.description,
    instructions: source.instructions,
    prepTimeMinutes: source.prepTimeMinutes,
    cookTimeMinutes: source.cookTimeMinutes,
    totalTimeMinutes: totalOf(source.prepTimeMinutes, source.cookTimeMinutes),
    servings: source.servings,
    difficulty: source.difficulty,
    statedCategory: source.statedCategory,
    cuisines: source.cuisines,
    caloriesPerServing: source.caloriesPerServing,
    nutritionPerServing: source.nutritionPerServing,
    diets: source.diets,
    intolerances: source.intolerances,
    healthGoals: source.healthGoals,
    notes: source.notes,
    imageUrl: source.imageUrl,
    // Credited to the source's author, else to whom the source credits.
    originalAuthor:
      source.createdBy?.profile?.displayName ?? source.originalAuthor,
    sourceName: null,
    sourceUrl: source.sourceUrl,
    tips: null,
    tags: [],
    videoUrl: null,
    status: RecipeStatus.Draft,
    forkedFromId: source.id,
    forkedFrom: {
      __typename: 'Recipe',
      id: source.id,
      name: source.name,
      version: source.version,
    },
  };
}

const forkRecipeRows: RowMutator<ForkRecipeInputs> = {
  apply: (edit, { variables, inputs: { name, creatorId } }) => {
    const sourceId = inputIdOf(variables);
    const id = forkIdOf(variables);
    if (!sourceId || !id || !creatorId || edit.read(RECIPE_TABLE, id)) return;
    const source = edit.read(RECIPE_TABLE, sourceId);
    if (!source) return;
    edit.put(
      RECIPE_TABLE,
      forkedRow(source, id, name, writerOf(edit, creatorId)),
    );
    linesOf(edit, sourceId).forEach((line, index) => {
      edit.put(RECIPE_INGREDIENT_TABLE, {
        ...line,
        id: `${id}:${index}`,
        recipeId: id,
      });
    });
  },
};

export type UpdateRecipeInputs = {
  /** The edit as sent; a write without it shows nowhere and waits in the queue alone. */
  recipe?: UpdateRecipeInput;
  /** What the live row shows of the edit, in its own field names. */
  patch?: Partial<RecipeFields>;
  /** The row as the person saw it. */
  baseline?: Readonly<Record<string, unknown>>;
  /** The catalog items the sent lines link, as the device knew them when sent. */
  items?: readonly Item[];
  /** The picked photo's file, shown until the answer brings the stored image. */
  photoUri?: string;
};

/** The items a recipe's held lines and its pending revision link. */
function heldLinks(read: RowRead, held: RecipeFields): LineLinks {
  return linksOf([
    ...linesOf(read, held.id),
    ...(held.pendingRevision?.proposed?.ingredients ?? []),
  ]);
}

/** A published recipe's edit, held as its one pending revision over the one before. */
function revisionOf(
  read: RowRead,
  held: RecipeFields,
  lines: readonly Line[],
  input: UpdateRecipeInput,
  links: LineLinks,
  writeId: string,
  photoUri: string | undefined,
): Revision {
  const before = held.pendingRevision;
  const base = before?.proposed ?? contentOf(held, lines);
  return {
    __typename: 'RecipeRevision',
    id: before?.id ?? `${writeId}:revision`,
    version: before?.version ?? NEW_ROW_VERSION,
    proposed: {
      ...base,
      ...statedContent(input, photoUri),
      ingredients: input.ingredients
        ? input.ingredients.map((line, index) => ({
            __typename: 'RecipeIngredientLine',
            ...lineContent(read, line, index, links),
          }))
        : base.ingredients,
    },
  };
}

/** The live row's change from an edit, for a stale edit's comparison. */
function editPatch(
  held: RecipeFields,
  input: UpdateRecipeInput,
  photoUri: string | undefined,
): Partial<RecipeFields> {
  const status = editedStatus(held.status, input.status);
  return {
    ...livePatch(held, input, statedContent(input, photoUri)),
    ...(status && { status }),
  };
}

/**
 * A published recipe stays live: an edit is held as its pending revision, and
 * taking it down folds that revision into the draft. Otherwise the edit lands
 * on the row, and a sent list replaces its lines.
 */
const updateRecipeRows: RowMutator<UpdateRecipeInputs> = {
  captures: ['patch', 'items'],
  // What the person saw and changed: a stale edit is compared with them (`conflictOutcome`).
  // A row past the version the form read is not what they saw, so it is no baseline,
  // and every field the server changed then clashes.
  capture: (read, _variables, { given: { recipe, photoUri }, cache }) => {
    const held = recipe ? read.read(RECIPE_TABLE, recipe.id) : null;
    if (!held || !recipe) return {};
    const patch = editPatch(held, recipe, photoUri);
    const items = linkedItems(
      cache,
      heldLinks(read, held),
      recipe.ingredients ?? [],
    );
    return held.version === recipe.version
      ? { patch, items, baseline: { ...held } }
      : { patch, items };
  },
  apply: (
    edit,
    { id: writeId, inputs: { recipe: input, items, photoUri } },
  ) => {
    const held = input ? edit.read(RECIPE_TABLE, input.id) : null;
    if (!input || !held) return;
    const lines = linesOf(edit, held.id);
    const pending = held.pendingRevision?.proposed ?? null;
    const links = linksOf([...lines, ...(pending?.ingredients ?? [])], items);
    const published = held.status === RecipeStatus.Published;
    const takenDown = published && input.status === RecipeStatus.Draft;
    if (published && !takenDown) {
      edit.patch(RECIPE_TABLE, held.id, {
        pendingRevision: revisionOf(
          edit,
          held,
          lines,
          input,
          links,
          writeId,
          photoUri,
        ),
      });
      return;
    }
    const folded: StatedContent = {};
    if (takenDown && pending) {
      const { __typename, ingredients, ...content } = pending;
      Object.assign(folded, content);
    }
    const status = editedStatus(held.status, input.status);
    edit.patch(RECIPE_TABLE, held.id, {
      ...livePatch(held, input, {
        ...folded,
        ...statedContent(input, photoUri),
      }),
      ...(status && { status }),
      ...(takenDown && { pendingRevision: null }),
    });
    const lineIdOf = (index: number) => `${writeId}:${index}`;
    if (input.ingredients) {
      replaceLines(
        edit,
        lines,
        input.ingredients.map((line, index) =>
          lineRow(edit, held.id, lineIdOf(index), line, index, links),
        ),
      );
    } else if (takenDown && pending) {
      replaceLines(
        edit,
        lines,
        pending.ingredients.map((line, index) =>
          lineFromProposed(held.id, lineIdOf(index), line),
        ),
      );
    }
  },
};

const recipeRowConflict: ConflictRead<UpdateRecipeInputs> = {
  typename: 'Recipe',
  query: RecipeForConflictDocument,
  changed: ({ patch = {} }) => patch,
};

/** What a save files the recipe under; all optional. */
export interface SaveToFavoritesOptions {
  /** Null files it in no folder; left out, the server files it in Favorites. */
  folder?: string | null;
  tags?: string[];
  notes?: string;
}

export type AddFavoriteInputs = {
  options: SaveToFavoritesOptions;
  /** The recipe as the screen showed it, for one the device holds no row of. */
  card?: SavedRecipeCopy | null;
  now: string;
};

// Every saved-recipe write reaches the server in the order it was made: a
// folder's delete moves the saves an earlier edit filed there.
const SAVES_IN_ORDER = 'savedRecipes';
const savesInOrder = () => SAVES_IN_ORDER;

const recipeIdOf = ({ input }: OperationVariables): string | undefined => {
  const value: unknown = input;
  return isRecord(value) && typeof value.recipeId === 'string'
    ? value.recipeId
    : undefined;
};

/** The person's save of a recipe, as the write has left it. */
const saveOf = (
  read: RowRead,
  recipeId: string,
): SavedRecipeFields | undefined =>
  read.select(savedRecipeRows, eq(savedRecipeRows.recipeId, recipeId))[0];

/**
 * A save puts the person's saved row whole, with its recipe's card. The server
 * converges a second save on the row it holds and answers that row, which
 * lands as the minted one goes with the write.
 */
const addFavoriteRows: RowMutator<AddFavoriteInputs> = {
  apply: (edit, { variables, inputs: { options, card, now } }) => {
    const id = inputIdOf(variables);
    const recipeId = recipeIdOf(variables);
    if (!id || !recipeId || saveOf(edit, recipeId)) return;
    const held = edit.read(RECIPE_TABLE, recipeId);
    edit.put(SAVED_RECIPE_TABLE, {
      id,
      recipeId,
      folder:
        options.folder === null
          ? null
          : firstNonBlank(options.folder)?.trim() ?? DEFAULT_RECIPE_FOLDER,
      tags: options.tags ?? [],
      notes: options.notes ?? null,
      personalRating: null,
      cookedCount: 0,
      lastCookedAt: null,
      createdAt: now,
      updatedAt: now,
      recipe: held ? savedCardOf(held) : card ?? null,
    });
  },
};

/** The person's dismissal of a recipe; the device holds only theirs. */
const dismissalOf = (
  read: RowRead,
  recipeId: string,
): DismissedRecipeFields | undefined =>
  read.select(
    dismissedRecipeRows,
    eq(dismissedRecipeRows.recipeId, recipeId),
  )[0];

/** A rating of 3 or more lets a dismissed recipe be suggested again, as the server lifts it. */
function liftDismissal(
  edit: RowEdit,
  recipeId: string,
  rating: number | null | undefined,
): void {
  const held = liftsDismissal(rating) ? dismissalOf(edit, recipeId) : undefined;
  if (held) edit.remove(DISMISSED_RECIPE_TABLE, held.id);
}

export type RemoveFavoriteInputs = {
  /** The signed-in account, whose dismissal an unsave may make. */
  viewerId?: string;
  now?: string;
  /** What the unsave dismisses: the recipe, when its save was rated 1 or 2 as sent. */
  dismissal?: DismissedRecipeFields | null;
};

/**
 * An unsave takes the save away; its answer names only the key. The server
 * dismisses a recipe whose save it rated 1 or 2, so the rating outlives it.
 */
const removeFavoriteRows: RowMutator<RemoveFavoriteInputs> = {
  captures: ['dismissal'],
  capture: (read, variables, { given: { viewerId, now } }) => {
    const recipeId = recipeIdOf(variables);
    const held = recipeId ? saveOf(read, recipeId) : undefined;
    return {
      dismissal:
        held && viewerId && isBadlyRated(held.personalRating)
          ? {
              // The server's id for the dismissal, so the row it answers is this one.
              id: `user:${viewerId}:${held.recipeId}`,
              recipeId: held.recipeId,
              createdAt: now ?? new Date().toISOString(),
            }
          : null,
    };
  },
  apply: (edit, { variables, inputs: { dismissal } }) => {
    const recipeId = recipeIdOf(variables);
    const held = recipeId ? saveOf(edit, recipeId) : undefined;
    if (held) edit.remove(SAVED_RECIPE_TABLE, held.id);
    if (dismissal && !edit.read(DISMISSED_RECIPE_TABLE, dismissal.id)) {
      edit.put(DISMISSED_RECIPE_TABLE, dismissal);
    }
  },
  commit: (_read, { inputs: { dismissal } }) =>
    dismissal
      ? [{ table: DISMISSED_RECIPE_TABLE.name, row: { ...dismissal } }]
      : [],
};

/** The fields a save's edit states; one it leaves out is unchanged. */
export type SavedFields = Partial<
  Pick<SavedRecipeFields, 'folder' | 'tags' | 'notes' | 'personalRating'>
>;

export type SavedFieldsInputs = { fields: SavedFields };

const savedFieldsRows: RowMutator<SavedFieldsInputs> = {
  apply: (edit, { variables, inputs: { fields } }) => {
    const recipeId = recipeIdOf(variables);
    const held = recipeId ? saveOf(edit, recipeId) : undefined;
    if (!held) return;
    // A form sends the rating back with its notes: one that stands lifts nothing.
    if (
      'personalRating' in fields &&
      fields.personalRating !== held.personalRating
    ) {
      liftDismissal(edit, held.recipeId, fields.personalRating);
    }
    edit.patch(SAVED_RECIPE_TABLE, held.id, fields);
  },
};

export type MoveFolderInputs = {
  folder: string;
  moveTo: string | null;
  /** The saves in the folder as the move was made. */
  moved?: readonly string[];
};

const savesIn = (read: RowRead, folder: string): SavedRecipeFields[] =>
  read.select(savedRecipeRows, eq(savedRecipeRows.folder, folder.trim()));

// A blank folder to move to is none, as the server reads it.
const targetOf = (moveTo: string | null): string | null =>
  firstNonBlank(moveTo)?.trim() ?? null;

/**
 * A folder's saves move to `moveTo`, or out of every folder. The answer states
 * only how many moved, so the saves it moved land as the server now has them.
 */
const moveFolderRows: RowMutator<MoveFolderInputs> = {
  captures: ['moved'],
  capture: (read, _variables, { given: { folder } }) => ({
    moved: folder ? savesIn(read, folder).map(save => save.id) : [],
  }),
  apply: (edit, { inputs: { folder, moveTo } }) => {
    for (const save of savesIn(edit, folder)) {
      edit.patch(SAVED_RECIPE_TABLE, save.id, { folder: targetOf(moveTo) });
    }
  },
  commit: (read, { inputs: { moveTo, moved = [] } }) =>
    moved.flatMap(id =>
      read.read(SAVED_RECIPE_TABLE, id)
        ? [
            {
              table: SAVED_RECIPE_TABLE.name,
              row: { id, folder: targetOf(moveTo) },
            },
          ]
        : [],
    ),
};

/** One reviewed draw: its stack, the tracking-unit change when the device can prove it, and the amount as stated. */
export interface CookDrawInputs {
  pantryItemId: string;
  /** In the stack's tracking unit; null when only the server can convert it. */
  delta: number | null;
  stated: { amount: number; unitId: string };
}

export type CookRecipeInputs = {
  /** A reviewed cook's draws; empty where the server picks the stacks. */
  draws: CookDrawInputs[];
  now: string;
  /** The planned meal the cook completes, and the cook's own id. */
  meal?: { id: string; cookingLogId: string };
  /** The person's save of the recipe as the cook was made: null when unsaved. */
  savedRecipeId?: string | null;
  /** The phone keeps the packages each draw comes from. */
  ownsRows?: boolean;
};

/**
 * A reviewed cook draws what it states on the stacks it names, at once, as a
 * use does: an exact count or what a package holds in its own unit. Anything
 * else waits for the server, whose stacks the feed brings, or is left where the
 * phone owns its rows.
 */
const cookRows: RowMutator<CookRecipeInputs> = {
  captures: ['savedRecipeId'],
  capture: (read, variables, { ownsRows }) => {
    const recipeId = recipeIdOf(variables);
    return {
      savedRecipeId: (recipeId && saveOf(read, recipeId)?.id) ?? null,
      ownsRows,
    };
  },
  apply: (edit, { inputs: { draws, now, meal, savedRecipeId, ownsRows } }) => {
    // The planned meal it cooks shows done and linked to the cook at once.
    if (meal && edit.read(MEAL_PLAN_ITEM_TABLE, meal.id)) {
      edit.patch(MEAL_PLAN_ITEM_TABLE, meal.id, {
        isCompleted: true,
        completedAt: now,
        cookingLogId: meal.cookingLogId,
      });
    }
    // The save counts the cook; the answer states the server's count.
    const save = savedRecipeId
      ? edit.read(SAVED_RECIPE_TABLE, savedRecipeId)
      : null;
    if (save) {
      edit.patch(SAVED_RECIPE_TABLE, save.id, {
        cookedCount: save.cookedCount + 1,
        lastCookedAt: now,
      });
    }
    for (const { pantryItemId, delta, stated } of draws) {
      const stack = edit.read(PANTRY_ITEM_TABLE, pantryItemId);
      if (!stack) continue;
      if (ownsRows) {
        if (delta === null) continue;
        drawPackages(edit, pantryItemId, { delta, stated, opens: false }, now);
        continue;
      }
      const units = stackUnitsIn(edit, stack);
      const drawn =
        delta !== null
          ? bumpStockFields(stack, delta, now, units)
          : drawInsideFields(stack, stated.amount, stated.unitId, now, units);
      if (drawn) edit.patch(PANTRY_ITEM_TABLE, pantryItemId, drawn);
    }
  },
};

/** A recipe's counts over its reviews. */
type ReviewCounts = Pick<
  RecipeFields,
  | 'averageRating'
  | 'totalReviews'
  | 'rating1Count'
  | 'rating2Count'
  | 'rating3Count'
  | 'rating4Count'
  | 'rating5Count'
>;

/** The counts as the server works them out: over every review, none averaging null. */
function countsOf(
  reviews: readonly Pick<RecipeReviewFields, 'rating'>[],
): ReviewCounts {
  const rated = (stars: number) =>
    reviews.filter(review => review.rating === stars).length;
  const total = reviews.reduce((sum, review) => sum + review.rating, 0);
  return {
    averageRating: reviews.length === 0 ? null : total / reviews.length,
    totalReviews: reviews.length,
    rating1Count: rated(1),
    rating2Count: rated(2),
    rating3Count: rated(3),
    rating4Count: rated(4),
    rating5Count: rated(5),
  };
}

/** A held recipe's counts follow its reviews as the write has left them: its scope holds every one. */
function recount(edit: RowEdit, recipeId: string): void {
  if (!edit.read(RECIPE_TABLE, recipeId)) return;
  edit.patch(
    RECIPE_TABLE,
    recipeId,
    countsOf(
      edit.select(recipeReviewRows, eq(recipeReviewRows.recipeId, recipeId)),
    ),
  );
}

/** What a review write states of the review, read from the variables the queue keeps current. */
function reviewInputOf({ input }: OperationVariables): {
  recipeId?: string;
  rating?: number;
  comment?: string | null;
} {
  const value: unknown = input;
  if (!isRecord(value)) return {};
  const { recipeId, rating, comment } = value;
  return {
    recipeId: typeof recipeId === 'string' ? recipeId : undefined,
    rating: typeof rating === 'number' ? rating : undefined,
    comment:
      typeof comment === 'string' || comment === null ? comment : undefined,
  };
}

export type ReviewInputs = {
  /** The signed-in account; absent, nobody would have written the review, so none is shown. */
  writerId?: string;
  now: string;
  /** An edit's change in the row's own field names, and the review as the person saw it. */
  patch?: Partial<RecipeReviewFields>;
  baseline?: Readonly<Record<string, unknown>>;
};

/** What an edit changes of a review, in the row's own field names. */
function reviewPatchOf(
  variables: OperationVariables,
): Partial<RecipeReviewFields> {
  const { rating, comment } = reviewInputOf(variables);
  const patch: Partial<RecipeReviewFields> = {};
  if (rating !== undefined) patch.rating = rating;
  if (comment !== undefined) patch.comment = comment;
  return patch;
}

/** A review of a held recipe shows at once among its reviews, its counts moved. */
const createReviewRows: RowMutator<ReviewInputs> = {
  apply: (edit, { variables, inputs: { writerId, now } }) => {
    const id = inputIdOf(variables);
    const { recipeId, rating, comment = null } = reviewInputOf(variables);
    if (!id || !recipeId || rating === undefined || !writerId) return;
    liftDismissal(edit, recipeId, rating);
    if (
      !edit.read(RECIPE_TABLE, recipeId) ||
      edit.read(RECIPE_REVIEW_TABLE, id)
    ) {
      return;
    }
    edit.put(RECIPE_REVIEW_TABLE, {
      id,
      version: NEW_ROW_VERSION,
      recipeId,
      userId: writerId,
      user: writerOf(edit, writerId),
      rating,
      comment,
      helpful: 0,
      // The server marks a review verified from its writer's cooks.
      isVerifiedCook: false,
      createdAt: now,
      updatedAt: now,
    });
    recount(edit, recipeId);
  },
};

const updateReviewRows: RowMutator<ReviewInputs> = {
  captures: ['patch', 'baseline'],
  capture: (read, variables) => {
    const id = inputIdOf(variables);
    const held = id ? read.read(RECIPE_REVIEW_TABLE, id) : null;
    if (!held) return {};
    const patch = reviewPatchOf(variables);
    const baseline: Record<string, unknown> = {};
    if ('rating' in patch) baseline.rating = held.rating;
    if ('comment' in patch) baseline.comment = held.comment;
    return { patch, baseline };
  },
  apply: (edit, { variables, inputs: { now } }) => {
    const id = inputIdOf(variables);
    const held = id ? edit.read(RECIPE_REVIEW_TABLE, id) : null;
    if (!held) return;
    const { rating } = reviewPatchOf(variables);
    if (rating !== undefined && rating !== held.rating) {
      liftDismissal(edit, held.recipeId, rating);
    }
    edit.patch(RECIPE_REVIEW_TABLE, held.id, {
      ...reviewPatchOf(variables),
      updatedAt: now,
    });
    recount(edit, held.recipeId);
  },
};

const reviewRowConflict: ConflictRead<ReviewInputs> = {
  typename: 'RecipeReview',
  query: RecipeReviewForConflictDocument,
  changed: ({ patch = {} }) => patch,
};

const deleteReviewRows: RowMutator = {
  apply: (edit, { variables }) => {
    const id = inputIdOf(variables);
    const held = id ? edit.read(RECIPE_REVIEW_TABLE, id) : null;
    if (!held) return;
    edit.remove(RECIPE_REVIEW_TABLE, held.id);
    recount(edit, held.recipeId);
  },
  removes: ({ variables }) => {
    const id = inputIdOf(variables);
    return id ? [{ table: RECIPE_REVIEW_TABLE.name, id }] : [];
  },
};

/** A helpful vote's id, as the server computes it. */
export const helpfulVoteId = (userId: string, reviewId: string): string =>
  `user:${userId}:${reviewId}`;

export type HelpfulVoteInputs = {
  /** The person's vote on the review (`helpfulVoteId`). */
  voteId: string;
  /** The review's helpful count as the vote showed it, which its answer does not state. */
  shown?: number;
};

const helpfulOf = ({ input }: OperationVariables): boolean | undefined => {
  const value: unknown = input;
  return isRecord(value) && typeof value.isHelpful === 'boolean'
    ? value.isHelpful
    : undefined;
};

const votedReviewOf = ({ input }: OperationVariables): string | undefined => {
  const value: unknown = input;
  return isRecord(value) && typeof value.reviewId === 'string'
    ? value.reviewId
    : undefined;
};

/** How far a vote moves its review's count from where the person's vote stands. */
const helpfulStep = (voted: boolean, isHelpful: boolean): number =>
  voted === isHelpful ? 0 : isHelpful ? 1 : -1;

const votedOn = (read: RowRead, voteId: string): boolean =>
  read.read(REVIEW_HELPFUL_TABLE, voteId)?.isHelpful === true;

/**
 * A vote is the person's vote row, which taking it back removes, and moves its
 * review's helpful count by one; a vote already standing moves nothing.
 */
const voteConverged = (data: unknown): boolean =>
  isRecord(data) &&
  isRecord(data.updateReviewHelpful) &&
  data.updateReviewHelpful.converged === true;

const helpfulVoteRows: RowMutator<HelpfulVoteInputs> = {
  captures: ['shown'],
  capture: (read, variables, { given: { voteId } }) => {
    const reviewId = votedReviewOf(variables);
    const isHelpful = helpfulOf(variables);
    const review = reviewId ? read.read(RECIPE_REVIEW_TABLE, reviewId) : null;
    if (!review || !voteId || isHelpful === undefined) return {};
    return {
      shown: Math.max(
        0,
        review.helpful + helpfulStep(votedOn(read, voteId), isHelpful),
      ),
    };
  },
  apply: (edit, { variables, inputs: { voteId } }) => {
    const reviewId = votedReviewOf(variables);
    const isHelpful = helpfulOf(variables);
    if (!reviewId || isHelpful === undefined) return;
    const step = helpfulStep(votedOn(edit, voteId), isHelpful);
    if (step === 0) return;
    if (isHelpful) {
      edit.put(REVIEW_HELPFUL_TABLE, { id: voteId, reviewId, isHelpful });
    } else {
      edit.remove(REVIEW_HELPFUL_TABLE, voteId);
    }
    const review = edit.read(RECIPE_REVIEW_TABLE, reviewId);
    if (review) {
      edit.patch(RECIPE_REVIEW_TABLE, reviewId, {
        helpful: Math.max(0, review.helpful + step),
      });
    }
  },
  // A converged vote wrote nothing, so the count it moved here is not the
  // server's; the next pull brings the server's.
  commit: (read, { variables, inputs: { shown } }, data) => {
    const reviewId = votedReviewOf(variables);
    return reviewId &&
      shown !== undefined &&
      !voteConverged(data) &&
      read.read(RECIPE_REVIEW_TABLE, reviewId)
      ? [
          {
            table: RECIPE_REVIEW_TABLE.name,
            row: { id: reviewId, helpful: shown },
          },
        ]
      : [];
  },
};

export const createRecipeReviewWrite = defineRowWrite(
  CreateRecipeReviewDocument,
  { rows: createReviewRows },
);
export const updateRecipeReviewWrite = defineRowWrite(
  UpdateRecipeReviewDocument,
  { conflict: reviewRowConflict, rows: updateReviewRows },
);
export const deleteRecipeReviewWrite = defineRowWrite(
  DeleteRecipeReviewDocument,
  { rows: deleteReviewRows },
);
export const toggleReviewHelpfulWrite = defineRowWrite(
  UpdateReviewHelpfulDocument,
  { subject: { key: 'reviewId' }, rows: helpfulVoteRows },
);

export const markRecipeAsCookedWrite = defineRowWrite(
  MarkRecipeAsCookedDocument,
  {
    rows: cookRows,
    prepare: withCurrentMealVersion,
    // Behind the save it counts on, so the save is the server's when it lands.
    orderedBy: ({ inputs: { savedRecipeId } }) =>
      savedRecipeId ? SAVES_IN_ORDER : undefined,
  },
);

export const createRecipeWrite = defineRowWrite(CreateRecipeDocument, {
  rows: createRecipeRows,
});
export const forkRecipeWrite = defineRowWrite(ForkRecipeDocument, {
  subject: { key: 'newRecipeId', mints: true },
  rows: forkRecipeRows,
});
export const updateRecipeWrite = defineRowWrite(UpdateRecipeDocument, {
  conflict: recipeRowConflict,
  rows: updateRecipeRows,
});
export const deleteRecipeWrite = defineRowWrite(DeleteRecipeDocument, {
  rows: deleteWithChildren(RECIPE_TABLE, RECIPE_INGREDIENT_TABLE, (read, id) =>
    linesOf(read, id).map(line => line.id),
  ),
  gone: settleGone(rowsOfRecipe),
});

export const addRecipeToFavoritesWrite = defineRowWrite(
  AddRecipeToFavoritesDocument,
  { subject: { mints: true }, orderedBy: savesInOrder, rows: addFavoriteRows },
);
export const removeRecipeFromFavoritesWrite = defineRowWrite(
  RemoveRecipeFromFavoritesDocument,
  {
    subject: { key: 'recipeId' },
    orderedBy: savesInOrder,
    rows: removeFavoriteRows,
  },
);
export const updateFavoriteRecipeWrite = defineRowWrite(
  UpdateFavoriteRecipeDocument,
  { orderedBy: savesInOrder, rows: savedFieldsRows },
);
export const deleteRecipeFolderWrite = defineRowWrite(
  DeleteRecipeFolderDocument,
  { orderedBy: savesInOrder, rows: moveFolderRows },
);

/** The recipe writes the replica holds, for the kernel's list. */
export const RECIPE_ROW_WRITES: readonly RegisteredRowWrite[] = [
  createRecipeWrite,
  forkRecipeWrite,
  updateRecipeWrite,
  deleteRecipeWrite,
  markRecipeAsCookedWrite,
  addRecipeToFavoritesWrite,
  removeRecipeFromFavoritesWrite,
  updateFavoriteRecipeWrite,
  deleteRecipeFolderWrite,
  createRecipeReviewWrite,
  updateRecipeReviewWrite,
  deleteRecipeReviewWrite,
  toggleReviewHelpfulWrite,
  updateRecipeDismissalWrite,
];
