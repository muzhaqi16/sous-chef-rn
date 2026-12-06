import { makeCache } from '#apollo/cache';
import {
  recordMock,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import {
  heldLine,
  heldLineIds,
  heldList,
  holdListsInReplica,
  landLines,
  landLists,
  listLine,
  type ListLine,
  type ShoppingListNode,
} from '#/test-utils/fixtures/shoppingListFixtures';
import { attachReplicaForSeeds, landListRows } from '#/test-utils/listRowSeed';
import {
  AddItemToShoppingListDocument,
  CreateShoppingListDocument,
  MarkShoppingListAsTemplateDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { useShoppingListTemplate } from '../useShoppingListTemplate';
import { useStore } from '#store';
import { toastService } from '#services/toastService';
import { t } from '#i18n';
import { money } from '#/test-utils/fixtures/money';
import { ErrorCode, ListStatus } from '#graphql/generated/schemaTypes';

holdListsInReplica();

/** A client whose writes show in the rows, as on the device. */
const deviceCache = () => {
  const cache = makeCache();
  attachReplicaForSeeds(cache);
  return cache;
};

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useShoppingListTemplate', () => {
  beforeEach(() => {
    landLists([
      {
        __typename: 'ShoppingList',
        id: 'list-1',
        version: 1,
        status: ListStatus.Active,
        templateName: null,
      },
    ]);
  });

  it('markAsTemplate writes the TEMPLATE status optimistically; a queued (null) result keeps it and returns true', async () => {
    const { result } = renderHookWithApollo(() => useShoppingListTemplate(), {
      cache: deviceCache(),
      operationMocks: [
        recordMock(MarkShoppingListAsTemplateDocument, {
          data: { markShoppingListAsTemplate: null },
        }).mock,
      ],
    });

    let resolved: boolean | undefined;
    await drained(async () => {
      const promise = result.current.markAsTemplate('list-1', 'Weekly Staples');
      expect(heldList('list-1')?.status).toBe(ListStatus.Template);
      expect(heldList('list-1')?.templateName).toBe('Weekly Staples');
      resolved = await promise;
    });

    expect(resolved).toBe(true);
    expect(heldList('list-1')?.status).toBe(ListStatus.Template);
  });

  it('markAsTemplate reverts and returns false on a rejection', async () => {
    const { result } = renderHookWithApollo(() => useShoppingListTemplate(), {
      cache: deviceCache(),
      operationMocks: [
        recordMock(MarkShoppingListAsTemplateDocument, {
          data: {
            markShoppingListAsTemplate: {
              __typename: 'ValidationError',
              code: ErrorCode.ValidationFailed,
              message: 'bad',
              issues: [{ path: 'templateName' }],
            },
          },
        }).mock,
      ],
    });

    let resolved: boolean | undefined;
    resolved = await drained(() => result.current.markAsTemplate('list-1', ''));

    expect(resolved).toBe(false);
    await drainTimers();
    expect(heldList('list-1')?.status).toBe(ListStatus.Active);
  });
});

