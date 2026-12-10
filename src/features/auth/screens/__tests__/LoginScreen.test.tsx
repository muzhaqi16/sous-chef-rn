import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { t } from '#i18n';
import { drainTimers } from '#/test-utils/drainTimers';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { alertService } from '#services/alertService';
import { authService } from '#services/authService';
import { biometricService } from '#services/biometric/deviceCredential';
import { Telemetry } from '#services/telemetry';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { authTestIDs } from '#features/auth/testIDs';
import { LoginScreen } from '../LoginScreen';

jest.mock('#hooks/navigation/useAppNavigation');

const navigation = jest.mocked(useAppNavigation)();
const EMAIL = 'chef@example.com';
const BIOMETRIC = /fingerprint|biometric|touch id|face id/i;

/** The server refuses the sign-in with `code`. */
const refusing = (code: string) =>
  jest
    .spyOn(authService, 'login')
    .mockImplementation(async (_input, options) => {
      options?.onRefusal?.(code);
      return false;
    });

/** Types a well-formed sign-in and sends it. */
async function signIn() {
  fireEvent.changeText(screen.getByTestId(authTestIDs.loginEmailInput), EMAIL);
  fireEvent.changeText(
    screen.getByTestId(authTestIDs.loginPasswordInput),
    'Secret123',
  );
  fireEvent.press(screen.getByTestId(authTestIDs.loginSubmitButton));
  await drainTimers();
}

beforeEach(() => {
  jest.useFakeTimers();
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
    renderOnDevice(<LoginScreen />, { link: server.link, realLinks: true });
    act(() => {
      useStore.setState({ isOnline: false, apiReachable: null });
    });

    await signIn();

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

  it('asks for a sign-in, with ways to a reset and to sign-up', () => {
    renderOnDevice(<LoginScreen />);

    expect(screen.getByText('Sign in to Sous Chef')).toBeTruthy();
    expect(screen.getByText('Access your pantry and more')).toBeTruthy();
    expect(screen.getByText('Log In')).toBeTruthy();
    expect(screen.getByTestId(authTestIDs.loginSignUpLink)).toHaveTextContent(
      "Don't have an account? Sign Up",
    );
    fireEvent.press(screen.getByText('Forgot password?'));
    fireEvent.press(screen.getByTestId(authTestIDs.loginSignUpLink));

    expect(navigation.toForgotPassword).toHaveBeenCalledTimes(1);
    expect(navigation.toSignUp).toHaveBeenCalledTimes(1);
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

    renderOnDevice(<LoginScreen />);
    await drainTimers();
    expect(screen.getByLabelText(BIOMETRIC)).toBeTruthy();

    // What `forgetBiometricSlot` writes when a slot is proven unusable.
    useStore.getState().setHasStoredCredentials(false);
    await drainTimers();

    expect(screen.queryByLabelText(BIOMETRIC)).toBeNull();
  });

  // AUTH_EMAIL_NOT_VERIFIED is a 403 that leaves the credential valid, and the
  // emailed code is what clears it. Left as a toast on this form, the only
  // thing the reader can do is submit the same password again.
  it('offers code entry when the mailbox is unverified, with a way back', async () => {
    refusing('AUTH_EMAIL_NOT_VERIFIED');
    renderOnDevice(<LoginScreen />);

    await signIn();
    expect(screen.getByTestId(authTestIDs.codeVerificationScreen)).toBeTruthy();
    expect(screen.getByText(EMAIL)).toBeTruthy();

    // Every exit navigates to Login, the route already focused, so the screen
    // swapped in takes itself away.
    fireEvent.press(screen.getByTestId(authTestIDs.codeVerificationSignInLink));
    await drainTimers();

    expect(screen.getByTestId(authTestIDs.loginScreen)).toBeTruthy();
    expect(screen.queryByTestId(authTestIDs.codeVerificationScreen)).toBeNull();
  });

  it('keeps wrong credentials on the form, without a toast, until a field changes', async () => {
    refusing('AUTH_CREDENTIALS_INVALID');
    renderOnDevice(<LoginScreen />);

    await signIn();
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
    renderOnDevice(<LoginScreen />);

    await signIn();

    expect(jest.mocked(Telemetry.trackActivity).mock.calls).toEqual([
      ['login_attempt', { method: 'email_password' }],
      ['login_success', { method: 'email_password' }],
    ]);
  });
});

describe('LoginScreen remembering the sign-in', () => {
  it('prompts once per sign-in however often the screen renders', async () => {
    useStore.getState().setPostLoginCredentials({ email: EMAIL });

    const view = renderOnDevice(<LoginScreen />);
    view.rerender(<LoginScreen />);
    view.rerender(<LoginScreen />);
    await drainTimers();

    expect(alertService.alert).toHaveBeenCalledTimes(1);
    expect(alertService.alert).toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining(EMAIL),
      expect.any(Array),
    );
  });

  it('says so when the sign-in could not be saved, and still enters the app', async () => {
    jest
      .spyOn(jest.requireActual('#services/auth/deviceId'), 'ensureDeviceId')
      .mockResolvedValue(null);
    useStore.getState().setPostLoginCredentials({ email: EMAIL });

    renderOnDevice(<LoginScreen />);
    await drainTimers();
    // Button 1 is "Remember".
    const [, , buttons] = jest.mocked(alertService.alert).mock.calls[0] ?? [];
    buttons?.[1]?.onPress?.();
    await drainTimers();

    expect(toastService.error).toHaveBeenCalledWith(
      'Failed to save login information',
    );
    expect(useStore.getState().navigationState).toBe('main_app');
  });
});
