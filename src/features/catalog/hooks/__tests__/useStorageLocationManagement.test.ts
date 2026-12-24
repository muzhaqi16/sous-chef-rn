import { act, renderHook } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
  type PantryItemBatchSeed,
} from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import {
  aStorageLocation,
  storageLocationOnServer,
  type StorageLocationSeed,
} from '#/test-utils/builders/storageLocation';
import {
  DeleteStorageLocationDocument,
  MarkStorageLocationAsDefaultDocument,
  UpdateStorageLocationDocument,
} from '#features/catalog/graphql/storageLocation.generated';
import { useStorageLocationManagement } from '#features/catalog/hooks/useStorageLocationManagement';
import { addDaysToKey } from '#domain/dateKey';
import {
  usePantryItem,
  usePantryItemBatches,
} from '#entities/pantryItem/pantryItemData';
import type { StorageType } from '#entities/storageLocation/domain/storageLocation';
import { toastService } from '#services/toastService';
import { todayKey } from '#utils/dateUtils';
import { NetworkRequestError } from '#utils/errors/networkRequestError';

const HOME_ID = 'home-1';
const FRIDGE = aStorageLocation({
  id: 'loc-1',
  name: 'Fridge',
  type: 'REFRIGERATOR',
  isDefault: true,
  sortOrder: 1,
});
const PANTRY = aStorageLocation({ id: 'loc-2', name: 'Pantry', sortOrder: 2 });

const day = (days: number) => addDaysToKey(todayKey(), days);

const REFUSAL = 'The server’s own words';

/** The server answers an edit with `location` as it now holds it. */
const keepsEdit = (server: EdgeServer, location: StorageLocationSeed) =>
  server.answers(UpdateStorageLocationDocument, {
    updateStorageLocation: {
      __typename: 'UpdateStorageLocationPayload',
      storageLocation: {
        ...storageLocationOnServer(HOME_ID, { version: 2, ...location }),
        parentLocationId: location.parentId ?? null,
      },
    },
  });

/** The server refuses every edit. */
const refusesEdits = (server: EdgeServer) =>
  server.answers(UpdateStorageLocationDocument, {
    updateStorageLocation: {
      __typename: 'ValidationError',
      code: 'VALIDATION_FAILED',
      message: REFUSAL,
    },
  });

/** What the server received for `document`, `nth` from 1. */
const sentInput = (
  server: EdgeServer,
  document: typeof UpdateStorageLocationDocument,
  nth = 1,
): unknown => server.requestsFor(document)[nth - 1]?.input;

/** The home's management, over a home keeping food in the fridge and the pantry. */
function renderManagement(
  server: EdgeServer,
  {
    homeId = HOME_ID,
    realLinks = false,
    locations = [FRIDGE, PANTRY],
    pantries = [],
  }: {
    homeId?: string | null;
    realLinks?: boolean;
    locations?: StorageLocationSeed[];
    pantries?: Seed[];
  } = {},
) {
  const { result } = renderHookOnDevice(
    () => useStorageLocationManagement(homeId ?? undefined),
    {
      seed: [anAccount(), aHome({ id: HOME_ID, locations }), ...pantries],
      link: server.link,
      realLinks,
    },
  );
  /** Makes a change and waits for what became of it, as the screen does. */
  const change = async <T>(
    make: (management: typeof result.current) => Promise<T>,
  ) => {
    let outcome: T | undefined;
    await act(async () => {
      outcome = await make(result.current);
    });
    return outcome;
  };
  const location = (id: string) =>
    result.current.locations.find(held => held.id === id);
  return { result, change, location };
}

/** A server the device cannot reach: its writes wait in the queue. */
const unreachable = () => {
  const lost = new NetworkRequestError('Network request failed');
  return new EdgeServer()
    .fails(UpdateStorageLocationDocument, lost)
    .fails(DeleteStorageLocationDocument, lost)
    .fails(MarkStorageLocationAsDefaultDocument, lost);
};

