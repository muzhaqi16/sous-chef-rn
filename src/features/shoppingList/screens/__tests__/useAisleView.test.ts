import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { drainTimers } from '#/test-utils/drainTimers';
import {
  FeatureFlagName,
  StoreDepartment,
  StoreRouteSource,
} from '#graphql/generated/schemaTypes';
import { MyFeatureFlagsDocument } from '#operations/user/featureFlags.generated';
import type { ShoppingListRowItem } from '#features/shoppingList/components/SortableShoppingList/types';
import { AisleViewRouteDocument } from '../useAisleView.generated';
import { useAisleView } from '../useAisleView';

/** The tab's milk and apples, each in its aisle. */
const ROWS: ShoppingListRowItem[] = [
  {
    id: 'milk',
    isPurchased: false,
    positionKey: 'milk',
    storeDepartment: StoreDepartment.DairyEggs,
  },
  {
    id: 'apples',
    isPurchased: false,
    positionKey: 'apples',
    storeDepartment: StoreDepartment.Produce,
  },
];

/** The aisles of the signed-in person's `list-1` at its store, walked as `source` taught. */
function renderAisles(
  source: StoreRouteSource = StoreRouteSource.Household,
  learnedRoutes = true,
) {
  const server = new EdgeServer()
    .answers(MyFeatureFlagsDocument, {
      me: {
        id: 'user-1',
        featureFlags: [
          { flag: FeatureFlagName.StoreRoutes, isEnabled: learnedRoutes },
        ],
      },
    })
    .answers(AisleViewRouteDocument, {
      shoppingList: {
        id: 'list-1',
        storeRoute: {
          departments: [StoreDepartment.DairyEggs, StoreDepartment.Produce],
          source,
          store:
            source === StoreRouteSource.Default
              ? null
              : { id: 'store-1', name: 'Costco' },
        },
      },
    });
  const hook = renderHookOnDevice(
    () => useAisleView('list-1', 'store-1', ROWS),
    { seed: [anAccount({ id: 'user-1' })], link: server.link },
  );
  return { ...hook, server };
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useAisleView', () => {
  it("groups the lines in the walking order of the list's store", async () => {
    const { result, server } = renderAisles();

    await drainTimers();
    expect(result.current.aisleEntries.map(entry => entry.id)).toEqual([
      'aisle:DAIRY_EGGS',
      'milk',
      'aisle:PRODUCE',
      'apples',
    ]);
    expect(server.requestsFor(AisleViewRouteDocument)).toEqual([
      { id: 'list-1', storeId: 'store-1' },
    ]);
  });

  it('says whose trips taught the order', async () => {
    const { result } = renderAisles();

    await drainTimers();
    expect(result.current.routeNote).toEqual({
      ownTrips: true,
      storeName: 'Costco',
    });
  });

  it('says nothing of the default walk', async () => {
    const { result } = renderAisles(StoreRouteSource.Default);

    await drainTimers();
    expect(result.current.aisleEntries[0]?.id).toBe('aisle:DAIRY_EGGS');
    expect(result.current.routeNote).toBeNull();
  });

  // Without the flag the API still answers, with the default order.
  it('says nothing while learned routes are off for this user', async () => {
    const { result } = renderAisles(StoreRouteSource.Store, false);

    await drainTimers();
    expect(result.current.aisleEntries[0]?.id).toBe('aisle:DAIRY_EGGS');
    expect(result.current.routeNote).toBeNull();
  });
});
