import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { unitIdOf } from '#/test-utils/builders/reference';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import {
  aListLine,
  aShoppingList,
  type ShoppingListSeed,
} from '#/test-utils/builders/shoppingList';
import {
  AddItemToShoppingListDocument,
  CreateShoppingListDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import {
  ErrorCode,
  ListStatus,
  Priority,
} from '#graphql/generated/schemaTypes';
import { translateIn } from '#i18n';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { useSelectedShoppingListId } from '#store/useAppStore';
import { isRecord } from '#utils/isRecord';
import { usePaginatedShoppingItems } from '../../usePaginatedShoppingItems';
import { useShoppingListsLite } from '../../useShoppingListsLite';
import { useShoppingListTemplate } from '../useShoppingListTemplate';

const t = translateIn('shoppingList');

/** A template in the Family home: two lines to buy and one bought. */
const STAPLES: ShoppingListSeed = {
  id: 'template-1',
  name: 'Weekly Staples',
  status: ListStatus.Template,
  templateName: 'Weekly Staples',
  home: { id: 'home-1', name: 'Family' },
  lines: [
    aListLine({ id: 'src-1', name: 'Tomatoes', itemId: 'item-1' }),
    aListLine({ id: 'src-2', name: 'Milk', itemId: 'item-2', bought: true }),
    aListLine({ id: 'src-3', name: 'Bread', itemId: 'item-3' }),
  ],
};

/** The template with `count` lines, `Item 0` first. */
const staplesOf = (count: number): ShoppingListSeed => ({
  ...STAPLES,
  lines: Array.from({ length: count }, (_, index) => {
    const at = String(index).padStart(3, '0');
    return aListLine({
      id: `src-${at}`,
      name: `Item ${index}`,
      itemId: `item-${at}`,
    });
  }),
});

/** The template hook, beside the person's lists and the lines of the one open. */
function useCopying() {
  const template = useShoppingListTemplate();
  const lists = useShoppingListsLite().lists.map(list => list.name);
  const open = useSelectedShoppingListId();
  const { unpurchased } = usePaginatedShoppingItems({ listId: open }).state;
  return {
    ...template,
    lists,
    lines: unpurchased.items.map(line => line.itemName),
    shown: unpurchased.items,
  };
}

/** A server that takes each create and add as the offline queue does. */
const queuing = () =>
  new EdgeServer()
    .answers(CreateShoppingListDocument, { createShoppingList: null })
    .answers(AddItemToShoppingListDocument, { addItemsToShoppingList: null });

const holding = (device: readonly Seed[], server = queuing()) => {
  const { result } = renderHookOnDevice(useCopying, {
    seed: [anAccount({ id: 'u1' }), ...device],
    link: server.link,
  });
  return { result, server };
};

const copy = (
  result: { current: ReturnType<typeof useCopying> },
  name?: string,
  homeId?: string,
) => act(() => result.current.createFromTemplate('template-1', name, homeId));

/** How many lines a request carried. */
function linesIn(sent: Record<string, unknown> | undefined): number {
  const input = sent?.input;
  return isRecord(input) && Array.isArray(input.items) ? input.items.length : 0;
}

/** The person opens the list the device asked the server to create. */
function openSent(server: EdgeServer) {
  const [sent] = server.requestsFor(CreateShoppingListDocument);
  const input = sent?.input;
  const id = isRecord(input) && typeof input.id === 'string' ? input.id : null;
  act(() => {
    useStore.setState({ selectedShoppingListId: id });
  });
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('a list made from a template', () => {
  it('carries its home and every line in one create, shown in its order', async () => {
    const { result, server } = holding([aShoppingList(STAPLES)]);

    const made = await copy(result, 'Groceries');
    openSent(server);

    expect(server.requestsFor(CreateShoppingListDocument)).toMatchObject([
      {
        input: {
          id: made,
          name: 'Groceries',
          homeId: 'home-1',
          items: [
            { item: { itemId: 'item-1' } },
            { item: { itemId: 'item-3' } },
            { item: { itemId: 'item-2' } },
          ],
        },
      },
    ]);
    expect(server.requestsFor(AddItemToShoppingListDocument)).toEqual([]);
    expect(result.current.lists).toEqual(['Groceries']);
    expect(result.current.lines).toEqual(['Tomatoes', 'Milk', 'Bread']);
  });

  it('keeps each line’s details, in the request and as shown', async () => {
    const { result, server } = holding([
      aShoppingList({
        ...STAPLES,
        lines: [
          aListLine({
            id: 'src-1',
            name: 'Basil',
            itemId: 'item-1',
            category: 'Herbs',
            unitName: 'bunch',
            brand: { id: 'brand-1', name: 'Simple Truth' },
            packageSize: { weight: 2, unit: 'oz' },
            priority: Priority.High,
            estimate: { amount: 1.5, currencyCode: 'USD' },
            store: { id: 'store-1', name: 'Corner Shop' },
            movedTo: 'PRODUCE',
          }),
          aListLine({
            id: 'src-2',
            name: 'Milk',
            itemId: 'item-2',
            itemAisle: 'DAIRY_EGGS',
            catalogItem: { photo: 'https://cdn.example.com/milk.jpg' },
          }),
        ],
      }),
    ]);

    await copy(result, 'Groceries');
    openSent(server);

    expect(server.requestsFor(CreateShoppingListDocument)).toMatchObject([
      {
        input: {
          items: [
            {
              categoryName: 'Herbs',
              unitLabel: 'bunch',
              brand: { name: 'Simple Truth' },
              packageSize: { value: 2, unit: { id: unitIdOf('oz') } },
              priority: Priority.High,
              pricing: {
                unitPrice: { money: { amount: '1.5', currencyCode: 'USD' } },
              },
              storePrefs: {
                preferredStoreId: 'store-1',
                storeDepartmentOverride: 'PRODUCE',
              },
            },
            { item: { itemId: 'item-2' } },
          ],
        },
      },
    ]);
    expect(result.current.shown).toMatchObject([
      {
        priceEstimate: { estimated: { amount: 1.5, currencyCode: 'USD' } },
        storeDepartment: 'PRODUCE',
        storeDepartmentOverride: 'PRODUCE',
      },
      {
        storeDepartment: 'DAIRY_EGGS',
        item: { imageUrl: 'https://cdn.example.com/milk.jpg' },
      },
    ]);
  });

  it.each([
    ['Weekly Staples', t('labels.copyOfName', { name: 'Weekly Staples' })],
    ['S'.repeat(100), 'S'.repeat(100)],
  ])(
    'is named after the template %s when given no name, in the home picked',
    async (name, copied) => {
      const { result, server } = holding([aShoppingList({ ...STAPLES, name })]);

      await copy(result, undefined, 'home-2');

      expect(server.requestsFor(CreateShoppingListDocument)).toMatchObject([
        { input: { name: copied, homeId: 'home-2' } },
      ]);
    },
  );

  it.each<[string, readonly Seed[], boolean]>([
    ['does not hold', [], true],
    [
      'holds only in part, offline',
      [aShoppingList({ ...STAPLES, readInFull: false })],
      false,
    ],
    [
      'holds only in part, online',
      [aShoppingList({ ...STAPLES, readInFull: false })],
      true,
    ],
  ])(
    'is not made from a template the device %s',
    async (_label, device, reachable) => {
      useStore.setState({ apiReachable: reachable });
      const { result, server } = holding(device);

      const made = await copy(result, 'Groceries');

      expect(made).toBeNull();
      expect(server.requestsFor(CreateShoppingListDocument)).toEqual([]);
      expect(toastService.error).toHaveBeenCalledWith(
        t('shoppingListScreens.copySourceNotLoaded'),
      );
    },
  );

  it('sends the lines past the first 50 in batches after the create', async () => {
    const { result, server } = holding([aShoppingList(staplesOf(101))]);

    const made = await copy(result, 'Groceries');

    const [created] = server.requestsFor(CreateShoppingListDocument);
    expect(created).toMatchObject({ input: { id: made } });
    expect(
      [created, ...server.requestsFor(AddItemToShoppingListDocument)].map(
        linesIn,
      ),
    ).toEqual([50, 50, 1]);
  });

  it('goes with its lines when the create is refused, said once', async () => {
    const { result, server } = holding(
      [aShoppingList(STAPLES)],
      new EdgeServer().answers(CreateShoppingListDocument, {
        createShoppingList: {
          __typename: 'ForbiddenError',
          code: ErrorCode.Forbidden,
        },
      }),
    );

    const made = await copy(result, 'Groceries');
    openSent(server);

    expect(made).toBeNull();
    expect(result.current.lists).toEqual([]);
    expect(result.current.lines).toEqual([]);
    expect(toastService.error).toHaveBeenCalledTimes(1);
  });

  it('keeps the lines the create carried when a later batch is refused, said once', async () => {
    const { result, server } = holding(
      [aShoppingList(staplesOf(53))],
      new EdgeServer()
        .answers(CreateShoppingListDocument, { createShoppingList: null })
        .answers(AddItemToShoppingListDocument, {
          addItemsToShoppingList: {
            __typename: 'ForbiddenError',
            code: ErrorCode.Forbidden,
          },
        }),
    );

    const made = await copy(result, 'Groceries');
    openSent(server);

    expect(made).toEqual(expect.any(String));
    expect(result.current.lines).toHaveLength(50);
    expect(result.current.lines).not.toContain('Item 50');
    expect(toastService.error).toHaveBeenCalledTimes(1);
  });
});
