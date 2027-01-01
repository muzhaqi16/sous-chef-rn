import { act, renderHook } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aRefusal, type Refusal } from '#/test-utils/builders/edgeServer';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { NewListLine } from '#entities/shoppingList/domain/listLine';
import type { NewShoppingList } from '#entities/shoppingList/domain/shoppingList';
import { CreateShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { AddedContext } from '#graphql/generated/schemaTypes';
import { translateIn } from '#i18n';
import { useStore } from '#store';
import { useSelectedShoppingListId } from '#store/useAppStore';
import { isRecord } from '#utils/isRecord';
import { usePaginatedShoppingItems } from '../usePaginatedShoppingItems';
import { useShoppingListDetails } from '../useShoppingListDetails';
import { useShoppingListsLite } from '../useShoppingListsLite';
import { useCreateShoppingList } from '../useCreateShoppingList';
import { PIECE_REF } from '#entities/unit/domain/unit';

const t = translateIn('shoppingList');

const FALLBACK = 'Failed to create list';
// The server's id validator: cuid2, or a legacy cuid v1 / 24-char hex.
const CUID = /^(?:[a-z][0-9a-z]{23,31}|[0-9a-fA-F]{24})$/;

/** The create, beside the lists the person sees and the lines of the one open. */
function useCreating() {
  const open = useSelectedShoppingListId();
  const { unpurchased } = usePaginatedShoppingItems({ listId: open }).state;
  return {
    ...useCreateShoppingList(FALLBACK),
    lists: useShoppingListsLite().lists.map(list => list.name),
    lines: unpurchased.items.map(line => ({
      name: line.itemName,
      itemId: line.item?.id,
      amount: line.quantityInput,
      unit: line.unitLabel,
      category: line.categoryName,
    })),
  };
}

type Creating = { current: ReturnType<typeof useCreating> };

const create = (result: Creating, name = 'Weekly') =>
  act(() => result.current.createShoppingList({ name }));

/** A server that takes each create as the offline queue does. */
const queuing = () =>
  new EdgeServer().answers(CreateShoppingListDocument, {
    createShoppingList: null,
  });

const signedIn = (server: EdgeServer) =>
  renderHookOnDevice(useCreating, {
    seed: [anAccount({ id: 'u1' })],
    link: server.link,
  }).result;

/** Makes the list with `lines`, and the person opens it. */
async function makeWith(result: Creating, lines: readonly NewListLine[]) {
  const outcome = await act(() =>
    result.current.createShoppingList({ name: 'Weekly' }, lines),
  );
  act(() => {
    useStore.setState({
      selectedShoppingListId:
        outcome.status === 'created' ? outcome.shoppingList.id : null,
    });
  });
  return outcome;
}

/** The id the device minted for the list, as the server reads it. */
const mintedIdOf = ({ input }: { input?: unknown }) =>
  isRecord(input) && typeof input.id === 'string' ? input.id : '';

/** The lines the create carried, as the server received them. */
function linesSent(server: EdgeServer): unknown {
  const [sent] = server.requestsFor(CreateShoppingListDocument);
  const input = sent?.input;
  return isRecord(input) ? input.items : undefined;
}

describe('useCreateShoppingList', () => {
  // With no one signed in nothing shows ahead of the answer, so the list
  // returned is the one the server made.
  it("sends a minted id and returns the server's list under it", async () => {
    const server = new EdgeServer().answersFrom(
      CreateShoppingListDocument,
      variables => ({
        createShoppingList: {
          __typename: 'CreateShoppingListPayload',
          shoppingList: { id: mintedIdOf(variables), name: 'Weekly' },
          itemResults: [],
        },
      }),
    );
    const { result } = renderHookOnDevice(useCreating, { link: server.link });

    const outcome = await create(result);

    const [sent] = server.requestsFor(CreateShoppingListDocument);
    const minted = mintedIdOf(sent ?? {});
    expect(minted).toMatch(CUID);
    expect(outcome).toEqual({
      status: 'created',
      shoppingList: expect.objectContaining({ id: minted, name: 'Weekly' }),
      refusedLines: null,
    });
  });

  it.each<[string, NewShoppingList, Record<string, unknown>]>([
    [
      'every setting it is made with',
      {
        name: 'Weekly',
        description: 'Every week',
        isDefault: false,
        homeId: 'home-1',
        tags: ['staples'],
        budget: { amount: 40, currencyCode: 'USD' },
        mealPlanId: 'plan-1',
      },
      {
        name: 'Weekly',
        description: 'Every week',
        isDefault: false,
        homeId: 'home-1',
        tags: ['staples'],
        budgetAmount: { amount: '40', currencyCode: 'USD' },
        mealPlanId: 'plan-1',
      },
    ],
    [
      'none of the settings it leaves empty',
      {
        name: 'Weekly',
        description: null,
        isDefault: null,
        homeId: null,
        tags: null,
        budget: null,
        mealPlanId: null,
      },
      { name: 'Weekly' },
    ],
  ])('sends %s', async (_label, list, sent) => {
    const server = queuing();
    const result = signedIn(server);

    await act(() => result.current.createShoppingList(list));

    expect(server.requestsFor(CreateShoppingListDocument)).toEqual([
      { input: { id: expect.stringMatching(CUID), ...sent } },
    ]);
  });

  it('shows a queued list with every setting it is made with, asking for prices', async () => {
    const result = signedIn(queuing());

    const outcome = await act(() =>
      result.current.createShoppingList({
        name: 'Weekly',
        description: 'Every week',
        tags: ['staples'],
        budget: { amount: 40, currencyCode: 'EUR' },
      }),
    );

    const made = outcome.status === 'created' ? outcome.shoppingList.id : '';
    const { result: shown } = renderHook(
      () => useShoppingListDetails(made).shoppingList,
    );
    expect(shown.current).toMatchObject({
      name: 'Weekly',
      description: 'Every week',
      budget: { amount: 40, currencyCode: 'EUR' },
      currencyCode: 'EUR',
      tracksPrices: true,
    });
  });

  it('shows nothing ahead of the answer with no one signed in, and fails', async () => {
    const server = queuing();
    const { result } = renderHookOnDevice(useCreating, { link: server.link });

    const outcome = await create(result);

    expect(result.current.lists).toEqual([]);
    expect(outcome).toEqual({ status: 'failed', body: FALLBACK });
  });

  it.each<[string, Refusal, () => string]>([
    [
      'the request never reaches the server',
      new Error('network down'),
      () => FALLBACK,
    ],
    [
      'the server turns it away for a while',
      aRefusal('OPERATION_RATE_LIMITED', { retryAfter: 600 }),
      () => t('errors.rateLimitMinutes', { count: 10 }),
    ],
  ])(
    'leaves nothing, in the copy that says why, when %s',
    async (_label, refusal, said) => {
      const result = signedIn(
        new EdgeServer().fails(CreateShoppingListDocument, refusal),
      );

      const outcome = await create(result);

      expect(outcome).toEqual({ status: 'failed', body: said() });
      expect(result.current.lists).toEqual([]);
    },
  );
});

describe('a list made with its lines', () => {
  it('sends a catalog line by its item, with its unit, amount, notes, aisle and place, and shows it at once', async () => {
    const server = queuing();
    const result = signedIn(server);

    await makeWith(result, [
      {
        id: 'line-1',
        name: 'Tomatoes',
        itemId: 'item-1',
        unitId: 'unit-1',
        unitLabel: 'pc',
        quantity: 2,
        quantityInput: '2',
        categoryName: 'Produce',
        notes: 'ripe',
        positionKey: 'a0',
      },
    ]);

    expect(linesSent(server)).toEqual([
      {
        id: 'line-1',
        item: { itemId: 'item-1' },
        quantity: { value: 2, unit: { id: 'unit-1' } },
        unitLabel: 'pc',
        notes: 'ripe',
        categoryName: 'Produce',
        positionKey: 'a0',
      },
    ]);
    expect(result.current.lines).toEqual([
      {
        name: 'Tomatoes',
        itemId: 'item-1',
        amount: '2',
        unit: 'pc',
        category: 'Produce',
      },
    ]);
  });

  it('sends a typed line under an item id it mints, and shows it under that item', async () => {
    const server = queuing();
    const result = signedIn(server);

    await makeWith(result, [
      { id: 'line-1', name: 'Tomatoes', unitLabel: 'pc' },
    ]);

    const [shown] = result.current.lines;
    expect(shown).toMatchObject({
      name: 'Tomatoes',
      itemId: expect.stringMatching(CUID),
    });
    expect(linesSent(server)).toEqual([
      {
        id: 'line-1',
        item: { inline: { id: shown?.itemId, name: 'Tomatoes' } },
        // A unit word with no id goes as one piece, under the word.
        quantity: { value: 1, unit: PIECE_REF },
        unitLabel: 'pc',
      },
    ]);
  });

  it('takes back a line its answer refused, keeping the rest, and says which and why', async () => {
    const server = new EdgeServer().answersFrom(
      CreateShoppingListDocument,
      variables => {
        const shoppingList = { id: mintedIdOf(variables) };
        const line = (id: string, itemName: string) => ({
          id,
          itemName,
          sortOrder: id,
          version: 1,
          shoppingList,
          purchaseInfo: { isPurchased: false },
        });
        return {
          createShoppingList: {
            __typename: 'CreateShoppingListPayload',
            shoppingList: { ...shoppingList, name: 'Weekly', version: 1 },
            itemResults: [
              { index: 0, didSucceed: true, item: line('line-1', 'Chips') },
              {
                index: 1,
                didSucceed: false,
                item: null,
                failure: { code: 'NOT_FOUND', disposition: 'FAIL' },
              },
              { index: 2, didSucceed: true, item: line('line-3', 'Dip') },
            ],
          },
        };
      },
    );
    const result = signedIn(server);

    const outcome = await makeWith(result, [
      { id: 'line-1', name: 'Chips', itemId: 'item-1' },
      { id: 'line-2', name: 'Salsa', itemId: 'item-2' },
      { id: 'line-3', name: 'Dip', itemId: 'item-3' },
    ]);

    expect(result.current.lines.map(line => line.name)).toEqual([
      'Chips',
      'Dip',
    ]);
    expect(outcome).toMatchObject({
      status: 'created',
      refusedLines: t('errors.refusedNamed', {
        names: 'Salsa',
        why: t('errors.notFoundGeneric'),
      }),
    });
  });

  it('leaves out what a line does not carry rather than defaulting it', async () => {
    const server = queuing();
    const result = signedIn(server);

    await makeWith(result, [
      { id: 'line-1', name: 'Tomatoes', itemId: 'item-1' },
    ]);

    expect(linesSent(server)).toEqual([
      { id: 'line-1', item: { itemId: 'item-1' } },
    ]);
  });

  it('names the plan, meal and recipe line each planned line came from', async () => {
    const server = queuing();
    const result = signedIn(server);

    await makeWith(result, [
      {
        id: 'line-1',
        name: 'Tomatoes',
        itemId: 'item-1',
        source: {
          mealPlanId: 'plan-1',
          mealPlanItemId: 'meal-1',
          recipeId: 'recipe-1',
          recipeIngredientId: 'ingredient-1',
        },
      },
    ]);

    expect(linesSent(server)).toMatchObject([
      {
        recipeContext: {
          mealPlanId: 'plan-1',
          mealPlanItemId: 'meal-1',
          recipeId: 'recipe-1',
          recipeIngredientId: 'ingredient-1',
          addedContext: AddedContext.FromMealPlan,
        },
      },
    ]);
    expect(result.current.lines).toMatchObject([{ name: 'Tomatoes' }]);
  });
});
