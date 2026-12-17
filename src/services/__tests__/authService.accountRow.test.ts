// A sign-in lands the account's row before the session's first frame, so
// amounts read in the account's unit system with no feed pull yet.

jest.mock('#native/storage/keychain', () =>
  jest.requireActual('#/test-utils/memoryKeychain').memoryKeychainModule(),
);

import { renderHook } from '@testing-library/react-native';
import { deviceClient } from '#/test-utils/builders/deviceClient';
import { EdgeServer } from '#/test-utils/builders/edgeServer';
import { memoryKeychain } from '#/test-utils/memoryKeychain';
import { UnitSystem } from '#graphql/generated/schemaTypes';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';
import { LoginDocument } from '#operations/auth/auth.generated';
import { RegisterDeviceDocument } from '#operations/auth/device.generated';
import { authService } from '#services/authService';
import { registerMobileSessionHost } from '#app/mobileSessionHost';
import { useStore } from '#store';

registerMobileSessionHost();

let server: EdgeServer;

beforeEach(() => {
  memoryKeychain.reset();
  useStore.getState().clearAuth();
  server = new EdgeServer().answers(LoginDocument, {
    login: {
      __typename: 'AuthPayload',
      session: { accessToken: 'at', refreshToken: 'rt' },
      user: {
        __typename: 'User',
        id: 'u1',
        email: 'ada@example.com',
        isEmailVerified: true,
        isOnboarded: true,
        settings: {
          __typename: 'UserSettings',
          id: 'settings-1',
          preferredUnitSystem: UnitSystem.Imperial,
          deviceUnitSystem: UnitSystem.Metric,
        },
      },
    },
  });
  deviceClient({ server });
});

describe('signing in', () => {
  it('reads amounts in the account’s unit system from the first render, before any pull', async () => {
    await authService.login({ email: 'ada@example.com', password: 'pw-12345' });
    const { result } = renderHook(() => useReadingSystem());

    expect(result.current).toBe(UnitSystem.Imperial);
    // Beside the device's registration, the sign-in is all the server was asked.
    await server.receives(RegisterDeviceDocument);
    expect(server.received).toHaveLength(2);
    expect(server.requestsFor(LoginDocument)).toHaveLength(1);
    expect(server.requestsFor(RegisterDeviceDocument)).toHaveLength(1);
  });
});
