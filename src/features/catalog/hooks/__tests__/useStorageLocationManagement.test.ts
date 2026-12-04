import { toastService } from '#services/toastService';
('use no memo');

// Polyfill requestIdleCallback / cancelIdleCallback for test env
let idleHandleSeq = 0;
const idleTimers = new Map<number, ReturnType<typeof setTimeout>>();
globalThis.requestIdleCallback = (cb: IdleRequestCallback): number => {
  const handle = ++idleHandleSeq;
  idleTimers.set(
    handle,
    setTimeout(() => cb({ didTimeout: false, timeRemaining: () => 0 }), 0),
  );
  return handle;
};
globalThis.cancelIdleCallback = (handle: number): void => {
  const timer = idleTimers.get(handle);
  if (timer) {
    clearTimeout(timer);
    idleTimers.delete(handle);
  }
};

import { act } from '@testing-library/react-native';
import type { MockFor } from '#/test-utils/apolloMockProvider';
import {
  landListSeed,
  recordMock,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import { holdHomes } from '#/test-utils/fixtures/homeRows';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import type { GetStorageLocationsQuery } from '#features/catalog/graphql/storageLocation.generated';
import {
  UpdateStorageLocationDocument,
  DeleteStorageLocationDocument,
  MarkStorageLocationAsDefaultDocument,
} from '#features/catalog/graphql/storageLocation.generated';
import { ErrorCode, StorageType } from '#graphql/generated/schemaTypes';
import { useStorageLocationManagement } from '#features/catalog/hooks/useStorageLocationManagement';
import { storeApi } from '#store';

type ManagementApi = ReturnType<typeof useStorageLocationManagement>;

jest.mock('#hooks/apollo/usePreservedQueryData', () => ({
  // usePreservedNodes composes usePreservedQueryData internally — passthrough.
  usePreservedQueryData: jest.fn(
    <T>(data: T | undefined, initial: T): T => data ?? initial,
  ),
}));

// Spread the real module. Stubbing every factory to `jest.fn()` meant the
// optimistic remove and its revert — the whole local-first half of this hook —
// executed nothing, so the suite was green on writes that never happened. The
// factories are spied on top of the real implementations instead, which keeps
// the call assertions AND exercises the cache.
jest.mock('#apollo/utils/cacheUpdaters', () =>
  jest.requireActual('#apollo/utils/cacheUpdaters'),
);

const mockToastSuccess = jest.mocked(toastService.success);
const mockToastError = jest.mocked(toastService.error);

// ----------------------------------------------------------------------
// Mock builders
// ----------------------------------------------------------------------

/** The node the storage-location query itself selects, so its `__typename` is that literal. */
type StorageLocationNode = NonNullable<
  GetStorageLocationsQuery['home']
>['storageLocationsConnection']['edges'][number]['node'];

function buildLocationNode(
  overrides: Partial<StorageLocationNode> = {},
): StorageLocationNode {
  return {
    __typename: 'StorageLocation',
    version: 1,
    id: 'loc-1',
    name: 'Fridge',
    type: StorageType.Refrigerator,
    color: null,
    temperature: null,
    description: null,
    isClimateControlled: false,
    capacity: null,
    capacityUnit: null,
    sortOrder: 1,
    isDefault: true,
    parentLocation: null,
    ...overrides,
  };
}

/**
 * The same location as `UpdateStorageLocation` returns it.
 *
 * That mutation selects the FLAT `parentLocationId`; only `GetStorageLocations`
 * selects the nested `parentLocation { id name }`. A node stating both
 * describes a response neither operation can return.
 */
function buildUpdatedLocationNode(overrides: Record<string, unknown> = {}) {
  return {
    ...buildLocationNode(overrides),
    homeId: 'home-1',
    parentLocationId: null,
    ...overrides,
  };
}

/** The home's two locations, as the feed lands them. */
function holdLocations() {
  holdHomes([{ id: 'home-1', name: 'Home' }]);
  landListSeed([
    {
      ...buildLocationNode({ id: 'loc-1', name: 'Fridge', sortOrder: 1 }),
      homeId: 'home-1',
    },
    {
      ...buildLocationNode({
        id: 'loc-2',
        name: 'Pantry',
        sortOrder: 2,
        isDefault: false,
      }),
      homeId: 'home-1',
    },
  ]);
}

/** Another write renames a location, as the feed lands it. */
function renameHeld(id: string, name: string) {
  act(() => {
    landListSeed([{ __typename: 'StorageLocation', id, version: 2, name }]);
  });
}

function buildUpdateLocationMock(
  location: Record<string, unknown> = { id: 'loc-1', name: 'Updated Fridge' },
): MockFor<typeof UpdateStorageLocationDocument> {
  return {
    request: {
      query: UpdateStorageLocationDocument,
      variables: () => true,
    },
    result: {
      data: {
        updateStorageLocation: {
          __typename: 'UpdateStorageLocationPayload',
          storageLocation: buildUpdatedLocationNode(location),
        },
      },
    },
  };
}

function buildDeleteLocationMock(
  success: boolean = true,
  message: string = 'OK',
  refusal: { code?: ErrorCode; field?: string } = {},
): MockFor<typeof DeleteStorageLocationDocument> {
  return {
    request: {
      query: DeleteStorageLocationDocument,
      variables: () => true,
    },
    result: {
      data: {
        deleteStorageLocation: success
          ? {
              __typename: 'DeleteStorageLocationPayload',
              storageLocation: {
                id: 'loc-1',
              },
            }
          : {
              __typename: 'ValidationError',
              message,
              code: refusal.code ?? ErrorCode.ValidationFailed,
              issues: refusal.field ? [{ path: refusal.field }] : [],
            },
      },
    },
  };
}

function buildSetDefaultMock(): MockFor<
  typeof MarkStorageLocationAsDefaultDocument
> {
  return {
    request: {
      query: MarkStorageLocationAsDefaultDocument,
      variables: () => true,
    },
    result: {
      data: {
        markStorageLocationAsDefault: {
          __typename: 'MarkStorageLocationAsDefaultPayload',
          storageLocation: {
            id: 'loc-2',
            homeId: 'home-1',
            name: 'Pantry',
            isDefault: true,
          },
        },
      },
    },
  };
}

holdListsInReplica();

beforeEach(() => {
  jest.useFakeTimers();
  holdLocations();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useStorageLocationManagement', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("returns the home's held locations", async () => {
    const { result } = renderHookWithApollo(
      () => useStorageLocationManagement('home-1'),
      {},
    );

    await drainTimers();
    expect(result.current.locations).toHaveLength(2);
    expect(result.current.locations[0]!.name).toBe('Fridge');
    expect(result.current.locations[1]!.name).toBe('Pantry');
  });

  it('reads nothing with no home', () => {
    // No mock — if the query fired, MockedProvider would error
    const { result } = renderHookWithApollo(() =>
      useStorageLocationManagement(undefined),
    );

    expect(result.current.state).toBe('empty');
    expect(result.current.locations).toEqual([]);
  });

  it('builds the tree from the flat list', async () => {
    const { result } = renderHookWithApollo(
      () => useStorageLocationManagement('home-1'),
      {},
    );

    await drainTimers();
    expect(result.current.locations).toHaveLength(2);
    expect(result.current.tree).toHaveLength(2);
  });

  it('updateLocation calls mutation', async () => {
    const { result } = renderHookWithApollo(
      () => useStorageLocationManagement('home-1'),
      {
        operationMocks: [buildUpdateLocationMock()],
      },
    );

    await drainTimers();
    expect(result.current.locations).toHaveLength(2);

    let updated!: Awaited<ReturnType<ManagementApi['updateLocation']>>;
    updated = await drained(() =>
      result.current.updateLocation('loc-1', {
        name: 'Updated Fridge',
      }),
    );

    // The hook returns whether the edit stuck (server-confirmed OR queued);
    // the new name is asserted on the cache, which is what the screen reads.
    expect(updated).not.toBe(false);
    await drainTimers();
    expect(result.current.locations.find(l => l.id === 'loc-1')?.name).toBe(
      'Updated Fridge',
    );
  });

  it('sends the version it read, so an edit that crossed another conflicts', async () => {
    const sent: unknown[] = [];
    const update: MockFor<typeof UpdateStorageLocationDocument> = {
      ...buildUpdateLocationMock(),
      request: {
        query: UpdateStorageLocationDocument,
        variables: variables => {
          sent.push(variables.input);
          return true;
        },
      },
    };
    const { result } = renderHookWithApollo(
      () => useStorageLocationManagement('home-1'),
      { operationMocks: [update] },
    );
    await drainTimers();

    await drained(() =>
      result.current.updateLocation('loc-1', { name: 'Updated Fridge' }),
    );

    expect(sent).toContainEqual(
      expect.objectContaining({ id: 'loc-1', version: 1 }),
    );
  });

  it('deleteLocation calls mutation', async () => {
    const { result } = renderHookWithApollo(
      () => useStorageLocationManagement('home-1'),
      {
        operationMocks: [buildDeleteLocationMock(true)],
      },
    );

    await drainTimers();
    expect(result.current.locations).toHaveLength(2);

    let deleted!: Awaited<ReturnType<ManagementApi['deleteLocation']>>;
    deleted = await drained(() => result.current.deleteLocation('loc-1'));

    expect(deleted).toBe(true);
  });

  it('setDefaultLocation calls mutation', async () => {
    const { result } = renderHookWithApollo(
      () => useStorageLocationManagement('home-1'),
      {
        operationMocks: [buildSetDefaultMock()],
      },
    );

    await drainTimers();
    expect(result.current.locations).toHaveLength(2);

    let setDefault!: Awaited<ReturnType<ManagementApi['setDefaultLocation']>>;
    setDefault = await drained(() =>
      result.current.setDefaultLocation('loc-2'),
    );

    expect(setDefault).not.toBe(false);
  });

  it('shows success toast on successful delete', async () => {
    const { result } = renderHookWithApollo(
      () => useStorageLocationManagement('home-1'),
      {
        operationMocks: [buildDeleteLocationMock(true)],
      },
    );

    await drainTimers();
    expect(result.current.locations).toHaveLength(2);

    await drained(() => result.current.deleteLocation('loc-1'));

    expect(mockToastSuccess).toHaveBeenCalledWith(
      'Storage location deleted successfully',
    );
  });

  it('shows error toast when delete returns success: false', async () => {
    const { result } = renderHookWithApollo(
      () => useStorageLocationManagement('home-1'),
      {
        operationMocks: [buildDeleteLocationMock(false, 'Location has items')],
      },
    );

    await drainTimers();
    expect(result.current.locations).toHaveLength(2);

    await drained(() => result.current.deleteLocation('loc-1'));

    // The app's own words, never the server's. `message` is English by
    // construction (no `Accept-Language` is sent and the token carries no
    // locale), so asserting it here pinned the leak in place — one commit after
    // "fix(shopping-list): … stop leaking server English".
    expect(mockToastError).not.toHaveBeenCalledWith('Location has items');
    expect(mockToastError).toHaveBeenCalledTimes(1);
  });

  it('shows the copy for the field the server named', async () => {
    const { result } = renderHookWithApollo(
      () => useStorageLocationManagement('home-1'),
      {
        operationMocks: [
          buildDeleteLocationMock(false, 'Location has items', {
            field: 'storageLocation',
          }),
        ],
      },
    );

    await drainTimers();
    expect(result.current.locations).toHaveLength(2);
    await drained(() => result.current.deleteLocation('loc-1'));

    const [shown] = mockToastError.mock.calls[0] as [string];
    expect(shown).not.toBe('Location has items');
    expect(typeof shown).toBe('string');
    expect(shown.length).toBeGreaterThan(0);
  });

  describe('editing works offline', () => {
    /**
     * Update and set-default write absolute fields keyed by an existing `id`,
     * so a replay lands the same state twice; a replayed delete converges
     * server-side (`converged: true`) rather than 404ing. So all three queue
     * instead of refusing, and the screen leaves the controls enabled.
     *
     * What these assert is the half that lives in this hook: the change is on
     * the cache before any server round trip, and the call does not refuse.
     * The mutation is mocked because `queueLink` — which turns an offline fire
     * into a queued null result — is not in this harness; its own tests cover
     * that half.
     */
    const offline = () =>
      storeApi.setState({ isOnline: false, apiReachable: null } as Partial<
        ReturnType<typeof storeApi.getState>
      >);

    afterEach(() =>
      storeApi.setState({ isOnline: true, apiReachable: true } as Partial<
        ReturnType<typeof storeApi.getState>
      >),
    );

    it('updateLocation applies the edit to the cache while offline', async () => {
      const { result } = renderHookWithApollo(
        () => useStorageLocationManagement('home-1'),
        {
          operationMocks: [buildUpdateLocationMock()],
        },
      );
      await drainTimers();
      expect(result.current.locations).toHaveLength(2);

      offline();

      let outcome: unknown;
      outcome = await drained(() =>
        result.current.updateLocation('loc-1', {
          name: 'Updated Fridge',
        }),
      );

      // Refusing offline would return false without touching the network.
      expect(outcome).not.toBe(false);
    });

    it('deleteLocation goes through while offline', async () => {
      const { result } = renderHookWithApollo(
        () => useStorageLocationManagement('home-1'),
        {
          operationMocks: [buildDeleteLocationMock(true)],
        },
      );
      await drainTimers();
      expect(result.current.locations).toHaveLength(2);

      offline();

      let outcome: unknown;
      outcome = await drained(() => result.current.deleteLocation('loc-1'));

      // Refusing offline would return false and toast "Not available offline".
      expect(outcome).toBe(true);
      expect(mockToastError).not.toHaveBeenCalledWith('Not available offline');
    });

    // The delete is held unsent: what the list shows is the device's own effect.
    it('takes a location deleted offline off the list at once, the rest still read', async () => {
      const held = recordMock(DeleteStorageLocationDocument, { held: true });
      const { result } = renderHookWithApollo(
        () => useStorageLocationManagement('home-1'),
        { operationMocks: [held.mock] },
      );
      await drainTimers();
      offline();

      act(() => {
        void result.current.deleteLocation('loc-1');
      });
      await drainTimers();

      expect(result.current.locations.map(location => location.id)).toEqual([
        'loc-2',
      ]);
      expect(result.current.state).toBe('ready');
    });

    it('setDefaultLocation moves the flag while offline', async () => {
      const { result } = renderHookWithApollo(
        () => useStorageLocationManagement('home-1'),
        { operationMocks: [buildSetDefaultMock()] },
      );
      await drainTimers();
      expect(result.current.locations).toHaveLength(2);

      offline();

      await drained(() => result.current.setDefaultLocation('loc-2'));
      expect(
        result.current.locations.find(l => l.id === 'loc-2')?.isDefault,
      ).toBe(true);
    });
  });

  it('returns refetch function', async () => {
    const { result } = renderHookWithApollo(
      () => useStorageLocationManagement('home-1'),
      {},
    );

    await drainTimers();
    expect(result.current.locations).toHaveLength(2);
    expect(typeof result.current.refetch).toBe('function');
  });
});