describe('useStorageLocationManagement', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("lists the home's locations in their order, each a root of the tree", () => {
    const { result } = renderManagement(new EdgeServer());

    expect(result.current.locations.map(({ name }) => name)).toEqual([
      'Fridge',
      'Pantry',
    ]);
    expect(result.current.tree.map(({ id }) => id)).toEqual(['loc-1', 'loc-2']);
    expect(result.current.state).toBe('ready');
  });

  it('reads nothing with no home', () => {
    const { result } = renderManagement(new EdgeServer(), { homeId: null });

    expect(result.current.state).toBe('empty');
    expect(result.current.locations).toEqual([]);
  });

  it('sends an edit against the version it read, and lists what the server kept', async () => {
    const server = keepsEdit(new EdgeServer(), {
      ...FRIDGE,
      name: 'Cold room',
    });
    const { change, location } = renderManagement(server);

    expect(
      await change(m => m.updateLocation('loc-1', { name: 'Cold room' })),
    ).toBe(true);

    expect(sentInput(server, UpdateStorageLocationDocument)).toMatchObject({
      id: 'loc-1',
      name: 'Cold room',
      version: 1,
    });
    expect(location('loc-1')?.name).toBe('Cold room');
  });

  it.each<{
    from: StorageType;
    to: StorageType;
    dated: Partial<PantryItemBatchSeed>;
    leaves: number;
  }>([
    {
      from: 'REFRIGERATOR',
      to: 'FREEZER',
      dated: {
        expiresOn: day(2),
        expiryKind: 'PERISHABLE_ESTIMATE',
        ifFrozenExpiresOn: day(90),
        ifFrozenExpiryKind: 'LONG_LIFE_ESTIMATE',
      },
      leaves: 90,
    },
    {
      from: 'FREEZER',
      to: 'REFRIGERATOR',
      dated: {
        expiresOn: day(90),
        expiryKind: 'LONG_LIFE_ESTIMATE',
        ifThawedDaysLeft: 3,
        ifThawedExpiryKind: 'PERISHABLE_ESTIMATE',
      },
      leaves: 3,
    },
  ])(
    'dates the food kept there as it moves from $from to $to, before the server answers and after',
    async ({ from, to, dated, leaves }) => {
      const garage = aStorageLocation({
        id: 'location-Garage',
        name: 'Garage',
        type: from,
      });
      const server = keepsEdit(new EdgeServer(), { ...garage, type: to }).holds(
        UpdateStorageLocationDocument,
      );
      const { result } = renderManagement(server, {
        locations: [FRIDGE, garage],
        pantries: [
          aPantry({
            id: 'p1',
            homeId: HOME_ID,
            items: [
              aPantryItem({
                id: 'peas',
                storageLocation: 'Garage',
                storageLocationType: from,
                ...dated,
                batches: [aPantryItemBatch({ id: 'bag', ...dated })],
              }),
            ],
          }),
        ],
      });
      const peas = renderHook(() => ({
        stack: usePantryItem('peas'),
        packages: usePantryItemBatches('peas'),
      })).result;
      const dates = () => [
        peas.current.stack?.expiresOn,
        ...peas.current.packages.map(({ expiresOn }) => expiresOn),
      ];

      let saving: Promise<boolean> = Promise.resolve(false);
      act(() => {
        saving = result.current.updateLocation('location-Garage', { type: to });
      });
      expect(dates()).toEqual([day(leaves), day(leaves)]);

      await server.release();
      await act(() => saving);
      expect(dates()).toEqual([day(leaves), day(leaves)]);
    },
  );

  it('sends a temperature, and a capacity with its unit, under the names the API takes', async () => {
    const server = keepsEdit(new EdgeServer(), {
      ...FRIDGE,
      storageState: 'FROZEN',
    });
    const { change } = renderManagement(server);

    await change(m =>
      m.updateLocation('loc-1', {
        storageState: 'FROZEN',
        capacity: 40,
        capacityUnitText: 'litres',
      }),
    );

    expect(sentInput(server, UpdateStorageLocationDocument)).toEqual({
      id: 'loc-1',
      version: 1,
      storageState: 'FROZEN',
      capacity: { value: 40, unitText: 'litres' },
    });
  });

  it('deletes a location, says so, and lists the rest', async () => {
    const server = new EdgeServer().answers(DeleteStorageLocationDocument, {
      deleteStorageLocation: {
        __typename: 'DeleteStorageLocationPayload',
        storageLocation: { id: 'loc-1' },
      },
    });
    const { result, change } = renderManagement(server);

    expect(await change(m => m.deleteLocation('loc-1'))).toBe(true);

    expect(jest.mocked(toastService.success)).toHaveBeenCalledWith(
      'Storage location deleted successfully',
    );
    expect(result.current.locations.map(({ id }) => id)).toEqual(['loc-2']);
  });

  it.each([
    ['naming no field', []],
    ['naming the field it refused', [{ path: 'storageLocation' }]],
  ])(
    'says in its own words when the server refuses a delete %s',
    async (_, issues) => {
      const server = new EdgeServer().answers(DeleteStorageLocationDocument, {
        deleteStorageLocation: {
          __typename: 'ValidationError',
          code: 'VALIDATION_FAILED',
          message: REFUSAL,
          issues,
        },
      });
      const { change } = renderManagement(server);

      expect(await change(m => m.deleteLocation('loc-1'))).toBe(false);

      const shown = jest.mocked(toastService.error).mock.calls;
      expect(shown).toHaveLength(1);
      expect(shown[0]?.[0]).not.toBe(REFUSAL);
      expect(shown[0]?.[0]).toEqual(expect.any(String));
    },
  );

  it('moves the default to the location marked, off the one that had it', async () => {
    const server = new EdgeServer().answers(
      MarkStorageLocationAsDefaultDocument,
      {
        markStorageLocationAsDefault: {
          __typename: 'MarkStorageLocationAsDefaultPayload',
          storageLocation: storageLocationOnServer(HOME_ID, {
            ...PANTRY,
            isDefault: true,
            version: 2,
          }),
        },
      },
    );
    const { change, location } = renderManagement(server);

    expect(await change(m => m.setDefaultLocation('loc-2'))).toBe(true);

    expect(location('loc-2')?.isDefault).toBe(true);
    expect(location('loc-1')?.isDefault).toBe(false);
  });

  it('sends a new default with the version the device holds', async () => {
    const server = new EdgeServer().answers(
      MarkStorageLocationAsDefaultDocument,
      {
        markStorageLocationAsDefault: {
          __typename: 'MarkStorageLocationAsDefaultPayload',
          storageLocation: storageLocationOnServer(HOME_ID, {
            ...PANTRY,
            isDefault: true,
            version: 8,
          }),
        },
      },
    );
    const { change } = renderManagement(server, {
      locations: [FRIDGE, { ...PANTRY, version: 7 }],
    });

    await change(m => m.setDefaultLocation('loc-2'));

    expect(
      server.requestsFor(MarkStorageLocationAsDefaultDocument)[0]?.input,
    ).toEqual({ id: 'loc-2', version: 7 });
  });

  it('sends no change to a location whose version the device has not read, and says so', async () => {
    const server = new EdgeServer();
    const { change } = renderManagement(server);

    expect(await change(m => m.setDefaultLocation('loc-unread'))).toBe(false);
    expect(
      await change(m => m.updateLocation('loc-unread', { name: 'Cellar' })),
    ).toBe(false);

    expect(server.requestsFor(MarkStorageLocationAsDefaultDocument)).toEqual(
      [],
    );
    expect(server.requestsFor(UpdateStorageLocationDocument)).toEqual([]);
    expect(jest.mocked(toastService.error)).toHaveBeenCalledTimes(2);
  });

  it('clears the previous default when an edit sets one', async () => {
    const server = keepsEdit(new EdgeServer(), { ...PANTRY, isDefault: true });
    const { change, location } = renderManagement(server);

    await change(m => m.updateLocation('loc-2', { isDefault: true }));

    expect(location('loc-2')?.isDefault).toBe(true);
    expect(location('loc-1')?.isDefault).toBe(false);
  });

  describe('offline', () => {
    it('keeps an edit and a new default made offline, shown at once', async () => {
      const { change, location } = renderManagement(unreachable(), {
        realLinks: true,
      });

      expect(
        await change(m => m.updateLocation('loc-1', { name: 'Cold room' })),
      ).toBe(true);
      expect(await change(m => m.setDefaultLocation('loc-2'))).toBe(true);

      expect(location('loc-1')?.name).toBe('Cold room');
      expect(location('loc-2')?.isDefault).toBe(true);
      expect(location('loc-1')?.isDefault).toBe(false);
    });

    it('shows a temperature, and a capacity with its unit, set offline at once', async () => {
      const { change, location } = renderManagement(unreachable(), {
        realLinks: true,
      });

      await change(m =>
        m.updateLocation('loc-1', {
          storageState: 'FROZEN',
          capacity: 40,
          capacityUnitText: 'litres',
        }),
      );

      expect(location('loc-1')).toMatchObject({
        storageState: 'FROZEN',
        capacity: 40,
        capacityUnitText: 'litres',
      });
    });

    it('takes a location deleted offline off the list at once, the rest still read', async () => {
      const { result, change } = renderManagement(unreachable(), {
        realLinks: true,
      });

      expect(await change(m => m.deleteLocation('loc-1'))).toBe(true);

      expect(result.current.locations.map(({ id }) => id)).toEqual(['loc-2']);
      expect(result.current.state).toBe('ready');
    });
  });

  describe('moving a location under another', () => {
    const moving = () =>
      keepsEdit(new EdgeServer(), { ...PANTRY, parentId: 'loc-1' });

    it('moves it under its new parent in the tree', async () => {
      const server = moving();
      const { result, change, location } = renderManagement(server);

      await change(m =>
        m.updateLocation('loc-2', { parentLocationId: 'loc-1' }),
      );

      expect(location('loc-2')?.parentLocation?.id).toBe('loc-1');
      const [root, ...others] = result.current.tree;
      expect(others).toEqual([]);
      expect(root?.childLocations.map(({ id }) => id)).toEqual(['loc-2']);
    });

    it("names its parent by the parent's own name, renamed later too", async () => {
      const server = moving();
      const { change, location } = renderManagement(server);
      await change(m =>
        m.updateLocation('loc-2', { parentLocationId: 'loc-1' }),
      );
      expect(location('loc-2')?.parentName).toBe('Fridge');

      keepsEdit(server, { ...FRIDGE, name: 'Cellar' });
      await change(m => m.updateLocation('loc-1', { name: 'Cellar' }));

      expect(location('loc-2')?.parentName).toBe('Cellar');
    });

    it.each([
      ['out from under its parent', 'loc-1', null, 'Fridge'],
      ['under a parent', undefined, 'loc-1', undefined],
    ] as const)(
      'puts it back where it was when the server refuses a move %s',
      async (_, from, to, parentName) => {
        const server = moving();
        const { change, location } = renderManagement(server);
        if (from) {
          await change(m =>
            m.updateLocation('loc-2', { parentLocationId: from }),
          );
        }

        refusesEdits(server);
        await change(m => m.updateLocation('loc-2', { parentLocationId: to }));

        expect(location('loc-2')?.parentLocation?.id).toBe(from);
        expect(location('loc-2')?.parentName ?? undefined).toBe(parentName);
      },
    );
  });
});
