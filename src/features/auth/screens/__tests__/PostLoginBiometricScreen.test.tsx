import React from 'react';
import { act, render, screen, userEvent } from '@testing-library/react-native';
import { biometricService } from '#services/biometric/deviceCredential';
import { t } from '#i18n';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { PostLoginBiometricScreen } from '../PostLoginBiometricScreen';

jest.mock('#hooks/performance/useScreenTransition');

// The device's biometrics: Face ID is set up and enrols.
jest.mock('#services/biometric/deviceCredential', () => ({
  biometricService: {
    getBiometricInfo: jest.fn(() =>
      Promise.resolve({ isAvailable: true, biometryType: 'Face ID' }),
    ),
    enrolDeviceCredential: jest.fn(() => Promise.resolve('enrolled')),
    checkStoredCredentials: jest.fn(() => Promise.resolve(false)),
    loadStoredCredentials: jest.fn(),
  },
}));

const USER_ID = 'user-1';

const declined = () =>
  useStore.getState().userNavigationStates[USER_ID]
    ?.biometricDeclinedPermanently;

async function arrive() {
  render(<PostLoginBiometricScreen />);
  await act(async () => undefined);
}

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({
    user: {
      id: USER_ID,
      email: 'chef@example.com',
      isEmailVerified: true,
      isOnboarded: true,
    },
    navigationState: 'biometric_setup',
    userNavigationStates: {},
  });
  useStore.getState().setPostLoginCredentials({
    email: 'chef@example.com',
    offer: 'biometrics',
  });
});

afterEach(() => {
  useStore.getState().setPostLoginCredentials(null);
  useStore.setState({ user: null, userNavigationStates: {} });
});

describe('PostLoginBiometricScreen', () => {
  it('offers Face ID sign-in, or not now', async () => {
    await arrive();

    expect(screen.getByTestId('post-login-biometric-screen')).toBeTruthy();
    expect(screen.getByText('Set up Face ID sign-in?')).toBeTruthy();
    expect(screen.getByText('Enable Now')).toBeTruthy();
    expect(screen.getByText('Not now')).toBeTruthy();
  });

  it('declines and enters the app when Not now is pressed', async () => {
    const user = userEvent.setup();
    await arrive();

    await user.press(screen.getByText('Not now'));

    expect(declined()).toBe(true);
    expect(useStore.getState().postLoginCredentials).toBeNull();
    expect(useStore.getState().navigationState).toBe('main_app');
  });

  // Enrolment issues a device-bound credential and stores THAT. The password
  // reaches nothing: it is not an argument, so it cannot be retained.
  it('enrols a device credential and enters the app when Enable Now succeeds', async () => {
    const user = userEvent.setup();
    await arrive();

    await user.press(screen.getByText('Enable Now'));
    await act(async () => undefined);

    expect(biometricService.enrolDeviceCredential).toHaveBeenCalledWith(
      'chef@example.com',
    );
    expect(declined()).toBe(false);
    expect(useStore.getState().navigationState).toBe('main_app');
  });

  // A device without biometrics: the same step offers to remember the sign-in.
  describe('on a device without biometrics', () => {
    const promptDeclined = () =>
      useStore.getState().userNavigationStates[USER_ID]
        ?.credentialPromptDeclined;

    beforeEach(() => {
      useStore.getState().setPostLoginCredentials({
        email: 'chef@example.com',
        offer: 'rememberSignIn',
      });
    });

    it('offers to remember the sign-in for the address, or not now', async () => {
      await arrive();

      expect(screen.getByText(t('rememberMe.title'))).toBeTruthy();
      expect(
        screen.getByText(t('rememberMe.body', { email: 'chef@example.com' })),
      ).toBeTruthy();
      expect(screen.getByText(t('rememberMe.remember'))).toBeTruthy();
      expect(screen.queryByText('Set up Face ID sign-in?')).toBeNull();
    });

    it('enrols a device credential and enters the app on Remember', async () => {
      const user = userEvent.setup();
      await arrive();

      await user.press(screen.getByText(t('rememberMe.remember')));
      await act(async () => undefined);

      expect(biometricService.enrolDeviceCredential).toHaveBeenCalledWith(
        'chef@example.com',
      );
      expect(promptDeclined()).toBeFalsy();
      expect(useStore.getState().postLoginCredentials).toBeNull();
      expect(useStore.getState().navigationState).toBe('main_app');
    });

    it('says the sign-in was not saved, and still enters the app', async () => {
      jest
        .mocked(biometricService.enrolDeviceCredential)
        .mockResolvedValueOnce('unsaved');
      const toast = jest.spyOn(toastService, 'error');
      const user = userEvent.setup();
      await arrive();

      await user.press(screen.getByText(t('rememberMe.remember')));
      await act(async () => undefined);

      expect(toast).toHaveBeenCalledWith(t('errors.saveLoginFailed'));
      expect(useStore.getState().navigationState).toBe('main_app');
      toast.mockRestore();
    });

    it('is not offered again on this install after Not now', async () => {
      const user = userEvent.setup();
      await arrive();

      await user.press(screen.getByText(t('rememberMe.notNow')));

      expect(promptDeclined()).toBe(true);
      expect(biometricService.enrolDeviceCredential).not.toHaveBeenCalled();
      expect(useStore.getState().navigationState).toBe('main_app');
    });
  });
});
