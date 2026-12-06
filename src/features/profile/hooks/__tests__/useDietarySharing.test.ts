import { act } from '@testing-library/react-native';
import {
  recordMock,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import { holdHomes } from '#/test-utils/fixtures/homeRows';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { ErrorCode, MembershipRole } from '#graphql/generated/schemaTypes';
import { UpdateDietarySharingDocument } from '../useDietarySharing.generated';
import { useDietarySharing } from '../useDietarySharing';

holdListsInReplica();

/** The caller's membership in `homeId`, as an answer restates it. */
const membership = (homeId: string, shared: boolean) => ({
  id: `member-${homeId}`,
  homeId,
  role: MembershipRole.Owner,
  userId: 'user-1',
  user: { id: 'user-1' },
  sharesDietaryNeeds: shared,
});

const sharedOf = (
  homes: ReturnType<typeof useDietarySharing>['homes'],
  id: string,
) => homes.find(home => home.id === id)?.shared;

async function renderSharing(
  update: ReturnType<typeof recordMock>,
  ...more: ReturnType<typeof recordMock>[]
) {
  const rendered = renderHookWithApollo(() => useDietarySharing(), {
    operationMocks: [update.mock, ...more.map(m => m.mock)],
  });
  await drainTimers();
  expect(rendered.result.current.homes).toHaveLength(2);
  return rendered;
}

beforeEach(() => {
  jest.useFakeTimers();
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'member@example.com',
      emailVerified: true,
      onBoarded: true,
    },
    isOnline: true,
    apiReachable: true,
  });
  // The homes as the server holds them: home-1 unshared, home-2 shared.
  holdHomes([
    { id: 'home-1', name: 'Test Home' },
    { id: 'home-2', name: 'Beach House', rights: { sharesDietaryNeeds: true } },
  ]);
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useDietarySharing', () => {
  it('lists each home with the caller’s own switch', async () => {
    const { result } = await renderSharing(
      recordMock(UpdateDietarySharingDocument, {}),
    );

    expect(result.current.homes).toEqual([
      { id: 'home-1', name: 'Test Home', shared: false },
      { id: 'home-2', name: 'Beach House', shared: true },
    ]);
  });

  it('flips the switch before the server answers, and sends the home', async () => {
    const update = recordMock(UpdateDietarySharingDocument, {
      held: true,
      data: {
        updateDietarySharing: {
          __typename: 'UpdateDietarySharingPayload',
          membership: membership('home-1', true),
        },
      },
    });
    const { result } = await renderSharing(update);

    let settled: Promise<void> | undefined;
    act(() => {
      settled = result.current.setShared('home-1', true);
    });

    await drainTimers();
    expect(sharedOf(result.current.homes, 'home-1')).toBe(true);
    expect(update.fired).toEqual([
      {
        input: {
          homeId: 'home-1',
          shared: true,
          idempotencyKey: expect.any(String),
        },
      },
    ]);
    update.release();
    await drained(() => settled);
    expect(sharedOf(result.current.homes, 'home-1')).toBe(true);
  });

  it('keeps the switch when the write queues offline', async () => {
    const update = recordMock(UpdateDietarySharingDocument, {
      data: { updateDietarySharing: null },
      partial: true,
    });
    const { result } = await renderSharing(update);

    await drained(() => result.current.setShared('home-2', false));

    expect(sharedOf(result.current.homes, 'home-2')).toBe(false);
  });

  it('shows the server’s state and says why when the home refuses', async () => {
    const toast = jest.spyOn(toastService, 'error').mockImplementation();
    const update = recordMock(UpdateDietarySharingDocument, {
      data: {
        updateDietarySharing: {
          __typename: 'ForbiddenError',
          code: ErrorCode.HomeAccessDenied,
          message: 'Not a member',
        },
      },
    });
    const { result } = await renderSharing(update);

    await drained(() => result.current.setShared('home-1', true));
    expect(sharedOf(result.current.homes, 'home-1')).toBe(false);
    expect(toast).toHaveBeenCalledTimes(1);
  });

  // Off, on, off: the first toggle's refusal lands after the third was taken.
  // Flipping the refused value back would turn the switch on over the
  // server's off.
  it('never undoes a later toggle when an earlier one is refused last', async () => {
    jest.spyOn(toastService, 'error').mockImplementation();
    const applied = (shared: boolean) =>
      recordMock(UpdateDietarySharingDocument, {
        maxUsageCount: 1,
        data: {
          updateDietarySharing: {
            __typename: 'UpdateDietarySharingPayload',
            membership: membership('home-2', shared),
          },
        },
      });
    const refusedLate = recordMock(UpdateDietarySharingDocument, {
      held: true,
      maxUsageCount: 1,
      data: {
        updateDietarySharing: {
          __typename: 'ConflictError',
          code: ErrorCode.Conflict,
          message: 'busy',
        },
      },
    });
    const on = applied(true);
    const off = applied(false);
    const { result } = await renderSharing(refusedLate, on, off);

    let first: Promise<void> | undefined;
    act(() => {
      first = result.current.setShared('home-2', false);
    });
    await drainTimers();
    expect(refusedLate.fired).toHaveLength(1);
    await drained(() => result.current.setShared('home-2', true));
    await drained(() => result.current.setShared('home-2', false));
    refusedLate.release();
    await drained(() => first);
    await drainTimers();
    expect(sharedOf(result.current.homes, 'home-2')).toBe(false);
  });
});
