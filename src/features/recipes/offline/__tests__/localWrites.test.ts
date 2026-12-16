import type { OperationVariables, TypedDocumentNode } from '@apollo/client';
import { makeCache } from '#apollo/cache';
import { pendingWritesOf } from '#apollo/pendingWrites/pendingWrites';
import {
  AddRecipeToFavoritesDocument,
  DeleteRecipeFolderDocument,
  MarkRecipeAsCookedDocument,
  RemoveRecipeFromFavoritesDocument,
  UpdateFavoriteRecipeDocument,
} from '#features/recipes/graphql/recipe.generated';
import { savedRecipeRows } from '#entities/recipe/savedRecipeRows.generated';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import type { LocalInputs } from '#replica/pendingWrite';
import {
  landRecipes,
  landSaves,
  recipeRow,
  savedRow,
} from '#/test-utils/fixtures/recipeFixtures';
import {
  attachReplicaForSeeds,
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import type {
  AddFavoriteInputs,
  CookRecipeInputs,
  MoveFolderInputs,
  SavedFieldsInputs,
} from '../localWrites';

const NOW = '2026-11-30T10:00:00.000Z';
const MINTED_ID = 'minted-saved-1';
const SERVER_ID = 'server-saved-1';
const RECIPE_ID = 'recipe-1';

/** What the screen showed of a recipe the device does not hold. */
const SHOWN_CARD = savedRow({ recipeId: RECIPE_ID }).recipe;

/** The person's saves as the device holds them now, by id. */
const saves = () => {
  const store = heldReplica();
  return new Map(
    (store ? rowDb(store).select().from(savedRecipeRows).all() : []).map(
      save => [save.id, save],
    ),
  );
};

const saveOf = (id: string) => saves().get(id);

let writes: ReturnType<typeof pendingWritesOf>;

beforeEach(() => {
  openReplicaForSeeds();
  const cache = makeCache();
  attachReplicaForSeeds(cache);
  writes = pendingWritesOf(cache);
});

afterEach(() => {
  dropReplicaForSeeds();
});

const begin = <TVariables extends OperationVariables>(
  document: TypedDocumentNode<unknown, TVariables>,
  variables: TVariables,
  inputs: LocalInputs = {},
) => writes.begin(document, variables, inputs);

const save = (inputs: Partial<AddFavoriteInputs> = {}, folder?: string) =>
  begin(
    AddRecipeToFavoritesDocument,
    { input: { id: MINTED_ID, recipeId: RECIPE_ID, folder } },
    {
      options: { folder },
      card: SHOWN_CARD,
      now: NOW,
      ...inputs,
    } satisfies AddFavoriteInputs,
  );

/** The save's answer: the row the server holds for the recipe, whole. */
const savedAs = (id: string, folder = 'Dinner') => ({
  addRecipeToFavorites: {
    __typename: 'AddRecipeToFavoritesPayload',
    savedRecipe: {
      __typename: 'SavedRecipe',
      ...savedRow({ id, recipeId: RECIPE_ID, folder, createdAt: NOW }),
    },
  },
});

const unsave = () =>
  begin(RemoveRecipeFromFavoritesDocument, {
    input: { recipeId: RECIPE_ID },
  });

const edit = (inputs: SavedFieldsInputs) =>
  begin(
    UpdateFavoriteRecipeDocument,
    { input: { recipeId: RECIPE_ID, ...inputs.fields } },
    inputs,
  );

const moveFolder = (folder: string, moveTo: string | null) =>
  begin(DeleteRecipeFolderDocument, { input: { folder, moveTo } }, {
    folder,
    moveTo,
  } satisfies MoveFolderInputs);

const cook = () =>
  begin(
    MarkRecipeAsCookedDocument,
    {
      input: {
        id: 'cook-1',
        recipeId: RECIPE_ID,
        shouldDeductFromPantry: false,
      },
    },
    { draws: [], now: NOW } satisfies CookRecipeInputs,
  );

describe('saving a recipe', () => {
  it('shows the save at once, whole, with the held recipe as its card', () => {
    landRecipes([recipeRow({ id: RECIPE_ID, name: 'Leek soup' })]);
    landSaves([]);

    save({}, 'Dinner');

    expect(saveOf(MINTED_ID)).toEqual({
      id: MINTED_ID,
      recipeId: RECIPE_ID,
      folder: 'Dinner',
      tags: [],
      notes: null,
      personalRating: null,
      cookedCount: 0,
      lastCookedAt: null,
      createdAt: NOW,
      updatedAt: NOW,
      recipe: expect.objectContaining({ id: RECIPE_ID, name: 'Leek soup' }),
    });
  });

  it('carries the card the screen showed for a recipe the device does not hold', () => {
    landSaves([]);

    save();

    expect(saveOf(MINTED_ID)?.recipe).toEqual(SHOWN_CARD);
  });

  it('files it in Favorites when it names no folder, as the server does', () => {
    landSaves([]);

    save({}, '  ');

    expect(saveOf(MINTED_ID)?.folder).toBe('Favorites');
  });

  it('shows nothing once refused', () => {
    landSaves([]);

    writes.drop(save().id);

    expect(saves().size).toBe(0);
  });

  it('keeps the save under its minted id once answered', () => {
    landSaves([]);

    writes.confirm(save().id, savedAs(MINTED_ID));

    expect([...saves().keys()]).toEqual([MINTED_ID]);
  });

  it('shows the save the server converged on once, in place of the minted one', () => {
    landSaves([]);

    writes.confirm(save().id, savedAs(SERVER_ID, 'Soups'));

    expect([...saves().keys()]).toEqual([SERVER_ID]);
    expect(saveOf(SERVER_ID)?.folder).toBe('Soups');
  });

  it('leaves a save the device already holds as the only one', () => {
    landSaves([savedRow({ id: SERVER_ID, recipeId: RECIPE_ID })]);

    save();

    expect([...saves().keys()]).toEqual([SERVER_ID]);
  });
});

describe('unsaving a recipe', () => {
  it('takes the save away at once', () => {
    landSaves([savedRow({ id: SERVER_ID, recipeId: RECIPE_ID })]);

    unsave();

    expect(saves().size).toBe(0);
  });

  it('puts the save back when refused', () => {
    landSaves([savedRow({ id: SERVER_ID, recipeId: RECIPE_ID })]);

    writes.drop(unsave().id);

    expect([...saves().keys()]).toEqual([SERVER_ID]);
  });

  it('keeps it gone once answered, which names only its key', () => {
    landSaves([savedRow({ id: SERVER_ID, recipeId: RECIPE_ID })]);

    writes.confirm(unsave().id, {
      removeRecipeFromFavorites: {
        __typename: 'RemoveRecipeFromFavoritesPayload',
        savedRecipe: { __typename: 'SavedRecipe', id: SERVER_ID },
      },
    });

    expect(saves().size).toBe(0);
  });
});

describe('editing a save', () => {
  beforeEach(() => {
    landSaves([
      savedRow({ id: SERVER_ID, recipeId: RECIPE_ID, folder: 'Dinner' }),
    ]);
  });

  it('shows the fields it states at once, and the save as it was when refused', () => {
    const write = edit({ fields: { folder: 'Soups', personalRating: 4 } });
    expect(saveOf(SERVER_ID)).toMatchObject({
      folder: 'Soups',
      personalRating: 4,
      notes: null,
    });

    writes.drop(write.id);
    expect(saveOf(SERVER_ID)).toMatchObject({
      folder: 'Dinner',
      personalRating: null,
    });
  });

  it('lands the save its answer states', () => {
    writes.confirm(edit({ fields: { notes: 'Less salt' } }).id, {
      updateFavoriteRecipe: {
        __typename: 'UpdateFavoriteRecipePayload',
        savedRecipe: {
          __typename: 'SavedRecipe',
          ...savedRow({
            id: SERVER_ID,
            recipeId: RECIPE_ID,
            folder: 'Dinner',
            notes: 'Less salt',
            updatedAt: NOW,
          }),
        },
      },
    });

    expect(saveOf(SERVER_ID)).toMatchObject({
      notes: 'Less salt',
      updatedAt: NOW,
    });
  });
});

describe('moving a folder', () => {
  beforeEach(() => {
    landSaves([
      savedRow({ id: 'saved-a', recipeId: 'recipe-a', folder: 'Dinner' }),
      savedRow({ id: 'saved-b', recipeId: 'recipe-b', folder: 'Dinner' }),
      savedRow({ id: 'saved-c', recipeId: 'recipe-c', folder: 'Lunch' }),
    ]);
  });

  const folders = () =>
    Object.fromEntries([...saves()].map(([id, held]) => [id, held.folder]));

  it("moves the folder's saves, and only those, in one write", () => {
    moveFolder('Dinner', 'Suppers');

    expect(folders()).toEqual({
      'saved-a': 'Suppers',
      'saved-b': 'Suppers',
      'saved-c': 'Lunch',
    });
  });

  it('takes its saves out of every folder when deleted', () => {
    moveFolder('Dinner', null);

    expect(folders()).toEqual({
      'saved-a': null,
      'saved-b': null,
      'saved-c': 'Lunch',
    });
  });

  it('puts its saves back when refused', () => {
    writes.drop(moveFolder('Dinner', 'Suppers').id);

    expect(folders()).toEqual({
      'saved-a': 'Dinner',
      'saved-b': 'Dinner',
      'saved-c': 'Lunch',
    });
  });

  it('keeps the move once answered, as the answer states only a count', () => {
    writes.confirm(moveFolder('Dinner', null).id, {
      deleteRecipeFolder: {
        __typename: 'DeleteRecipeFolderPayload',
        folder: 'Dinner',
        movedCount: 2,
      },
    });

    expect(folders()).toEqual({
      'saved-a': null,
      'saved-b': null,
      'saved-c': 'Lunch',
    });
  });
});

describe('cooking a saved recipe', () => {
  const answered = {
    markRecipeAsCooked: {
      __typename: 'MarkRecipeAsCookedPayload',
      converged: false,
    },
  };

  const answeredWith = (cookedCount: number) => ({
    markRecipeAsCooked: {
      ...answered.markRecipeAsCooked,
      recipe: {
        __typename: 'Recipe',
        id: RECIPE_ID,
        version: 1,
        savedDetails: {
          __typename: 'SavedRecipe',
          id: SERVER_ID,
          cookedCount,
          lastCookedAt: NOW,
        },
      },
    },
  });

  it("raises the save's count at once, and the answer's count settles it", () => {
    landSaves([
      savedRow({ id: SERVER_ID, recipeId: RECIPE_ID, cookedCount: 2 }),
    ]);

    const write = cook();
    expect(saveOf(SERVER_ID)).toMatchObject({
      cookedCount: 3,
      lastCookedAt: NOW,
    });

    writes.confirm(write.id, answeredWith(3));
    expect(saveOf(SERVER_ID)).toMatchObject({
      cookedCount: 3,
      lastCookedAt: NOW,
    });
  });

  it('counts each of two cooks', () => {
    landSaves([savedRow({ id: SERVER_ID, recipeId: RECIPE_ID })]);

    const first = cook();
    const second = cook();
    expect(saveOf(SERVER_ID)?.cookedCount).toBe(2);

    writes.confirm(first.id, answeredWith(1));
    expect(saveOf(SERVER_ID)?.cookedCount).toBe(2);
    writes.confirm(second.id, answeredWith(2));
    expect(saveOf(SERVER_ID)?.cookedCount).toBe(2);
  });

  it('counts nothing for a recipe that is not saved', () => {
    landSaves([savedRow({ id: 'saved-other', recipeId: 'recipe-other' })]);

    writes.confirm(cook().id, answered);

    expect(saveOf('saved-other')?.cookedCount).toBe(0);
    expect(saves().size).toBe(1);
  });
});
