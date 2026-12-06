// A sign-in lands the account's row before the session's first frame, so
// amounts read in the account's unit system with no feed pull yet.

jest.mock('#apollo/client', () => ({
  restorePersistedCache: jest.fn(),
  flushCachePersistence: jest.fn(),
}));
jest.mock('#native/storage/keychain', () =>
  jest.requireActual('#/test-utils/memoryKeychain').memoryKeychainModule(),
);
jest.mock('#services/device/deviceRegistration', () => ({
  registerDeviceInBackground: jest.fn(),
}));

import { ApolloLink } from '@apollo/client';
import { renderHook } from '@testing-library/react-native';
import { recordMock } from '#/test-utils/apolloMockProvider';
import { registerTestClient } from '#/test-utils/registeredClient';
import { memoryKeychain } from '#/test-utils/memoryKeychain';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { UnitSystem } from '#graphql/generated/schemaTypes';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';
import { LoginDocument } from '#operations/auth/auth.generated';
import { authService } from '#services/authService';
import { registerMobileSessionHost } from '#app/mobileSessionHost';
import { useStore } from '#store';

registerMobileSessionHost();

const signingIn = recordMock(LoginDocument, {
  data: {
    login: {
      __typename: 'AuthPayload',
      session: { accessToken: 'at', refreshToken: 'rt' },
      user: {
        __typename: 'User',
        id: 'u1',
        email: 'ada@example.com',
        emailVerified: true,
        onBoarded: true,
        settings: {
          __typename: 'UserSettings',
          id: 'settings-1',
          preferredUnitSystem: UnitSystem.Imperial,
          deviceUnitSystem: UnitSystem.Metric,
        },
      },
    },
  },
});

beforeEach(() => {
  memoryKeychain.reset();
  useStore.getState().clearAuth();
  openReplicaForSeeds();
});

afterEach(() => {
  dropReplicaForSeeds();
});

describe('signing in', () => {
  it('reads amounts in the account’s unit system from the first render, before any pull', async () => {
    const sent: string[] = [];
    const recording = new ApolloLink((operation, forward) => {
      sent.push(operation.operationName ?? '');
      return forward(operation);
    });
    registerTestClient([signingIn], [recording]);

    await authService.login({ email: 'ada@example.com', password: 'pw-12345' });
    const { result } = renderHook(() => useReadingSystem());

    expect(result.current).toBe(UnitSystem.Imperial);
    expect(sent).toEqual(['Login']);
  });
});
