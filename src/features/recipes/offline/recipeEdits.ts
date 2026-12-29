import { useApolloClient } from '@apollo/client/react';
import { openSeen, see } from '#apollo/pendingWrites/seen';
import {
  useLocalWrite,
  type WriteSettle,
} from '#apollo/pendingWrites/useLocalWrite';
import {
  readVersion,
  UnreadVersionError,
} from '#apollo/utils/entityWriteChain';
import {
  settleMutation,
  type SettledFailure,
} from '#apollo/utils/settleMutation';
import type { Seen } from '#domain/seen';
import { RECIPE_INGREDIENTS_PAGE_SIZE } from '#domain/recipeIngredientsPaging';
import type { RecipeStatus } from '#entities/recipe/domain/recipe';
import { heldRecipe, heldRecipeLines } from '#entities/recipe/heldRecipes';
import type {
  RecipeFields,
  RecipeIngredientFields,
} from '#entities/recipe/recipeRows.generated';
import type {
  EditableLine,
  EditableRecipe,
  NewRecipe,
  RecipeContent,
  RecipeLineContent,
  RecipePhoto,
} from '#features/recipes/domain/recipeContent';
import { UpdateRecipeDocument } from '#features/recipes/graphql/recipe.generated';
import type {
  CreateRecipeInput,
  QuantityInput,
  RecipeIngredientInput,
  UpdateRecipeInput,
} from '#graphql/generated/schemaTypes';
import { useTranslation } from '#i18n';
import { useUserId } from '#store/useAppStore';
import { generateEntityId } from '#utils/generateEntityId';
import {
  createRecipeWrite,
  forkRecipeWrite,
  updateRecipeWrite,
  type CreateRecipeInputs,
  type ForkRecipeInputs,
} from './localWrites';
import { useRecipeRows } from './recipeData';
import { PIECE_REF } from '#entities/unit/domain/unit';
import { type UnitIndex, useUnitIndex } from '#entities/unit/unitData';
import { heldEntry } from '#utils/heldEntry';

type ProposedLine = NonNullable<
  NonNullable<RecipeFields['pendingRevision']>['proposed']
>['ingredients'][number];

const lineOf = (
  line: RecipeIngredientFields | ProposedLine,
  units: UnitIndex,
): EditableLine => ({
  name: line.name,
  quantity: line.quantity?.value ?? null,
  unit: heldEntry(units, line.quantity?.unit),
  item: line.item ? { id: line.item.id } : null,
  // A proposed revision's lines carry no line as written.
  originalText: 'originalText' in line ? line.originalText : null,
  preparation: line.preparation,
  section: line.section,
  notes: line.notes,
  isOptional: line.isOptional,
  sortOrder: line.sortOrder,
});

/**
 * A pending edit reopens from what it proposes: a save sends the whole form,
 * so the live values would set every pending change back.
 */
function editableOf(
  recipe: RecipeFields,
  lines: readonly RecipeIngredientFields[],
  linesUnread: boolean,
  units: UnitIndex,
): EditableRecipe {
  const proposed = recipe.pendingRevision?.proposed;
  const content = proposed ?? recipe;
  return {
    name: content.name,
    description: content.description,
    status: recipe.status,
    photo: content.imageUrl ? { uri: content.imageUrl, uploadKey: null } : null,
    videoUrl: content.videoUrl,
    servings: content.servings,
    prepTimeMinutes: content.prepTimeMinutes,
    cookTimeMinutes: content.cookTimeMinutes,
    caloriesPerServing: content.caloriesPerServing,
    difficulty: content.difficulty,
    recipeCategory: content.statedCategory,
    cuisines: content.cuisines,
    diets: content.diets,
    healthGoals: content.healthGoals,
    intolerances: content.intolerances,
    lines: (proposed ? proposed.ingredients : lines).map(line =>
      lineOf(line, units),
    ),
    steps: content.instructions.map(({ text, section }) => ({ text, section })),
    notes: content.notes,
    tips: content.tips,
    tags: content.tags,
    originalAuthor: content.originalAuthor,
    // A proposed edit carries its whole list.
    linesUnread: !proposed && linesUnread,
    seen: see(recipe),
  };
}

/**
 * The recipe an edit opens: undefined until read, null for one the device
 * removed.
 */
export function useEditableRecipe(recipeId: string | undefined) {
  const rows = useRecipeRows(recipeId);
  const units = useUnitIndex();
  const { recipe } = rows;
  const editable: EditableRecipe | null | undefined = recipe
    ? editableOf(recipe, rows.lines, rows.linesUnread, units)
    : recipe;
  return {
    editable,
    loading: rows.loading,
    error: rows.error,
    /**
     * Settles once the recipe is read again; true when there is a recipe
     * read since.
     */
    refetch: rows.refetch,
  };
}

