// Device-lifecycle behaviors of device registration and the sign-out:
//  - A push token that materializes after the acquire timed out (null) but
//    before the refresh listener subscribed is re-checked after subscribe and
//    pushed to the server.
//  - A session end writes nothing to the device row: the server pushes only to
//    a live session bound to the device, so the refresh-token revoke ends
//    delivery. It unsubscribes the rotation listener and resets local state.
//
// The app's client sends to a fake API; the device's own services (its
// information, its notification permission, its push-token provider and its
// secure store) are its edge, and the clock paces the retries.

const mockCollect = jest.fn();
jest.mock('#native/deviceInfo', () => ({
  collectDeviceInformation: () => mockCollect(),
  validateDeviceInformation: jest.fn().mockReturnValue(true),
}));

jest.mock('#native/storage/keychain', () =>
  jest.requireActual('#/test-utils/memoryKeychain').memoryKeychainModule(),
);

import { act } from '@testing-library/react-native';
import { deviceClient } from '#/test-utils/builders/deviceClient';
import { EdgeServer, type AnswerOf } from '#/test-utils/builders/edgeServer';
import { memoryKeychain } from '#/test-utils/memoryKeychain';
import {
  osNotificationPermission,
  type OsNotificationPermission,
} from '#/test-utils/osNotificationPermission';
import { requirePlatform } from '#platform/install';
import { useStore } from '#store';
import { authService } from '#services/authService';
import { biometricService } from '#services/biometric/deviceCredential';
import { registerDeviceInBackground } from '#services/device/deviceRegistration';
import {
  noopPushTokenProvider,
  setPushTokenProvider,
  type PushTokenProvider,
} from '#services/push/pushTokenProvider';
import { registerMobileSessionHost } from '#app/mobileSessionHost';
import { logger } from '#utils/environment';
import {
  ensureDeviceId,
  getDeviceId,
  recordRegisteredLocale,
} from '#services/auth/deviceId';
import { isRecord } from '#utils/isRecord';
import {
  registerSessionTeardown,
  runSessionTeardown,
} from '#store/sessionTeardown';
import {
  ErrorCode,
  ErrorDisposition,
  type RegisterDeviceInput,
  type UpdateDeviceInput,
} from '#graphql/generated/schemaTypes';
import {
  RegisterDeviceDocument,
  UpdateDeviceDocument,
} from '#operations/auth/device.generated';
import {
  MyDeviceCredentialsDocument,
  RevokeDeviceCredentialDocument,
} from '#operations/auth/auth.generated';
import { AccountRowDocument } from '#entities/account/account.generated';

// A sign-out revokes and drops the slot through the step the app registers.
registerMobileSessionHost();

const USER = {
  id: 'u1',
  email: 'u1@example.com',
  isEmailVerified: true,
  isOnboarded: true,
};

const REGISTERED: AnswerOf<typeof RegisterDeviceDocument> = {
  registerDevice: {
    __typename: 'RegisterDevicePayload',
    device: { __typename: 'Device', id: 'srv-1' },
  },
};

const REGISTER_REFUSED: AnswerOf<typeof RegisterDeviceDocument> = {
  registerDevice: {
    __typename: 'ValidationError',
    code: ErrorCode.ValidationFailed,
    disposition: ErrorDisposition.Fail,
    message: 'refused',
  },
};

const UPDATED: AnswerOf<typeof UpdateDeviceDocument> = {
  updateDevice: {
    __typename: 'UpdateDevicePayload',
    device: { __typename: 'Device', id: 'srv-1' },
  },
};

let server: EdgeServer;

type Level = 'info' | 'warn' | 'error';
const listening: {
  level: Level;
  text: string;
  left: number;
  done: () => void;
}[] = [];

/** Resolves once the logger has said `text` at `level`, `times` times. */
const says = (level: Level, text: string, times = 1) =>
  new Promise<void>(done => {
    listening.push({ level, text, left: times, done });
  });

/** Resolves once a registration has landed. */
const registered = () => says('info', 'Device registered successfully');

