import { act } from '@testing-library/react-native';
import type { OperationVariables } from '@apollo/client';
import { anAccount } from '#/test-utils/builders/account';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { aHome } from '#/test-utils/builders/home';
import {
  EdgeServer,
  renderHookOnDevice,
  type AnswerOf,
} from '#/test-utils/builders/renderOnDevice';
import { aRecipe } from '#/test-utils/builders/recipe';
import type { Seed } from '#/test-utils/builders/seed';
import {
  aShoppingList,
  noShoppingLists,
  type ShoppingListLineSeed,
} from '#/test-utils/builders/shoppingList';
import type { RecipeIngredient } from '#entities/recipe/domain/recipe';
import { RecipeMissingIngredientsDocument } from '#features/recipes/hooks/useRecipeMissingIngredients.generated';
import {
  AddItemToShoppingListDocument,
  CreateShoppingListDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { useActiveShoppingListId } from '#features/shoppingList/hooks/useActiveShoppingListId';
import { usePaginatedShoppingItems } from '#features/shoppingList/hooks/usePaginatedShoppingItems';
import {
  AddedContext,
  CreateOutcome,
  ErrorCode,
  StoreDepartment,
} from '#graphql/generated/schemaTypes';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { isRecord } from '#utils/isRecord';
import { useRecipeShoppingList } from '../useRecipeShoppingList';

beforeEach(() => {
  jest.clearAllMocks();
});

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => from + index);

const ingredient = (
  overrides: Partial<RecipeIngredient> = {},
): RecipeIngredient => ({
  id: 'ing-1',
  name: 'Flour',
  quantity: 2,
  originalText: null,
  estimatedPrice: null,
  item: null,
  unit: {
    id: 'unit-cup',
    name: 'cup',
    symbol: 'cup',
  },
  convertedQuantity: null,
  imageUrl: null,
  isOptional: false,
  isBasic: false,
  ...overrides,
});

/** Ingredients `ing-1` … `ing-<count>`. */
const ingredients = (count: number) =>
  range(1, count).map(n => ingredient({ id: `ing-${n}` }));

/** What the hook reads of a recipe: its lines, and whether it holds them all. */
interface RecipeLines {
  lines: RecipeIngredient[];
  linesUnread: boolean;
}

// `linesUnread` marks a recipe over the ingredient limit.
const recipeWith = (
  lines: RecipeIngredient[],
  { linesUnread = false }: { linesUnread?: boolean } = {},
): RecipeLines => ({ lines, linesUnread });

/** The person's list, the one the recipe adds to unless another is picked. */
const myList = (lines: readonly ShoppingListLineSeed[] = []) =>
  aShoppingList({ id: 'sl-1', name: 'My List', isDefault: true, lines });

/** No payload and no error: the offline queue took the write. */
const queued = () =>
  new EdgeServer().answers(AddItemToShoppingListDocument, {
    addItemsToShoppingList: null,
  });

/** A server that makes a new list, answered with the id and name it was sent. */
const makesLists = (server = queued()) =>
  server.answersFrom(CreateShoppingListDocument, variables => ({
    createShoppingList: {
      __typename: 'CreateShoppingListPayload',
      shoppingList: {
        id: String(isRecord(variables.input) ? variables.input.id : ''),
        name: String(isRecord(variables.input) ? variables.input.name : ''),
        isDefault: false,
        homeId: 'home-1',
        home: { id: 'home-1' },
      },
      itemResults: [],
    },
  }));

/** Offline: the queue takes the new list and its lines, and nothing answers. */
const queuesLists = () =>
  queued().answers(CreateShoppingListDocument, { createShoppingList: null });

/**
 * Renders the hook beside the List tab's lines and the list it works in, over
 * the lists the device holds; it has asked what the pantry lacks.
 */
