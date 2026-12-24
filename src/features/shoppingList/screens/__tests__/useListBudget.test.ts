import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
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
import { UpdateShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import {
  CollaboratorRole,
  MembershipRole,
} from '#graphql/generated/schemaTypes';
import { translateIn, type TranslationKey } from '#i18n';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { useListBudget } from '../useListBudget';

const t = translateIn('shoppingList');

const usd = (amount: number) => ({ amount, currencyCode: 'USD' });

const GROCERIES: ShoppingListSeed = {
  id: 'list-1',
  currency: 'USD',
  budget: usd(60),
  totalCost: usd(18.4),
  owner: { id: 'user-1', name: 'Sam' },
};

/** A server that takes each list write as the offline queue does. */
const queuing = () =>
  new EdgeServer().answers(UpdateShoppingListDocument, {
    updateShoppingList: null,
  });

/** The list's budget as `person` reads it, the device holding `list`. */
function onBudget(
  list: Partial<ShoppingListSeed> = {},
  {
    person = 'user-1',
    also = [],
    server = queuing(),
  }: { person?: string; also?: readonly Seed[]; server?: EdgeServer } = {},
) {
  const { result } = renderHookOnDevice(() => useListBudget('list-1'), {
    seed: [
      anAccount({ id: person }),
      ...also,
      aShoppingList({ ...GROCERIES, ...list }),
    ],
    link: server.link,
  });
  return { result, server };
}

const sentChanges = (server: EdgeServer) =>
  server.requestsFor(UpdateShoppingListDocument);

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({ apiReachable: false });
});

afterEach(() => {
  useStore.setState({ apiReachable: true });
});

it('reads the list from the device, offline', () => {
  const { result } = onBudget();

  expect(result.current.list).toMatchObject({
    budget: usd(60),
    totalCost: usd(18.4),
  });
  expect(result.current.spent).toMatchObject(usd(18.4));
  expect(result.current.state).toBe('ready');
});

// The sum over the unbought lines, as store mode reads it.
it("reads the list's cost to go, offline", () => {
  const { result } = onBudget({
    lines: [
      aListLine({ id: 'priced-1', estimate: usd(2.5) }),
      aListLine({ id: 'priced-2', suggestedPrice: usd(2.5), quantity: 2 }),
      aListLine({ id: 'unpriced' }),
    ],
  });

  expect(result.current.costToGo).toMatchObject({
    total: usd(7.5),
    pricedLines: 2,
    lines: 3,
  });
});

it('reads what the bought lines cost, leaving out one with no price', () => {
  const { result } = onBudget({
    totalCost: undefined,
    lines: [
      aListLine({ id: 'bought', purchase: { quantity: 2, price: usd(3.2) } }),
      aListLine({ id: 'unpriced', bought: true }),
      aListLine({ id: 'to-buy', estimate: usd(9) }),
    ],
  });

  expect(result.current.costToGo?.spent).toEqual(usd(6.4));
  expect(result.current.spent).toEqual(usd(6.4));
});

it("offers its controls to the list's owner", () => {
  expect(onBudget().result.current.canEdit).toBe(true);
});

// The API gates the budget, store and tracking on EDIT, not on ownership.
it("offers them to a home's member on a list another member made", () => {
  const { result } = onBudget(
    {
      home: { id: 'home-1', name: 'Home' },
      owner: { id: 'user-2', name: 'Alex' },
    },
    {
      also: [
        aHome({
          id: 'home-1',
          role: MembershipRole.Member,
          members: [{ userId: 'user-2', name: 'Alex' }],
        }),
      ],
    },
  );

  expect(result.current.canEdit).toBe(true);
});

it.each<[string, boolean]>([
  ['offers them to a collaborator who may edit', true],
  ['offers nothing to a collaborator who may only view', false],
])('%s', (_label, canEdit) => {
  const { result } = onBudget(
    {
      collaborators: [
        {
          personId: 'user-2',
          role: canEdit ? CollaboratorRole.Editor : CollaboratorRole.Viewer,
          canEdit,
        },
      ],
    },
    { person: 'user-2' },
  );

  expect(result.current.canEdit).toBe(canEdit);
});

it('offers nothing before the list is on the device', () => {
  const { result } = renderHookOnDevice(() => useListBudget('list-1'), {
    seed: [anAccount({ id: 'user-1' })],
  });

  expect(result.current.list).toBeNull();
  expect(result.current.canEdit).toBe(false);
});

it('reports a budget that is not a number, and sends nothing', () => {
  const { result, server } = onBudget();

  expect(result.current.saveBudget('abc')).toBe('invalid');
  expect(result.current.saveBudget('60')).toBe('unchanged');
  expect(sentChanges(server)).toEqual([]);
});

it('saves a changed limit, and an empty field clears it', async () => {
  const { result, server } = onBudget();

  act(() => {
    expect(result.current.saveBudget('75')).toBe('saved');
  });
  await server.receives(UpdateShoppingListDocument);
  // Written before the answer, so it shows at once and offline.
  expect(result.current.list?.budget).toMatchObject(usd(75));

  act(() => {
    expect(result.current.saveBudget('')).toBe('saved');
  });
  await server.receives(UpdateShoppingListDocument, 2);
  expect(result.current.list?.budget).toBeNull();
  expect(sentChanges(server)).toMatchObject([
    { input: { id: 'list-1', planning: { budgetAmount: { amount: '75' } } } },
    { input: { planning: { budgetAmount: null } } },
  ]);
});

it('turns price tracking off at once, offline', async () => {
  const { result, server } = onBudget();

  act(() => {
    result.current.setPriceTracking(false);
  });
  await server.receives(UpdateShoppingListDocument);

  expect(sentChanges(server)).toMatchObject([
    { input: { id: 'list-1', settings: { isPriceTrackingEnabled: false } } },
  ]);
  expect(result.current.list?.tracksPrices).toBe(false);
});

it('sends a picked store, and shows it at once', async () => {
  const { result, server } = onBudget();

  act(() => {
    result.current.pickStore({ id: 'store-1', name: 'Corner Shop' });
  });
  await server.receives(UpdateShoppingListDocument);

  expect(sentChanges(server)).toMatchObject([
    { input: { planning: { targetStoreId: 'store-1' } } },
  ]);
  expect(result.current.list?.targetStore?.name).toBe('Corner Shop');
});

type Control = [
  string,
  (budget: ReturnType<typeof useListBudget>) => void,
  TranslationKey<'shoppingList'>,
];

it.each<Control>([
  ['a budget', budget => budget.saveBudget('75'), 'errors.saveSettingsFailed'],
  [
    'a store',
    budget => budget.pickStore({ id: 'store-1', name: 'Corner Shop' }),
    'errors.saveSettingsFailed',
  ],
  [
    'price tracking',
    budget => budget.setPriceTracking(false),
    'shoppingListScreens.failedToSetPriceTracking',
  ],
])('says %s the server refused was not saved', async (_label, change, said) => {
  const { result, server } = onBudget(
    {},
    {
      server: new EdgeServer().answers(UpdateShoppingListDocument, {
        updateShoppingList: {
          __typename: 'ValidationError',
          code: 'VALIDATION_FAILED',
          message: 'This list cannot take that.',
          issues: [{ path: 'planning' }],
        },
      }),
    },
  );

  act(() => {
    change(result.current);
  });
  await server.answered(UpdateShoppingListDocument);

  expect(toastService.error).toHaveBeenCalledWith(t(said));
});
