// `login` and the biometric sign-in's exchange against the `LoginResult`
// union, over the app's client and a fake API. A refusal arrives 200 as an
// error union member (`AuthenticationError`, `ValidationError`, …) with no
// transport error, so success keys off `__typename`, and a refusal's `code`
// resolves to the shared user-facing copy.

const mockClearCredentials = jest.fn().mockResolvedValue(undefined);
const mockHasCredentials = jest.fn().mockResolvedValue(true);
const mockLoadCredentials = jest.fn();
jest.mock('#native/storage/keychain', () => ({
  clearCredentials: (...args: unknown[]) => mockClearCredentials(...args),
  hasCredentials: (...args: unknown[]) => mockHasCredentials(...args),
  loadCredentials: (...args: unknown[]) => mockLoadCredentials(...args),
  getLastBiometricEmail: jest.fn(),
  saveCredentials: jest.fn(),
  getBiometricCapability: jest.fn(),
}));

import { ApolloLink } from '@apollo/client';
import { getOperationAST } from 'graphql';
import {
  ExchangeDeviceCredentialDocument,
  LoginDocument,
} from '#operations/auth/auth.generated';
import type { SignInCredentials } from '#features/auth/domain/credentials';
import { deviceClient } from '#/test-utils/builders/deviceClient';
import { EdgeServer, type AnswerOf } from '#/test-utils/builders/edgeServer';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { t } from '#i18n';
import { getDeviceId } from '#services/auth/deviceId';
import { authService } from '#services/authService';
import { biometricService } from '#services/biometric/deviceCredential';
import { toastService } from '#services/toastService';
import { useStore } from '#store';

const INPUT: SignInCredentials = {
  email: 'ada@example.com',
  password: 'pw-12345',
};

const loginRefusal = (
  code: ErrorCode,
  message: string,
): AnswerOf<typeof LoginDocument> => ({
  login: { __typename: 'AuthenticationError', code, message },
});

/** The same refusal on the exchange, which a biometric sign-in runs. */
const exchangeRefusal = (
  code: ErrorCode,
  message: string,
): AnswerOf<typeof ExchangeDeviceCredentialDocument> => ({
  exchangeDeviceCredential: {
    __typename: 'AuthenticationError',
    code,
    message,
  },
});

/** A slot holding a device credential — the `dc1:` prefix marks it as one. */
const STORED_CREDENTIAL = 'dc1:issued-secret';

let server: EdgeServer;

/** The device id each sign-in presented, as its `x-device-id` header. */
const presented: unknown[] = [];
const SIGN_IN = getOperationAST(LoginDocument)?.name?.value;
const recordDeviceId = new ApolloLink((operation, forward) => {
  if (operation.operationName === SIGN_IN) {
    const { headers } = operation.getContext();
    presented.push(headers?.['x-device-id']);
  }
  return forward(operation);
});

beforeEach(() => {
  jest.clearAllMocks();
  // A refusal holds the biometric button off; each case starts with none.
  useStore.setState({ biometricAttempts: 0, biometricRetryAt: 0 });
  mockHasCredentials.mockResolvedValue(true);
  mockLoadCredentials.mockResolvedValue({
    status: 'read',
    username: INPUT.email,
    password: STORED_CREDENTIAL,
  });
  presented.length = 0;
  server = new EdgeServer();
  deviceClient({
    server: { link: ApolloLink.from([recordDeviceId, server.link]) },
  });
});

// The server pushes only to a session bound to the device, and `authLink`
// sends the id it already holds — none on a cold identity. First in the file,
// as the identity, once held, stays held for the process.
describe('authService.login — device binding', () => {
  it('resolves the device id before the session is minted', async () => {
    expect(getDeviceId()).toBeNull();
    server.answers(
      LoginDocument,
      loginRefusal(ErrorCode.AuthCredentialsInvalid, 'x'),
    );

    await authService.login(INPUT);

    expect(presented).toEqual([expect.stringMatching(/^device_/)]);
    expect(presented).toEqual([getDeviceId()]);
  });
});

