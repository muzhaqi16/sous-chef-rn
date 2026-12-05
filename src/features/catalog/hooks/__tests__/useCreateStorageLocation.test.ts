import { act } from '@testing-library/react-native';
import type { MockDataFor } from '#/test-utils/apolloMockProvider';
import {
  recordMock,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import { holdHomes } from '#/test-utils/fixtures/homeRows';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { CreateStorageLocationDocument } from '#features/catalog/graphql/storageLocation.generated';
import { STORAGE_LOCATION_TABLE } from '#entities/home/homeRows.generated';
import { StorageType } from '#graphql/generated/schemaTypes';
import { heldReplica } from '#replica/heldReplica';
import { useCreateStorageLocation } from '#features/catalog/hooks/useCreateStorageLocation';

const HOME_ID = 'home-1';

/** The names of a home's locations, as the replica holds them. */
const namesIn = (homeId: string) =>
  heldReplica()
    ?.read(`SELECT name FROM ${STORAGE_LOCATION_TABLE.name} WHERE homeId = ?`, [
      homeId,
    ])
    .map(row => row.name);

holdListsInReplica();

beforeEach(() => {
  holdHomes([
    { id: HOME_ID, name: 'Home' },
    { id: 'home-2', name: 'Cabin' },
  ]);
});

// Matches the server id validator (cuid2 or legacy cuid v1 / 24-char hex).
const SERVER_ID_REGEX = /^(?:[a-z][0-9a-z]{23,31}|[0-9a-fA-F]{24})$/;

function successMock() {
  return recordMock(CreateStorageLocationDocument, {
    dataFor: (
      vars: Record<string, unknown>,
    ): MockDataFor<typeof CreateStorageLocationDocument> => {
      const input = vars.input as { id: string; name: string };
      return {
        createStorageLocation: {
          __typename: 'CreateStorageLocationPayload',
          storageLocation: {
            id: input.id,
            name: input.name,
            type: StorageType.PantryShelf,
            homeId: HOME_ID,
          },
        },
      };
    },
  });
}

describe('useCreateStorageLocation', () => {
  it('mints a client id, sends it with the create, and reports success', async () => {
    const { fired, mock } = successMock();
    const { result } = renderHookWithApollo(
      () => useCreateStorageLocation(HOME_ID),
      { operationMocks: [mock] },
    );

    let created: unknown;
    await act(async () => {
      created = await result.current.createLocation({
        name: 'Spice Rack',
        type: StorageType.PantryShelf,
      });
    });

    expect(created).toBe(true);

    // A client-minted cuid2 rode the create as input.id, alongside the homeId.
    expect(fired).toHaveLength(1);
    const input = fired[0]!.input as {
      id: string;
      name: string;
      homeId: string;
    };
    expect(input.id).toMatch(SERVER_ID_REGEX);
    expect(input.name).toBe('Spice Rack');
    expect(input.homeId).toBe(HOME_ID);
  });

  it('returns false when homeId is missing (no mutation fired)', async () => {
    const { fired, mock } = successMock();
    const { result } = renderHookWithApollo(
      () => useCreateStorageLocation(undefined),
      { operationMocks: [mock] },
    );

    let created: unknown = 'unset';
    await act(async () => {
      created = await result.current.createLocation({
        name: 'Spice Rack',
        type: StorageType.PantryShelf,
      });
    });

    expect(created).toBe(false);
    expect(fired).toHaveLength(0);
  });

  it("adds the new location to its own home's list only", async () => {
    const { mock } = successMock();
    const { result } = renderHookWithApollo(
      () => useCreateStorageLocation(HOME_ID),
      { operationMocks: [mock] },
    );
    await act(async () => {
      await result.current.createLocation({
        name: 'Spice Rack',
        type: StorageType.PantryShelf,
      });
    });

    expect(namesIn(HOME_ID)).toEqual(['Spice Rack']);
    expect(namesIn('home-2')).toEqual([]);
  });

  it('shows a queued location from its local row alone', async () => {
    const queued = recordMock(CreateStorageLocationDocument, {
      data: { createStorageLocation: null },
    });
    const { result } = renderHookWithApollo(
      () => useCreateStorageLocation(HOME_ID),
      { operationMocks: [queued.mock] },
    );

    await act(async () => {
      await result.current.createLocation({
        name: 'Spice Rack',
        type: StorageType.PantryShelf,
      });
    });

    expect(namesIn(HOME_ID)).toEqual(['Spice Rack']);
  });
});
