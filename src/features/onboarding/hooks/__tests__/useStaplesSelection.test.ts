import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { type ItemNames, displayNames } from '#/test-utils/builders/itemNames';
import {
  addsAnswered,
  addsIn,
  aPantry,
  aPantryItem,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { inLanguage } from '#/test-utils/inLanguage';
import {
  BulkCreatePantryItemsDocument,
  BulkDeletePantryItemsDocument,
  DeletePantryItemDocument,
} from '#features/pantry/graphql/pantry.generated';
import type { StorageState } from '#entities/pantryItem/domain/pantryItem';
import {
  initialOnboardingProgress,
  useOnboardingProgressStore,
} from '#features/onboarding/store/onboardingProgressStore';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { t } from '#i18n';
import { alertService } from '#services/alertService';
import { isRecord } from '#utils/isRecord';
import { GetOnboardingItemsDocument } from '../useOnboardingItems.generated';
import { useStaplesSelection } from '../useStaplesSelection';

// The viewer's membership of `home-1`, and Sam's, as `aHome` names them.
const MINE = 'member-home-1';
const SAMS = 'member-home-1-user-2';

type AlertState = 'CONTAINS' | 'MAY_CONTAIN';

const staple = (
  id: string,
  name: string,
  storageState: StorageState,
  alerts: [AlertState, string][] = [],
  names?: ItemNames,
) => ({
  id,
  name,
  displayNames: displayNames(names),
  storageState,
  imageUrl: null,
  dietaryAlerts: alerts.map(([state, membershipId]) => ({
    state,
    membership: { id: membershipId },
  })),
});

const STAPLES = [
  staple('milk', 'Milk', 'REFRIGERATED'),
  staple('peas', 'Peas', 'FROZEN'),
  staple('rice', 'Rice', 'NONE', [], { es: 'Arroz' }),
  // A diet's clash arrives as MAY_CONTAIN on a meat department.
  staple('bacon', 'Bacon', 'REFRIGERATED', [['MAY_CONTAIN', MINE]]),
  staple('peanuts', 'Peanuts', 'AMBIENT', [['CONTAINS', MINE]]),
  // Only another member's restriction: still the user's to keep.
  staple('shrimp', 'Shrimp', 'FROZEN', [['CONTAINS', SAMS]]),
];

/** A server offering the staples, and taking each pantry write as queued. */
const offering = () =>
  new EdgeServer()
    .answers(GetOnboardingItemsDocument, {
      itemsConnection: {
        edges: STAPLES.map((node, index) => ({ cursor: `c${index}`, node })),
        pageInfo: { hasNextPage: false, endCursor: null },
      },
    })
    .answers(BulkCreatePantryItemsDocument, { bulkCreatePantryItems: null })
    .answers(DeletePantryItemDocument, { deletePantryItem: null });

/** The step over a pantry holding `held`, once the staples have answered. */
async function staplesOver(
  server: EdgeServer,
  held: readonly PantryItemSeed[] = [],
) {
  const rendered = renderHookOnDevice(() => useStaplesSelection(), {
    seed: [
      anAccount({ id: 'user-1' }),
      aHome({
        id: 'home-1',
        pantries: ['p1'],
        members: [{ userId: 'user-2', name: 'Sam' }],
      }),
      aPantry({ id: 'p1', homeId: 'home-1', selected: true, items: held }),
    ],
    link: server.link,
  });
  await server.answered(GetOnboardingItemsDocument);
  return rendered.result;
}

const save = async (result: Awaited<ReturnType<typeof staplesOver>>) => {
  await act(async () => {
    await result.current.save();
  });
};

const namesIn = (
  groups: ReturnType<typeof useStaplesSelection>['groups'],
  state: StorageState,
) =>
  groups.find(group => group.state === state)?.items.map(item => item.name) ??
  [];

/** The stacks added, as the server received them; one request at most. */
const created = (server: EdgeServer) => {
  const [asked, ...more] = server.requestsFor(BulkCreatePantryItemsDocument);
  expect(more).toEqual([]);
  return addsIn(asked?.input);
};

beforeEach(() => {
  useOnboardingProgressStore.setState({ ...initialOnboardingProgress });
});

describe('useStaplesSelection', () => {
  it('asks for curated foods only, grouped fridge, freezer and pantry', async () => {
    const server = offering();
    const result = await staplesOver(server);

    // The curated path applies only these filters; any other is refused.
    expect(server.requestsFor(GetOnboardingItemsDocument)).toEqual([
      {
        homeId: 'home-1',
        first: 50,
        filters: {
          curation: { isShownInOnboarding: true },
          level: 'CONCEPT',
          types: ['FOOD', 'FOUNDATION'],
        },
      },
    ]);
    expect(result.current.state).toBe('ready');
    expect(namesIn(result.current.groups, 'REFRIGERATED')).toEqual(['Milk']);
    expect(namesIn(result.current.groups, 'FROZEN')).toEqual([
      'Peas',
      'Shrimp',
    ]);
    // A food kept anywhere else is the pantry's.
    expect(namesIn(result.current.groups, 'AMBIENT')).toEqual(['Rice']);
    await inLanguage('es', () => {
      expect(namesIn(result.current.groups, 'AMBIENT')).toEqual(['Arroz']);
    });
  });

  it('adds each pick where it is kept, and counts it', async () => {
    const server = offering();
    const result = await staplesOver(server);
    act(() => {
      result.current.toggle('milk');
      result.current.toggle('peas');
    });
    expect(result.current.hasChanges).toBe(true);
    expect(result.current.isFirstVisit).toBe(true);

    await save(result);

    expect(created(server)).toEqual([
      expect.objectContaining({
        pantryId: 'p1',
        item: { id: 'milk' },
        storage: { storageState: 'REFRIGERATED', condition: 'GOOD' },
      }),
      expect.objectContaining({
        item: { id: 'peas' },
        storage: { storageState: 'FROZEN', condition: 'GOOD' },
      }),
    ]);
    expect(useOnboardingProgressStore.getState().stapleItems).toBe(2);
  });

  // `units/stated-units` § Adding a staple in onboarding: milk counted in
  // litres is sent as one package of milk, not 1 L.
  it('adds a staple as one package, never one of a measure', async () => {
    const server = offering();
    const result = await staplesOver(server);
    act(() => result.current.toggle('milk'));

    await save(result);

    expect(created(server)).toEqual([
      expect.objectContaining({
        item: { id: 'milk' },
        stockAmount: { packages: { count: 1 } },
      }),
    ]);
  });

  it('names a refused add, and never counts it', async () => {
    const server = offering().answersFrom(
      BulkCreatePantryItemsDocument,
      ({ input }) =>
        addsAnswered(input, ({ item }) =>
          isRecord(item) && item.id === 'milk'
            ? { code: 'VALIDATION_FAILED' }
            : null,
        ),
    );
    const result = await staplesOver(server);
    act(() => {
      result.current.toggle('milk');
      result.current.toggle('peas');
    });

    await save(result);

    expect(created(server)).toHaveLength(2);
    expect(useOnboardingProgressStore.getState().stapleItems).toBe(1);
    expect(jest.mocked(alertService.alert).mock.calls).toEqual([
      [
        t('labels.error'),
        expect.stringContaining(
          t('errors.refusedNamed', { names: 'Milk', why: '' }),
        ),
      ],
    ]);
  });

  it("never takes out what it does not offer: a receipt's items, a food left out", async () => {
    const server = offering();
    const result = await staplesOver(server, [
      aPantryItem({ id: 'row-milk', item: { id: 'milk' } }),
      aPantryItem({ id: 'row-steak', item: { id: 'receipt-steak' } }),
      aPantryItem({ id: 'row-peanuts', item: { id: 'peanuts' } }),
    ]);
    expect(result.current.hasChanges).toBe(false);

    act(() => result.current.toggle('peas'));
    await save(result);

    expect(server.requestsFor(DeletePantryItemDocument)).toEqual([]);
    expect(created(server)).toEqual([
      expect.objectContaining({ item: { id: 'peas' } }),
    ]);
  });

  it('offers a food that has run out as any other, and leaves its row when passed over', async () => {
    const server = offering();
    const result = await staplesOver(server, [
      aPantryItem({ id: 'row-milk', item: { id: 'milk' }, quantity: 0 }),
      aPantryItem({ id: 'row-peas', item: { id: 'peas' }, quantity: 0 }),
    ]);
    expect(result.current.selectedCount).toBe(0);

    act(() => result.current.toggle('milk'));
    await save(result);

    expect(created(server)).toEqual([
      expect.objectContaining({ item: { id: 'milk' } }),
    ]);
    expect(server.requestsFor(DeletePantryItemDocument)).toEqual([]);
  });

  it('starts with what the pantry holds, and takes out one unpicked', async () => {
    useOnboardingProgressStore.setState({ stapleItems: 3 });
    const server = offering();
    const result = await staplesOver(server, [
      aPantryItem({ id: 'row-milk', item: { id: 'milk' } }),
    ]);
    expect(result.current.selectedCount).toBe(1);
    expect(result.current.hasChanges).toBe(false);

    act(() => result.current.toggle('milk'));
    await save(result);

    expect(server.requestsFor(DeletePantryItemDocument)).toEqual([
      { input: { id: 'row-milk' } },
    ]);
    expect(created(server)).toEqual([]);
    expect(useOnboardingProgressStore.getState().stapleItems).toBe(2);
  });

  it('takes out several in one request, and counts only what went', async () => {
    useOnboardingProgressStore.setState({ stapleItems: 3 });
    const server = offering().answers(BulkDeletePantryItemsDocument, {
      bulkDeletePantryItems: {
        __typename: 'BulkDeletePantryItemsPayload',
        results: [
          { pantryItemId: 'row-milk', didSucceed: true, failure: null },
          {
            pantryItemId: 'row-peas',
            didSucceed: false,
            failure: { code: ErrorCode.Forbidden, issues: [] },
          },
        ],
      },
    });
    const result = await staplesOver(server, [
      aPantryItem({ id: 'row-milk', item: { id: 'milk' } }),
      aPantryItem({ id: 'row-peas', item: { id: 'peas' } }),
    ]);

    act(() => {
      result.current.toggle('milk');
      result.current.toggle('peas');
    });
    await save(result);

    expect(server.requestsFor(BulkDeletePantryItemsDocument)).toEqual([
      { input: { ids: ['row-milk', 'row-peas'] } },
    ]);
    expect(server.requestsFor(DeletePantryItemDocument)).toEqual([]);
    expect(useOnboardingProgressStore.getState().stapleItems).toBe(2);
  });
});