describe('authService.login — LoginResult union', () => {
  it('does not authenticate on an error union member', async () => {
    server.answers(
      LoginDocument,
      loginRefusal(ErrorCode.AuthCredentialsInvalid, 'Bad credentials'),
    );

    const ok = await authService.login(INPUT);

    expect(ok).toBe(false);
    // A refusal resolves with data and no transport error, so a presence-only
    // check would have opened a session.
    expect(useStore.getState().user).toBeNull();
    expect(useStore.getState().accessToken).toBeNull();
    expect(useStore.getState().authIsLoading).toBe(false);
  });

  it('toasts the shared copy for the refusal code, not the raw server message', async () => {
    server.answers(
      LoginDocument,
      loginRefusal(
        ErrorCode.AuthCredentialsInvalid,
        'principal/secret mismatch',
      ),
    );

    await authService.login(INPUT);

    expect(toastService.error).toHaveBeenCalledWith(
      t('errors.codes.credentialsInvalid'),
    );
  });

  it('leaves the refusal to a caller that shows it, with no toast', async () => {
    server.answers(
      LoginDocument,
      loginRefusal(ErrorCode.AuthCredentialsInvalid, 'Bad credentials'),
    );
    const onRefusal = jest.fn(() => true);

    const ok = await authService.login(INPUT, { onRefusal });

    expect(ok).toBe(false);
    expect(onRefusal).toHaveBeenCalledWith({
      reason: 'credentialsInvalid',
      message: t('errors.codes.credentialsInvalid'),
    });
    expect(toastService.error).not.toHaveBeenCalled();
    expect(useStore.getState().authIsLoading).toBe(false);
  });

  it('names an unproven mailbox to the caller, which the emailed code clears', async () => {
    server.answers(
      LoginDocument,
      loginRefusal(ErrorCode.AuthEmailNotVerified, 'Verify your email'),
    );
    const onRefusal = jest.fn(() => false);

    await authService.login(INPUT, { onRefusal });

    expect(onRefusal).toHaveBeenCalledWith({ reason: 'emailNotVerified' });
  });

  it('toasts a refusal no screen acts on, without handing it to the caller', async () => {
    server.answers(
      LoginDocument,
      loginRefusal(ErrorCode.AuthAccountLocked, 'Locked'),
    );
    const onRefusal = jest.fn(() => true);

    await authService.login(INPUT, { onRefusal });

    expect(onRefusal).not.toHaveBeenCalled();
    expect(toastService.error).toHaveBeenCalledTimes(1);
  });

  it('still toasts a refusal the caller does not show', async () => {
    server.answers(
      LoginDocument,
      loginRefusal(ErrorCode.AuthCredentialsInvalid, 'Bad credentials'),
    );

    await authService.login(INPUT, { onRefusal: () => false });

    expect(toastService.error).toHaveBeenCalledWith(
      t('errors.codes.credentialsInvalid'),
    );
  });
});

describe('biometric sign-in — stored-credential lifecycle', () => {
  it('keeps the credential when the exchange is refused as credentials-invalid', async () => {
    server.answers(
      ExchangeDeviceCredentialDocument,
      exchangeRefusal(ErrorCode.AuthCredentialsInvalid, 'Bad credentials'),
    );

    const ok = await biometricService.signInWithDeviceCredential(INPUT.email);

    expect(ok).toBe(false);
    // AUTH_DEVICE_CREDENTIAL_INVALID, below, is the one clear-the-slot signal
    // `exchangeDeviceCredential` names, so this code is not proof of a dead secret.
    expect(mockClearCredentials).not.toHaveBeenCalled();
  });

  it('clears stored credentials when the account is suspended', async () => {
    server.answers(
      ExchangeDeviceCredentialDocument,
      exchangeRefusal(ErrorCode.AuthAccountSuspended, 'Account suspended'),
    );

    await biometricService.signInWithDeviceCredential(INPUT.email);

    expect(mockClearCredentials).toHaveBeenCalledWith(INPUT.email);
  });

  // An enrolment made before device credentials existed holds a PASSWORD:
  // the slot is dropped without the secret reaching the network at all.
  it('never presents a pre-migration password, and clears the slot', async () => {
    mockLoadCredentials.mockResolvedValue({
      status: 'read',
      username: INPUT.email,
      password: INPUT.password, // unprefixed: the old shape
    });

    const ok = await biometricService.signInWithDeviceCredential(INPUT.email);

    expect(ok).toBe(false);
    expect(server.requestsFor(ExchangeDeviceCredentialDocument)).toEqual([]);
    expect(mockClearCredentials).toHaveBeenCalledWith(INPUT.email);
  });

  // A refusal that says the credential is dead clears the slot; one that says
  // the request did not arrive must not, or a single blip un-enrols the device.
  it('keeps the credential and records no penalty when the exchange never arrived', async () => {
    server.fails(
      ExchangeDeviceCredentialDocument,
      new Error('Network request failed'),
    );

    const ok = await biometricService.signInWithDeviceCredential(INPUT.email);

    expect(ok).toBe(false);
    expect(mockClearCredentials).not.toHaveBeenCalled();
    // Persisted and not session-scoped: a lockout for an outage outlasts it.
    expect(useStore.getState().biometricAttempts).toBe(0);
  });

  it('still records the penalty when the SERVER refuses', async () => {
    server.answers(
      ExchangeDeviceCredentialDocument,
      exchangeRefusal(ErrorCode.AuthCredentialsInvalid, 'Wrong'),
    );

    await biometricService.signInWithDeviceCredential(INPUT.email);

    expect(useStore.getState().biometricAttempts).toBe(1);
  });

  it('clears the slot when the credential is revoked or expired', async () => {
    server.answers(
      ExchangeDeviceCredentialDocument,
      exchangeRefusal(ErrorCode.AuthDeviceCredentialInvalid, 'Revoked'),
    );

    const ok = await biometricService.signInWithDeviceCredential(INPUT.email);

    expect(ok).toBe(false);
    expect(mockClearCredentials).toHaveBeenCalledWith(INPUT.email);
  });

  it('keeps stored credentials through a temporary account lockout', async () => {
    server.answers(
      ExchangeDeviceCredentialDocument,
      exchangeRefusal(ErrorCode.AuthAccountLocked, 'Too many attempts'),
    );

    const ok = await biometricService.signInWithDeviceCredential(INPUT.email);

    expect(ok).toBe(false);
    // The lockout clears itself; discarding the credentials would force a full
    // biometric re-enrolment over a window that expires on its own.
    expect(mockClearCredentials).not.toHaveBeenCalled();
  });
});
