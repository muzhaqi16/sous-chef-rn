import { useStore } from '#store';
import { authService } from '#services/authService';
import { registerSessionHost } from '#services/auth/sessionHost';
import { resetSessionEndingGate, whileSessionEnds } from '#store/sessionEnding';
import { listensForPokes } from '#/test-utils/builders/feed';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';

const mockRenewStoredSignIn = jest.fn();

const NEW_SESSION = { accessToken: 'new-access', refreshToken: 'new-refresh' };

const signedIn = (userId: string) => {
  useStore.setState({
    user: { id: userId, email: `${userId}@example.com` },
    accessToken: 'old-access',
    refreshToken: 'old-refresh',
  } as never);
};

let server: EdgeServer;

/** The device, its feed holding the live channel open over the server's socket. */
async function onTheDevice() {
  renderHookOnDevice(() => undefined, { link: server.link, feed: true });
  await listensForPokes(server);
}

beforeAll(() => {
  registerSessionHost({
    afterSignIn: () => {},
    postSignInGate: () => Promise.resolve(null),
    forgetStoredSignIn: () => Promise.resolve(),
    renewStoredSignIn: email => mockRenewStoredSignIn(email),
    onSessionEnd: () => {},
  });
});

beforeEach(() => {
  server = new EdgeServer();
  mockRenewStoredSignIn.mockReset().mockResolvedValue('renewed');
  resetSessionEndingGate();
});

describe('authService.adoptPasswordChangeSession', () => {
  it('keeps the sender signed in on the new pair, and renews its stored sign-in', async () => {
    signedIn('u1');
    await onTheDevice();

    await expect(
      authService.adoptPasswordChangeSession(NEW_SESSION, 'u1'),
    ).resolves.toBe('renewed');

    expect(useStore.getState().refreshToken).toBe('new-refresh');
    expect(mockRenewStoredSignIn).toHaveBeenCalledWith('u1@example.com');
    // The socket was opened on a token the change revoked.
    await listensForPokes(server, 2);
    expect(server.sockets()).toEqual([
      expect.objectContaining({ token: 'old-access', open: false }),
      expect.objectContaining({ token: 'new-access', open: true }),
    ]);
  });

  // A pair minted for one account must never be stored under another.
  it('discards the pair when another account signed in during the change', async () => {
    signedIn('u2');
    await onTheDevice();

    await expect(
      authService.adoptPasswordChangeSession(NEW_SESSION, 'u1'),
    ).resolves.toBe('discarded');

    expect(useStore.getState().refreshToken).toBe('old-refresh');
    expect(mockRenewStoredSignIn).not.toHaveBeenCalled();
    expect(server.sockets()).toEqual([
      expect.objectContaining({ token: 'old-access', open: true }),
    ]);
  });

  // A session end mints nothing: the guarded writer refuses inside its scope.
  it('discards the pair when a session end is under way', async () => {
    signedIn('u1');
    await onTheDevice();

    const outcome = await whileSessionEnds(() =>
      authService.adoptPasswordChangeSession(NEW_SESSION, 'u1'),
    );

    expect(outcome).toBe('discarded');
    expect(useStore.getState().refreshToken).toBe('old-refresh');
    expect(mockRenewStoredSignIn).not.toHaveBeenCalled();
    // A re-dial here would reopen the socket the teardown drops.
    expect(server.sockets()).toEqual([
      expect.objectContaining({ token: 'old-access', open: true }),
    ]);
  });
});