/** A line's amount in its unit, or in pieces with none: 3 eggs. */
const quantityInputOf = ({
  quantity,
  unitId,
}: RecipeLineContent): QuantityInput | null =>
  quantity === null
    ? null
    : { value: quantity, unit: unitId ? { id: unitId } : PIECE_REF };

const lineInputOf = (
  line: RecipeLineContent,
  sortOrder: number,
): RecipeIngredientInput => ({
  name: line.name,
  quantity: quantityInputOf(line),
  ...(line.originalText && { originalText: line.originalText }),
  itemId: line.itemId ?? undefined,
  preparation: line.preparation ?? undefined,
  section: line.section ?? undefined,
  notes: line.notes ?? undefined,
  isOptional: line.isOptional,
  sortOrder,
});

const listOrUnstated = <T>(list: readonly T[]): T[] | undefined =>
  list.length > 0 ? [...list] : undefined;

/** A create states what it knows and leaves the rest to the server's defaults. */
function createInputOf(recipe: NewRecipe): Omit<CreateRecipeInput, 'id'> {
  const { originalAuthor, source, sourceUrl } = recipe;
  return {
    name: recipe.name,
    description: recipe.description ?? undefined,
    status: recipe.status,
    notes: recipe.notes ?? undefined,
    tips: recipe.tips ?? undefined,
    tags: [...recipe.tags],
    attribution:
      originalAuthor || source || sourceUrl
        ? {
            originalAuthor: originalAuthor ?? undefined,
            sourceName: source ?? undefined,
            sourceUrl: sourceUrl ?? undefined,
          }
        : undefined,
    ingredients: recipe.lines.map(lineInputOf),
    instructions: [...recipe.steps],
    media: {
      videoUrl: recipe.videoUrl ?? undefined,
      imageUploadKey: recipe.photo?.uploadKey ?? undefined,
    },
    metadata: {
      servings: recipe.servings ?? undefined,
      difficulty: recipe.difficulty ?? undefined,
      recipeCategory: recipe.recipeCategory ?? undefined,
      cuisines: listOrUnstated(recipe.cuisines),
    },
    timing: {
      prepTimeMinutes: recipe.prepTimeMinutes ?? undefined,
      cookTimeMinutes: recipe.cookTimeMinutes ?? undefined,
    },
    nutrition: { caloriesPerServing: recipe.caloriesPerServing ?? undefined },
    dietary: {
      diets: listOrUnstated(recipe.diets),
      healthGoals: listOrUnstated(recipe.healthGoals),
      intolerances: listOrUnstated(recipe.intolerances),
    },
  };
}

/** An edit's image: a new upload's key, null to remove it, omitted to keep it. */
const imageEditOf = (photo: RecipePhoto | null) =>
  photo ? photo.uploadKey ?? undefined : null;

/** The picked file a new photo shows from until the stored image lands. */
const pickedUriOf = (photo: RecipePhoto | null) =>
  photo?.uploadKey ? photo.uri ?? undefined : undefined;

type Times = Pick<RecipeContent, 'prepTimeMinutes' | 'cookTimeMinutes'>;

/** Blank and 0 are one time: the form shows a 0 blank. */
const sameTimes = (a: Times, b: Times): boolean =>
  (a.prepTimeMinutes ?? 0) === (b.prepTimeMinutes ?? 0) &&
  (a.cookTimeMinutes ?? 0) === (b.cookTimeMinutes ?? 0);

/**
 * An omitted field is left unchanged, so a blank one is sent as null or [] to
 * clear it; the API refuses null for `name` and `servings` (NOT NULL), so
 * those stay omitted when blank. Times `current` already has are omitted too:
 * the API works the total out again from any it is sent, dropping resting time.
 */
function updateInputOf(
  content: RecipeContent,
  current: Times | null,
): Omit<UpdateRecipeInput, 'id' | 'version'> {
  return {
    ingredients: content.lines.map(lineInputOf),
    name: content.name || undefined,
    description: content.description,
    status: content.status,
    notes: content.notes,
    tips: content.tips,
    tags: [...content.tags],
    attribution: { originalAuthor: content.originalAuthor },
    instructions: [...content.steps],
    media: {
      videoUrl: content.videoUrl,
      imageUploadKey: imageEditOf(content.photo),
    },
    metadata: {
      servings: content.servings ?? undefined,
      difficulty: content.difficulty ?? undefined,
      recipeCategory: content.recipeCategory ?? undefined,
      cuisines: [...content.cuisines],
    },
    timing:
      current && sameTimes(content, current)
        ? undefined
        : {
            prepTimeMinutes: content.prepTimeMinutes,
            cookTimeMinutes: content.cookTimeMinutes,
          },
    nutrition: { caloriesPerServing: content.caloriesPerServing },
    dietary: {
      diets: [...content.diets],
      healthGoals: [...content.healthGoals],
      intolerances: [...content.intolerances],
    },
  };
}

