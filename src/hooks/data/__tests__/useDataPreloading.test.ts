import {
  recordMock,
  renderHookWithApollo,
  seedQuery,
} from '#/test-utils/apolloMockProvider';
import { drainTimers } from '#/test-utils/drainTimers';
import { GetCommonUnitsDocument } from '#operations/item/unit.generated';
import {
  GetCategoriesDocument,
  GetBrandsDocument,
} from '#operations/item/item.generated';
import { CategoryType, UnitType } from '#graphql/generated/schemaTypes';
import { makeCache } from '#apollo/cache';
import { useStore } from '#store';
import { useDataPreloading } from '../useDataPreloading';

// Run idle-deferred work synchronously so the warming fires within the test.
const originalRequestIdleCallback = globalThis.requestIdleCallback;
beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

beforeAll(() => {
  globalThis.requestIdleCallback = (cb: IdleRequestCallback) => {
    cb({ didTimeout: false, timeRemaining: () => 50 });
    return 1;
  };
});
afterAll(() => {
  globalThis.requestIdleCallback = originalRequestIdleCallback;
});
afterEach(() => {
  jest.useRealTimers();
});

function referenceMocks() {
  return [
    recordMock(GetCommonUnitsDocument, { data: { units: [{ id: 'u1' }] } })
      .mock,
    recordMock(GetCategoriesDocument, {
      data: {
        categories: {
          edges: [
            { node: { id: 'c1', name: 'Dairy', type: CategoryType.General } },
          ],
        },
      },
    }).mock,
    recordMock(GetBrandsDocument, {
      data: { brands: { edges: [{ node: { id: 'b1' } }] } },
    }).mock,
  ];
}

beforeEach(() => {
  useStore.setState({
    isOnline: true,
    apiReachable: true,
    hasInitializedHomeData: true,
    isPantryQueryComplete: false,
    cachedUnits: [],
    cachedCategories: [],
    cachedBrands: [],
    lastUnitsFetchedAt: null,
    lastCategoriesFetchedAt: null,
    lastBrandsFetchedAt: null,
  });
});

const held = () => useStore.getState();

describe('useDataPreloading', () => {
  it('warms reference data when core data is loaded and online', async () => {
    renderHookWithApollo(() => useDataPreloading(), {
      operationMocks: referenceMocks(),
    });

    await drainTimers();
    expect(held().cachedUnits).toEqual([expect.objectContaining({ id: 'u1' })]);
    expect(held().cachedBrands).toEqual([
      expect.objectContaining({ id: 'b1' }),
    ]);
    // Cached the mapped suggestion shape.
    expect(held().cachedCategories).toEqual([
      expect.objectContaining({ id: 'c1', name: 'Dairy', type: 'GENERAL' }),
    ]);
  });

  it.each([
    ['no connection', false, null],
    ['the API down on working Wi-Fi', true, false],
  ])('does not warm with %s', async (_cause, isOnline, apiReachable) => {
    useStore.setState({ isOnline, apiReachable });
    renderHookWithApollo(() => useDataPreloading(), {
      operationMocks: referenceMocks(),
    });

    await drainTimers();
    expect(held().cachedCategories).toEqual([]);
    expect(held().cachedUnits).toEqual([]);
  });

  it('does not warm before core data is loaded', async () => {
    useStore.setState({ hasInitializedHomeData: false });
    renderHookWithApollo(() => useDataPreloading(), {
      operationMocks: referenceMocks(),
    });

    await drainTimers();
    expect(held().cachedCategories).toEqual([]);
  });

  it('refreshes an expired time-to-live from the server, not the cache', async () => {
    const cache = makeCache();
    seedQuery(cache, {
      query: GetCommonUnitsDocument,
      data: {
        __typename: 'Query',
        units: [
          {
            __typename: 'Unit',
            id: 'u-cached',
            name: 'Cached',
            symbol: 'c',
            localizedSymbolForms: {
              __typename: 'PluralForms',
            },
            localizedNameForms: {
              __typename: 'PluralForms',
            },
            type: UnitType.Weight,
          },
        ],
      },
    });
    const now = Date.now();
    const expired = now - 25 * 60 * 60 * 1000;
    useStore.setState({
      lastUnitsFetchedAt: expired,
      lastCategoriesFetchedAt: now,
      lastBrandsFetchedAt: now,
    });
    const units = recordMock(GetCommonUnitsDocument, {
      data: { units: [{ id: 'u-fresh' }] },
    });

    renderHookWithApollo(() => useDataPreloading(), {
      operationMocks: [units.mock],
      cache,
    });

    await drainTimers();
    expect(held().lastUnitsFetchedAt).not.toBe(expired);
    expect(units.fired).toHaveLength(1);
    expect(held().cachedUnits).toEqual([
      expect.objectContaining({ id: 'u-fresh' }),
    ]);
  });

  it('refetches units cached without their plural forms, though stamped today', async () => {
    const now = Date.now();
    useStore.setState({
      cachedUnits: [{ id: 'u-old', name: 'can', symbol: 'can' }],
      lastUnitsFetchedAt: now,
      lastCategoriesFetchedAt: now,
      lastBrandsFetchedAt: now,
    });
    const units = recordMock(GetCommonUnitsDocument, {
      data: { units: [{ id: 'u-fresh' }] },
    });

    renderHookWithApollo(() => useDataPreloading(), {
      operationMocks: [units.mock],
    });

    await drainTimers();
    expect(units.fired).toHaveLength(1);
    expect(held().cachedUnits).toEqual([
      expect.objectContaining({ id: 'u-fresh' }),
    ]);
  });

  it('keeps the held copy when an answer is empty, and stamps it read', async () => {
    useStore.setState({ cachedBrands: [{ id: 'b-old', name: 'Old' }] });
    renderHookWithApollo(() => useDataPreloading(), {
      operationMocks: [
        ...referenceMocks().slice(0, 2),
        recordMock(GetBrandsDocument, { data: { brands: { edges: [] } } }).mock,
      ],
    });

    await drainTimers();
    expect(held().cachedBrands).toEqual([{ id: 'b-old', name: 'Old' }]);
    expect(held().lastBrandsFetchedAt).not.toBeNull();
  });

  it('does not stamp a refresh the network was withheld from', async () => {
    useStore.setState({ apiReachable: false });
    const units = recordMock(GetCommonUnitsDocument, {
      data: { units: [{ id: 'u-fresh' }] },
    });

    renderHookWithApollo(() => useDataPreloading(), {
      operationMocks: [units.mock],
    });

    await drainTimers();
    expect(units.fired).toHaveLength(0);
    expect(held().lastUnitsFetchedAt).toBeNull();
  });
});
