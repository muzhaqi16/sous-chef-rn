/**
 * A host that registers no session steps — the web app — signs out through the
 * same core, and nothing of the session survives it: tokens, what the client
 * read, queued writes and session-scoped stores. In node, with every React
 * Native package unloadable, so the sign-out also needs nothing from a device.
 */
import { applyAccountSettings } from '#entities/account/accountData';
import { useNotificationStore } from '#features/notifications/store/notificationStore';
import { RecipeMissingIngredientsDocument } from '#features/recipes/hooks/useRecipeMissingIngredients.generated';
import { LoginDocument } from '#operations/auth/auth.generated';
import { UpdateUserPreferencesDocument } from '#operations/auth/user.generated';
import { requirePlatform } from '#platform/install';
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
 * Signs the account in, answers a recipe's missing ingredients, and loses the
 * first change of settings in transit; a stated currency asks no default.
 */
const answering = () =>
  new EdgeServer()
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
    })
    .answers(RecipeMissingIngredientsDocument, {
      recipe: {
        id: 'r1',
        missingIngredientsConnection: { edges: [{ node: { id: 'flour' } }] },
      },
    })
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
    });

const readMissing = (client: ReturnType<typeof deviceClient>) =>
  client.query({
    query: RecipeMissingIngredientsDocument,
    variables: { id: 'r1' },
    fetchPolicy: 'cache-first',
  });

it('leaves no tokens, read answers, queued writes or session-scoped state', async () => {
  const server = answering();
  const client = deviceClient({ server });
  await authService.login(SIGN_IN);
  useStore.getState().setHomeAndPantry('home-1', 'pantry-1');
  await readMissing(client);
  await applyAccountSettings(
    client,
    { isTutorialsEnabled: false },
    { fallback: '', present: 'none' },
  );
  useNotificationStore.getState().noteOpenedFromPush('n-1');

  // Each one held, so an assertion below cannot pass on an empty start.
  expect(useStore.getState().selectedHomeId).toBe('home-1');
  await expect(
    requirePlatform('secureStore').loadSessionTokens(),
  ).resolves.toMatchObject({ status: 'ok' });
  expect(useNotificationStore.getState().openedFromPush).toBe('n-1');

  await authService.logout();

  const after = useStore.getState();
  expect(after.user).toBeNull();
  expect(after.accessToken).toBeNull();
  expect(after.refreshToken).toBeNull();
  expect(after.selectedHomeId).toBeNull();
  expect(after.navigationState).toBe('auth');
  await expect(
    requirePlatform('secureStore').loadSessionTokens(),
  ).resolves.toEqual({ status: 'absent' });
  expect(useNotificationStore.getState().openedFromPush).toBeNull();
  // What was read is asked of the server again.
  await readMissing(client);
  expect(server.requestsFor(RecipeMissingIngredientsDocument)).toHaveLength(2);
  // The same account signing in again finds no change waiting to be sent.
  await authService.login(SIGN_IN);
  await drainQueue();
  expect(server.requestsFor(UpdateUserPreferencesDocument)).toHaveLength(1);
});
