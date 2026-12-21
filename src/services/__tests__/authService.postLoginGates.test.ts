// What a password sign-in opens onto: the biometric enrolment gate, the
// RememberMe fallback, or the app; and what it does with a stored fingerprint
// sign-in the server may have revoked meanwhile.

jest.mock('#native/storage/keychain', () =>
  jest.requireActual('#/test-utils/memoryKeychain').memoryKeychainModule(),
);

import { ApolloLink } from '@apollo/client';
import { getOperationAST } from 'graphql';
import { deviceClient } from '#/test-utils/builders/deviceClient';
import {
  aRefusal,
  EdgeServer,
  type AnswerOf,
} from '#/test-utils/builders/edgeServer';
import { memoryKeychain } from '#/test-utils/memoryKeychain';
import type { SignInCredentials } from '#features/auth/domain/credentials';
import { useStore } from '#store';
import { recordApiReachability } from '#store/networkAccessors';
import { ensureDeviceId } from '#services/auth/deviceId';
import {
  LoginDocument,
  MyDeviceCredentialsDocument,
} from '#operations/auth/auth.generated';
import { TopLevelErrorCode } from '#graphql/generated/schemaTypes';
import { authService } from '#services/authService';
import { registerMobileSessionHost } from '#app/mobileSessionHost';
import { NetworkRequestError } from '#utils/errors/networkRequestError';

registerMobileSessionHost();

const INPUT: SignInCredentials = {
  email: 'ada@example.com',
  password: 'pw-12345',
};
const USER_ID = 'u1';

const signedIn = (
  user: { isEmailVerified?: boolean } = {},
): AnswerOf<typeof LoginDocument> => ({
  login: {
    __typename: 'AuthPayload',
    session: { accessToken: 'at', refreshToken: 'rt' },
    user: {
      __typename: 'User',
      id: USER_ID,
      email: INPUT.email,
      isEmailVerified: true,
      isOnboarded: true,
      ...user,
    },
  },
});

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

/** The headers each credentials listing reached the server with. */
const headers: Array<Record<string, unknown> | undefined> = [];
const LISTING = getOperationAST(MyDeviceCredentialsDocument)?.name?.value;
const recordHeaders = new ApolloLink((operation, forward) => {
  if (operation.operationName === LISTING) {
    headers.push(operation.getContext().headers);
  }
  return forward(operation);
});

let server: EdgeServer;

/** Signs in, the server answering `login` and the credentials listing. */
async function signIn(credentials?: Listing) {
  server.answers(LoginDocument, signedIn());
  if (credentials) server.answers(MyDeviceCredentialsDocument, credentials);
  return authService.login(INPUT);
}

const declined = (flags: {
  biometricDeclinedPermanently?: boolean;
  credentialPromptDeclined?: boolean;
}) => {
  useStore.getState().setUserNavigationState(USER_ID, flags);
};

const state = () => useStore.getState();

beforeEach(() => {
  jest.clearAllMocks();
  headers.length = 0;
  memoryKeychain.reset();
  useStore.getState().clearAuth();
  useStore.setState({
    isOnline: true,
    apiReachable: true,
    authIsLoading: false,
    navigationState: 'auth',
    postLoginCredentials: null,
    hasStoredCredentials: false,
    userNavigationStates: {},
  });
  server = new EdgeServer();
  deviceClient({
    server: { link: ApolloLink.from([recordHeaders, server.link]) },
  });
});

describe('the RememberMe fallback', () => {
  it('is offered when the device cannot do biometrics at all', async () => {
    memoryKeychain.withoutBiometrics();

    await signIn();

    // The set-up step offers it, as it offers biometrics where they work.
    expect(state().postLoginCredentials).toEqual({
      email: INPUT.email,
      offer: 'rememberSignIn',
    });
    expect(state().navigationState).toBe('biometric_setup');
  });

  it('is not offered to someone who permanently declined biometrics', async () => {
    // Its slot is the biometric one, so even a device without the hardware
    // does not offer it to someone who refused that.
    memoryKeychain.withoutBiometrics();
    declined({ biometricDeclinedPermanently: true });

    await signIn();

    expect(state().postLoginCredentials).toBeNull();
    expect(state().navigationState).toBe('main_app');
  });

  it('is not offered over a stored sign-in', async () => {
    memoryKeychain.withoutBiometrics();
    memoryKeychain.hold(INPUT.email, 'dc1:secret');

    await signIn();

    expect(state().postLoginCredentials).toBeNull();
    expect(state().navigationState).toBe('main_app');
  });

  it('gives way to the biometric offer where biometrics are available', async () => {
    await signIn();

    expect(state().postLoginCredentials).toEqual({
      email: INPUT.email,
      offer: 'biometrics',
    });
    expect(state().navigationState).toBe('biometric_setup');
  });
});