/** The inputs of the requests for `document` that carry `key`. */
const inputsWith = (
  document: typeof RegisterDeviceDocument | typeof UpdateDeviceDocument,
  key: keyof RegisterDeviceInput | keyof UpdateDeviceInput,
) =>
  server
    .requestsFor(document)
    .map(variables => variables.input)
    .filter(
      (input): input is Record<string, unknown> =>
        isRecord(input) && key in input,
    );

/** The device's registration as the server received it. */
const registration = () => {
  const [input] = inputsWith(RegisterDeviceDocument, 'deviceId');
  if (!input) throw new Error('The device was not registered');
  return input;
};

/** The device updates the server received that carry `key`. */
const updatesWith = (key: keyof UpdateDeviceInput) =>
  inputsWith(UpdateDeviceDocument, key);

/** The language the device reads, and registers its locale as. */
const LANGUAGE = 'en-US';

/**
 * The device's push-token provider, the native one's stand-in: each `getToken`
 * answers the next of `tokens` (the acquire first, then the re-check after
 * subscribing), and each rotation listener is kept for a test to call.
 */
const rotationListeners: ((token: string) => void)[] = [];
const unsubscribe = jest.fn();
const provider = {
  requestPermission: jest.fn(() => Promise.resolve(true)),
  getToken: jest.fn<Promise<string | null>, []>(),
  onTokenRefresh: jest.fn((listener: (token: string) => void) => {
    rotationListeners.push(listener);
    return unsubscribe;
  }),
} satisfies PushTokenProvider;

/** The provider answers each `getToken` with the next of `tokens`. */
const tokens = (...answers: (string | null)[]) => {
  for (const answer of answers) provider.getToken.mockResolvedValueOnce(answer);
};

let permission: OsNotificationPermission;

/** The backoff before a registration's second attempt, then its third. */
const FIRST_BACKOFF_MS = 2000;

/** Every promise the work started has run, as far as no clock holds it. */
const settledWork = () => act(async () => undefined);

/** A new session after the last one ended. */
const signedInAgain = () => {
  useStore.setState({ accessToken: 'access-2', refreshToken: 'refresh-2' });
};

beforeEach(() => {
  jest.clearAllMocks();
  listening.length = 0;
  rotationListeners.length = 0;
  for (const level of ['info', 'warn', 'error'] as const) {
    jest.mocked(logger[level]).mockImplementation((...args: unknown[]) => {
      const [message] = args;
      if (typeof message !== 'string') return;
      for (const listener of [...listening]) {
        if (listener.level !== level || !message.startsWith(listener.text)) {
          continue;
        }
        listener.left -= 1;
        if (listener.left > 0) continue;
        listening.splice(listening.indexOf(listener), 1);
        listener.done();
      }
    });
  }
  // The device's last registration landed under the language it reads.
  mockCollect.mockResolvedValue({ deviceId: 'local-1', language: LANGUAGE });
  recordRegisteredLocale(LANGUAGE);
  permission = osNotificationPermission({ allowed: true });
  provider.getToken.mockReset().mockResolvedValue(null);
  setPushTokenProvider(provider);
  memoryKeychain.reset();
  useStore.setState({
    isOnline: true,
    apiReachable: true,
    user: null,
    // Registration belongs to a session; the cases below run inside one.
    accessToken: 'access-1',
    refreshToken: 'refresh-1',
  });
  server = new EdgeServer()
    .answers(RegisterDeviceDocument, REGISTERED)
    .answers(UpdateDeviceDocument, UPDATED)
    .answers(MyDeviceCredentialsDocument, {
      me: { __typename: 'User', id: USER.id, deviceCredentials: [] },
    })
    .answers(AccountRowDocument, { me: { __typename: 'User', id: USER.id } });
  deviceClient({ server });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  setPushTokenProvider(noopPushTokenProvider);
});

