// Mock other dependencies that authLink imports
jest.mock('#config/env', () => ({
  env: { API_KEY: 'test-api-key' },
}));
import { ApolloClient, ApolloLink, InMemoryCache, gql } from '@apollo/client';
import { APOLLO_DEFAULT_OPTIONS } from '#apollo/defaultOptions';
import { Observable, of } from 'rxjs';
import { authLink } from '../authLink';
import { proactiveTokenRefresh } from '../refreshToken';
import * as deviceIdentity from '#services/auth/deviceId';
import { useStore } from '#store';
import { isRecord } from '#utils/isRecord';
import { withDeadline } from '#/test-utils/cacheWaits';
import { resetSessionEndingGate, whileSessionEnds } from '#store/sessionEnding';
import {
  LoginDocument,
  RefreshTokenDocument,
  RegisterDocument,
} from '#operations/auth/auth.generated';
import { UpdateDeviceDocument } from '#operations/auth/device.generated';
import { HomeInviteSurfaceDocument } from '#features/home/components/useHomeInviteSurface.generated';
import { MealPlanFiguresDocument } from '#features/mealPlan/hooks/useMealPlanFigures.generated';
import { NotificationDetailDocument } from '#features/notifications/hooks/useNotificationDetail.generated';
import { GetPantryItemDocument } from '#features/pantry/screens/usePantryItemDetailData.generated';
import { GetRecipeDocument } from '#features/recipes/graphql/recipe.generated';
import { MyFeatureFlagsDocument } from '#operations/user/featureFlags.generated';
import { operationNameOf } from '#apollo/utils/documentOperation';
import type { DocumentNode } from 'graphql';

const mockedProactiveRefresh = jest.mocked(proactiveTokenRefresh);

/** Holds a session end open, as a sign-out does while it runs. */
const sessionEnding = () => {
  void whileSessionEnds(() => new Promise<void>(() => undefined));
};

const REFRESH_BUFFER_MS = 5 * 60 * 1000;

/**
 * A real, decodable JWT — `authLink` runs the actual `jwt-decode` against it,
 * so the expiry arithmetic under test is the shipped one rather than a copy
 * of it written in this file.
 */
const makeToken = (expiresInSeconds: number): string => {
  const encode = (part: object) =>
    Buffer.from(JSON.stringify(part)).toString('base64url');
  return [
    encode({ alg: 'HS256', typ: 'JWT' }),
    encode({ exp: Math.floor(Date.now() / 1000) + expiresInSeconds }),
    'signature',
  ].join('.');
};

// ApolloLink.execute needs a client on its context; the canned link below
// terminates the chain, so this one never reaches the network.
const client = new ApolloClient({
  cache: new InMemoryCache(),
  link: ApolloLink.empty(),
  // Same defaults as the app, so a test client cannot behave differently
  // from production (notably `errorPolicy: 'all'`).
  defaultOptions: APOLLO_DEFAULT_OPTIONS,
});

type Headers = Record<string, string>;

/**
 * Drives one operation through `authLink` and resolves with the headers the
 * downstream link was handed — the link's entire observable output.
 */
const run = (
  document: DocumentNode,
  context: Record<string, unknown> = {},
): Promise<Headers> =>
  new Promise((resolve, reject) => {
    let headers: Headers = {};
    const downstream = new ApolloLink(
      operation =>
        new Observable(observer => {
          const { headers: sent } = operation.getContext();
          headers = isRecord(sent)
            ? Object.fromEntries(
                Object.entries(sent).map(([key, value]) => [
                  key,
                  String(value),
                ]),
              )
            : {};
          observer.next({ data: null });
          observer.complete();
        }),
    );

    ApolloLink.execute(
      ApolloLink.from([authLink, downstream]),
      { query: document, variables: {}, context },
      { client },
    ).subscribe({
      error: reject,
      complete: () => resolve(headers),
    });
  });

/** Drives an operation expected to fail, resolving with the error it produced. */
const runExpectingError = (document: DocumentNode): Promise<Error> =>
  new Promise((resolve, reject) => {
    ApolloLink.execute(
      ApolloLink.from([authLink, new ApolloLink(() => of({ data: null }))]),
      { query: document, variables: {} },
      { client },
    ).subscribe({
      error: resolve,
      complete: () => reject(new Error('expected the operation to error')),
    });
  });

