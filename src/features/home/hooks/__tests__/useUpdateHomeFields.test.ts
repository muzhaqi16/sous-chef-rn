import { act } from '@testing-library/react-native';
import { eq } from 'drizzle-orm';
import { makeCache } from '#apollo/cache';
import {
  recordMock,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { homeRows } from '#entities/home/homeRows.generated';
import { heldReplica, heldReplicaWrites } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import { UpdateHomeDocument } from '#operations/home/home.generated';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { alertService } from '#services/alertService';
import { useUpdateHomeFields } from '../useUpdateHomeFields';

const FALLBACK = 'Failed to update home';

/**
 * Renaming a home is an absolute field set keyed by its id, so it queues like
 * any other field write and a replay lands the same state.
 */

const HOME_ID = 'home-1';

holdListsInReplica();

/** The home as its feed lands it on the device's rows. */
const seedHome = () => {
  heldReplicaWrites()?.applyServer({
    rows: [
      {
        table: 'home',
        row: {
          __typename: 'Home',
          id: HOME_ID,
          name: 'Old Name',
          version: 3,
        },
      },
    ],
  });
  return makeCache();
};

const readHome = () => {
  const store = heldReplica();
  if (!store) throw new Error('the replica is not open');
  const [home] = rowDb(store)
    .select()
    .from(homeRows)
    .where(eq(homeRows.id, HOME_ID))
    .all();
  return home;
};

describe('updating a home field', () => {
  it('shows on its row before firing and sends the version with it', async () => {
    // Queued: the offline queue answers with a null payload.
    const update = recordMock(UpdateHomeDocument, {
      data: { updateHome: null },
    });
    const cache = seedHome();
    const { result } = renderHookWithApollo(
      () => useUpdateHomeFields(HOME_ID),
      { cache, operationMocks: [update.mock] },
    );

    await act(async () => {
      const pending = result.current.updateHomeFields(
        { name: 'New Name' },
        { ...readHome(), version: 3 },
        FALLBACK,
      );
      // Written before the server has answered anything.
      expect(readHome()?.name).toBe('New Name');
      await pending;
    });

    expect(update.fired[0]).toMatchObject({
      input: { id: HOME_ID, name: 'New Name', version: 3 },
    });
    // Queued is not refused, so the rename stands.
    expect(readHome()?.name).toBe('New Name');
  });

  // The revert reads its previous values off the CACHED ROW it was handed, so
  // this passes the row rather than a version stub.
  it('restores the previous value when the server refuses', async () => {
    const cache = seedHome();
    const { result } = renderHookWithApollo(
      () => useUpdateHomeFields(HOME_ID),
      {
        cache,
        operationMocks: [
          {
            request: { query: UpdateHomeDocument, variables: () => true },
            result: {
              data: {
                updateHome: {
                  __typename: 'ValidationError',
                  code: ErrorCode.ValidationFailed,
                  message: 'bad',
                  issues: [{ path: 'name' }],
                },
              },
            },
          },
        ],
      },
    );

    let failure: Awaited<ReturnType<typeof result.current.updateHomeFields>>;
    await act(async () => {
      failure = await result.current.updateHomeFields(
        { name: 'New Name' },
        { ...readHome(), version: 3 },
        FALLBACK,
      );
    });

    expect(failure).toBeDefined();
    expect(readHome()?.name).toBe('Old Name');
    // Said once, and never in the server's own words.
    expect(alertService.alert).toHaveBeenCalledTimes(1);
    expect(alertService.alert).not.toHaveBeenCalledWith(
      expect.anything(),
      'bad',
    );
  });

  it('clears the join-code flag through the same write', async () => {
    const update = recordMock(UpdateHomeDocument, {
      data: { updateHome: null },
    });
    const cache = seedHome();
    const { result } = renderHookWithApollo(
      () => useUpdateHomeFields(HOME_ID),
      { cache, operationMocks: [update.mock] },
    );

    await act(async () => {
      await result.current.updateHomeFields(
        { allowJoinCode: false },
        { ...readHome(), version: 3 },
        FALLBACK,
      );
    });

    expect(update.fired[0]).toMatchObject({
      input: { allowJoinCode: false },
    });
  });
});
