// Biometric credentials must NOT survive a sign-out: the slot is
// `ACCESS_CONTROL.BIOMETRY_ANY`, which any enrolled biometric satisfies, so on a
// shared device the next person's finger would unlock the previous account. A
// caller that wants the slot kept passes `keepBiometricCredentials: true`.

jest.mock('#native/storage/keychain', () =>
  jest.requireActual('#/test-utils/memoryKeychain').memoryKeychainModule(),
);

import { deviceClient } from '#/test-utils/builders/deviceClient';
import {
  aRefusal,
  EdgeServer,
  type AnswerOf,
} from '#/test-utils/builders/edgeServer';
import { memoryKeychain } from '#/test-utils/memoryKeychain';
import { useStore } from '#store';
import { resetSessionEndingGate, whileSessionEnds } from '#store/sessionEnding';
import { t } from '#i18n';
import { logger } from '#utils/environment';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { toastService } from '#services/toastService';
import * as deviceIdentity from '#services/auth/deviceId';
import {
  ErrorCode,
  ErrorDisposition,
  TopLevelErrorCode,
} from '#graphql/generated/schemaTypes';
import {
  ExchangeDeviceCredentialDocument,
  IssueDeviceCredentialDocument,
  MyDeviceCredentialsDocument,
  RevokeDeviceCredentialDocument,
} from '#operations/auth/auth.generated';
import { authService } from '#services/authService';
import {
  biometricService,
  renewStoredSignIn,
} from '#services/biometric/deviceCredential';
import { registerMobileSessionHost } from '#app/mobileSessionHost';

// A sign-out drops the slot through the step the app registers.
registerMobileSessionHost();

const EMAIL = 'chef@example.com';
const SLOT = 'dc1:secret';

let server: EdgeServer;
let thisDevice = '';

type Listing = AnswerOf<typeof MyDeviceCredentialsDocument>;
type ListedCredential = NonNullable<
  NonNullable<NonNullable<Listing['me']>['deviceCredentials']>[number]
>;

/** The device credentials the server lists for the account. */
const listing = (...deviceIds: string[]): Listing => ({
  me: {
    __typename: 'User',
    id: 'user-1',
    deviceCredentials: deviceIds.map(
      (deviceId, index): ListedCredential => ({
        __typename: 'DeviceCredential',
        id: `dc-${index}`,
        deviceId,
      }),
    ),
  },
});

const REVOKED: AnswerOf<typeof RevokeDeviceCredentialDocument> = {
  revokeDeviceCredential: { __typename: 'RevokeDeviceCredentialPayload' },
};

const issued = (
  credential = 'issued',
): AnswerOf<typeof IssueDeviceCredentialDocument> => ({
  issueDeviceCredential: { __typename: 'DeviceCredentialPayload', credential },
});

const ISSUE_FORBIDDEN: AnswerOf<typeof IssueDeviceCredentialDocument> = {
  issueDeviceCredential: {
    __typename: 'ForbiddenError',
    code: ErrorCode.Forbidden,
    disposition: ErrorDisposition.Fail,
    message: 'No',
  },
};

const exchangeRefused = (
  code: ErrorCode,
): AnswerOf<typeof ExchangeDeviceCredentialDocument> => ({
  exchangeDeviceCredential: {
    __typename: 'AuthenticationError',
    code,
    disposition: ErrorDisposition.Fail,
    message: 'Refused',
  },
});

/** This device has no id, as when its storage is unavailable. */
const noDeviceId = () =>
  jest.spyOn(deviceIdentity, 'ensureDeviceId').mockResolvedValueOnce(null);

/** Resolves when the logger warns with `text`. */
const warned = (text: string) =>
  new Promise<void>(resolve => {
    jest.spyOn(logger, 'warn').mockImplementation(message => {
      if (typeof message === 'string' && message.includes(text)) resolve();
    });
  });

beforeAll(async () => {
  thisDevice = (await deviceIdentity.ensureDeviceId()) ?? '';
});

beforeEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
  resetSessionEndingGate();
  memoryKeychain.reset();
  memoryKeychain.hold(EMAIL, SLOT);
  useStore.setState({
    user: { id: 'u1', email: EMAIL, isEmailVerified: true, isOnboarded: true },
    isOnline: true,
    apiReachable: true,
    biometricRetryAt: 0,
    hasStoredCredentials: true,
  });
  server = new EdgeServer();
  deviceClient({ server });
});

describe('a sign-out', () => {
  // The session end is its own suite's; here only that it ran matters.
  const endSession = jest.fn(async () => undefined);

  beforeEach(() => {
    endSession.mockClear();
    useStore.setState({ endSession });
  });

  it('clears the stored sign-in, revoking it first', async () => {
    server
      .answers(MyDeviceCredentialsDocument, listing('other-device', thisDevice))
      .answers(RevokeDeviceCredentialDocument, REVOKED);

    await authService.logout();

    expect(memoryKeychain.slotOf(EMAIL)).toBeUndefined();
    expect(server.requestsFor(RevokeDeviceCredentialDocument)).toEqual([
      { input: { id: 'dc-1' } },
    ]);
    expect(endSession).toHaveBeenCalledWith(
      'signed_out',
      expect.objectContaining({ deliberate: expect.any(Object) }),
    );
  });

  it('keeps it, unrevoked, only when the caller opts in', async () => {
    server
      .answers(MyDeviceCredentialsDocument, listing(thisDevice))
      .answers(RevokeDeviceCredentialDocument, REVOKED);

    await authService.logout({ keepBiometricCredentials: true });

    expect(memoryKeychain.slotOf(EMAIL)).toBe(SLOT);
    expect(server.requestsFor(RevokeDeviceCredentialDocument)).toEqual([]);
  });

  it('says so when the stored sign-in could not be deleted', async () => {
    const error = jest.spyOn(logger, 'error');
    memoryKeychain.failNextClear(new Error('keychain locked'));
    server.answers(MyDeviceCredentialsDocument, listing());

    await authService.logout();

    expect(error).toHaveBeenCalledWith(
      expect.stringContaining('could not be removed'),
    );
  });
});

describe("revoking this device's credential", () => {
  it('reaches the server while a sign-out ends the session', async () => {
    server
      .answers(MyDeviceCredentialsDocument, listing(thisDevice))
      .answers(RevokeDeviceCredentialDocument, REVOKED);

    const revoked = await whileSessionEnds(() =>
      biometricService.revokeDeviceCredentialForThisDevice(),
    );

    expect(revoked).toBe(true);
    expect(server.requestsFor(RevokeDeviceCredentialDocument)).toEqual([
      { input: { id: 'dc-0' } },
    ]);
  });

  it('says it could not when this device has no id', async () => {
    server
      .answers(MyDeviceCredentialsDocument, listing(thisDevice))
      .answers(RevokeDeviceCredentialDocument, REVOKED);
    noDeviceId();

    expect(await biometricService.revokeDeviceCredentialForThisDevice()).toBe(
      false,
    );
    expect(server.requestsFor(RevokeDeviceCredentialDocument)).toEqual([]);
  });

  it('reads a refusal as not revoked', async () => {
    server
      .answers(MyDeviceCredentialsDocument, listing(thisDevice))
      .answers(RevokeDeviceCredentialDocument, {
        revokeDeviceCredential: {
          __typename: 'ForbiddenError',
          code: ErrorCode.Forbidden,
          disposition: ErrorDisposition.Fail,
          message: 'No',
        },
      });

    expect(await biometricService.revokeDeviceCredentialForThisDevice()).toBe(
      false,
    );
  });

  it('finds nothing to revoke where this device holds none', async () => {
    server
      .answers(MyDeviceCredentialsDocument, listing('other-device'))
      .answers(RevokeDeviceCredentialDocument, REVOKED);

    expect(await biometricService.revokeDeviceCredentialForThisDevice()).toBe(
      true,
    );
    expect(server.requestsFor(RevokeDeviceCredentialDocument)).toEqual([]);
  });

  it('says it could not when the list came beside a failure', async () => {
    server
      .answers(MyDeviceCredentialsDocument, listing('other-device'), {
        errors: [aRefusal(TopLevelErrorCode.InternalServerError)],
      })
      .answers(RevokeDeviceCredentialDocument, REVOKED);

    expect(await biometricService.revokeDeviceCredentialForThisDevice()).toBe(
      false,
    );
  });

  it('is not tried while the API is unreachable', async () => {
    useStore.setState({ apiReachable: false });
    server.answers(MyDeviceCredentialsDocument, listing(thisDevice));

    expect(await biometricService.revokeDeviceCredentialForThisDevice()).toBe(
      false,
    );
    expect(server.requestsFor(MyDeviceCredentialsDocument)).toEqual([]);
  });
});

