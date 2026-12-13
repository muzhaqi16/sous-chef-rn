import {
  getGenericPassword,
  getInternetCredentials,
} from 'react-native-keychain';
import {
  getLastBiometricEmail,
  hasCredentials,
  loadCredentials,
  loadDeviceId,
  loadPendingRevocations,
  loadSessionTokens,
} from '../keychain';

const mockGetGenericPassword = getGenericPassword as jest.Mock;
const mockGetInternetCredentials = getInternetCredentials as jest.Mock;

/**
 * What a shipped build left in the keychain, under the names it wrote it to.
 * The keychain is keyed by service name, so an update that reads another name
 * finds nothing: everyone is signed out, biometric sign-in is gone and the
 * parked revocations are never sent. Renaming one is a migration.
 */
const SHIPPED_SERVICES = new Map([
  [
    'dev.souschef.app.session.tokens',
    JSON.stringify({ accessToken: 'access-1', refreshToken: 'refresh-1' }),
  ],
  ['dev.souschef.app.device.id', 'device-1'],
  [
    'dev.souschef.app.session.pendingRevocations',
    JSON.stringify([{ refreshToken: 'refresh-0', accessToken: null }]),
  ],
  ['dev.souschef.app.credentials.ana@example.com', 'secret'],
  ['dev.souschef.app.credentials.indicator.ana@example.com', 'true'],
]);
const SHIPPED_BIOMETRIC_EMAIL_SERVER = 'souschefrn-email';

beforeEach(() => {
  mockGetGenericPassword.mockImplementation(
    async (options?: { service?: string }) => {
      const service = options?.service;
      const password = service ? SHIPPED_SERVICES.get(service) : undefined;
      return password === undefined
        ? false
        : { service, username: 'stored', password };
    },
  );
  mockGetInternetCredentials.mockImplementation(async (server: string) =>
    server === SHIPPED_BIOMETRIC_EMAIL_SERVER
      ? { server, username: 'ana@example.com', password: 'ana@example.com' }
      : false,
  );
});

describe('an update reads what the shipped build kept in the keychain', () => {
  it('keeps the person signed in', async () => {
    expect(await loadSessionTokens()).toEqual({
      status: 'ok',
      tokens: { accessToken: 'access-1', refreshToken: 'refresh-1' },
    });
  });

  it('keeps the device the session is bound to', async () => {
    expect(await loadDeviceId()).toEqual({
      status: 'ok',
      deviceId: 'device-1',
    });
  });

  it('still sends the revocations parked before the update', async () => {
    expect(await loadPendingRevocations()).toEqual([
      { refreshToken: 'refresh-0', accessToken: null },
    ]);
  });

  it('keeps biometric sign-in for the account enrolled in it', async () => {
    expect(await getLastBiometricEmail()).toBe('ana@example.com');
    expect(await hasCredentials('ana@example.com')).toBe(true);
    expect(await loadCredentials('ana@example.com')).toEqual({
      status: 'read',
      username: 'stored',
      password: 'secret',
    });
  });
});
