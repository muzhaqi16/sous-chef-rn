import { useState } from 'react';
import { act } from '@testing-library/react-native';
import {
  useHeldHome,
  useMembersOf,
  usePantriesOf,
} from '#entities/home/homeData';
import { CreatePantryDocument } from '#features/pantry/graphql/pantry.generated';
import { useCreatePantry } from '#features/pantry/hooks/useCreatePantry';
import { CreateHomeDocument } from '#operations/home/home.generated';
import { useStore } from '#store';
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

/** The server queueing every create, as the offline queue answers. */
const queueing = () =>
  new EdgeServer()
    .answers(CreateHomeDocument, { createHome: null })
    .answers(CreatePantryDocument, { createPantry: null });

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

describe('creating a home with the API unreachable', () => {
  beforeEach(() => useStore.setState({ apiReachable: false }));
  afterEach(() => useStore.setState({ apiReachable: true }));

  it('holds the home under the id it mints, with an Owner membership, asking the server for no pantry', async () => {
    const server = queueing();
    const homes = creating(server, [anAccount({ id: 'user-1' })]);

    let id = '';
    await act(async () => {
      const outcome = await homes.current.createHome({ name: 'Offline Home' });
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
      { input: { id, name: 'Offline Home', shouldCreateDefaultPantry: false } },
    ]);
  });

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