// The collection is ~34 native round trips, one of them instantiating a WebView
// on Android. Running it for an identity that is not there, three times behind
// an exponential backoff, spends all of that on a guaranteed refusal. First in
// the file: once the device holds an identity, it holds it for the process.
describe('registerDeviceInBackground — no identity to register under', () => {
  it('collects nothing and does not retry', async () => {
    expect(getDeviceId()).toBeNull();
    // The secure store cannot be read, so nothing says which identity it holds.
    const load = jest
      .spyOn(requirePlatform('secureStore'), 'loadDeviceId')
      .mockResolvedValue({ status: 'error' });
    const gaveUp = says('warn', 'Background device registration failed');

    registerDeviceInBackground();
    await gaveUp;

    expect(mockCollect).not.toHaveBeenCalled();
    expect(load).toHaveBeenCalledTimes(1);
    expect(server.requestsFor(RegisterDeviceDocument)).toEqual([]);
  });
});

/**
 * Revoking OS notifications leaves the FCM token valid, so nothing server-side
 * reports the device unreachable and the dead-token pruning never fires. The
 * client is the only party that knows, and registration is where it says so.
 */
describe('registerDeviceInBackground — push token write intent', () => {
  it('sends the token it acquired when permission is granted', async () => {
    tokens('apns-1', 'apns-1');
    const landed = registered();

    registerDeviceInBackground();
    await landed;

    expect(registration()).toMatchObject({ pushToken: 'apns-1' });
  });

  it('clears the stored token when permission is not granted', async () => {
    permission.set(false);
    const landed = registered();

    registerDeviceInBackground();
    await landed;

    expect(registration().pushToken).toBeNull();
    // The provider is never consulted — a blocked permission cannot yield one.
    expect(provider.getToken).not.toHaveBeenCalled();
  });

  /**
   * A timed-out acquire is not evidence the device is unreachable, so the field
   * is omitted and the server keeps whatever it already holds. The dead-window
   * re-check below is what delivers the token if it turns up late.
   */
  it('leaves the stored token alone when acquisition fails under a grant', async () => {
    tokens(null, null);
    const landed = registered();

    registerDeviceInBackground();
    await landed;

    expect(registration().pushToken).toBeUndefined();
  });
});

// The server reads a "Device default" user's unit system from the registered
// locale, so a picker asked before registration, or under another locale,
// answered in the wrong system.
describe('registerDeviceInBackground — a new locale', () => {
  // The account's row, landed over the one the device holds.
  it("re-reads what the new locale means for the device's unit system", async () => {
    mockCollect.mockResolvedValue({ deviceId: 'local-1', language: 'fr-FR' });

    registerDeviceInBackground();
    await server.receives(AccountRowDocument);

    expect(server.requestsFor(AccountRowDocument)).toHaveLength(1);
  });

  it('reads nothing again when the locale is the one already registered', async () => {
    const landed = registered();

    registerDeviceInBackground();
    await landed;
    await settledWork();

    expect(server.requestsFor(AccountRowDocument)).toEqual([]);
  });

  it('records nothing when the registration did not land', async () => {
    // Its retry waits on a clock that never moves, so it sends once.
    jest.useFakeTimers();
    mockCollect.mockResolvedValue({ deviceId: 'local-1', language: 'fr-FR' });
    server.answers(RegisterDeviceDocument, REGISTER_REFUSED);
    const refused = says('error', 'Device registration failed:');
    registerDeviceInBackground();
    await refused;

    // The next one that lands, under the same locale, still re-reads.
    server.answers(RegisterDeviceDocument, REGISTERED);
    registerDeviceInBackground();
    await server.receives(AccountRowDocument);

    expect(server.requestsFor(RegisterDeviceDocument)).toHaveLength(2);
    expect(server.requestsFor(AccountRowDocument)).toHaveLength(1);
  });

  // Null, not left out: the server keeps a stored locale for a missing field,
  // so an en-US an earlier build guessed would never clear.
  it("clears the stored locale when the device's cannot be read", async () => {
    mockCollect.mockResolvedValueOnce({ deviceId: 'local-1', language: null });
    const landed = registered();

    registerDeviceInBackground();
    await landed;

    const location = registration().networkLocation;
    expect(location).toHaveProperty('locale', null);
    // Nor a country it never read.
    expect(location).not.toHaveProperty('ipCountry');
  });

  // The API names the reading by what it is, a fraction of a full charge.
  it('sends the battery as the fraction the device read', async () => {
    mockCollect.mockResolvedValueOnce({
      deviceId: 'local-1',
      language: LANGUAGE,
      batteryLevel: 0.42,
      isBatteryCharging: true,
    });
    const landed = registered();

    registerDeviceInBackground();
    await landed;

    expect(registration().deviceDetails).toMatchObject({
      power: { batteryFraction: 0.42, isBatteryCharging: true },
    });
  });

  // A LAN address says nothing about where the device is; the API records the
  // public address it sees.
  it("sends no address of the device's own", async () => {
    const landed = registered();

    registerDeviceInBackground();
    await landed;

    expect(registration().networkLocation).not.toHaveProperty('ipAddress');
  });
});

