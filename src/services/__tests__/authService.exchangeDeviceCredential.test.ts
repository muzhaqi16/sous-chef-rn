// `authService.exchangeDeviceCredential` answers what the exchange did, one
// outcome per way it can end, so the device decides what to keep from that
// answer alone. Answered by a fake API through the app's own client.

import { deviceClient } from '#/test-utils/builders/deviceClient';
import { EdgeServer, type AnswerOf } from '#/test-utils/builders/edgeServer';
import { ErrorCode, TopLevelErrorCode } from '#graphql/generated/schemaTypes';
import { ExchangeDeviceCredentialDocument } from '#operations/auth/auth.generated';
import { authService } from '#services/authService';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { resetSessionEndingGate, whileSessionEnds } from '#store/sessionEnding';

const USER_ID = 'user-1';

const SESSION: AnswerOf<typeof ExchangeDeviceCredentialDocument> = {
  exchangeDeviceCredential: {
    __typename: 'DeviceCredentialSessionPayload',
    session: { accessToken: 'access', refreshToken: 'refresh' },
    user: {
      __typename: 'User',
      id: USER_ID,
      email: 'chef@example.com',
      isEmailVerified: true,
      isOnboarded: true,
      settings: { preferredCurrency: 'USD' },
    },
  },
};

const refusal = (
  code: ErrorCode,
): AnswerOf<typeof ExchangeDeviceCredentialDocument> => ({
  exchangeDeviceCredential: {
    __typename: 'AuthenticationError',
    code,
    message: 'refused',
  },
});

let server: EdgeServer;

const exchange = () =>
  authService.exchangeDeviceCredential('dc1:secret', 'device-1');

beforeEach(() => {
  jest.clearAllMocks();
  resetSessionEndingGate();
  useStore.getState().clearAuth();
  useStore.setState({ navigationState: 'auth' });
  server = new EdgeServer();
  deviceClient({ server });
});

describe('authService.exchangeDeviceCredential', () => {
  it('signs in with the session the server opened', async () => {
    server.answers(ExchangeDeviceCredentialDocument, SESSION);

    await expect(exchange()).resolves.toEqual({ status: 'signedIn' });
    expect(useStore.getState().user?.id).toBe(USER_ID);
    expect(useStore.getState().accessToken).toBe('access');
    expect(server.requestsFor(ExchangeDeviceCredentialDocument)).toEqual([
      { input: { credential: 'dc1:secret', deviceId: 'device-1' } },
    ]);
  });

  it('discards a sign-in that lands while a session ends', async () => {
    server
      .answers(ExchangeDeviceCredentialDocument, SESSION)
      .holds(ExchangeDeviceCredentialDocument);
    const exchanged = exchange();
    await server.receives(ExchangeDeviceCredentialDocument);

    // A session end starts while the answer is on its way.
    const outcome = await whileSessionEnds(async () => {
      await server.release(ExchangeDeviceCredentialDocument);
      return exchanged;
    });

    expect(outcome).toEqual({ status: 'discarded' });
    expect(useStore.getState().user).toBeNull();
    expect(useStore.getState().navigationState).toBe('auth');
  });

  it('calls the credential dead only when the server says so', async () => {
    server.answers(
      ExchangeDeviceCredentialDocument,
      refusal(ErrorCode.AuthDeviceCredentialInvalid),
    );

    await expect(exchange()).resolves.toEqual({ status: 'dead' });
    expect(toastService.error).toHaveBeenCalled();
  });

  it('reports any other refusal as refused, with the credential kept', async () => {
    server.answers(
      ExchangeDeviceCredentialDocument,
      refusal(ErrorCode.AuthCredentialsInvalid),
    );

    await expect(exchange()).resolves.toEqual({ status: 'refused' });
  });

  it('reports a request that never arrived as unreachable', async () => {
    server.fails(
      ExchangeDeviceCredentialDocument,
      new Error('Network request failed'),
    );

    await expect(exchange()).resolves.toEqual({ status: 'unreachable' });
  });

  it('carries the server’s own deadline on a rate limit', async () => {
    server.fails(ExchangeDeviceCredentialDocument, {
      message: 'refused',
      extensions: {
        code: TopLevelErrorCode.OperationRateLimited,
        retryAfter: 90,
      },
    });

    await expect(exchange()).resolves.toEqual({
      status: 'failed',
      retryAfterMs: 90_000,
    });
  });
});
