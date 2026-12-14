import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { CreateStorageLocationDocument } from '#features/catalog/graphql/storageLocation.generated';
import { useCreateStorageLocation } from '#features/catalog/hooks/useCreateStorageLocation';
import { useStorageLocationsRead } from '#features/catalog/hooks/useStorageLocationsRead';
import type { NewStorageLocation } from '#entities/storageLocation/domain/storageLocation';

const HOME_ID = 'home-1';
const SPICE_RACK = { name: 'Spice Rack', type: 'PANTRY_SHELF' } as const;

// Matches the server id validator (cuid2 or legacy cuid v1 / 24-char hex).
const SERVER_ID_REGEX = /^(?:[a-z][0-9a-z]{23,31}|[0-9a-fA-F]{24})$/;

/** The input of the create the server received. */
const sentInput = (server: EdgeServer): Record<string, unknown> => {
  const input = server.requestsFor(CreateStorageLocationDocument)[0]?.input;
  return typeof input === 'object' && input !== null ? { ...input } : {};
};

/** The server: it answers a create with the location it was sent. */
const answering = () =>
  new EdgeServer().answersFrom(CreateStorageLocationDocument, ({ input }) => {
    const sent = typeof input === 'object' && input !== null ? input : {};
    return {
      createStorageLocation: {
        __typename: 'CreateStorageLocationPayload',
        storageLocation: {
          ...sent,
          __typename: 'StorageLocation',
          version: 1,
          parentLocation: null,
        },
      },
    };
  });

/** The create for `homeId`, beside the names each home's list shows. */
function renderCreate(server: EdgeServer, homeId: string | undefined) {
  const names = (locations: readonly { name: string }[] | undefined) =>
    locations?.map(({ name }) => name);
  const { result } = renderHookOnDevice(
    () => ({
      create: useCreateStorageLocation(homeId),
      here: names(useStorageLocationsRead(HOME_ID).locations),
      cabin: names(useStorageLocationsRead('home-2').locations),
    }),
    {
      seed: [
        anAccount(),
        aHome({ id: 'home-2', name: 'Cabin' }),
        aHome({ id: HOME_ID }),
      ],
      link: server.link,
    },
  );
  const create = async (location: NewStorageLocation = SPICE_RACK) => {
    let created: boolean | undefined;
    await act(async () => {
      created = await result.current.create.createLocation(location);
    });
    return created;
  };
  return { result, create };
}

describe('useCreateStorageLocation', () => {
  it('sends the location under an id it mints, with its home, and reports it added', async () => {
    const server = answering();
    const { create } = renderCreate(server, HOME_ID);

    expect(await create()).toBe(true);

    expect(sentInput(server)).toMatchObject({
      id: expect.stringMatching(SERVER_ID_REGEX),
      name: 'Spice Rack',
      homeId: HOME_ID,
    });
  });

  it('sends a temperature, and a capacity with its unit, under the names the API takes', async () => {
    const server = answering();
    const { create } = renderCreate(server, HOME_ID);

    await create({
      ...SPICE_RACK,
      storageState: 'AMBIENT',
      capacity: 12,
      capacityUnitText: 'jars',
    });

    const sent = sentInput(server);
    expect(sent).toMatchObject({
      storageState: 'AMBIENT',
      capacity: { value: 12, unitText: 'jars' },
    });
    expect(sent).not.toHaveProperty('temperature');
    expect(sent).not.toHaveProperty('capacityUnitText');
  });

  it('adds nothing and sends nothing without a home', async () => {
    const server = answering();
    const { result, create } = renderCreate(server, undefined);

    expect(await create()).toBe(false);

    expect(server.requestsFor(CreateStorageLocationDocument)).toHaveLength(0);
    expect(result.current.here).toEqual([]);
  });

  it("lists the new location in its own home's list only", async () => {
    const { result, create } = renderCreate(answering(), HOME_ID);

    await create();

    expect(result.current.here).toEqual(['Spice Rack']);
    expect(result.current.cabin).toEqual([]);
  });

  it('lists the location before the server answers', async () => {
    const server = answering().holds(CreateStorageLocationDocument);
    const { result } = renderCreate(server, HOME_ID);

    let adding: Promise<unknown> = Promise.resolve();
    act(() => {
      adding = result.current.create.createLocation(SPICE_RACK);
    });
    await server.receives(CreateStorageLocationDocument);

    expect(result.current.here).toEqual(['Spice Rack']);

    await server.release(CreateStorageLocationDocument);
    await act(async () => {
      await adding;
    });
  });
});