describe('a fingerprint sign-in', () => {
  it('presents this device and signs in', async () => {
    server.answers(ExchangeDeviceCredentialDocument, {
      exchangeDeviceCredential: {
        __typename: 'DeviceCredentialSessionPayload',
        session: { accessToken: 'at', refreshToken: 'rt' },
        user: {
          __typename: 'User',
          id: 'u1',
          email: EMAIL,
          isEmailVerified: true,
          isOnboarded: true,
        },
      },
    });
    useStore.setState({ biometricAttempts: 2 });

    expect(await biometricService.signInWithDeviceCredential(EMAIL)).toBe(true);
    expect(server.requestsFor(ExchangeDeviceCredentialDocument)).toEqual([
      { input: { credential: 'secret', deviceId: thisDevice } },
    ]);
    expect(useStore.getState().biometricAttempts).toBe(0);
  });

  it('says why when it cannot even be attempted', async () => {
    noDeviceId();

    expect(await biometricService.signInWithDeviceCredential(EMAIL)).toBe(
      false,
    );
    expect(toastService.error).toHaveBeenCalledWith(
      t('auth.biometricUnavailableOnDevice'),
    );
  });

  it('holds the next attempt off after a refusal, rather than re-spending', async () => {
    server.answers(
      ExchangeDeviceCredentialDocument,
      exchangeRefused(ErrorCode.AuthCredentialsInvalid),
    );

    await biometricService.signInWithDeviceCredential(EMAIL);
    expect(useStore.getState().biometricRetryAt).toBeGreaterThan(Date.now());

    expect(await biometricService.signInWithDeviceCredential(EMAIL)).toBe(
      false,
    );
    expect(server.requestsFor(ExchangeDeviceCredentialDocument)).toHaveLength(
      1,
    );
    expect(toastService.error).toHaveBeenLastCalledWith(
      expect.stringContaining('Too many attempts'),
    );
    expect(memoryKeychain.slotOf(EMAIL)).toBe(SLOT);
  });

  it("holds the next attempt off until the server's own retry deadline", async () => {
    server.fails(
      ExchangeDeviceCredentialDocument,
      aRefusal(TopLevelErrorCode.OperationRateLimited, { retryAfter: 90 }),
    );
    const before = Date.now();

    expect(await biometricService.signInWithDeviceCredential(EMAIL)).toBe(
      false,
    );
    expect(useStore.getState().biometricRetryAt).toBeGreaterThanOrEqual(
      before + 90_000,
    );
    expect(memoryKeychain.slotOf(EMAIL)).toBe(SLOT);
  });

  it('takes the button down when the slot is empty, and says why', async () => {
    memoryKeychain.reset();

    expect(await biometricService.signInWithDeviceCredential(EMAIL)).toBe(
      false,
    );
    expect(useStore.getState().hasStoredCredentials).toBe(false);
    expect(toastService.error).toHaveBeenCalledWith(
      t('auth.biometricNeedsSetupAgain'),
    );
  });

  it('takes the button down when the read finds the slot unusable', async () => {
    memoryKeychain.invalidateOnRead();

    await biometricService.signInWithDeviceCredential(EMAIL);

    expect(useStore.getState().hasStoredCredentials).toBe(false);
  });

  it('keeps the button when the read failed but the slot survived', async () => {
    memoryKeychain.promptAnswers('unavailable');

    await biometricService.signInWithDeviceCredential(EMAIL);

    expect(useStore.getState().hasStoredCredentials).toBe(true);
  });

  it('ends quietly, slot and button kept, when the prompt is dismissed', async () => {
    memoryKeychain.promptAnswers('cancelled');
    server.answers(
      ExchangeDeviceCredentialDocument,
      exchangeRefused(ErrorCode.AuthCredentialsInvalid),
    );

    expect(await biometricService.signInWithDeviceCredential(EMAIL)).toBe(
      false,
    );
    expect(toastService.error).not.toHaveBeenCalled();
    expect(server.requestsFor(ExchangeDeviceCredentialDocument)).toEqual([]);
    expect(memoryKeychain.slotOf(EMAIL)).toBe(SLOT);
    expect(useStore.getState().hasStoredCredentials).toBe(true);
  });

  it('clears a slot written before device credentials, and says why', async () => {
    memoryKeychain.hold(EMAIL, 'a-plain-password');

    await biometricService.signInWithDeviceCredential(EMAIL);

    expect(memoryKeychain.slotOf(EMAIL)).toBeUndefined();
    expect(toastService.error).toHaveBeenCalledWith(
      t('auth.biometricNeedsSetupAgain'),
    );
  });

  it('drops the slot when the server calls the credential dead', async () => {
    server.answers(
      ExchangeDeviceCredentialDocument,
      exchangeRefused(ErrorCode.AuthDeviceCredentialInvalid),
    );

    await biometricService.signInWithDeviceCredential(EMAIL);

    expect(memoryKeychain.slotOf(EMAIL)).toBeUndefined();
    expect(useStore.getState().hasStoredCredentials).toBe(false);
  });

  it.each([
    [
      'fails on transport',
      () =>
        server.fails(
          ExchangeDeviceCredentialDocument,
          new NetworkRequestError('Network request failed'),
        ),
    ],
    [
      'is refused as credentials-invalid',
      () =>
        server.answers(
          ExchangeDeviceCredentialDocument,
          exchangeRefused(ErrorCode.AuthCredentialsInvalid),
        ),
    ],
  ])('keeps the slot when the exchange %s', async (_, answer) => {
    answer();

    await biometricService.signInWithDeviceCredential(EMAIL);

    expect(memoryKeychain.slotOf(EMAIL)).toBe(SLOT);
  });
});