async function renderShopping({
  server = queued(),
  recipe = null,
  withoutRecipeId = false,
  lists = [myList()],
  missing = [],
  person = anAccount({ id: 'user-1' }),
}: {
  server?: EdgeServer;
  recipe?: RecipeLines | null;
  /** A recipe still loading: the screen has no id to hand the hook. */
  withoutRecipeId?: boolean;
  /** The lists the device holds; none seeded, the feed has not read them. */
  lists?: Seed[];
  /** The ingredients the server says the home's pantries lack. */
  missing?: string[];
  person?: Seed;
} = {}) {
  const recipeId = withoutRecipeId ? undefined : 'recipe-1';
  server.answers(RecipeMissingIngredientsDocument, {
    recipe: {
      id: 'recipe-1',
      missingIngredientsConnection: {
        edges: missing.map(id => ({ node: { id } })),
      },
    },
  });
  // The recipe is the screen's, so a test can hand the hook a later read of it.
  let shown = recipe;
  const rendered = renderHookOnDevice(
    () => {
      const shopping = useRecipeShoppingList({
        recipeId,
        lines: shown?.lines ?? [],
        linesUnread: shown?.linesUnread ?? false,
      });
      const activeListId = useActiveShoppingListId(shopping.shoppingLists);
      // The lines of the list the person works in, as the List tab shows them.
      const { unpurchased, purchased } = usePaginatedShoppingItems({
        listId: activeListId,
      }).state;
      return {
        ...shopping,
        activeListId,
        toBuy: unpurchased.items,
        bought: purchased.items,
      };
    },
    {
      seed: [person, aHome({ id: 'home-1' }), ...lists],
      link: server.link,
    },
  );
  if (recipeId) await server.answered(RecipeMissingIngredientsDocument);
  const show = (next: RecipeLines) => {
    shown = next;
    rendered.rerender({});
  };
  return { ...rendered, server, show };
}

type Hook = Awaited<ReturnType<typeof renderShopping>>['result'];

/**
 * The `n`th row as the batch input carries it, for an ingredient with no
 * catalog item: under an id the device minted, its typed name under another.
 */
const sentRow = (
  n: number,
  recipeIngredientId = `ing-${n}`,
  name = 'Flour',
) => ({
  id: expect.any(String),
  item: { inline: { id: expect.any(String), name } },
  quantity: { value: 2, unit: { id: 'unit-cup' } },
  recipeContext: {
    recipeId: 'recipe-1',
    recipeIngredientId,
    addedContext: AddedContext.FromRecipe,
  },
});

/** The variables of one batch add to the list. */
const batchOf = (items: object[]) => ({
  input: { shoppingListId: 'sl-1', items },
});

/** The ids of the rows a request carried. */
const itemsOf = (variables: OperationVariables) => {
  const input: unknown = variables.input;
  const items = isRecord(input) ? input.items : undefined;
  return Array.isArray(items)
    ? items.flatMap(item =>
        isRecord(item) && typeof item.id === 'string' ? [{ id: item.id }] : [],
      )
    : [];
};

/** One accepted entry: the line it landed on, still to buy. */
const accepted = (
  index: number,
  itemId: string,
  outcome: CreateOutcome = CreateOutcome.Created,
) => ({
  index,
  success: true,
  outcome,
  failure: null,
  item: {
    id: itemId,
    purchaseInfo: { isPurchased: false, movedToPantryAt: null },
  },
});

/** Every row a request carried, accepted as created. */
const acceptEach = (variables: OperationVariables) =>
  itemsOf(variables).map((row, index) => accepted(index, row.id));

/** The ids the device minted for the rows of its `nth` add, in order. */
const sentRowIds = (server: EdgeServer, nth = 0) => {
  const sent = server.requestsFor(AddItemToShoppingListDocument)[nth];
  return sent ? itemsOf(sent).map(row => row.id) : [];
};

/** The id the device sent the `index`th row's typed name under. */
const sentItemId = (server: EdgeServer, index = 0) => {
  const [sent] = server.requestsFor(AddItemToShoppingListDocument);
  const input: unknown = sent?.input;
  const items = isRecord(input) ? input.items : undefined;
  const row: unknown = Array.isArray(items) ? items[index] : undefined;
  const item = isRecord(row) ? row.item : undefined;
  const inline = isRecord(item) ? item.inline : undefined;
  return isRecord(inline) ? inline.id : undefined;
};

/** One entry the service refused inside a batch it otherwise applied. */
const refusedEntry = (index: number) => ({
  index,
  success: false,
  outcome: null,
  item: null,
  failure: { code: ErrorCode.ValidationFailed },
});