describe('createFromTemplate copies the template on the device', () => {
  const USER = {
    id: 'user-1',
    email: 'tani@example.com',
    emailVerified: true,
    onBoarded: true,
  };

  const TEMPLATE: ShoppingListNode = {
    __typename: 'ShoppingList',
    id: 'template-1',
    version: 1,
    name: 'Weekly Staples',
    description: 'Every week',
    budgetAmount: money(40),
    tags: ['staples'],
    homeId: 'home-1',
    status: ListStatus.Template,
  };

  const LINES: ListLine[] = [
    {
      ...listLine('src-1', 'Tomatoes', { quantity: 2 }),
      quantityInput: '2',
      category: 'Produce',
      unitName: 'pc',
      sortOrder: 'a0',
      item: { __typename: 'Item', id: 'item-1', version: 1 },
      unit: { __typename: 'Unit', id: 'unit-1' },
    },
    {
      ...listLine('src-2', 'Milk', { bought: true, quantity: 1 }),
      quantityInput: '1',
      category: 'Dairy',
      unitName: 'l',
      sortOrder: 'a1',
      item: { __typename: 'Item', id: 'item-2', version: 1 },
      unit: { __typename: 'Unit', id: 'unit-2' },
    },
  ];

  /** The template the feed has read in full, its lines with it. */
  const holdTemplate = () => {
    landLists([TEMPLATE]);
    landLines('template-1', LINES);
  };

  /** Queued: the offline queue answers a create with a null payload. */
  const queuedCreate = () =>
    recordMock(CreateShoppingListDocument, {
      data: { createShoppingList: null },
    });

  const queuedAdd = () =>
    recordMock(AddItemToShoppingListDocument, {
      data: { addItemsToShoppingList: null },
    });

  const renderTemplate = (mocks: ReturnType<typeof recordMock>[]) =>
    renderHookWithApollo(() => useShoppingListTemplate(), {
      cache: deviceCache(),
      operationMocks: mocks.map(each => each.mock),
    });

  type Fired = {
    input?: { items?: Array<{ id?: string; item: { itemId?: string } }> };
  };

  beforeEach(() => {
    useStore.setState({ user: USER, apiReachable: false, isOnline: false });
  });

  afterEach(() => {
    useStore.setState({ user: null, apiReachable: true, isOnline: true });
    jest.clearAllMocks();
  });

  it('creates the list and adds every line under client-minted ids, with the API unreachable', async () => {
    holdTemplate();
    const create = queuedCreate();
    const add = queuedAdd();
    const { result } = renderTemplate([create, add]);

    let newId: string | null = null;
    newId = await drained(() =>
      result.current.createFromTemplate('template-1', 'Groceries'),
    );

    expect(newId).toBeTruthy();
    expect(create.fired).toHaveLength(1);
    expect(create.fired[0]).toMatchObject({
      input: {
        id: newId,
        name: 'Groceries',
        description: 'Every week',
        budgetAmount: { amount: 40, currencyCode: 'USD' },
        homeId: 'home-1',
      },
    });

    // Both purchase states are copied, in the create, and the fresh rows
    // carry the ids the device minted — that is what makes the replay converge.
    expect(add.fired).toHaveLength(0);
    const fired = create.fired[0] as Fired;
    expect(fired.input?.items?.map(i => i.item.itemId)).toEqual([
      'item-1',
      'item-2',
    ]);

    // The copy is on the device, under the minted ids, before any answer.
    expect(heldList(newId ?? '')).not.toBeNull();
    const lineIds = fired.input?.items?.map(i => i.id) ?? [];
    expect(lineIds).toHaveLength(2);
    for (const lineId of lineIds) {
      expect(heldLine(lineId ?? '')).not.toBeNull();
    }
  });

  it("lays the copy's lines out in the template's order", async () => {
    holdTemplate();
    const { result } = renderTemplate([queuedCreate(), queuedAdd()]);

    const newId = await drained(() =>
      result.current.createFromTemplate('template-1', 'Groceries'),
    );

    expect(
      heldLineIds(newId ?? '', false).map(id => heldLine(id)?.itemName),
    ).toEqual(['Tomatoes', 'Milk']);
  });

  it('overrides the template home with the one the caller picked', async () => {
    holdTemplate();
    const create = queuedCreate();
    const { result } = renderTemplate([create, queuedAdd()]);

    await drained(() =>
      result.current.createFromTemplate('template-1', 'G', 'home-2'),
    );

    expect(create.fired[0]).toMatchObject({ input: { homeId: 'home-2' } });
  });

  it('names the copy after the template when the caller gives no name', async () => {
    holdTemplate();
    const create = queuedCreate();
    const { result } = renderTemplate([create, queuedAdd()]);

    await drained(() => result.current.createFromTemplate('template-1'));

    expect(create.fired[0]).toMatchObject({
      input: { name: 'Weekly Staples (Copy)' },
    });
  });

  it('refuses a template the device does not hold, sending nothing', async () => {
    const create = queuedCreate();
    const add = queuedAdd();
    const { result } = renderTemplate([create, add]);

    let newId: string | null = 'unset';
    newId = await drained(() =>
      result.current.createFromTemplate('template-1'),
    );

    expect(newId).toBeNull();
    expect(create.fired).toHaveLength(0);
    expect(add.fired).toHaveLength(0);
  });

  // A partial copy is worse than none; the feed reads the rest in.
  it.each([
    ['offline', false],
    ['online', true],
  ])(
    'creates nothing %s from a template the device holds only part of',
    async (_, reachable) => {
      useStore.setState({ apiReachable: reachable, isOnline: reachable });
      // Its row has landed, but the feed has not read it in full.
      landListRows([{ table: 'shopping_list', row: TEMPLATE }]);
      const create = queuedCreate();
      const { result } = renderTemplate([create, queuedAdd()]);

      const newId = await drained(() =>
        result.current.createFromTemplate('template-1', 'Groceries'),
      );

      expect(newId).toBeNull();
      expect(create.fired).toHaveLength(0);
      expect(toastService.error).toHaveBeenCalledWith(
        t('shoppingListScreens.copySourceNotLoaded'),
      );
    },
  );
});