describe('an enrolment', () => {
  it('stores the credential issued and offers the button', async () => {
    memoryKeychain.reset();
    useStore.setState({ hasStoredCredentials: false });
    server.answers(IssueDeviceCredentialDocument, issued('fresh'));

    expect(await biometricService.enrolDeviceCredential(EMAIL)).toBe(
      'enrolled',
    );
    expect(server.requestsFor(IssueDeviceCredentialDocument)).toEqual([
      { input: { deviceId: thisDevice } },
    ]);
    expect(memoryKeychain.slotOf(EMAIL)).toBe('dc1:fresh');
    expect(useStore.getState().hasStoredCredentials).toBe(true);
  });

  it('reports an unsaved credential without a word, revoking it', async () => {
    memoryKeychain.reset();
    useStore.setState({ hasStoredCredentials: false });
    memoryKeychain.failNextSave(new Error('keystore unavailable'));
    server
      .answers(IssueDeviceCredentialDocument, issued())
      .answers(MyDeviceCredentialsDocument, listing(thisDevice))
      .answers(RevokeDeviceCredentialDocument, REVOKED);

    expect(await biometricService.enrolDeviceCredential(EMAIL)).toBe('unsaved');
    await server.receives(RevokeDeviceCredentialDocument);

    expect(server.requestsFor(RevokeDeviceCredentialDocument)).toEqual([
      { input: { id: 'dc-0' } },
    ]);
    expect(useStore.getState().hasStoredCredentials).toBe(false);
    expect(toastService.error).not.toHaveBeenCalled();
  });

  it('notes a credential that may still be live when its revoke cannot reach the server', async () => {
    memoryKeychain.failNextSave(new Error('keystore unavailable'));
    server
      .answers(IssueDeviceCredentialDocument, issued())
      .fails(
        MyDeviceCredentialsDocument,
        new NetworkRequestError('Network request failed'),
      )
      .answers(RevokeDeviceCredentialDocument, REVOKED);
    const possiblyLive = warned('could not store may still be live');

    expect(await biometricService.enrolDeviceCredential(EMAIL)).toBe('unsaved');
    await possiblyLive;

    expect(server.requestsFor(RevokeDeviceCredentialDocument)).toEqual([]);
  });

  it('reports a refused issue as refused, storing nothing', async () => {
    memoryKeychain.reset();
    server.answers(IssueDeviceCredentialDocument, ISSUE_FORBIDDEN);

    expect(await biometricService.enrolDeviceCredential(EMAIL)).toBe('refused');
    expect(memoryKeychain.slotOf(EMAIL)).toBeUndefined();
  });

  it('sends nothing for a device with no id', async () => {
    server.answers(IssueDeviceCredentialDocument, issued());
    noDeviceId();

    expect(await biometricService.enrolDeviceCredential(EMAIL)).toBe('unsaved');
    expect(server.requestsFor(IssueDeviceCredentialDocument)).toEqual([]);
  });
});

