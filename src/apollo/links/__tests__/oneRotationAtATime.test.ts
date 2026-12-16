// One rotation at a time: the HTTP refresh and the socket's handshake never
// present the same refresh token at once, over the app's client, its socket and
// a fake API.

import { anAccount } from '#/test-utils/builders/account';
import {
  DEVICE_REFRESH_TOKEN,
  deviceClient,
} from '#/test-utils/builders/deviceClient';
import { EdgeServer } from '#/test-utils/builders/edgeServer';
import { subscribeToPokes } from '#/test-utils/builders/feed';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import {
  MyDeviceCredentialsDocument,
  RefreshTokenDocument,
} from '#operations/auth/auth.generated';
import { AccountDeletionEligibilityDocument } from '#operations/auth/user.generated';
import { MyFeatureFlagsDocument } from '#operations/user/featureFlags.generated';
import { useStore } from '#store';
import {
  sessionAccessToken,
  sessionRefreshToken,
} from '#store/sessionAccessors';
import { refreshTokenNow } from '#store/tokenRefreshBridge';

/** An access token that expires in 2100, so only the server calls it stale. */
const accessToken = (name: string): string => {
  const claims = Buffer.from(JSON.stringify({ exp: 4102444800 }));
  return `e30.${claims.toString('base64url')}.${name}`;
};

const ROTATED = {
  accessToken: accessToken('rotated'),
  refreshToken: 'rotated-refresh',
};

/** The pair a handshake rotated, as its `connection_ack` carries it. */
const ACKED = {
  accessToken: accessToken('acked'),
  refreshToken: 'acked-refresh',
};

const expired = {
  message: 'Access token expired',
  extensions: { code: ErrorCode.AuthTokenExpired },
};

/** A server that rotates the session it is asked to refresh. */
const rotating = () =>
  new EdgeServer()
    .answers(RefreshTokenDocument, {
      refresh: { __typename: 'RefreshTokenPayload', session: ROTATED },
    })
    .answers(AccountDeletionEligibilityDocument, {
      accountDeletionEligibility: { canDelete: true, blockers: [] },
    })
    .answers(MyFeatureFlagsDocument, { me: { featureFlags: [] } })
    .answers(MyDeviceCredentialsDocument, { me: { deviceCredentials: [] } });

/** Every promise the client waits on has run. */
const settled = (): Promise<void> =>
  new Promise(resolve => {
    setImmediate(resolve);
  });

const signedIn = () => useStore.getState().user !== null;

describe('one rotation at a time', () => {
  it('has a socket that dials during an HTTP refresh wait for it, then present the new refresh token', async () => {
    const server = rotating().holds(RefreshTokenDocument);
    const client = deviceClient({
      seed: [anAccount()],
      server,
      refreshes: true,
    });

    const refreshed = refreshTokenNow();
    await server.receives(RefreshTokenDocument);
    subscribeToPokes(client);
    await settled();

    expect(server.sockets()).toEqual([]);

    await server.release(RefreshTokenDocument);
    await refreshed;
    await server.handshakeSent();

    expect(server.requestsFor(RefreshTokenDocument)).toEqual([
      { input: { token: DEVICE_REFRESH_TOKEN } },
    ]);
    expect(server.sockets()).toEqual([
      expect.objectContaining({
        token: ROTATED.accessToken,
        params: expect.objectContaining({
          refreshToken: ROTATED.refreshToken,
        }),
      }),
    ]);
  });

  describe('a request refused for an expired token while the handshake is unanswered', () => {
    it('waits for the acknowledgement and is sent again on the pair it rotated', async () => {
      const server = rotating()
        .holdsHandshakes()
        .fails(AccountDeletionEligibilityDocument, expired, { times: 1 });
      const client = deviceClient({
        seed: [anAccount()],
        server,
        refreshes: true,
      });
      const dialledOn = sessionAccessToken();
      subscribeToPokes(client);
      await server.handshakeSent();

      const read = client.query({
        query: AccountDeletionEligibilityDocument,
        fetchPolicy: 'network-only',
      });
      await server.receives(AccountDeletionEligibilityDocument);
      await settled();

      expect(server.requestsFor(RefreshTokenDocument)).toEqual([]);

      await server.acknowledges(ACKED);
      const { data } = await read;

      expect(data?.accountDeletionEligibility.canDelete).toBe(true);
      expect(server.tokensFor(AccountDeletionEligibilityDocument)).toEqual([
        dialledOn,
        ACKED.accessToken,
      ]);
      expect(server.requestsFor(RefreshTokenDocument)).toEqual([]);
      expect(sessionRefreshToken()).toBe(ACKED.refreshToken);
      expect(signedIn()).toBe(true);
    });

    it('refreshes over HTTP once the acknowledgement rotated nothing', async () => {
      const server = rotating()
        .holdsHandshakes()
        .fails(AccountDeletionEligibilityDocument, expired, { times: 1 });
      const client = deviceClient({
        seed: [anAccount()],
        server,
        refreshes: true,
      });
      subscribeToPokes(client);
      await server.handshakeSent();

      const read = client.query({
        query: AccountDeletionEligibilityDocument,
        fetchPolicy: 'network-only',
      });
      await server.receives(AccountDeletionEligibilityDocument);
      await settled();

      expect(server.requestsFor(RefreshTokenDocument)).toEqual([]);

      await server.acknowledges();
      await read;

      expect(server.requestsFor(RefreshTokenDocument)).toEqual([
        { input: { token: DEVICE_REFRESH_TOKEN } },
      ]);
      expect(server.tokensFor(AccountDeletionEligibilityDocument)).toEqual([
        expect.any(String),
        ROTATED.accessToken,
      ]);
      expect(signedIn()).toBe(true);
    });
  });

  it('runs one refresh for three requests refused at once, and sends each again on its token', async () => {
    const server = rotating().holds(RefreshTokenDocument);
    const reads = [
      AccountDeletionEligibilityDocument,
      MyFeatureFlagsDocument,
      MyDeviceCredentialsDocument,
    ] as const;
    for (const query of reads) server.fails(query, expired, { times: 1 });
    const client = deviceClient({
      seed: [anAccount()],
      server,
      refreshes: true,
    });

    const sent = [
      client.query({
        query: AccountDeletionEligibilityDocument,
        fetchPolicy: 'network-only',
      }),
      client.query({
        query: MyFeatureFlagsDocument,
        fetchPolicy: 'network-only',
      }),
      client.query({
        query: MyDeviceCredentialsDocument,
        fetchPolicy: 'network-only',
      }),
    ];
    for (const query of reads) await server.receives(query);
    await server.release(RefreshTokenDocument);
    await Promise.all(sent);

    expect(server.requestsFor(RefreshTokenDocument)).toHaveLength(1);
    expect(reads.map(query => server.tokensFor(query).at(-1))).toEqual([
      ROTATED.accessToken,
      ROTATED.accessToken,
      ROTATED.accessToken,
    ]);
  });
});