/** A recipe's create and its edit; each resolves the failure it settled with. */
export function useRecipeContentWrites() {
  const { t } = useTranslation('recipes');
  const creatorId = useUserId();
  const create = useLocalWrite(createRecipeWrite, {
    fallback: t('recipes.createRecipeFailed'),
    // The form shows the failure, on its field where it names one.
    present: 'none',
  });
  const updateSettle: WriteSettle = {
    fallback: t('recipes.updateRecipeFailed'),
    present: 'none',
  };
  const update = useLocalWrite(updateRecipeWrite, updateSettle);

  /** The minted cuid is the row's real PK, so a queued create replays onto it. */
  const createRecipe = async (
    recipe: NewRecipe,
  ): Promise<SettledFailure | undefined> => {
    const input = createInputOf(recipe);
    const photoUri = pickedUriOf(recipe.photo);
    const inputs: CreateRecipeInputs = {
      recipe: input,
      ...(creatorId && { creatorId }),
      ...(photoUri && { photoUri }),
      lineIds: input.ingredients.map(() => generateEntityId()),
    };
    const settled = await create.send(
      { input: { ...input, id: generateEntityId() } },
      inputs,
    );
    return settled.failure;
  };

  /**
   * The fields and the ingredient list in one write, at the version the edit
   * opened on: both land or neither does. One that never read the recipe is
   * not sent, as the API refuses an edit that states no version. `current` is
   * the recipe as the device has it now.
   */
  const updateRecipe = async (
    id: string,
    content: RecipeContent,
    seen: Seen | null,
    current: EditableRecipe | null,
  ): Promise<SettledFailure | undefined> => {
    const lock = seen && openSeen(seen, id);
    if (!lock) {
      const unread = await settleMutation(
        () => Promise.reject(new UnreadVersionError('Recipe')),
        { ...updateSettle, document: UpdateRecipeDocument },
      );
      return unread.failure;
    }
    const input = {
      ...updateInputOf(content, current),
      id,
      version: lock.version,
    };
    const photoUri = pickedUriOf(content.photo);
    const settled = await update.send(
      { input, ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE },
      { recipe: input, ...(photoUri && { photoUri }) },
      { seen: lock },
    );
    return settled.failure;
  };

  return {
    createRecipe,
    updateRecipe,
    saving: create.sending || update.sending,
  };
}

/** A recipe's submission for review and its return to a draft. */
export function usePublishRecipe() {
  const { t } = useTranslation('recipes');
  const client = useApolloClient();
  const settle: WriteSettle = { fallback: t('labels.failedToUpdateRecipe') };
  const publish = useLocalWrite(updateRecipeWrite, settle);

  /**
   * `true` submits the recipe for review; `false` returns it to a draft. An
   * absolute set, at the version the device holds as it sends; one it never
   * read is not sent, as the API refuses an edit that states no version.
   */
  const setSubmitted = async (
    recipeId: string,
    submitted: boolean,
  ): Promise<boolean> => {
    // The held row's, else what the online answer read.
    const version =
      heldRecipe(recipeId)?.version ??
      readVersion(client.cache, { __typename: 'Recipe', id: recipeId });
    if (version === undefined) {
      await settleMutation(
        () => Promise.reject(new UnreadVersionError('Recipe')),
        { ...settle, document: UpdateRecipeDocument },
      );
      return false;
    }
    const status: RecipeStatus = submitted ? 'PUBLISHED' : 'DRAFT';
    const input = { id: recipeId, status, version };
    const settled = await publish.send(
      { input, ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE },
      { recipe: input },
    );
    return settled.status !== 'failed';
  };

  return { setSubmitted, publishing: publish.sending };
}

/** What a copy of a recipe starts from: what the device holds of it. */
export interface ForkSource {
  readonly name: string;
  readonly lineCount: number;
}

/** The recipe a copy would start from, as the device holds it now; null when it holds none. */
export const heldForkSource = (recipeId: string): ForkSource | null => {
  const source = heldRecipe(recipeId);
  return source
    ? { name: source.name, lineCount: heldRecipeLines(recipeId).length }
    : null;
};

/**
 * A copy of a recipe, its id minted here as `newRecipeId` so a queued replay
 * converges on one row. A held recipe is copied on the device at once; one the
 * device does not hold is copied by the server alone.
 */
export function useForkRecipeWrite() {
  const { t } = useTranslation('recipes');
  const userId = useUserId();
  const fork = useLocalWrite(forkRecipeWrite, {
    fallback: t('recipes.forkFailed'),
  });

  /** The copy's id, or null when the copy failed. */
  const forkRecipe = async (
    recipeId: string,
    name: string,
  ): Promise<string | null> => {
    const id = generateEntityId();
    const inputs: ForkRecipeInputs = {
      name,
      ...(userId && { creatorId: userId }),
    };
    const settled = await fork.send(
      { input: { id: recipeId, newRecipeId: id } },
      inputs,
    );
    // Sent or queued, the copy is in My Recipes either way.
    return settled.status === 'failed' ? null : id;
  };

  return { forkRecipe, forking: fork.sending };
}
