import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import {
  EdgeServer,
  renderHookOnDevice,
  type AnswerOf,
} from '#/test-utils/builders/renderOnDevice';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import { isRecord } from '#utils/isRecord';
import { toastService } from '#services/toastService';
import { UpdateDietarySharingDocument } from '../useDietarySharing.generated';
import { useDietarySharing } from '../useDietarySharing';

/**
 * The answer that applies a toggle: the person's own membership in `homeId`,
 * whole as the builder seeds it, at `version`.
 */
const applied = (
  homeId: string,
  shared: boolean,
  version = 2,
): AnswerOf<typeof UpdateDietarySharingDocument> => ({
  updateDietarySharing: {
    __typename: 'UpdateDietarySharingPayload',
    membership: {
      id: `member-${homeId}`,
      version,
      homeId,
      userId: 'user-1',
      user: { id: 'user-1', displayName: null, profile: null },
      displayName: null,
      role: 'OWNER',
      status: 'ACTIVE',
      canManageHome: true,
      canViewPantry: true,
      canEditPantry: true,
      canAddItems: true,
      canRemoveItems: true,
      canInviteOthers: true,
      sharesDietaryNeeds: shared,
    },
  },
});

const sharedOf = (
  homes: ReturnType<typeof useDietarySharing>['homes'],
  id: string,
) => homes.find(home => home.id === id)?.shared;

/** The hook over two homes, home-2 already shared; the server as `server`. */
async function renderSharing(server = new EdgeServer()) {
  const rendered = renderHookOnDevice(() => useDietarySharing(), {
    seed: [
      anAccount({ id: 'user-1' }),
      aHome({ id: 'home-1', name: 'Test Home' }),
      aHome({ id: 'home-2', name: 'Beach House', sharesDietaryNeeds: true }),
    ],
    link: server.link,
  });
  await drainTimers();
  expect(rendered.result.current.homes).toHaveLength(2);
  return { ...rendered, server };
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('useDietarySharing', () => {
  it('lists each home with the person’s own switch', async () => {
    const { result } = await renderSharing();

    expect(result.current.homes).toEqual(
      expect.arrayContaining([
        { id: 'home-1', name: 'Test Home', shared: false },
        { id: 'home-2', name: 'Beach House', shared: true },
      ]),
    );
  });

  it('flips the switch before the server answers, and sends the home', async () => {
    const { result, server } = await renderSharing(
      new EdgeServer()
        .holds(UpdateDietarySharingDocument)
        .answers(UpdateDietarySharingDocument, applied('home-1', true)),
    );

    let settled: Promise<void> | undefined;
    act(() => {
      settled = result.current.setShared('home-1', true);
    });
    await server.receives(UpdateDietarySharingDocument);

    expect(sharedOf(result.current.homes, 'home-1')).toBe(true);
    expect(server.requestsFor(UpdateDietarySharingDocument)).toEqual([
      {
        input: {
          homeId: 'home-1',
          shared: true,
          idempotencyKey: expect.any(String),
        },
      },
    ]);
    await server.release(UpdateDietarySharingDocument);
    await drained(() => settled);
    expect(sharedOf(result.current.homes, 'home-1')).toBe(true);
  });

  it('keeps the switch when the write queues offline', async () => {
    // What the offline queue resolves a held write with: no payload.
    const { result } = await renderSharing(
      new EdgeServer().answers(UpdateDietarySharingDocument, {
        updateDietarySharing: null,
      }),
    );

    await drained(() => result.current.setShared('home-2', false));

    expect(sharedOf(result.current.homes, 'home-2')).toBe(false);
  });

  it('shows the server’s state and says why when the home refuses', async () => {
    const toast = jest.spyOn(toastService, 'error').mockImplementation();
    const { result } = await renderSharing(
      new EdgeServer().answers(UpdateDietarySharingDocument, {
        updateDietarySharing: {
          __typename: 'ForbiddenError',
          code: 'HOME_ACCESS_DENIED',
          disposition: 'FAIL',
          message: 'Not a member',
        },
      }),
    );

    await drained(() => result.current.setShared('home-1', true));

    expect(sharedOf(result.current.homes, 'home-1')).toBe(false);
    expect(toast).toHaveBeenCalledTimes(1);
  });

  // Off, on, off: the first toggle's refusal lands after the third was taken.
  // Flipping the refused value back would turn the switch on over the
  // server's off.
  it('never undoes a later toggle when an earlier one is refused last', async () => {
    jest.spyOn(toastService, 'error').mockImplementation();
    // Each toggle the server applies moves the row one version on.
    let version = 1;
    const { result, server } = await renderSharing(
      new EdgeServer()
        .holds(UpdateDietarySharingDocument, { times: 1 })
        .answersFrom(UpdateDietarySharingDocument, ({ input }) =>
          applied(
            'home-2',
            isRecord(input) && input.shared === true,
            ++version,
          ),
        ),
    );

    let first: Promise<void> | undefined;
    act(() => {
      first = result.current.setShared('home-2', false);
    });
    await server.receives(UpdateDietarySharingDocument);
    await drained(() => result.current.setShared('home-2', true));
    await drained(() => result.current.setShared('home-2', false));
    // The held first toggle is answered last, refused.
    server.answers(UpdateDietarySharingDocument, {
      updateDietarySharing: {
        __typename: 'ConflictError',
        code: 'CONFLICT',
        disposition: 'FAIL',
        message: 'busy',
      },
    });
    await server.release(UpdateDietarySharingDocument);
    await drained(() => first);

    expect(sharedOf(result.current.homes, 'home-2')).toBe(false);
  });
});
