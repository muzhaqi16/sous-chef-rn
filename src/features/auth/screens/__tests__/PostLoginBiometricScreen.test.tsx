jest.mock('#native/storage/keychain', () =>
  jest.requireActual('#/test-utils/memoryKeychain').memoryKeychainModule(),
);

import React from 'react';
import { act, screen, userEvent } from '@testing-library/react-native';
import { translateIn } from '#i18n';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { IssueDeviceCredentialDocument } from '#operations/auth/auth.generated';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { memoryKeychain } from '#/test-utils/memoryKeychain';
import { PostLoginBiometricScreen } from '../PostLoginBiometricScreen';

const t = translateIn('auth');

const EMAIL = 'chef@example.com';
const CREDENTIAL = 'issued-for-this-device';

/** The server issues this device a credential. */
const issuing = () =>
  new EdgeServer().answers(IssueDeviceCredentialDocument, {
    issueDeviceCredential: {
      __typename: 'DeviceCredentialPayload',
      credential: CREDENTIAL,
    },
  });

const USER_ID = 'user-1';

const declined = () =>
  useStore.getState().userNavigationStates[USER_ID]
    ?.biometricDeclinedPermanently;

async function arrive(server = issuing()) {
  renderOnDevice(<PostLoginBiometricScreen />, {
    link: server.link,
    realLinks: true,
  });
  await act(async () => undefined);
  return server;
}

/** The device credential the issue asked for, once its answer is stored. */
async function enrolled(server: EdgeServer) {
  await server.answered(IssueDeviceCredentialDocument);
  await act(async () => undefined);
  return server.requestsFor(IssueDeviceCredentialDocument);
}

beforeEach(() => {
  jest.clearAllMocks();
  // The device's biometrics: Face ID is set up.
  memoryKeychain.reset();
  memoryKeychain.biometryIs('Face ID');
  useStore.setState({
    user: {
      id: USER_ID,
      email: EMAIL,
      isEmailVerified: true,
      isOnboarded: true,
    },
    navigationState: 'biometric_setup',
    userNavigationStates: {},
  });
  useStore.getState().setPostLoginCredentials({
    email: EMAIL,
    offer: 'biometrics',
  });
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
    const server = await arrive();

    await user.press(screen.getByText('Enable Now'));

    expect(await enrolled(server)).toEqual([
      { input: { deviceId: expect.any(String) } },
    ]);
    expect(memoryKeychain.slotOf(EMAIL)).toBe(`dc1:${CREDENTIAL}`);
    expect(declined()).toBe(false);
    expect(useStore.getState().navigationState).toBe('main_app');
  });

  // A device without biometrics: the same step offers to remember the sign-in.
  describe('on a device without biometrics', () => {
    const promptDeclined = () =>
      useStore.getState().userNavigationStates[USER_ID]
        ?.credentialPromptDeclined;

    beforeEach(() => {
      memoryKeychain.withoutBiometrics();
      useStore.getState().setPostLoginCredentials({
        email: EMAIL,
        offer: 'rememberSignIn',
      });
    });

    it('offers to remember the sign-in for the address, or not now', async () => {
      await arrive();

      expect(screen.getByText(t('rememberMe.title'))).toBeTruthy();
      expect(
        screen.getByText(t('rememberMe.body', { email: EMAIL })),
      ).toBeTruthy();
      expect(screen.getByText(t('rememberMe.remember'))).toBeTruthy();
      expect(screen.queryByText('Set up Face ID sign-in?')).toBeNull();
    });

    it('enrols a device credential and enters the app on Remember', async () => {
      const user = userEvent.setup();
      const server = await arrive();

      await user.press(screen.getByText(t('rememberMe.remember')));

      expect(await enrolled(server)).toEqual([
        { input: { deviceId: expect.any(String) } },
      ]);
      expect(memoryKeychain.slotOf(EMAIL)).toBe(`dc1:${CREDENTIAL}`);
      expect(promptDeclined()).toBeFalsy();
      expect(useStore.getState().postLoginCredentials).toBeNull();
      expect(useStore.getState().navigationState).toBe('main_app');
    });

    it('says the sign-in was not saved, and still enters the app', async () => {
      memoryKeychain.failNextSave(new Error('The keystore will not write'));
      const user = userEvent.setup();
      const server = await arrive();

      await user.press(screen.getByText(t('rememberMe.remember')));
      await enrolled(server);

      expect(memoryKeychain.slotOf(EMAIL)).toBeUndefined();
      expect(toastService.error).toHaveBeenCalledWith(
        t('errors.saveLoginFailed'),
      );
      expect(useStore.getState().navigationState).toBe('main_app');
    });

    it('is not offered again on this install after Not now', async () => {
      const user = userEvent.setup();
      const server = await arrive();

      await user.press(screen.getByText(t('rememberMe.notNow')));

      expect(promptDeclined()).toBe(true);
      expect(server.requestsFor(IssueDeviceCredentialDocument)).toEqual([]);
      expect(useStore.getState().navigationState).toBe('main_app');
    });
  });
});