type Entry = ReturnType<typeof accepted> | ReturnType<typeof refusedEntry>;
type AddAnswer = AnswerOf<typeof AddItemToShoppingListDocument>;

/** The list as the server states it, holding `count` rows to buy. */
const listHolding = (count: number) => ({
  id: 'sl-1',
  version: 1,
  totalItems: count,
  completedItems: 0,
  remainingItems: count,
  completionPercent: 0,
});

/** An applied batch; by default the list holds what it added to an empty one. */
const appliedData = (
  results: Entry[],
  list = listHolding(
    results.filter(r => r.success && r.outcome !== CreateOutcome.Merged).length,
  ),
): AddAnswer => ({
  addItemsToShoppingList: {
    __typename: 'AddItemsToShoppingListPayload',
    // Each added line states its list's counts as the payload does.
    results: results.map(entry =>
      entry.item
        ? { ...entry, item: { ...entry.item, shoppingList: list } }
        : entry,
    ),
    shoppingList: list,
  },
});

/** The whole batch refused, as a member of the result union. */
const REFUSED: AddAnswer = {
  addItemsToShoppingList: {
    __typename: 'ValidationError',
    code: ErrorCode.ValidationFailed,
    issues: [{ path: 'quantity' }],
  },
};

const applies = (...args: Parameters<typeof appliedData>) =>
  new EdgeServer().answers(AddItemToShoppingListDocument, appliedData(...args));

/**
 * An applied batch whose entries `answer` builds from the ids of the rows it
 * carried, as the device minted them.
 */
const appliesTo = (
  answer: (rows: string[]) => Entry[],
  list?: ReturnType<typeof listHolding>,
) =>
  new EdgeServer().answersFrom(AddItemToShoppingListDocument, variables =>
    appliedData(answer(itemsOf(variables).map(row => row.id)), list),
  );

/** Each row a batch carried, accepted as created. */
const acceptsEach = (list?: ReturnType<typeof listHolding>) =>
  appliesTo(rows => rows.map((row, index) => accepted(index, row)), list);

const refuses = () =>
  new EdgeServer().answers(AddItemToShoppingListDocument, REFUSED);

// The app's own copy for `field: 'quantity'`; the server's sentence is never shown.
const QUANTITY_COPY =
  "That quantity isn't valid. Try a number like 2, 0.5 or 1 1/2.";
const OVER_LIMIT =
  "This recipe has more than 100 ingredients, so it can't be added or copied in full.";
const NOTHING_TO_ADD = 'No ingredients available to add.';

/** The lines the List tab shows, by id, to buy and bought. */
const lineIds = (result: Hook) => ({
  toBuy: result.current.toBuy.map(line => line.id).sort(),
  bought: result.current.bought.map(line => line.id).sort(),
});

/** Every line the list shows, by id. */
const allLineIds = (result: Hook) =>
  [...result.current.toBuy, ...result.current.bought]
    .map(line => line.id)
    .sort();

/** The count of lines the picker shows for the list. */
const totalOf = (result: Hook) =>
  result.current.shoppingLists.find(list => list.id === 'sl-1')?.totalItems;

/** Every toast shown, by kind. */
const toasts = () => ({
  success: jest.mocked(toastService.success).mock.calls.flat(),
  error: jest.mocked(toastService.error).mock.calls.flat(),
});
const succeeded = (message: string) => ({ success: [message], error: [] });
const failed = (message: string) => ({ success: [], error: [message] });

const marked = (result: Hook) => [...result.current.listedIngredients];
const missingIds = (result: Hook) => [
  ...(result.current.missingIngredients ?? []),
];

/** Adds one ingredient on its own, as its row's add button does. */
const addOne = (result: Hook, overrides: Partial<RecipeIngredient> = {}) =>
  act(async () => {
    await result.current.handleAddSingleIngredient(ingredient(overrides));
  });

/** Taps "Add all", which opens the list picker. */
const openPicker = (result: Hook) => {
  act(() => {
    result.current.handleAddAll();
  });
};