describe('an account not yet verified', () => {
  it('goes to verification, its stored sign-in left unasked about', async () => {
    memoryKeychain.hold(INPUT.email, 'dc1:secret');
    server
      .answers(LoginDocument, signedIn({ isEmailVerified: false }))
      .answers(MyDeviceCredentialsDocument, listing());

    await authService.login(INPUT);

    expect(state().navigationState).toBe('verification');
    expect(memoryKeychain.slotOf(INPUT.email)).toBe('dc1:secret');
    expect(server.requestsFor(MyDeviceCredentialsDocument)).toEqual([]);
  });
});

// A password change or reset revokes this device's credential server-side and
// tells no device, so the slot still reads as set up until something asks.
describe('a stored fingerprint sign-in, after a password sign-in', () => {
  beforeEach(() => {
    memoryKeychain.hold(INPUT.email, 'dc1:secret');
  });

  it('is kept while the server lists it for this device, asked with the sign-in token', async () => {
    const thisDevice = await ensureDeviceId();
    if (!thisDevice) throw new Error('no device id');

    await signIn(listing('other-device', thisDevice));

    expect(server.requestsFor(MyDeviceCredentialsDocument)).toHaveLength(1);
    expect(headers.at(-1)).toEqual(
      expect.objectContaining({ authorization: 'Bearer at' }),
    );
    expect(memoryKeychain.slotOf(INPUT.email)).toBe('dc1:secret');
    expect(state().navigationState).toBe('main_app');
  });

  it('is removed and set up again once the server no longer lists it', async () => {
    useStore.setState({ hasStoredCredentials: true });

    await signIn(listing('other-device'));

    expect(memoryKeychain.slotOf(INPUT.email)).toBeUndefined();
    expect(state().hasStoredCredentials).toBe(false);
    expect(state().navigationState).toBe('biometric_setup');
  });

  it('is removed without a prompt for someone who declined biometrics', async () => {
    declined({ biometricDeclinedPermanently: true });

    await signIn(listing());

    expect(memoryKeychain.slotOf(INPUT.email)).toBeUndefined();
    expect(state().navigationState).toBe('main_app');
  });

  it.each([
    [
      'cannot be asked',
      // The transport's own failure, which the retry link would try again.
      () =>
        server.fails(
          MyDeviceCredentialsDocument,
          new NetworkRequestError('Network request failed'),
        ),
    ],
    [
      'answers beside a failure',
      () =>
        server.answers(MyDeviceCredentialsDocument, listing(), {
          errors: [aRefusal(TopLevelErrorCode.InternalServerError)],
        }),
    ],
  ])('is kept, asked once, when the server %s', async (_, fails) => {
    useStore.setState({ hasStoredCredentials: true });
    fails();

    await signIn();

    // Asked once: the sign-in waits on no retry.
    expect(server.requestsFor(MyDeviceCredentialsDocument)).toHaveLength(1);
    expect(memoryKeychain.slotOf(INPUT.email)).toBe('dc1:secret');
    expect(state().hasStoredCredentials).toBe(true);
    expect(state().navigationState).toBe('main_app');
  });

  it('is kept, and not asked about, when the link drops as the sign-in lands', async () => {
    // The sign-in's answer is the first proof the API is reachable; the
    // device reports its link gone the moment that proof lands.
    useStore.setState({ apiReachable: null });
    const unsubscribe = useStore.subscribe(({ apiReachable }) => {
      if (apiReachable !== true) return;
      unsubscribe();
      useStore.getState().setNetworkStatus({
        isOnline: false,
        isInternetReachable: false,
        networkType: 'none',
      });
    });

    await signIn(listing());

    expect(server.requestsFor(MyDeviceCredentialsDocument)).toEqual([]);
    expect(memoryKeychain.slotOf(INPUT.email)).toBe('dc1:secret');
    expect(state().navigationState).toBe('main_app');
  });

  it('is kept, and not asked about, when the API is found down as the sign-in lands', async () => {
    // The device keeps its link; the breaker, open from a failure, records
    // the API down as the sign-in's answer lands, and the API is back before
    // its next probe: only the check's own guard leaves the server unasked.
    useStore.setState({ apiReachable: null });
    const unsubscribe = useStore.subscribe(({ apiReachable }) => {
      if (apiReachable !== true) return;
      unsubscribe();
      recordApiReachability(false);
    });

    await signIn(listing());

    expect(server.requestsFor(MyDeviceCredentialsDocument)).toEqual([]);
    expect(memoryKeychain.slotOf(INPUT.email)).toBe('dc1:secret');
    expect(state().navigationState).toBe('main_app');
  });
});
