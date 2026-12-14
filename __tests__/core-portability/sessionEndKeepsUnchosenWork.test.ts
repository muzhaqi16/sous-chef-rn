/**
 * Only a sign-out the person chose deletes their queued writes. A password-reset
 * link ends the session without that choice; a server-ended session keeps them
 * for the next sign-in; and a sign-out that arrives while a server end is still
 * running is still the person's choice, so it drops them once that end is done.
 */
import { applyAccountSettings } from '#entities/account/accountData';
import { LoginDocument } from '#operations/auth/auth.generated';
import { UpdateUserPreferencesDocument } from '#operations/auth/user.generated';
import { authService } from '#services/authService';
import { useStore } from '#store';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { deviceClient, drainQueue } from '#/test-utils/builders/deviceClient';
import { EdgeServer } from '#/test-utils/builders/edgeServer';

const SIGN_IN = { email: 'chef@example.com', password: 'Kitchen42x' };

/** An access token the refresh scheduler can read, expiring in an hour. */
const ACCESS_TOKEN = [
  'e30',
  Buffer.from(
    JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 }),
  ).toString('base64url'),
  'signature',
].join('.');

/**
 * Loses the first change of settings in transit and saves every later one, and
 * signs the same account in again; a stated currency asks no default of it.
 */
const answering = () =>
  new EdgeServer()
    .fails(
      UpdateUserPreferencesDocument,
      new NetworkRequestError('Network request failed'),
      { times: 1 },
    )
    .answers(UpdateUserPreferencesDocument, {
      updateSettings: {
        __typename: 'UpdateSettingsPayload',
        userSettings: { id: 'settings-1', user: { id: 'user-1' } },
      },
    })
    .answers(LoginDocument, {
      login: {
        __typename: 'AuthPayload',
        session: { accessToken: ACCESS_TOKEN, refreshToken: 'refresh-token' },
        user: {
          __typename: 'User',
          id: 'user-1',
          email: SIGN_IN.email,
          isEmailVerified: true,
          isOnboarded: true,
          settings: { preferredCurrency: 'USD' },
        },
      },
    });

/** Signed in, with a settings change the transport lost waiting to be sent. */
async function signedInWithWaitingWrite(): Promise<EdgeServer> {
  const server = answering();
  const client = deviceClient({ server });
  await authService.login(SIGN_IN);
  await applyAccountSettings(
    client,
    { isTutorialsEnabled: false },
    { fallback: '', present: 'none' },
  );
  return server;
}

/** The same account signs in again; what its queue kept is sent. */
async function signsBackIn(server: EdgeServer) {
  await authService.login(SIGN_IN);
  await drainQueue();
  const [lost, ...sentSince] = server.requestsFor(
    UpdateUserPreferencesDocument,
  );
  return { lost, sentSince };
}

it("ends the session for a reset link and keeps the account's queued writes", async () => {
  const server = await signedInWithWaitingWrite();

  await authService.logout({
    keepBiometricCredentials: true,
    keepQueuedWrites: true,
  });

  expect(useStore.getState().user).toBeNull();
  expect(useStore.getState().navigationState).toBe('auth');
  const { lost, sentSince } = await signsBackIn(server);
  expect(sentSince).toEqual([lost]);
});

it('keeps queued writes through a session end the server started', async () => {
  const server = await signedInWithWaitingWrite();

  await useStore.getState().endSession('refresh_rejected');

  expect(useStore.getState().user).toBeNull();
  const { lost, sentSince } = await signsBackIn(server);
  expect(sentSince).toEqual([lost]);
});

it('drops queued writes for a sign-out that joins a running server end', async () => {
  const server = await signedInWithWaitingWrite();

  const serverEnd = useStore.getState().endSession('refresh_rejected');
  await authService.logout();
  await serverEnd;

  expect(useStore.getState().user).toBeNull();
  expect(useStore.getState().navigationState).toBe('auth');
  const { sentSince } = await signsBackIn(server);
  expect(sentSince).toEqual([]);
});