/** Picks the list; the add sends `requests` batches, then settles. */
async function pickList(result: Hook, server: EdgeServer, requests = 1) {
  await act(async () => {
    result.current.handleListSelected('sl-1');
  });
  if (requests > 0) {
    await server.answered(AddItemToShoppingListDocument, requests);
  }
  // The add runs unawaited; it settles a few promise turns after its answer.
  await act(async () => undefined);
  expect(result.current.addingToList).toBe(false);
}

async function addAllTo(result: Hook, server: EdgeServer, requests = 1) {
  openPicker(result);
  await pickList(result, server, requests);
}

describe('useRecipeShoppingList — handleAddSingleIngredient', () => {
  it('sends the ingredient as a batch of one, and shows its line on the list', async () => {
    const { result, server } = await renderShopping();

    await addOne(result, { id: 'ing-7' });

    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([
      batchOf([sentRow(1, 'ing-7')]),
    ]);
    expect(server.requestsFor(CreateShoppingListDocument)).toEqual([]);
    // Offline no answer lands it: the line is the one written as it was sent,
    // under the id the replay merges onto.
    const [row] = sentRowIds(server);
    expect(result.current.toBuy).toEqual([
      expect.objectContaining({
        id: row,
        itemName: 'Flour',
        quantity: 2,
        unitLabel: 'cup',
        // The item the request sends the typed name under.
        item: expect.objectContaining({ id: sentItemId(server) }),
      }),
    ]);
  });

  it('names a catalog ingredient by its item, shown as the recipe holds it, and adds an optional one the user picked', async () => {
    const item = {
      id: 'item-salt',
      photo: 'https://cdn.example.com/salt.jpg',
      department: StoreDepartment.CondimentsSpices,
    };
    const { result, server } = await renderShopping({
      lists: [
        myList(),
        aRecipe({
          id: 'recipe-1',
          lines: [{ id: 'ing-salt', name: 'Salt', item }],
        }),
      ],
    });

    await addOne(result, {
      id: 'ing-salt',
      name: 'Salt',
      isOptional: true,
      quantity: 0,
      unit: null,
      item: { id: 'item-salt' },
    });

    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([
      batchOf([
        {
          id: expect.any(String),
          item: { itemId: 'item-salt' },
          recipeContext: {
            recipeId: 'recipe-1',
            recipeIngredientId: 'ing-salt',
            addedContext: AddedContext.FromRecipe,
          },
        },
      ]),
    ]);
    expect(result.current.toBuy).toMatchObject([
      {
        storeDepartment: item.department,
        item: { id: item.id, imageUrl: item.photo },
      },
    ]);
  });

  const ADDED = succeeded('Added to "My List"');
  const FAILED = failed('Failed to add ingredient to shopping list.');

  it.each([
    {
      name: 'counts a row queued offline once, even from a recipe over the ingredient limit',
      server: queued,
      recipe: recipeWith(ingredients(1), { linesUnread: true }),
      rows: (sent: string[]) => sent,
      total: 1,
      said: ADDED,
    },
    {
      // The added line counts once; the answer only confirms it.
      name: 'counts an added row ONCE in the list stats',
      server: () => acceptsEach(),
      rows: (sent: string[]) => sent,
      total: 1,
      said: ADDED,
    },
    {
      // A merge answers with the EXISTING line's id: the line written as it
      // was sent never became one of its own, so its count goes back with it.
      name: 'withdraws the line written as it was sent, and its count, when the server merges it',
      server: () => applies([accepted(0, 'sli-server', CreateOutcome.Merged)]),
      rows: () => ['sli-server'],
      total: 0,
      said: ADDED,
    },
    {
      name: 'takes the row back and says why when the add is refused as data',
      server: refuses,
      rows: () => [],
      total: 0,
      said: failed(QUANTITY_COPY),
    },
    {
      name: 'takes back the row of an entry the service refused',
      server: () => applies([refusedEntry(0)]),
      rows: () => [],
      total: 0,
      said: FAILED,
    },
    {
      name: 'says so once, in the app’s own words, on a transport error',
      server: () =>
        new EdgeServer().fails(
          AddItemToShoppingListDocument,
          new Error('network down'),
        ),
      rows: () => [],
      total: 0,
      said: FAILED,
    },
  ])('$name', async ({ server: serving, recipe = null, rows, total, said }) => {
    const { result, server } = await renderShopping({
      server: serving(),
      recipe,
    });

    await addOne(result);

    expect(server.requestsFor(AddItemToShoppingListDocument)).toHaveLength(1);
    expect(allLineIds(result)).toEqual(rows(sentRowIds(server)));
    expect(totalOf(result)).toBe(total);
    expect(toasts()).toEqual(said);
    // Marked exactly when the add is reported.
    expect(marked(result)).toEqual(said === ADDED ? ['ing-1'] : []);
  });

  it('sends nothing for a recipe that has no id yet', async () => {
    const { result, server } = await renderShopping({ withoutRecipeId: true });

    await addOne(result);

    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([]);
    expect(toasts()).toEqual(failed(NOTHING_TO_ADD));
    expect(marked(result)).toEqual([]);
  });

  it.each([
    { name: 'offline', server: queuesLists },
    { name: 'online', server: () => makesLists() },
  ])(
    'starts a first list holding the ingredient when the person has none ($name)',
    async ({ server: serving }) => {
      const { result, server } = await renderShopping({
        server: serving(),
        lists: [noShoppingLists],
      });

      await addOne(result);

      const [created] = server.requestsFor(CreateShoppingListDocument);
      const listId = isRecord(created?.input) ? created.input.id : undefined;
      expect(created?.input).toMatchObject({
        name: 'Weekly groceries',
        isDefault: true,
      });
      expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([
        {
          input: {
            shoppingListId: listId,
            items: [
              expect.objectContaining({
                quantity: { value: 2, unit: { id: 'unit-cup' } },
              }),
            ],
          },
        },
      ]);
      // The new list is the one the person works in, and shows the line.
      expect(result.current.activeListId).toBe(listId);
      expect(result.current.shoppingLists.map(list => list.name)).toEqual([
        'Weekly groceries',
      ]);
      expect(result.current.toBuy).toEqual([
        expect.objectContaining({ itemName: 'Flour', quantity: 2 }),
      ]);
      expect(toasts()).toEqual(succeeded('Added to "Weekly groceries"'));
      expect(marked(result)).toEqual(['ing-1']);
    },
  );

  it('sends nothing, and says why a list could not be made', async () => {
    const { result, server } = await renderShopping({
      server: new EdgeServer().fails(
        CreateShoppingListDocument,
        new Error('boom'),
      ),
      lists: [noShoppingLists],
    });

    await addOne(result);

    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([]);
    expect(toasts()).toEqual(failed('Failed to create shopping list'));
    expect(marked(result)).toEqual([]);
  });

  it('makes no list while the lists are still loading', async () => {
    const { result, server } = await renderShopping({ lists: [] });

    await addOne(result);

    expect(server.requestsFor(CreateShoppingListDocument)).toEqual([]);
    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([]);
    expect(toastService.info).toHaveBeenCalledWith('Loading shopping lists...');
  });

  it('makes no list offline when the device never read the lists', async () => {
    useStore.setState({ isOnline: false, apiReachable: false });
    const { result, server } = await renderShopping({ lists: [] });

    await addOne(result);

    expect(server.requestsFor(CreateShoppingListDocument)).toEqual([]);
    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([]);
    expect(toasts()).toEqual(
      failed(
        "You're offline and this hasn't been downloaded yet. Reconnect to load it.",
      ),
    );
  });
});

