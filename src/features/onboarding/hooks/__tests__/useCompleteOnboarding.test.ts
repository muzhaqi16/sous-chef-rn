import { act } from '@testing-library/react-native';
import {
  recordMock,
  renderHookWithApollo,
  seedAccount,
} from '#/test-utils/apolloMockProvider';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { heldAccountRow } from '#entities/user/accountRow';
import { CompleteOnboardingDocument } from '#operations/auth/user.generated';
import { useCompleteOnboarding } from '../useCompleteOnboarding';

/**
 * Onboarding has to finish with no network: the flag is written to the
 * account's row before the mutation fires, and a QUEUED result keeps it.
 */

const USER_ID = 'user-1';

const onBoarded = () => heldAccountRow(USER_ID)?.onBoarded;

beforeEach(() => {
  openReplicaForSeeds();
  seedAccount({ id: USER_ID, onBoarded: false });
});

afterEach(() => {
  dropReplicaForSeeds();
});

describe('completing onboarding', () => {
  it("flips the account's flag and queues the write", async () => {
    // Queued: the offline queue answers with a null payload.
    const complete = recordMock(CompleteOnboardingDocument, {
      data: { completeOnboarding: null },
    });
    const { result } = renderHookWithApollo(
      () => useCompleteOnboarding(USER_ID),
      { operationMocks: [complete.mock] },
    );

    await act(async () => {
      await result.current.completeOnboarding();
    });

    expect(complete.fired).toHaveLength(1);
    // Queued is not refused, so the flag stands and the user reaches the app.
    expect(onBoarded()).toBe(true);
  });

  it('puts the flag back when the server refuses', async () => {
    const { result } = renderHookWithApollo(
      () => useCompleteOnboarding(USER_ID),
      {
        operationMocks: [
          {
            request: {
              query: CompleteOnboardingDocument,
              variables: () => true,
            },
            result: {
              data: {
                completeOnboarding: {
                  __typename: 'ForbiddenError',
                  code: 'FORBIDDEN',
                  message: 'nope',
                },
              },
            },
          },
        ],
      },
    );

    await act(async () => {
      await result.current.completeOnboarding();
    });

    expect(onBoarded()).toBe(false);
  });

  it('still fires with no user id to write against', async () => {
    const complete = recordMock(CompleteOnboardingDocument, {
      data: { completeOnboarding: null },
    });
    const { result } = renderHookWithApollo(
      () => useCompleteOnboarding(undefined),
      { operationMocks: [complete.mock] },
    );

    await act(async () => {
      await result.current.completeOnboarding();
    });

    expect(complete.fired).toHaveLength(1);
  });
});