// A restored session can turn out to be expired: the sign-out then lands while
// the registration it started is still retrying. Each retry would go out with no
// credential and set off a refresh that has no token to present.
describe('registerDeviceInBackground — a session that ends', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    server.answers(RegisterDeviceDocument, REGISTER_REFUSED);
  });

  it('stops retrying once the session ends', async () => {
    const refused = says('error', 'Device registration failed:');

    registerDeviceInBackground();
    await refused;
    expect(server.requestsFor(RegisterDeviceDocument)).toHaveLength(1);

    await runSessionTeardown();
    await jest.advanceTimersByTimeAsync(FIRST_BACKOFF_MS);
    await settledWork();

    expect(server.requestsFor(RegisterDeviceDocument)).toHaveLength(1);
  });

  it('does not start once the session has already ended', async () => {
    useStore.setState({ accessToken: null, refreshToken: null });

    registerDeviceInBackground();
    await settledWork();

    expect(mockCollect).not.toHaveBeenCalled();
    expect(server.requestsFor(RegisterDeviceDocument)).toEqual([]);
    expect(logger.warn).not.toHaveBeenCalledWith(
      'Background device registration failed',
    );
  });

  it('still retries a refusal while the session lasts', async () => {
    const refused = says('error', 'Device registration failed:');

    registerDeviceInBackground();
    await refused;
    await jest.advanceTimersByTimeAsync(FIRST_BACKOFF_MS);
    await settledWork();

    // The second backoff never passes.
    expect(server.requestsFor(RegisterDeviceDocument)).toHaveLength(2);
  });
});

describe('registerDeviceInBackground — a token that arrives after the acquire gave up', () => {
  it('sends a token that materialized after the acquire timeout', async () => {
    // The acquire timed out (null); the token arrives before the re-check.
    tokens(null, 'apns-late');
    const landed = registered();

    registerDeviceInBackground();
    await landed;

    // The device was registered (with no token) then updated with the late one.
    expect(updatesWith('pushToken')).toContainEqual(
      expect.objectContaining({ id: 'srv-1', pushToken: 'apns-late' }),
    );
  });

  it('does not send a spurious update when the token is unchanged', async () => {
    tokens('apns-1', 'apns-1');
    const landed = registered();

    registerDeviceInBackground();
    await landed;

    // No updateDevice(pushToken) — the token at registration already matched.
    expect(updatesWith('pushToken')).toHaveLength(0);
  });
});

describe('logout — session teardown and pacing', () => {
  it('runs the session teardown, as every other path that ends a session does', async () => {
    const step = jest.fn();
    registerSessionTeardown('probe', step);
    useStore.setState({ user: USER });

    await authService.logout();

    expect(step).toHaveBeenCalledTimes(1);
  });

  it('does not hold the sign-out behind a revoke while offline', async () => {
    useStore.setState({ user: USER, isOnline: false, apiReachable: null });

    await authService.logout();

    // Nothing to revoke against, so the round trip is not attempted at all.
    expect(server.requestsFor(MyDeviceCredentialsDocument)).toEqual([]);
    expect(useStore.getState().user).toBeNull();
  });
});