// Sign-out and Settings both remove the slot this way, so the login screen's
// button follows the slot whichever of them ran.
describe('removing a stored sign-in', () => {
  it('takes the button down once the slot is gone', async () => {
    server.answers(MyDeviceCredentialsDocument, listing());

    expect(await biometricService.forgetStoredSignIn(EMAIL)).toBe(true);
    expect(memoryKeychain.slotOf(EMAIL)).toBeUndefined();
    expect(useStore.getState().hasStoredCredentials).toBe(false);
  });

  it('answers false, and keeps the button, while the slot is still there', async () => {
    memoryKeychain.failNextClear(new Error('keychain busy'));
    server.answers(MyDeviceCredentialsDocument, listing());

    expect(await biometricService.forgetStoredSignIn(EMAIL)).toBe(false);
    expect(useStore.getState().hasStoredCredentials).toBe(true);
  });

  it('removes the slot within its budget when the server never answers', async () => {
    server.holds(MyDeviceCredentialsDocument);

    expect(await biometricService.forgetStoredSignIn(EMAIL)).toBe(true);
    expect(memoryKeychain.slotOf(EMAIL)).toBeUndefined();
  });
});

// A password change this session survived revoked every device credential, so
// a slot left as it was would fail on the next fingerprint sign-in.
describe('renewing a stored sign-in after a password change', () => {
  it('issues nothing for an account with no slot', async () => {
    memoryKeychain.reset();
    server.answers(IssueDeviceCredentialDocument, issued());

    expect(await renewStoredSignIn(EMAIL)).toBe('none');
    expect(server.requestsFor(IssueDeviceCredentialDocument)).toEqual([]);
  });

  it('stores a freshly issued credential in the slot', async () => {
    server.answers(IssueDeviceCredentialDocument, issued('renewed'));

    expect(await renewStoredSignIn(EMAIL)).toBe('renewed');
    expect(memoryKeychain.slotOf(EMAIL)).toBe('dc1:renewed');
  });

  it('drops the slot quietly when no new credential can be issued', async () => {
    server.answers(IssueDeviceCredentialDocument, ISSUE_FORBIDDEN);

    expect(await renewStoredSignIn(EMAIL)).toBe('dropped');
    expect(memoryKeychain.slotOf(EMAIL)).toBeUndefined();
    expect(useStore.getState().hasStoredCredentials).toBe(false);
    // The password change's own message says the sign-in is off.
    expect(toastService.error).not.toHaveBeenCalled();
  });

  it('revokes a renewal it could not save', async () => {
    memoryKeychain.failNextSave(new Error('save prompt cancelled'));
    server
      .answers(IssueDeviceCredentialDocument, issued())
      .answers(MyDeviceCredentialsDocument, listing(thisDevice))
      .answers(RevokeDeviceCredentialDocument, REVOKED);

    expect(await renewStoredSignIn(EMAIL)).toBe('dropped');
    await server.receives(RevokeDeviceCredentialDocument);

    expect(server.requestsFor(RevokeDeviceCredentialDocument)).toHaveLength(1);
  });
});
