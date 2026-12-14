import { act } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { VerifyEmailDocument } from '#operations/auth/auth.generated';
import { useVerifyEmail, type VerifyEmailOutcome } from '../useVerifyEmail';

/** The server verifies whatever it is sent, for `userId`'s account. */
const verifying = (userId = 'u1') =>
  new EdgeServer().answers(VerifyEmailDocument, {
    verifyEmail: {
      __typename: 'VerifyEmailPayload',
      user: { __typename: 'User', id: userId },
    },
  });

async function verify(
  server: EdgeServer,
  code: string,
  email?: string,
): Promise<VerifyEmailOutcome> {
  const { result } = renderHookOnDevice(() => useVerifyEmail(), {
    link: server.link,
  });
  let outcome: VerifyEmailOutcome = { status: 'failed', body: '' };
  await act(async () => {
    outcome = await result.current.verifyEmail(code, email);
  });
  return outcome;
}

describe('useVerifyEmail', () => {
  it('sends the address alongside a 6-digit code', async () => {
    // The server matches a code against ONE account's pending verification,
    // so a code with no address is refused outright.
    const server = verifying();

    await verify(server, '123456', 'ada@example.com');

    expect(server.requestsFor(VerifyEmailDocument)).toEqual([
      { input: { code: '123456', email: 'ada@example.com' } },
    ]);
  });

  it('sends a link token without one', async () => {
    // The emailed link's token carries its own identity.
    const server = verifying();

    await verify(server, 'a-long-opaque-link-token');

    expect(server.requestsFor(VerifyEmailDocument)).toEqual([
      { input: { code: 'a-long-opaque-link-token' } },
    ]);
  });

  it('names the account the code verified', async () => {
    // A link can belong to another account than the one signed in here.
    expect(await verify(verifying('account-b'), 'link-token')).toEqual({
      status: 'verified',
      userId: 'account-b',
    });
  });
});
