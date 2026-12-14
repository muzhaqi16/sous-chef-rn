// Device-lifecycle behaviors of device registration and the sign-out:
//  - P2-13: the getToken-timeout dead window — a push token that materializes
//    after acquirePushToken timed out (null) but before the refresh listener
//    subscribed is re-checked after subscribe and pushed to the server.
//  - A session end writes nothing to the device row: the server pushes only to
//    a live session bound to the device, so the refresh-token revoke ends
//    delivery. It unsubscribes the rotation listener and resets local state.
//
// The app's client sends to a fake API; the device's own services (its
// information, notification permission and push tokens) are its edge.

const mockCollect = jest.fn().mockResolvedValue({ deviceId: 'local-1' });
jest.mock('#native/deviceInfo', () => ({
  collectDeviceInformation: () => mockCollect(),
  validateDeviceInformation: jest.fn().mockReturnValue(true),
}));

const mockPermissionCheck = jest.fn().mockResolvedValue('granted');
jest.mock('#services/permissions/PermissionService', () => ({
  PermissionService: { check: (...a: unknown[]) => mockPermissionCheck(...a) },
}));

const mockAcquireToken = jest.fn();
const mockGetToken = jest.fn();
const mockUnsubscribe = jest.fn();
const mockOnRefresh = jest.fn<
  typeof mockUnsubscribe,
  [((token: string) => void)?]
>(() => mockUnsubscribe);
jest.mock('#services/push/pushTokenProvider', () => ({
  acquirePushToken: () => mockAcquireToken(),
  getPushTokenProvider: () => ({ getToken: () => mockGetToken() }),
  onPushTokenRefresh: (listener: (token: string) => void) =>
    mockOnRefresh(listener),
}));

jest.mock('#services/auth/deviceId');

jest.mock('#native/storage/keychain', () =>
  jest.requireActual('#/test-utils/memoryKeychain').memoryKeychainModule(),
);

import { deviceClient } from '#/test-utils/builders/deviceClient';
import { EdgeServer, type AnswerOf } from '#/test-utils/builders/edgeServer';
import { memoryKeychain } from '#/test-utils/memoryKeychain';
import { useStore } from '#store';
import { authService } from '#services/authService';
import { biometricService } from '#services/biometric/deviceCredential';
import { registerDeviceInBackground } from '#services/device/deviceRegistration';
import { registerMobileSessionHost } from '#app/mobileSessionHost';
import { logger } from '#utils/environment';
import {
  clearRegisteredLocale,
  ensureDeviceId,
  recordRegisteredLocale,
} from '#services/auth/deviceId';
import { MOCK_DEVICE_ID } from '#services/auth/__mocks__/deviceId';
import * as backoff from '#utils/backoff';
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

beforeEach(() => {
  jest.clearAllMocks();
  listening.length = 0;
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
  // `clearAllMocks` clears calls, not implementations, so a case that stands the
  // identity down has to be undone here or it leaks into every case after it.
  jest.mocked(ensureDeviceId).mockResolvedValue(MOCK_DEVICE_ID);
  jest.mocked(recordRegisteredLocale).mockReturnValue(false);
  mockCollect.mockResolvedValue({ deviceId: 'local-1' });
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
    });
  deviceClient({ server });
});

afterEach(() => {
  if (jest.isMockFunction(backoff.sleep)) {
    jest.mocked(backoff.sleep).mockRestore();
  }
});

/** A registration's retries wait for ever, so a refused one sends once. */
const noRetries = () =>
  jest
    .spyOn(backoff, 'sleep')
    .mockImplementation(() => new Promise<void>(() => undefined));

/**
 * Revoking OS notifications leaves the FCM token valid, so nothing server-side
 * reports the device unreachable and the dead-token pruning never fires. The
 * client is the only party that knows, and registration is where it says so.
 */
