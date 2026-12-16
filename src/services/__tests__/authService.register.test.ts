// `register` is existence-blind and issues no tokens, so a successful one signs
// in with the password just chosen: `login` admits an unverified account, and
// the verification gate (with its skip) takes over. An address that refuses
// that password — one held by another account, or a deleted one pending
// restoration — reports `verificationSent`, silently, and code entry follows.

jest.mock('#native/storage/keychain', () =>
  jest.requireActual('#/test-utils/memoryKeychain').memoryKeychainModule(),
);
// Registering the device runs in the background over native device APIs;
// `deviceRegistration.test.ts` covers it.
jest.mock('#services/device/deviceRegistration', () => ({
  registerDeviceInBackground: jest.fn(),
}));

import { deviceClient } from '#/test-utils/builders/deviceClient';
import { EdgeServer, type AnswerOf } from '#/test-utils/builders/edgeServer';
import { memoryKeychain } from '#/test-utils/memoryKeychain';
import type { NewAccount } from '#features/auth/domain/credentials';
import { useStore } from '#store';
import { useInstallReferralStore } from '#store/installReferralStore';
import { toastService } from '#services/toastService';
import { Telemetry } from '#services/telemetry';
import { ErrorCode, ErrorDisposition } from '#graphql/generated/schemaTypes';
import {
  LoginDocument,
  RegisterDocument,
} from '#operations/auth/auth.generated';
import { authService } from '#services/authService';
import { registerMobileSessionHost } from '#app/mobileSessionHost';

registerMobileSessionHost();

const INPUT: NewAccount = {
  name: 'Ada',
  email: 'ada@example.com',
  password: 'pw-12345',
};
const USER_ID = 'u1';

const REGISTERED: AnswerOf<typeof RegisterDocument> = {
  register: {
    __typename: 'RegisterPayload',
    message: 'A verification link was sent.',
  },
};

/** A sign-in admitting the account `email`, unverified and not onboarded. */
const signedIn = (
  id = USER_ID,
  email = INPUT.email,
  verified = false,
): AnswerOf<typeof LoginDocument> => ({
  login: {
    __typename: 'AuthPayload',
    session: { accessToken: `at-${id}`, refreshToken: `rt-${id}` },
    user: {
      __typename: 'User',
      id,
      email,
      isEmailVerified: verified,
      isOnboarded: verified,
    },
  },
});

const refusedSignIn = (code: ErrorCode): AnswerOf<typeof LoginDocument> => ({
  login: {
    __typename: 'AuthenticationError',
    code,
    disposition: ErrorDisposition.Fail,
    message: 'Refused',
  },
});

let server: EdgeServer;

/** The server registers every address and signs in with `login`. */
const answering = (login: AnswerOf<typeof LoginDocument> = signedIn()) => {
  server.answers(RegisterDocument, REGISTERED).answers(LoginDocument, login);
};

beforeEach(() => {
  jest.clearAllMocks();
  memoryKeychain.reset();
  useStore.getState().clearAuth();
  useStore.setState({
    isOnline: true,
    apiReachable: true,
    authIsLoading: false,
    navigationState: 'auth',
    userConsent: null,
  });
  useInstallReferralStore.setState({
    acquisition: null,
    attributedUserId: null,
  });
  server = new EdgeServer();
  deviceClient({ server });
});

const signUpsCounted = () =>
  jest
    .mocked(Telemetry.trackEvent)
    .mock.calls.filter(([event]) => event === 'signup_completed');

describe('where the install came from', () => {
  it('rides with the registration that creates the account', async () => {
    useInstallReferralStore.setState({
      acquisition: { source: 'reddit', medium: 'social', campaign: 'launch' },
    });
    answering();

    await authService.register(INPUT);

    expect(server.requestsFor(RegisterDocument)).toEqual([
      {
        input: {
          ...INPUT,
          acquisition: {
            utmSource: 'reddit',
            utmMedium: 'social',
            utmCampaign: 'launch',
          },
        },
      },
    ]);
  });

  it("is left out of a second account's registration on the same install", async () => {
    useInstallReferralStore.setState({
      acquisition: { source: 'reddit', medium: 'social', campaign: 'launch' },
    });
    answering();
    await authService.register(INPUT);
    expect(useInstallReferralStore.getState().attributedUserId).toBe(USER_ID);

    useStore.getState().clearAuth();
    server.answers(LoginDocument, signedIn('u2', 'grace@example.com'));
    await authService.register({ ...INPUT, email: 'grace@example.com' });

    expect(server.requestsFor(RegisterDocument).at(-1)).toEqual({
      input: { ...INPUT, email: 'grace@example.com' },
    });
    expect(useInstallReferralStore.getState().attributedUserId).toBe(USER_ID);
  });

  it('is left out when usage data is declined', async () => {
    useStore.setState({ userConsent: false });
    useInstallReferralStore.setState({
      acquisition: { source: 'reddit', medium: 'social', campaign: 'launch' },
    });
    answering();

    await authService.register(INPUT);

    expect(server.requestsFor(RegisterDocument)).toEqual([{ input: INPUT }]);
  });

  it('is left out when the install named none', async () => {
    answering();

    await authService.register(INPUT);

    expect(server.requestsFor(RegisterDocument)).toEqual([{ input: INPUT }]);
  });
});