describe('useRecipeShoppingList — Add All', () => {
  it('queues every ingredient but an optional one under its own minted id, and counts the rows sent', async () => {
    const { result, server } = await renderShopping({
      recipe: recipeWith([
        ingredient({ id: 'ing-1', name: 'Flour' }),
        ingredient({ id: 'ing-2', isOptional: true }),
        ingredient({ id: 'ing-3', name: 'Butter' }),
      ]),
    });

    await addAllTo(result, server);

    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([
      batchOf([sentRow(1), sentRow(2, 'ing-3', 'Butter')]),
    ]);
    // No response to count: every row sent replays on reconnect.
    expect(toasts()).toEqual(succeeded('Added 2 items to "My List"'));
    const [flour, butter] = sentRowIds(server);
    expect(new Set([flour, butter]).size).toBe(2);
    expect(
      result.current.toBuy.map(line => [line.id, line.itemName]).sort(),
    ).toEqual(
      [
        [flour, 'Flour'],
        [butter, 'Butter'],
      ].sort(),
    );
    expect(totalOf(result)).toBe(2);
    expect(marked(result)).toEqual(['ing-1', 'ing-3']);
  });

  it('folds each merged row onto the line the server names, and reports only a line the list showed as updated', async () => {
    // One created, one merged onto a listed line, one onto a bought line.
    const { result, server } = await renderShopping({
      server: appliesTo(([first]) => [
        accepted(0, first ?? ''),
        accepted(1, 'sli-live', CreateOutcome.Merged),
        accepted(2, 'sli-bought', CreateOutcome.Merged),
      ]),
      recipe: recipeWith(ingredients(3)),
      lists: [
        myList([
          { id: 'sli-live', name: 'Live' },
          { id: 'sli-bought', name: 'Bought', bought: true },
        ]),
      ],
    });

    await addAllTo(result, server);

    // The merged rows never came to exist under their minted ids, and the
    // bought line the server reused is back among the lines to buy.
    const [created] = sentRowIds(server);
    expect(lineIds(result)).toEqual({
      toBuy: [created, 'sli-bought', 'sli-live'].sort(),
      bought: [],
    });
    expect(toasts()).toEqual(
      succeeded('Added 2 items to "My List", updated 1'),
    );
    expect(marked(result)).toEqual(['ing-1', 'ing-2', 'ing-3']);
  });

  it('without an account, adds to the lines of the same foods, and reports only a line the list showed as updated', async () => {
    const { result, server } = await renderShopping({
      person: aDeviceProfile(),
      recipe: recipeWith([
        ingredient({ id: 'ing-1', name: 'Eggs' }),
        ingredient({ id: 'ing-2', name: 'Flour' }),
        ingredient({ id: 'ing-3', name: 'Milk' }),
      ]),
      lists: [
        myList([
          { id: 'sli-flour', name: 'flour' },
          { id: 'sli-milk', name: 'milk', bought: true },
        ]),
      ],
    });

    await addAllTo(result, server);

    const [eggs] = sentRowIds(server);
    expect(lineIds(result)).toEqual({
      toBuy: [eggs, 'sli-flour', 'sli-milk'].sort(),
      bought: [],
    });
    expect(toasts()).toEqual(
      succeeded('Added 2 items to "My List", updated 1'),
    );
  });

  it.each([
    {
      name: "reports the plain count when nothing the list showed was updated, and takes the list's count from the response",
      server: () =>
        acceptsEach({
          ...listHolding(7),
          remainingItems: 5,
          completedItems: 2,
        }),
      rows: (sent: string[]) => sent,
      total: 7,
      said: succeeded('Added 2 items to "My List"'),
      marks: ['ing-1', 'ing-2'],
    },
    {
      // Unmarked, so it can be added on its own.
      name: 'leaves an entry the service refused out of the count and the list',
      server: () =>
        appliesTo(([first]) => [accepted(0, first ?? ''), refusedEntry(1)]),
      rows: ([first]: string[]) => [first],
      total: 1,
      said: succeeded('Added 1 item to "My List"'),
      marks: ['ing-1'],
    },
    {
      name: 'reports a failure when the service refused every entry',
      server: () => applies([refusedEntry(0), refusedEntry(1)]),
      rows: () => [],
      total: 0,
      said: failed('Failed to add ingredients to shopping list.'),
      marks: [],
    },
    {
      name: 'reports a refused add as a failure, takes its rows back and marks nothing',
      server: refuses,
      rows: () => [],
      total: 0,
      said: failed(QUANTITY_COPY),
      marks: [],
    },
  ])('$name', async ({ server: serving, rows, total, said, marks }) => {
    const { result, server } = await renderShopping({
      server: serving(),
      recipe: recipeWith(ingredients(2)),
    });

    await addAllTo(result, server);

    expect(allLineIds(result)).toEqual(rows(sentRowIds(server)).sort());
    expect(totalOf(result)).toBe(total);
    expect(toasts()).toEqual(said);
    expect(marked(result)).toEqual(marks);
  });

  it('says the lists are still loading rather than open the picker', async () => {
    const { result } = await renderShopping({
      recipe: recipeWith(ingredients(1)),
      lists: [],
    });

    openPicker(result);

    expect(result.current.listPickerVisible).toBe(false);
    expect(toastService.info).toHaveBeenCalledWith('Loading shopping lists...');
  });

  it('adds nothing to a list it no longer holds, and says so', async () => {
    const { result, server } = await renderShopping({
      recipe: recipeWith(ingredients(1)),
    });
    openPicker(result);

    await act(async () => {
      result.current.handleListSelected('sl-gone');
    });

    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([]);
    expect(toasts()).toEqual(failed('Shopping list not found.'));
  });

  it('sends a recipe of 51 ingredients read whole as two requests, 50 and 1', async () => {
    // Each request is answered for the rows IT carried, so the toast's count
    // is the two answers added together.
    let listed = 0;
    const { result, server } = await renderShopping({
      server: new EdgeServer().answersFrom(
        AddItemToShoppingListDocument,
        variables => {
          listed += itemsOf(variables).length;
          return appliedData(acceptEach(variables), listHolding(listed));
        },
      ),
      recipe: recipeWith(ingredients(51)),
    });

    await addAllTo(result, server, 2);

    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([
      batchOf(range(1, 50).map(n => sentRow(n))),
      batchOf([sentRow(51)]),
    ]);
    expect(toasts()).toEqual(succeeded('Added 51 items to "My List"'));
    expect(totalOf(result)).toBe(51);
    expect(marked(result)).toHaveLength(51);
  });

  it('marks the rows of the request that landed when the next one is refused', async () => {
    // The first 50 rows are accepted; the request carrying the 51st is refused
    // whole.
    const { result, server } = await renderShopping({
      server: new EdgeServer().answersFrom(
        AddItemToShoppingListDocument,
        variables =>
          itemsOf(variables).length === 50
            ? appliedData(acceptEach(variables), listHolding(50))
            : REFUSED,
      ),
      recipe: recipeWith(ingredients(51)),
    });

    await addAllTo(result, server, 2);

    expect(toasts()).toEqual(failed(QUANTITY_COPY));
    // The 50 that landed are on the list and marked; the refused one is neither.
    expect(totalOf(result)).toBe(50);
    expect(allLineIds(result)).toEqual(sentRowIds(server).sort());
    expect(marked(result)).toEqual(range(1, 50).map(n => `ing-${n}`));
  });

  // The device holds one page of a recipe over the limit, and the rows are
  // derived on the device: that page alone would add a short list.
  it('sends nothing for a recipe over the ingredient limit, and says why', async () => {
    const { result, server } = await renderShopping({
      recipe: recipeWith(ingredients(2), { linesUnread: true }),
    });

    openPicker(result);
    // Refused before the picker: no list is picked or created for nothing.
    expect(result.current.listPickerVisible).toBe(false);
    await pickList(result, server, 0);

    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([]);
    expect(toasts()).toEqual(failed(OVER_LIMIT));
    expect(marked(result)).toEqual([]);
    expect(allLineIds(result)).toEqual([]);
    expect(totalOf(result)).toBe(0);
  });

  it('sends nothing when a refresh finds the recipe over the limit while the picker is open', async () => {
    const { result, server, show } = await renderShopping({
      recipe: recipeWith(ingredients(2)),
    });

    openPicker(result);
    expect(result.current.listPickerVisible).toBe(true);
    // The recipe grew past the limit elsewhere, and a refresh restated its
    // one page.
    show(recipeWith(ingredients(2), { linesUnread: true }));
    await pickList(result, server, 0);

    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([]);
    expect(toasts()).toEqual(failed(OVER_LIMIT));
  });

  it.each([
    { name: 'adds nothing while there is no recipe yet', recipe: null },
    {
      name: 'adds nothing for a recipe whose every ingredient is optional',
      recipe: recipeWith([ingredient({ isOptional: true })]),
    },
  ])('$name', async ({ recipe }) => {
    const { result, server } = await renderShopping({ recipe });

    await addAllTo(result, server, 0);

    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([]);
    expect(toasts()).toEqual(failed(NOTHING_TO_ADD));
  });
});

