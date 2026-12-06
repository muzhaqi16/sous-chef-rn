'use no memo';

jest.mock('#services/errorService');

import { act } from '@testing-library/react-native';
import {
  recordMock,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import { CreateHomeDocument } from '#operations/home/home.generated';
import { CreatePantryDocument } from '#features/pantry/graphql/pantry.generated';
import {
  HOME_MEMBERSHIP_TABLE,
  HOME_TABLE,
} from '#entities/home/homeRows.generated';
import { PANTRY_TABLE } from '#entities/pantryItem/pantryRows.generated';
import { heldReplica } from '#replica/heldReplica';
import { decodeRow } from '#replica/rowTables';
import { useCreateHome } from '../useCreateHome';
import { useCreatePantry } from '#features/pantry/hooks/useCreatePantry';
import { useStore } from '#store';
import { unconfirmedCreates } from '#apollo/offline/unconfirmedCreates';

/**
 * A home created offline has to be usable before the server has heard of it:
 * every permission gate reads the cache, and a pantry write made in the same
 * session names the home as its parent.
 */

const USER = {
  id: 'user-1',
  email: 'tani@example.com',
  emailVerified: true,
  onBoarded: true,
};

/** Queued: the offline queue answers a create with a null payload. */
const queuedHome = () =>
  recordMock(CreateHomeDocument, { data: { createHome: null } });
const queuedPantry = () =>
  recordMock(CreatePantryDocument, { data: { createPantry: null } });

const heldHome = (id: string) => {
  const [row] =
    heldReplica()?.read(`SELECT * FROM ${HOME_TABLE.name} WHERE id = ?`, [
      id,
    ]) ?? [];
  return row ? decodeRow(HOME_TABLE, row) : null;
};

const heldMembers = (homeId: string) =>
  (
    heldReplica()?.read(
      `SELECT * FROM ${HOME_MEMBERSHIP_TABLE.name} WHERE homeId = ?`,
      [homeId],
    ) ?? []
  ).map(row => decodeRow(HOME_MEMBERSHIP_TABLE, row));

const heldPantryIds = (homeId: string) =>
  (
    heldReplica()?.read(`SELECT * FROM ${PANTRY_TABLE.name} WHERE homeId = ?`, [
      homeId,
    ]) ?? []
  ).map(row => decodeRow(PANTRY_TABLE, row).id);

holdListsInReplica();

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('creating a home with the API unreachable', () => {
  beforeEach(() => {
    useStore.setState({ user: USER, apiReachable: false, isOnline: false });
  });

  afterEach(() => {
    useStore.setState({ user: null, apiReachable: true, isOnline: true });
    jest.clearAllMocks();
  });

  it('asks the server not to make a pantry, and mints the home id itself', async () => {
    const home = queuedHome();
    const { result } = renderHookWithApollo(() => useCreateHome(), {
      operationMocks: [home.mock],
    });

    let outcome;
    outcome = await drained(() =>
      result.current.createHome({ name: 'Offline Home' }),
    );

    expect(outcome).toMatchObject({ status: 'ok' });
    expect(home.fired).toHaveLength(1);
    expect(home.fired[0]).toMatchObject({
      input: {
        id: (outcome as unknown as { id: string }).id,
        name: 'Offline Home',
        // A server-minted pantry id is one no offline pantry write could name.
        createDefaultPantry: false,
      },
    });
  });

  it('writes the home and an Owner membership every permission gate can read', async () => {
    const home = queuedHome();
    const { result } = renderHookWithApollo(() => useCreateHome(), {
      operationMocks: [home.mock],
    });

    let id = '';
    await drained(async () => {
      id = (await result.current.createHome({ name: 'Offline Home' })).id;
    });

    expect(heldHome(id)?.name).toBe('Offline Home');
    expect(heldMembers(id)).toEqual([
      expect.objectContaining({
        userId: USER.id,
        role: 'OWNER',
        canEditPantry: true,
      }),
    ]);
  });

  it('parents the queued pantry to the home, in that order', async () => {
    const home = queuedHome();
    const pantry = queuedPantry();
    const { result } = renderHookWithApollo(
      () => ({ ...useCreateHome(), ...useCreatePantry() }),
      { operationMocks: [home.mock, pantry.mock] },
    );

    let homeId = '';
    let pantryId = '';
    await drained(async () => {
      homeId = (await result.current.createHome({ name: 'Offline Home' })).id;
      pantryId = (
        await result.current.createPantry({ homeId, name: 'Kitchen' })
      ).id;
    });

    // FIFO replay lands the parent before its child, so the order the writes
    // were made in is the order they reach the server.
    expect(home.fired).toHaveLength(1);
    expect(pantry.fired[0]).toMatchObject({
      input: { id: pantryId, homeId, name: 'Kitchen' },
    });

    // And the home already holds it, so the pantry tab has one to open.
    expect(heldPantryIds(homeId)).toEqual([pantryId]);
  });

  it('falls back to online-only with no auth identity to own the home', async () => {
    useStore.setState({ user: null });
    const home = queuedHome();
    const { result } = renderHookWithApollo(() => useCreateHome(), {
      operationMocks: [home.mock],
    });

    let id = '';
    await drained(async () => {
      id = (await result.current.createHome({ name: 'Offline Home' })).id;
    });

    // No membership can be materialized for nobody, so no home is written
    // either — rather than one whose permission checks answer for no user.
    expect(heldHome(id)).toBeNull();
  });
});

/**
 * Selecting a new home or pantry opens its event subscription, which the server
 * refuses — and completes — until the create lands. The minted id is held as
 * unconfirmed for exactly that window.
 */
describe('a minted id while its create is in flight', () => {
  beforeEach(() => {
    useStore.setState({ user: USER });
  });

  afterEach(() => {
    useStore.setState({ user: null });
    jest.clearAllMocks();
  });

  it('holds a home unconfirmed until the create settles', async () => {
    const home = recordMock(CreateHomeDocument, {
      data: { createHome: null },
      held: true,
    });
    const { result } = renderHookWithApollo(() => useCreateHome(), {
      operationMocks: [home.mock],
    });

    let settled!: Promise<unknown>;
    act(() => {
      settled = result.current.createHome({ name: 'New Home' });
    });
    await drainTimers();
    expect(home.fired).toHaveLength(1);
    const id = (home.fired[0] as { input: { id: string } }).input.id;

    expect(unconfirmedCreates.has(id)).toBe(true);
    await drained(async () => {
      home.release();
      await settled;
    });
    expect(unconfirmedCreates.has(id)).toBe(false);
  });

  it('holds a pantry unconfirmed until the create settles', async () => {
    const pantry = recordMock(CreatePantryDocument, {
      data: { createPantry: null },
      held: true,
    });
    const { result } = renderHookWithApollo(() => useCreatePantry(), {
      operationMocks: [pantry.mock],
    });

    let settled!: Promise<unknown>;
    act(() => {
      settled = result.current.createPantry({
        homeId: 'home-1',
        name: 'Kitchen',
      });
    });
    await drainTimers();
    expect(pantry.fired).toHaveLength(1);
    const id = (pantry.fired[0] as { input: { id: string } }).input.id;

    expect(unconfirmedCreates.has(id)).toBe(true);
    await drained(async () => {
      pantry.release();
      await settled;
    });
    expect(unconfirmedCreates.has(id)).toBe(false);
  });
});