describe('authLink', () => {
  let thisDevice: string | null = null;

  beforeAll(async () => {
    thisDevice = await deviceIdentity.ensureDeviceId();
  });

  beforeEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
    resetSessionEndingGate();
    useStore.setState({
      accessToken: null,
      refreshToken: null,
      isOnline: true,
      needsTokenRefresh: false,
    });
    mockedProactiveRefresh.mockResolvedValue('new-token');
  });

  afterEach(() => {
    resetSessionEndingGate();
  });

  describe('headers', () => {
    it('sends the API key and device ID on every request', async () => {
      const headers = await run(GetPantryItemDocument);

      expect(headers['x-api-key']).toBe('test-api-key');
      expect(headers['x-device-id']).toBe(thisDevice);
    });

    it('names the write, the same on a first send and a replay', async () => {
      const first = await run(UpdateDeviceDocument, {
        pendingWriteId: 'write-1',
      });
      const replay = await run(UpdateDeviceDocument, {
        pendingWriteId: 'write-1',
      });

      expect(first['idempotency-key']).toBe('"write-1"');
      expect(replay['idempotency-key']).toBe('"write-1"');
    });

    it('keys every write, one with no pending write too, each apart', async () => {
      const first = await run(UpdateDeviceDocument);
      const second = await run(UpdateDeviceDocument);

      expect(first['idempotency-key']).toMatch(/^"[\w-]{1,64}"$/);
      expect(second['idempotency-key']).toMatch(/^"[\w-]{1,64}"$/);
      expect(second['idempotency-key']).not.toBe(first['idempotency-key']);
    });

    it('sends a write again under the key its first send went under', async () => {
      const headers = await run(UpdateDeviceDocument, {
        idempotencyKey: 'sent-before',
      });

      expect(headers['idempotency-key']).toBe('"sent-before"');
    });

    it('sends no idempotency key on a read', async () => {
      const headers = await run(GetPantryItemDocument, {
        pendingWriteId: 'write-1',
      });

      expect(headers).not.toHaveProperty('idempotency-key');
    });

    // Storage has not opened yet. The header is omitted rather than filled with
    // a freshly generated value, which the server would read as a NEW device on
    // every launch; absent is not an error, it is an unattributed request.
    it('omits the device id when storage has not opened', async () => {
      jest.spyOn(deviceIdentity, 'getDeviceId').mockReturnValueOnce(null);

      const headers = await run(GetPantryItemDocument);

      expect(headers).not.toHaveProperty('x-device-id');
      expect(headers['x-api-key']).toBe('test-api-key');
    });

    it('attaches the bearer token when one is held', async () => {
      useStore.setState({ accessToken: makeToken(3600) });

      const headers = await run(GetPantryItemDocument);

      expect(headers.authorization).toBe(
        `Bearer ${useStore.getState().accessToken}`,
      );
    });

    // The post-sign-in gate runs before the new pair is stored.
    it("sends a sign-in's own token while none is stored", async () => {
      const signInToken = makeToken(3600);

      const headers = await run(GetPantryItemDocument, { signInToken });

      expect(headers.authorization).toBe(`Bearer ${signInToken}`);
    });

    it('never lets a sign-in token outrank the stored one', async () => {
      useStore.setState({ accessToken: makeToken(3600) });

      const headers = await run(GetPantryItemDocument, {
        signInToken: makeToken(7200),
      });

      expect(headers.authorization).toBe(
        `Bearer ${useStore.getState().accessToken}`,
      );
    });

    it('omits the authorization header when no token is held', async () => {
      const headers = await run(GetPantryItemDocument);

      expect(headers).not.toHaveProperty('authorization');
      // The unauthenticated request still identifies the client.
      expect(headers['x-api-key']).toBe('test-api-key');
    });

    it.each(
      [RefreshTokenDocument, LoginDocument, RegisterDocument].map(
        (document): [string, DocumentNode] => [
          operationNameOf(document),
          document,
        ],
      ),
    )(
      'omits the authorization header on the public operation %s',
      async (_name, document) => {
        useStore.setState({ accessToken: makeToken(3600) });

        const headers = await run(document);

        expect(headers).not.toHaveProperty('authorization');
        expect(headers['x-api-key']).toBe('test-api-key');
        expect(headers['x-device-id']).toBe(thisDevice);
      },
    );

    it('treats operation names as exact, not as prefixes', async () => {
      // 'LoginHistory' merely starts with a public operation name; it is a
      // normal authenticated query and must carry the token.
      useStore.setState({ accessToken: makeToken(3600) });

      const headers = await run(gql`
        query LoginHistory {
          me {
            id
          }
        }
      `);

      expect(headers.authorization).toBe(
        `Bearer ${useStore.getState().accessToken}`,
      );
    });
  });

  describe('logout in progress', () => {
    it('cancels the operation instead of sending it', async () => {
      sessionEnding();

      const error = await runExpectingError(GetPantryItemDocument);

      expect(error.message).toContain('Operation cancelled');
    });

    // The refresh is the one call a session end must still make.
    it('lets a token refresh through, and nothing else', async () => {
      sessionEnding();

      await expect(run(RefreshTokenDocument)).resolves.toBeDefined();
      expect(
        (await runExpectingError(GetPantryItemDocument)).message,
      ).toContain('Operation cancelled');
    });

    // The sign-out's own device delete dispatches before the gate closes and
    // resolves after it; without the opt-in the logout cancels its own cleanup.
    it('lets a call opted in with allowDuringLogout through', async () => {
      sessionEnding();
      useStore.setState({ accessToken: makeToken(3600) });

      const headers = await run(UpdateDeviceDocument, {
        allowDuringLogout: true,
      });

      expect(headers.authorization).toBe(
        `Bearer ${useStore.getState().accessToken}`,
      );
    });

    // Rotating here would write a fresh pair into the store and Keychain right
    // after resetStore cleared them, re-arming the session being ended.
    it('never rotates a token for an opted-in call', async () => {
      sessionEnding();
      useStore.setState({ accessToken: makeToken(120) }); // inside the 5-minute buffer

      await run(UpdateDeviceDocument, { allowDuringLogout: true });

      expect(mockedProactiveRefresh).not.toHaveBeenCalled();
    });
  });

  describe('a token approaching expiry, while online', () => {
    it('fires a server refresh', async () => {
      useStore.setState({ accessToken: makeToken(120) }); // inside the 5-minute buffer

      await run(GetPantryItemDocument);

      expect(mockedProactiveRefresh).toHaveBeenCalled();
      expect(useStore.getState().needsTokenRefresh).toBe(false);
    });

    it('does not block the request on that refresh completing', async () => {
      // The refresh never settles. The token is still valid for the rest of the
      // buffer window, so the request must go out immediately carrying it —
      // awaiting here stalls every concurrent request behind one slow refresh.
      // A deadline keeps the regression a fast, named failure rather than a
      // suite timeout: the request takes no timer to go out.
      mockedProactiveRefresh.mockReturnValue(new Promise(() => {}));
      useStore.setState({ accessToken: makeToken(120) });

      let outcome: Headers = {};
      await withDeadline(
        done => {
          void run(GetPantryItemDocument).then(headers => {
            outcome = headers;
            done();
          });
          return () => undefined;
        },
        () => 'the request waited on the refresh',
        1000,
      );

      expect(outcome.authorization).toBe(
        `Bearer ${useStore.getState().accessToken}`,
      );
    });

    it('sends the token it currently holds, not one the refresh will produce', async () => {
      const current = makeToken(120);
      useStore.setState({ accessToken: current });

      const headers = await run(GetPantryItemDocument);

      expect(headers.authorization).toBe(`Bearer ${current}`);
      expect(headers.authorization).not.toContain('new-token');
    });
  });

  describe('a token approaching expiry, while offline', () => {
    beforeEach(() => {
      useStore.setState({ isOnline: false });
    });

    it('defers the refresh rather than attempting one', async () => {
      useStore.setState({ accessToken: makeToken(120) });

      await run(GetPantryItemDocument);

      expect(useStore.getState().needsTokenRefresh).toBe(true);
      expect(mockedProactiveRefresh).not.toHaveBeenCalled();
    });

    it('still sends the expiring token so a cached read can proceed', async () => {
      useStore.setState({ accessToken: makeToken(120) });

      const headers = await run(GetPantryItemDocument);

      expect(headers.authorization).toBe(
        `Bearer ${useStore.getState().accessToken}`,
      );
    });

    // The failure mode this whole path exists to prevent: an expiring token
    // while offline must never be read as a dead session. Only a
    // server-confirmed 401 (handled in refreshToken.ts) may end one.
    it.each([
      ['expiring', 120],
      ['already expired', -60],
    ])('never invalidates the session for an %s token', async (_case, ttl) => {
      useStore.setState({ accessToken: makeToken(ttl) });

      await run(GetPantryItemDocument);

      expect(useStore.getState().accessToken).not.toBeNull();
    });

    it('never invalidates the session for an undecodable token', async () => {
      useStore.setState({ accessToken: 'not-a-jwt' });

      await run(GetPantryItemDocument);

      expect(useStore.getState().accessToken).not.toBeNull();
    });
  });

  describe('token expiry classification', () => {
    it('leaves a token outside the buffer alone', async () => {
      useStore.setState({ accessToken: makeToken(3600) });

      await run(GetPantryItemDocument);

      expect(mockedProactiveRefresh).not.toHaveBeenCalled();
      expect(useStore.getState().needsTokenRefresh).toBe(false);
    });

    it('leaves a token just outside the buffer alone', async () => {
      useStore.setState({
        accessToken: makeToken(REFRESH_BUFFER_MS / 1000 + 60),
      });

      await run(GetPantryItemDocument);

      expect(mockedProactiveRefresh).not.toHaveBeenCalled();
    });

    it('refreshes a token just inside the buffer', async () => {
      useStore.setState({
        accessToken: makeToken(REFRESH_BUFFER_MS / 1000 - 60),
      });

      await run(GetPantryItemDocument);

      expect(mockedProactiveRefresh).toHaveBeenCalled();
    });

    it('refreshes an already-expired token', async () => {
      useStore.setState({ accessToken: makeToken(-60) });

      await run(GetPantryItemDocument);

      expect(mockedProactiveRefresh).toHaveBeenCalled();
    });

    it('treats an undecodable token as expiring', async () => {
      useStore.setState({ accessToken: 'not-a-jwt' });

      await run(GetPantryItemDocument);

      expect(mockedProactiveRefresh).toHaveBeenCalled();
    });

    it('does not attempt a refresh when there is no token at all', async () => {
      await run(GetPantryItemDocument);

      expect(mockedProactiveRefresh).not.toHaveBeenCalled();
      expect(useStore.getState().needsTokenRefresh).toBe(false);
    });
  });

  describe('a token that has already expired, while online', () => {
    it('sends the refreshed token, never the dead one', async () => {
      const expired = makeToken(-60);
      useStore.setState({ accessToken: expired });
      mockedProactiveRefresh.mockResolvedValue('rotated-token');

      const headers = await run(GetPantryItemDocument);

      expect(headers.authorization).toBe('Bearer rotated-token');
      expect(headers.authorization).not.toContain(expired);
    });

    it('holds the request until the refresh settles', async () => {
      let releaseRefresh: (token: string) => void = () => {};
      mockedProactiveRefresh.mockReturnValue(
        new Promise<string>(resolve => {
          releaseRefresh = resolve;
        }),
      );
      useStore.setState({ accessToken: makeToken(-60) });

      const inFlight = run(GetPantryItemDocument);
      let settled = false;
      void inFlight.then(() => {
        settled = true;
      });
      // Drain the microtask queue. A fire-and-forget link would have sent the
      // request — on the dead token — by this point.
      await new Promise(resolve => setImmediate(resolve));
      expect(settled).toBe(false);

      releaseRefresh('rotated-token');
      expect((await inFlight).authorization).toBe('Bearer rotated-token');
    });

    it('never lets a concurrent batch go out on the dead token', async () => {
      const expired = makeToken(-60);
      useStore.setState({ accessToken: expired });
      mockedProactiveRefresh.mockResolvedValue('rotated-token');

      const batch = await Promise.all(
        [
          GetPantryItemDocument,
          MyFeatureFlagsDocument,
          GetRecipeDocument,
          NotificationDetailDocument,
          HomeInviteSurfaceDocument,
          MealPlanFiguresDocument,
        ].map(document => run(document)),
      );

      // The reported production signature: six concurrent requests carrying the
      // same expired JWT, each drawing its own 401 and its own rotation.
      expect(batch.map(headers => headers.authorization)).toEqual(
        Array(6).fill('Bearer rotated-token'),
      );
    });

    it('falls back to the held token when the refresh cannot complete', async () => {
      // An offline or refused refresh resolves null. Sending nothing would turn
      // a recoverable expiry into an unauthenticated request; the reactive 401
      // path is what decides whether the session is actually over.
      const expired = makeToken(-60);
      useStore.setState({ accessToken: expired });
      mockedProactiveRefresh.mockResolvedValue(null);

      const headers = await run(GetPantryItemDocument);

      expect(headers.authorization).toBe(`Bearer ${expired}`);
      expect(useStore.getState().accessToken).not.toBeNull();
    });

    it('falls back to the held token when the refresh REJECTS', async () => {
      // `?? token` only absorbs a resolved null. The single-flight JOIN branch
      // hands back the in-flight promise unwrapped, and that promise rejects on
      // every path `performTokenRefresh` throws on — a rotation lost to a flaky
      // network among them. A joiner must land here, not fail its operation.
      const expired = makeToken(-60);
      useStore.setState({ accessToken: expired });
      mockedProactiveRefresh.mockRejectedValue(new Error('Refresh failed'));

      const headers = await run(GetPantryItemDocument);

      expect(headers.authorization).toBe(`Bearer ${expired}`);
      expect(useStore.getState().accessToken).not.toBeNull();
    });

    it('keeps a concurrent batch alive when the shared refresh rejects', async () => {
      // Five joiners behind one owner: the owner converts its own failure to
      // null, so a rejection reaching the link is by definition a joiner's.
      const expired = makeToken(-60);
      useStore.setState({ accessToken: expired });
      mockedProactiveRefresh.mockRejectedValue(new Error('Refresh failed'));

      const batch = await Promise.all(
        Array.from({ length: 6 }, () => run(GetPantryItemDocument)),
      );

      expect(batch.map(headers => headers.authorization)).toEqual(
        Array(6).fill(`Bearer ${expired}`),
      );
    });
  });
});