describe('the sign-up count', () => {
  it('counts the new, unverified account signed in', async () => {
    useInstallReferralStore.setState({
      acquisition: { source: 'reddit', medium: 'social', campaign: null },
    });
    answering();

    await authService.register(INPUT);

    expect(signUpsCounted()).toEqual([
      ['signup_completed', { method: 'email_password', acq_source: 'reddit' }],
    ]);
  });

  it('counts no address that already had an account', async () => {
    answering(refusedSignIn(ErrorCode.AuthCredentialsInvalid));

    await authService.register(INPUT);

    expect(signUpsCounted()).toEqual([]);
  });

  it('counts no verified account signed in with its own password', async () => {
    answering(signedIn(USER_ID, INPUT.email, true));

    await authService.register(INPUT);

    expect(signUpsCounted()).toEqual([]);
    expect(useInstallReferralStore.getState().attributedUserId).toBeNull();
  });
});

describe('a new account', () => {
  it("opens the account's default home, its pantry left to its rows", async () => {
    useStore.setState({ selectedHomeId: null, selectedPantryId: 'pantry-0' });
    answering({
      login: {
        __typename: 'AuthPayload',
        session: {
          accessToken: `at-${USER_ID}`,
          refreshToken: `rt-${USER_ID}`,
        },
        user: {
          __typename: 'User',
          id: USER_ID,
          email: INPUT.email,
          isEmailVerified: false,
          isOnboarded: false,
          defaultHomeId: 'home-1',
        },
      },
    });

    await authService.register(INPUT);

    expect(useStore.getState().selectedHomeId).toBe('home-1');
    expect(useStore.getState().selectedPantryId).toBeNull();
  });

  it('is signed in with the password chosen, so the verification gate takes over', async () => {
    answering();

    const outcome = await authService.register(INPUT);

    expect(outcome).toBe('signedIn');
    expect(server.requestsFor(LoginDocument)).toEqual([
      { input: { email: INPUT.email, password: INPUT.password } },
    ]);
    const state = useStore.getState();
    expect(state.user?.id).toBe(USER_ID);
    expect(state.navigationState).toBe('verification');
    expect(state.authIsLoading).toBe(false);
  });

  it('starts at the verification step even after an earlier skip', async () => {
    useStore
      .getState()
      .setUserNavigationState(USER_ID, { verificationSkipped: true });
    answering();

    await authService.register(INPUT);

    expect(
      useStore.getState().getUserNavigationState(USER_ID)?.verificationSkipped,
    ).toBe(false);
  });

  it('never has its password written down', async () => {
    answering();

    await authService.register(INPUT);

    expect(memoryKeychain.slotOf(INPUT.email)).toBeUndefined();
    expect(JSON.stringify(useStore.getState())).not.toContain(INPUT.password);
  });
});

describe('an address that refuses the new password', () => {
  it.each([ErrorCode.AuthCredentialsInvalid, ErrorCode.AuthEmailNotVerified])(
    'falls back to code entry without a word on %s',
    async code => {
      // A taken address refuses the new password; a deleted one pending
      // restoration refuses every password until the code is redeemed.
      answering(refusedSignIn(code));

      const outcome = await authService.register(INPUT);

      expect(outcome).toBe('verificationSent');
      expect(useStore.getState().user).toBeNull();
      expect(toastService.error).not.toHaveBeenCalled();
      expect(useStore.getState().authIsLoading).toBe(false);
    },
  );

  it('falls back to code entry without a word when the sign-in fails in transit', async () => {
    server
      .answers(RegisterDocument, REGISTERED)
      .fails(LoginDocument, new Error('Network request failed'));

    const outcome = await authService.register(INPUT);

    expect(outcome).toBe('verificationSent');
    expect(toastService.error).not.toHaveBeenCalled();
  });
});

describe('a refused registration', () => {
  it("says the app's own copy and tries no sign-in", async () => {
    server.answers(RegisterDocument, {
      register: {
        __typename: 'ValidationError',
        issues: [{ path: 'email' }],
        code: ErrorCode.ValidationFailed,
        disposition: ErrorDisposition.Fail,
        message: 'Email is invalid.',
      },
    });

    const outcome = await authService.register(INPUT);

    expect(outcome).toBe('failed');
    // Never the server's sentence: it is English by construction.
    expect(toastService.error).not.toHaveBeenCalledWith('Email is invalid.');
    expect(toastService.error).toHaveBeenCalledTimes(1);
    expect(server.requestsFor(LoginDocument)).toEqual([]);
    expect(useStore.getState().authIsLoading).toBe(false);
  });

  it('drops a sign-in token the server no longer honours', async () => {
    useStore.setState({ accessToken: 'stale', refreshToken: 'stale-rt' });
    server.fails(RegisterDocument, {
      message: 'Token expired',
      extensions: { code: ErrorCode.AuthTokenExpired },
    });

    await authService.register(INPUT);

    expect(useStore.getState().accessToken).toBeNull();
  });
});