describe('registerDeviceInBackground — push token write intent', () => {
  it('sends the token it acquired when permission is granted', async () => {
    mockPermissionCheck.mockResolvedValueOnce('granted');
    mockAcquireToken.mockResolvedValueOnce('apns-1');
    mockGetToken.mockResolvedValueOnce('apns-1');
    const landed = registered();

    registerDeviceInBackground();
    await landed;

    expect(registration()).toMatchObject({ pushToken: 'apns-1' });
  });

  it('clears the stored token when permission is not granted', async () => {
    mockPermissionCheck.mockResolvedValueOnce('blocked');
    const landed = registered();

    registerDeviceInBackground();
    await landed;

    expect(registration().pushToken).toBeNull();
    // The provider is never consulted — a blocked permission cannot yield one.
    expect(mockAcquireToken).not.toHaveBeenCalled();
  });

  /**
   * A timed-out acquire is not evidence the device is unreachable, so the field
   * is omitted and the server keeps whatever it already holds. The dead-window
   * re-check below is what delivers the token if it turns up late.
   */
  it('leaves the stored token alone when acquisition fails under a grant', async () => {
    mockPermissionCheck.mockResolvedValueOnce('granted');
    mockAcquireToken.mockResolvedValueOnce(null);
    mockGetToken.mockResolvedValueOnce(null);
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
    jest.mocked(recordRegisteredLocale).mockReturnValueOnce(true);
    server.answers(AccountRowDocument, {
      me: { __typename: 'User', id: USER.id },
    });

    registerDeviceInBackground();
    await server.receives(AccountRowDocument);

    expect(server.requestsFor(AccountRowDocument)).toHaveLength(1);
  });

  it('reads nothing again when the locale is the one already registered', async () => {
    const landed = registered();

    registerDeviceInBackground();
    await landed;

    expect(recordRegisteredLocale).toHaveBeenCalled();
    expect(server.requestsFor(AccountRowDocument)).toEqual([]);
  });

  it('records nothing when the registration did not land', async () => {
    noRetries();
    server.answers(RegisterDeviceDocument, REGISTER_REFUSED);
    const refused = says('error', 'Device registration failed:');

    registerDeviceInBackground();
    await refused;

    expect(recordRegisteredLocale).not.toHaveBeenCalled();
  });

  // Null, not left out: the server keeps a stored locale for a missing field,
  // so an en-US an earlier build guessed would never clear.
  it("clears the stored locale when the device's cannot be read", async () => {
    mockCollect.mockResolvedValueOnce({ deviceId: 'local-1', language: null });
    const landed = registered();

    registerDeviceInBackground();
    await landed;

    const location = registration().networkLocation;
    expect(location).toHaveProperty('language', null);
    // Nor a country it never read.
    expect(location).not.toHaveProperty('ipCountry');
  });

  // The API names the reading by what it is, a fraction of a full charge.
  it('sends the battery as the fraction the device read', async () => {
    mockCollect.mockResolvedValueOnce({
      deviceId: 'local-1',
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

// The collection is ~34 native round trips, one of them instantiating a WebView
// on Android. Running it for an identity that is not there, three times behind
// an exponential backoff, spends all of that on a guaranteed refusal.
describe('registerDeviceInBackground — no identity to register under', () => {
  it('collects nothing and does not retry', async () => {
    jest.mocked(ensureDeviceId).mockResolvedValue(null);
    const gaveUp = says('warn', 'Background device registration failed');

    registerDeviceInBackground();
    await gaveUp;

    expect(mockCollect).not.toHaveBeenCalled();
    expect(ensureDeviceId).toHaveBeenCalledTimes(1);
    expect(server.requestsFor(RegisterDeviceDocument)).toEqual([]);
  });
});

// A restored session can turn out to be expired: the sign-out then lands while
// the registration it started is still retrying. Each retry would go out with no
// credential and set off a refresh that has no token to present.
describe('registerDeviceInBackground — a session that ends', () => {
  beforeEach(() => {
    server.answers(RegisterDeviceDocument, REGISTER_REFUSED);
  });

  it('stops retrying once the session ends', async () => {
    // The backoff ends when this test says, after the session has ended.
    let wake = () => undefined;
    jest.spyOn(backoff, 'sleep').mockImplementation(
      () =>
        new Promise<void>(resolve => {
          wake = () => {
            resolve();
            return undefined;
          };
        }),
    );
    const refused = says('error', 'Device registration failed:');

    registerDeviceInBackground();
    await refused;
    expect(server.requestsFor(RegisterDeviceDocument)).toHaveLength(1);

    await runSessionTeardown();
    wake();
    // The retry loop resumes in the turn the wake queued, ahead of this one.
    await Promise.resolve();

    expect(ensureDeviceId).toHaveBeenCalledTimes(1);
  });

  it('does not start once the session has already ended', () => {
    useStore.setState({ accessToken: null, refreshToken: null });

    registerDeviceInBackground();

    expect(ensureDeviceId).not.toHaveBeenCalled();
    expect(logger.warn).not.toHaveBeenCalledWith(
      'Background device registration failed',
    );
  });

  it('still retries a refusal while the session lasts', async () => {
    // The first backoff ends at once; the second never does.
    jest
      .spyOn(backoff, 'sleep')
      .mockResolvedValueOnce(undefined)
      .mockImplementation(() => new Promise<void>(() => undefined));
    const refusedTwice = says('error', 'Device registration failed:', 2);

    registerDeviceInBackground();
    await refusedTwice;

    expect(server.requestsFor(RegisterDeviceDocument)).toHaveLength(2);
  });
});

describe('registerDeviceInBackground — getToken dead-window re-check (P2-13)', () => {
  it('sends a token that materialized after the acquire timeout', async () => {
    // acquirePushToken timed out (null); the token arrives before the re-check.
    mockAcquireToken.mockResolvedValueOnce(null);
    mockGetToken.mockResolvedValueOnce('apns-late');
    const landed = registered();

    registerDeviceInBackground();
    await landed;

    // The device was registered (with no token) then updated with the late one.
    expect(updatesWith('pushToken')).toContainEqual(
      expect.objectContaining({ id: 'srv-1', pushToken: 'apns-late' }),
    );
  });

  it('does not send a spurious update when the token is unchanged', async () => {
    mockAcquireToken.mockResolvedValueOnce('apns-1');
    mockGetToken.mockResolvedValueOnce('apns-1');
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
              deviceId: MOCK_DEVICE_ID,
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
    mockAcquireToken.mockResolvedValueOnce('apns-1');
    mockGetToken.mockResolvedValueOnce('apns-2');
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

    expect(clearRegisteredLocale).toHaveBeenCalled();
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
    mockAcquireToken.mockResolvedValueOnce('apns-1');
    mockGetToken.mockResolvedValueOnce('apns-1');
    const landed = registered();
    registerDeviceInBackground();
    await landed;
    expect(mockOnRefresh).toHaveBeenCalledTimes(1);

    useStore.setState({ user: USER });
    mockUnsubscribe.mockClear(); // count only logout's unsubscribe

    await authService.logout({ keepBiometricCredentials: true });

    // No clear: the row carries the device credential biometric sign-in
    // exchanges after a deliberate sign-out.
    expect(updatesWith('shouldClearPushToken')).toEqual([]);
    expect(mockUnsubscribe).toHaveBeenCalledTimes(1);
    expect(useStore.getState().user).toBeNull();
  });
});

describe('a rotated push token', () => {
  it('is not sent when blank, which the server would store as no token', async () => {
    const rotationListeners: ((token: string) => void)[] = [];
    mockOnRefresh.mockImplementationOnce(
      (listener?: (token: string) => void) => {
        if (listener) rotationListeners.push(listener);
        return mockUnsubscribe;
      },
    );
    mockAcquireToken.mockResolvedValueOnce('apns-1');
    mockGetToken.mockResolvedValueOnce('apns-1');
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
