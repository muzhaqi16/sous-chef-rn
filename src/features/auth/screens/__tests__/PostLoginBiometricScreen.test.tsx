import React from 'react';
import { act, render, screen, userEvent } from '@testing-library/react-native';
import { biometricService } from '#services/biometric/deviceCredential';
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
      emailVerified: true,
      onBoarded: true,
    },
    navigationState: 'biometric_setup',
    userNavigationStates: {},
  });
  useStore.getState().setPostLoginCredentials({ email: 'chef@example.com' });
});

afterEach(() => {
  useStore.getState().setPostLoginCredentials(null);
  useStore.setState({ user: null, userNavigationStates: {} });
});

describe('PostLoginBiometricScreen', () => {
  it('offers Face ID sign-in, or not now', async () => {
    await arrive();

    expect(screen.getByTestId('post-login-biometric-screen')).toBeTruthy();
    expect(screen.getByText('Set up Face ID Login?')).toBeTruthy();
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
});