describe('revoking this device’s credential', () => {
  it('is sent when the API answers although the network flag reads offline', async () => {
    const thisDevice = await ensureDeviceId();
    useStore.setState({ isOnline: false, apiReachable: true });
    server
      .answers(MyDeviceCredentialsDocument, {
        me: {
          __typename: 'User',
          id: 'user-1',
          deviceCredentials: [
            {
              __typename: 'DeviceCredential',
              id: 'dc-1',
              deviceId: thisDevice,
            },
          ],
        },
      })
      .answers(RevokeDeviceCredentialDocument, {
        revokeDeviceCredential: {
          __typename: 'RevokeDeviceCredentialPayload',
        },
      });

    const revoked =
      await biometricService.revokeDeviceCredentialForThisDevice();

    expect(server.requestsFor(RevokeDeviceCredentialDocument)).toEqual([
      { input: { id: 'dc-1' } },
    ]);
    expect(revoked).toBe(true);
  });

  it('is reported as not done when the listing fails', async () => {
    server.fails(MyDeviceCredentialsDocument, { message: 'listing failed' });

    const revoked =
      await biometricService.revokeDeviceCredentialForThisDevice();

    expect(revoked).toBe(false);
    expect(server.requestsFor(RevokeDeviceCredentialDocument)).toEqual([]);
  });
});

describe('a device update is judged by its result, not by not throwing', () => {
  it('does not report a refused token rotation as delivered', async () => {
    tokens('apns-1', 'apns-2');
    server.answers(UpdateDeviceDocument, {
      updateDevice: {
        __typename: 'NotFoundError',
        code: ErrorCode.NotFound,
        disposition: ErrorDisposition.Fail,
        message: 'refused',
      },
    });
    const landed = registered();

    registerDeviceInBackground();
    await landed;

    expect(logger.info).not.toHaveBeenCalledWith(
      'Device push token updated after rotation',
    );
    expect(logger.error).toHaveBeenCalledWith(
      'Failed to update rotated push token:',
      expect.objectContaining({ status: 'refused' }),
    );
  });
});

// `endSession` and `logout` both run the teardown. Neither touches the push
// registration: signing back in resumes delivery without re-registering, and a
// write here would need the credential the session end is discarding.
describe('a session end leaves the push registration to the server', () => {
  it('sends nothing from the teardown', async () => {
    const landed = registered();
    registerDeviceInBackground();
    await landed;
    const sentBefore = server.received.length;

    await runSessionTeardown();

    expect(server.received).toHaveLength(sentBefore);
  });

  it('forgets the registered locale, which the next account has not sent', async () => {
    await runSessionTeardown();
    signedInAgain();

    // The next session registers under the same locale, and re-reads.
    registerDeviceInBackground();
    await server.receives(AccountRowDocument);

    expect(server.requestsFor(AccountRowDocument)).toHaveLength(1);
  });

  it('cannot skip the rest of the teardown', async () => {
    const later = jest.fn();
    registerSessionTeardown('after-device-push-token', later);

    await runSessionTeardown();

    expect(later).toHaveBeenCalledTimes(1);
  });
});

describe('logout — push/notification teardown', () => {
  it('unsubscribes the rotation listener and resets the session state', async () => {
    tokens('apns-1', 'apns-1');
    const landed = registered();
    registerDeviceInBackground();
    await landed;
    expect(provider.onTokenRefresh).toHaveBeenCalledTimes(1);

    useStore.setState({ user: USER });
    unsubscribe.mockClear(); // count only logout's unsubscribe

    await authService.logout({ keepBiometricCredentials: true });

    // No clear: the row carries the device credential biometric sign-in
    // exchanges after a deliberate sign-out.
    expect(updatesWith('shouldClearPushToken')).toEqual([]);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(useStore.getState().user).toBeNull();
  });
});

describe('a rotated push token', () => {
  it('is not sent when blank, which the server would store as no token', async () => {
    tokens('apns-1', 'apns-1');
    const landed = registered();
    registerDeviceInBackground();
    await landed;

    const [listener] = rotationListeners;
    listener?.('');
    listener?.('apns-2');
    await server.receives(UpdateDeviceDocument);

    expect(updatesWith('pushToken')).toEqual([
      { id: 'srv-1', pushToken: 'apns-2' },
    ]);
  });
});