describe('useRecipeShoppingList — Add what is missing', () => {
  it('sends only the ingredients the pantry lacks', async () => {
    const { result, server } = await renderShopping({
      recipe: recipeWith([
        ingredient({ id: 'ing-1', name: 'Flour' }),
        ingredient({ id: 'ing-2', name: 'Eggs' }),
        ingredient({ id: 'ing-3', name: 'Butter' }),
      ]),
      missing: ['ing-1', 'ing-3'],
    });
    expect(missingIds(result)).toEqual(['ing-1', 'ing-3']);

    act(() => {
      result.current.handleAddMissing();
    });
    await pickList(result, server);

    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([
      batchOf([sentRow(1), sentRow(2, 'ing-3', 'Butter')]),
    ]);
    expect(marked(result)).toEqual(['ing-1', 'ing-3']);
    expect(missingIds(result)).toEqual([]);
  });

  it('stops counting an ingredient once it is added on its own', async () => {
    const { result } = await renderShopping({
      recipe: recipeWith([
        ingredient({ id: 'ing-1', name: 'Flour' }),
        ingredient({ id: 'ing-2', name: 'Vanilla' }),
      ]),
      missing: ['ing-2'],
    });
    expect(missingIds(result)).toEqual(['ing-2']);

    await addOne(result, { id: 'ing-2', name: 'Vanilla' });

    expect(missingIds(result)).toEqual([]);
  });

  it('counts nothing the list already holds, and sends only the rest', async () => {
    const { result, server } = await renderShopping({
      recipe: recipeWith([
        ingredient({ id: 'ing-1', name: 'Flour' }),
        ingredient({
          id: 'ing-2',
          name: 'Vanilla',
          item: { id: 'item-vanilla' },
        }),
        ingredient({ id: 'ing-3', name: 'Butter' }),
      ]),
      missing: ['ing-2', 'ing-3'],
      lists: [
        myList([
          { id: 'line-vanilla', name: 'Vanilla', itemId: 'item-vanilla' },
        ]),
      ],
    });

    expect(missingIds(result)).toEqual(['ing-3']);
    expect(marked(result)).toEqual(['ing-2']);

    act(() => {
      result.current.handleAddMissing();
    });
    await pickList(result, server);

    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([
      batchOf([sentRow(1, 'ing-3', 'Butter')]),
    ]);
  });
});

