import { act, fireEvent, screen } from '@testing-library/react-native';
import {
  EdgeServer,
  renderScreenOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { authService } from '#services/authService';
import { biometricService } from '#services/biometric/deviceCredential';
import { Telemetry } from '#services/telemetry';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { authTestIDs } from '#features/auth/testIDs';
import { ErrorCode, ErrorDisposition } from '#graphql/generated/schemaTypes';
import { LoginDocument } from '#operations/auth/auth.generated';
import { AuthStack } from '#navigation/stacks/AuthStack';

const t = translateIn('auth');

/** The sign-in screen where the app shows it: `Login` in the auth stack. */
const openLogin = (options: Parameters<typeof renderScreenOnDevice>[2] = {}) =>
  renderScreenOnDevice(
    AuthStack,
    { name: 'Auth', params: { screen: 'Login' } },
    options,
  );
const EMAIL = 'chef@example.com';
const BIOMETRIC = /fingerprint|biometric|touch id|face id/i;

/** Opens the screen on a server that refuses the sign-in with `code`. */
const openRefusing = (code: ErrorCode) => {
  const server = new EdgeServer().answers(LoginDocument, {
    login: {
      __typename: 'AuthenticationError',
      code,
      disposition: ErrorDisposition.Fail,
      message: 'Refused',
    },
  });
  openLogin({ link: server.link, realLinks: true });
  return server;
};

/** Types a well-formed sign-in and sends it. */
function signIn() {
  fireEvent.changeText(screen.getByTestId(authTestIDs.loginEmailInput), EMAIL);
  fireEvent.changeText(
    screen.getByTestId(authTestIDs.loginPasswordInput),
    'Secret123',
  );
  fireEvent.press(screen.getByTestId(authTestIDs.loginSubmitButton));
}

/** Lets what the screen started resolve: none of it waits on a timer. */
const promisesSettled = () => act(async () => undefined);

beforeEach(() => {
  jest.clearAllMocks();
});

afterEach(() => {
  jest.restoreAllMocks();
  useStore.getState().setPostLoginCredentials(null);
  jest.useRealTimers();
});

describe('LoginScreen', () => {
  it('says it needs a connection offline, sends nothing, and keeps what was typed', async () => {
    const server = new EdgeServer();
    openLogin({ link: server.link, realLinks: true });
    act(() => {
      useStore.setState({ isOnline: false, apiReachable: null });
    });

    signIn();
    await promisesSettled();

    expect(toastService.error).toHaveBeenCalledWith(
      t('errors.codes.needsConnection'),
    );
    expect(server.received).toEqual([]);
    expect(screen.getByTestId(authTestIDs.loginEmailInput)).toHaveDisplayValue(
      EMAIL,
    );
    expect(
      screen.getByTestId(authTestIDs.loginPasswordInput),
    ).toHaveDisplayValue('Secret123');
  });

  it('asks for a sign-in', () => {
    openLogin();

    expect(screen.getByText('Sign in to Sous Chef')).toBeTruthy();
    expect(screen.getByText('Access your pantry and more')).toBeTruthy();
    expect(screen.getByText('Sign in')).toBeTruthy();
    expect(screen.getByTestId(authTestIDs.loginSignUpLink)).toHaveTextContent(
      "Don't have an account? Create account",
    );
  });

  it.each([
    [
      'a reset',
      () => screen.getByText('Forgot password?'),
      authTestIDs.forgotPasswordScreen,
    ],
    [
      'sign-up',
      () => screen.getByTestId(authTestIDs.loginSignUpLink),
      authTestIDs.signUpScreen,
    ],
  ])('offers a way to %s', (_way, link, opened) => {
    openLogin();

    fireEvent.press(link());

    expect(screen.getByTestId(opened)).toBeVisible();
    expect(screen.queryByTestId(authTestIDs.loginScreen)).toBeNull();
  });

  // The mount check cannot answer for a slot proven unusable AFTER it, and the
  // affordance is the only thing offering a credential that is already dead.
  it('takes the biometric affordance down when the slot is forgotten', async () => {
    jest
      .spyOn(biometricService, 'getLastBiometricEmail')
      .mockResolvedValue(EMAIL);
    jest
      .spyOn(biometricService, 'checkStoredCredentials')
      .mockResolvedValue(true);
    jest.spyOn(biometricService, 'getBiometricInfo').mockResolvedValue({
      isAvailable: true,
      biometryType: 'Fingerprint',
    });
    useStore.getState().setHasStoredCredentials(true);

    openLogin();
    await promisesSettled();
    expect(screen.getByLabelText(BIOMETRIC)).toBeTruthy();

    // What `forgetBiometricSlot` writes when a slot is proven unusable.
    act(() => {
      useStore.getState().setHasStoredCredentials(false);
    });

    expect(screen.queryByLabelText(BIOMETRIC)).toBeNull();
  });

  // AUTH_EMAIL_NOT_VERIFIED is a 403 that leaves the credential valid, and the
  // emailed code is what clears it. Left as a toast on this form, the only
  // thing the reader can do is submit the same password again.
  it('offers code entry when the mailbox is unverified, with a way back', async () => {
    const server = openRefusing(ErrorCode.AuthEmailNotVerified);

    signIn();
    await server.answered(LoginDocument);
    expect(screen.getByTestId(authTestIDs.codeVerificationScreen)).toBeTruthy();
    expect(screen.getByText(EMAIL)).toBeTruthy();

    // Every exit navigates to Login, the route already focused, so the screen
    // swapped in takes itself away.
    fireEvent.press(screen.getByTestId(authTestIDs.codeVerificationSignInLink));

    expect(screen.getByTestId(authTestIDs.loginScreen)).toBeTruthy();
    expect(screen.queryByTestId(authTestIDs.codeVerificationScreen)).toBeNull();
  });

  it('keeps wrong credentials on the form, without a toast, until a field changes', async () => {
    // The case lets 10 s pass with the refusal shown.
    jest.useFakeTimers();
    const server = openRefusing(ErrorCode.AuthCredentialsInvalid);

    signIn();
    await server.answered(LoginDocument);
    expect(screen.getByText('Invalid email or password')).toBeTruthy();
    expect(screen.queryByTestId(authTestIDs.codeVerificationScreen)).toBeNull();
    expect(Telemetry.trackActivity).toHaveBeenCalledWith('login_attempt', {
      method: 'email_password',
    });
    expect(Telemetry.trackActivity).not.toHaveBeenCalledWith(
      'login_success',
      expect.anything(),
    );
    await act(async () => {
      jest.advanceTimersByTime(10_000);
    });
    expect(screen.getByText('Invalid email or password')).toBeTruthy();
    expect(toastService.error).not.toHaveBeenCalled();

    fireEvent.changeText(
      screen.getByTestId(authTestIDs.loginEmailInput),
      'chef2@example.com',
    );
    expect(screen.queryByText('Invalid email or password')).toBeNull();
  });

  it('records the attempt and its success as activity, which ships at any log floor', async () => {
    jest.spyOn(authService, 'login').mockResolvedValue(true);
    openLogin();

    signIn();
    await promisesSettled();

    expect(jest.mocked(Telemetry.trackActivity).mock.calls).toEqual([
      ['login_attempt', { method: 'email_password' }],
      ['login_success', { method: 'email_password' }],
    ]);
  });
});

describe('LoginScreen remembering the sign-in', () => {
  // The set-up step after sign-in offers it (PostLoginBiometricScreen).
  it('asks nothing over the sign-in screen', async () => {
    useStore
      .getState()
      .setPostLoginCredentials({ email: EMAIL, offer: 'rememberSignIn' });

    openLogin();
    await promisesSettled();

    expect(alertService.alert).not.toHaveBeenCalled();
  });
});