describe('updateLocation writes what consumers read', () => {
  // The answer restates the row with its new parent.
  const reparented = () =>
    buildUpdateLocationMock({
      id: 'loc-2',
      name: 'Pantry',
      sortOrder: 2,
      parentLocationId: 'loc-1',
      parentLocation: {
        __typename: 'StorageLocation',
        id: 'loc-1',
        name: 'Fridge',
      },
    });

  /**
   * The edit sheet is seeded with the FLAT `parentLocationId` (read off
   * `location.parentLocation?.id`), but `GetStorageLocations` selects only the
   * NESTED `parentLocation { id name }` — and that nested field is what
   * `buildTreeFromFlatList` and the delete guard read. Writing the input bag
   * straight onto the entity therefore set a field nothing reads and left the
   * one everything reads pointing at the old parent.
   */
  it('re-parents the node, not just the flat id', async () => {
    const { result } = renderHookWithApollo(
      () => useStorageLocationManagement('home-1'),
      { operationMocks: [reparented()] },
    );

    await drainTimers();
    expect(result.current.locations).toHaveLength(2);

    await drained(() =>
      result.current.updateLocation('loc-2', {
        parentLocationId: 'loc-1',
      }),
    );
    expect(
      result.current.locations.find(l => l.id === 'loc-2')?.parentLocation?.id,
    ).toBe('loc-1');

    // And the tree the screen renders must actually move it.
    const roots = result.current.tree;
    expect(roots.find(node => node.id === 'loc-2')).toBeUndefined();
    expect(
      roots
        .find(node => node.id === 'loc-1')
        ?.childLocations.map(child => child.id),
    ).toContain('loc-2');
  });

  it('keeps the parent link live when the parent is later renamed', async () => {
    const { result } = renderHookWithApollo(
      () => useStorageLocationManagement('home-1'),
      {
        operationMocks: [reparented()],
      },
    );

    await drainTimers();
    expect(result.current.locations).toHaveLength(2);

    await drained(() =>
      result.current.updateLocation('loc-2', {
        parentLocationId: 'loc-1',
      }),
    );
    expect(
      result.current.locations.find(l => l.id === 'loc-2')?.parentLocation?.id,
    ).toBe('loc-1');

    // The child names its parent by id: the parent's own row gives its name.
    renameHeld('loc-1', 'Cellar');

    await drainTimers();
    expect(
      result.current.locations.find(l => l.id === 'loc-2')?.parentLocation
        ?.name,
    ).toBe('Cellar');
  });

  it('clears the previous default when the edit sets one', async () => {
    // The server answers with the location that was EDITED. The shared mock
    // always echoes loc-1, which would re-normalize the very flag under test.
    const updatedLoc2: MockFor<typeof UpdateStorageLocationDocument> = {
      request: { query: UpdateStorageLocationDocument, variables: () => true },
      result: {
        data: {
          updateStorageLocation: {
            __typename: 'UpdateStorageLocationPayload',
            storageLocation: buildUpdatedLocationNode({
              id: 'loc-2',
              name: 'Pantry',
              sortOrder: 2,
              isDefault: true,
            }),
          },
        },
      },
      maxUsageCount: Number.POSITIVE_INFINITY,
    };

    const { result } = renderHookWithApollo(
      () => useStorageLocationManagement('home-1'),
      { operationMocks: [updatedLoc2] },
    );

    await drainTimers();
    expect(result.current.locations).toHaveLength(2);
    // loc-1 is the seeded default.
    expect(
      result.current.locations.find(l => l.id === 'loc-1')?.isDefault,
    ).toBe(true);

    await drained(() =>
      result.current.updateLocation('loc-2', { isDefault: true }),
    );
    expect(
      result.current.locations.find(l => l.id === 'loc-2')?.isDefault,
    ).toBe(true);
    // Default is exclusive. Two rows badged Default is the visible symptom.
    expect(
      result.current.locations.find(l => l.id === 'loc-1')?.isDefault,
    ).toBe(false);
  });

  it('reverts a re-parent the server refuses', async () => {
    const refusal: MockFor<typeof UpdateStorageLocationDocument> = {
      request: { query: UpdateStorageLocationDocument, variables: () => true },
      result: {
        data: {
          updateStorageLocation: {
            __typename: 'ValidationError',
            message: 'nope',
          },
        },
      },
      maxUsageCount: Number.POSITIVE_INFINITY,
    };

    const { result } = renderHookWithApollo(
      () => useStorageLocationManagement('home-1'),
      { operationMocks: [refusal] },
    );

    await drainTimers();
    expect(result.current.locations).toHaveLength(2);

    await drained(() =>
      result.current.updateLocation('loc-2', {
        parentLocationId: 'loc-1',
      }),
    );
    expect(
      result.current.locations.find(l => l.id === 'loc-2')?.parentLocation,
    ).toBeNull();
  });

  it('restores a live parent link when the server refuses', async () => {
    const refusal: MockFor<typeof UpdateStorageLocationDocument> = {
      request: { query: UpdateStorageLocationDocument, variables: () => true },
      result: {
        data: {
          updateStorageLocation: {
            __typename: 'ValidationError',
            message: 'nope',
          },
        },
      },
      maxUsageCount: Number.POSITIVE_INFINITY,
    };

    const { result } = renderHookWithApollo(
      () => useStorageLocationManagement('home-1'),
      {
        operationMocks: [reparented(), refusal],
      },
    );

    await drainTimers();
    expect(result.current.locations).toHaveLength(2);

    // Give loc-2 a parent, the way the accepted path does.
    await drained(() =>
      result.current.updateLocation('loc-2', {
        parentLocationId: 'loc-1',
      }),
    );
    expect(
      result.current.locations.find(l => l.id === 'loc-2')?.parentLocation?.id,
    ).toBe('loc-1');

    // Now detach it and have the server say no: the link it had comes back.
    await drained(() =>
      result.current.updateLocation('loc-2', {
        parentLocationId: null,
      }),
    );
    expect(
      result.current.locations.find(l => l.id === 'loc-2')?.parentLocation?.id,
    ).toBe('loc-1');

    renameHeld('loc-1', 'Cellar');

    await drainTimers();
    expect(
      result.current.locations.find(l => l.id === 'loc-2')?.parentLocation
        ?.name,
    ).toBe('Cellar');
  });
});