describe('useRecipeShoppingList — handleCreateListAndAddIngredients', () => {
  it("adds the new list to the user's lists, never to the templates", async () => {
    const { result, server } = await renderShopping({ server: makesLists() });

    await act(async () => {
      result.current.handleCreateListAndAddIngredients('Dinner');
    });
    await server.answered(CreateShoppingListDocument);
    await act(async () => undefined);

    // The picker's lists leave templates out.
    const [created] = server.requestsFor(CreateShoppingListDocument);
    expect(result.current.shoppingLists.map(list => list.id).sort()).toEqual(
      [isRecord(created?.input) ? created.input.id : undefined, 'sl-1'].sort(),
    );
  });

  it('makes the new list the one the person works in, and adds the recipe to it', async () => {
    const { result, server } = await renderShopping({
      server: makesLists(),
      recipe: recipeWith(ingredients(1)),
    });
    openPicker(result);

    await act(async () => {
      result.current.handleCreateListAndAddIngredients('Dinner');
    });
    await server.answered(AddItemToShoppingListDocument);
    await act(async () => undefined);

    const [created] = server.requestsFor(CreateShoppingListDocument);
    const [sent] = server.requestsFor(AddItemToShoppingListDocument);
    expect(result.current.activeListId).toBe(
      isRecord(created?.input) ? created.input.id : undefined,
    );
    expect(sent?.input).toMatchObject({
      shoppingListId: result.current.activeListId,
    });
  });

  it('says why a new list could not be made', async () => {
    const { result, server } = await renderShopping({
      server: new EdgeServer().fails(
        CreateShoppingListDocument,
        new Error('boom'),
      ),
    });

    await act(async () => {
      result.current.handleCreateListAndAddIngredients('Dinner');
    });
    await server.answered(CreateShoppingListDocument);
    await act(async () => undefined);

    expect(toasts()).toEqual(failed('Failed to create shopping list'));
  });
});
