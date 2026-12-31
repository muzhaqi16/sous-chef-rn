import { useState } from 'react';
import { act } from '@testing-library/react-native';
import {
  useHeldHome,
  useMembersOf,
  usePantriesOf,
} from '#entities/home/homeData';
import { CreatePantryDocument } from '#entities/pantryItem/pantryWrites.generated';
import { useCreatePantry } from '#entities/pantryItem/pantryData';
import { CreateHomeDocument } from '#operations/home/home.generated';
import { useStore } from '#store';
import { isRecord } from '#utils/isRecord';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { useCreateHome } from '../useCreateHome';

/**
 * A home created offline has to be usable before the server has heard of it:
 * every permission gate reads its membership, and a pantry write made in the
 * same session names the home as its parent.
 */

/** The id a create's input carries. */
const idIn = (input: unknown): string =>
  isRecord(input) && typeof input.id === 'string' ? input.id : '';

/** The server queueing every create, as the offline queue answers. */
const queueing = () =>
  new EdgeServer()
    .answers(CreateHomeDocument, { createHome: null })
    .answers(CreatePantryDocument, { createPantry: null });

/** The server taking the home, answering it with its creator's membership. */
const taking = () =>
  new EdgeServer().answersFrom(CreateHomeDocument, ({ input }) => ({
    createHome: {
      __typename: 'CreateHomePayload',
      home: {
        id: idIn(input),
        name: 'Offline Home',
        membersConnection: {
          edges: [
            {
              node: {
                id: 'membership-1',
                homeId: idIn(input),
                userId: 'user-1',
                role: 'OWNER',
                status: 'ACTIVE',
                canEditPantry: true,
              },
            },
          ],
        },
      },
    },
  }));

/** The creates, and the home `show` names with its members and pantries. */
function creating(server: EdgeServer, seed: readonly Seed[]) {
  return renderHookOnDevice(
    () => {
      const [shown, show] = useState<string | null>(null);
      return {
        show,
        home: useHeldHome(shown),
        members: useMembersOf(shown),
        pantries: usePantriesOf(shown).map(({ id }) => id),
        ...useCreateHome(),
        ...useCreatePantry(),
      };
    },
    { seed, link: server.link },
  ).result;
}

describe('creating a home', () => {
  beforeEach(() => useStore.setState({ apiReachable: false }));
  afterEach(() => useStore.setState({ apiReachable: true }));

  it.each([
    ['while it waits offline', { apiReachable: false, server: queueing }],
    ['once the server has it', { apiReachable: true, server: taking }],
  ])(
    'holds the home under the id it mints, with an Owner membership, asking the server for no pantry, %s',
    async (_when, { apiReachable, server: serverOf }) => {
      useStore.setState({ apiReachable });
      const server = serverOf();
      const homes = creating(server, [anAccount({ id: 'user-1' })]);

      let id = '';
      await act(async () => {
        const outcome = await homes.current.createHome({
          name: 'Offline Home',
        });
        expect(outcome.status).toBe('ok');
        id = outcome.id;
      });
      act(() => homes.current.show(id));

      expect(homes.current.home).toEqual({ id, name: 'Offline Home' });
      expect(homes.current.members).toEqual([
        expect.objectContaining({
          userId: 'user-1',
          role: 'OWNER',
          canEditPantry: true,
        }),
      ]);
      expect(server.requestsFor(CreateHomeDocument)).toEqual([
        // A server-minted pantry id is one no offline pantry write could name.
        {
          input: { id, name: 'Offline Home', shouldCreateDefaultPantry: false },
        },
      ]);
    },
  );

  it('parents the queued pantry to the home, sent after it', async () => {
    const server = queueing();
    const homes = creating(server, [anAccount({ id: 'user-1' })]);

    let homeId = '';
    let pantryId = '';
    await act(async () => {
      homeId = (await homes.current.createHome({ name: 'Offline Home' })).id;
      pantryId = (await homes.current.createPantry({ homeId, name: 'Kitchen' }))
        .id;
    });
    act(() => homes.current.show(homeId));

    expect(server.received.map(({ operation }) => operation)).toEqual([
      'CreateHome',
      'CreatePantry',
    ]);
    expect(server.requestsFor(CreatePantryDocument)).toEqual([
      {
        input: expect.objectContaining({
          id: pantryId,
          homeId,
          name: 'Kitchen',
        }),
      },
    ]);
    // And the home already holds it, so the pantry tab has one to open.
    expect(homes.current.pantries).toEqual([pantryId]);
  });

  // No membership can be made for nobody, so no home is held either, rather
  // than one whose permission checks answer for no user.
  it('holds no home with no one signed in to own it', async () => {
    const homes = creating(queueing(), []);

    let id = '';
    await act(async () => {
      id = (await homes.current.createHome({ name: 'Offline Home' })).id;
    });
    act(() => homes.current.show(id));

    expect(homes.current.home).toBeNull();
  });
});
