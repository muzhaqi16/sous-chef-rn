import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { CompleteOnboardingDocument } from '#operations/auth/user.generated';
import { useCompleteOnboarding } from '../useCompleteOnboarding';

// Onboarding has to finish with no network: a queued write is done.
const queueing = () =>
  new EdgeServer().answers(CompleteOnboardingDocument, {
    completeOnboarding: null,
  });

async function complete(server: EdgeServer, userId: string | undefined) {
  const { result } = renderHookOnDevice(() => useCompleteOnboarding(userId), {
    seed: [anAccount({ id: 'user-1' })],
    link: server.link,
  });
  let done = false;
  await act(async () => {
    done = await result.current.completeOnboarding();
  });
  return done;
}

describe('completing onboarding', () => {
  it('is done once the write is queued', async () => {
    const server = queueing();

    expect(await complete(server, 'user-1')).toBe(true);
    expect(server.requestsFor(CompleteOnboardingDocument)).toEqual([{}]);
  });

  it('is not done when the server refuses', async () => {
    const server = new EdgeServer().answers(CompleteOnboardingDocument, {
      completeOnboarding: {
        __typename: 'ForbiddenError',
        code: 'FORBIDDEN',
        message: 'nope',
      },
    });

    expect(await complete(server, 'user-1')).toBe(false);
  });

  it('still sends with no user id to write against', async () => {
    const server = queueing();

    expect(await complete(server, undefined)).toBe(true);
    expect(server.requestsFor(CompleteOnboardingDocument)).toHaveLength(1);
  });
});
