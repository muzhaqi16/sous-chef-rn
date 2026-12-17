'use no memo';
jest.mock('#native/storage/keychain', () =>
  jest.requireActual('#/test-utils/memoryKeychain').memoryKeychainModule(),
);

import React from 'react';
import { Platform } from 'react-native';
import {
  act,
  fireEvent,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { BiometricSetupModal } from '#features/profile/components/BiometricSetupModal';
import { IssueDeviceCredentialDocument } from '#operations/auth/auth.generated';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { memoryKeychain } from '#/test-utils/memoryKeychain';

const EMAIL = 'test@example.com';

/** The server issues this device a credential. */
const issuing = () =>
  new EdgeServer().answers(IssueDeviceCredentialDocument, {
    issueDeviceCredential: {
      __typename: 'DeviceCredentialPayload',
      credential: 'issued',
    },
  });

const onComplete = jest.fn();

/** The modal, once the device has said what biometrics it offers. */
async function open(
  mode: 'onboarding' | 'settings' = 'onboarding',
  server = issuing(),
) {
  renderOnDevice(
    <BiometricSetupModal
      visible
      onComplete={onComplete}
      userEmail={EMAIL}
      mode={mode}
    />,
    { link: server.link, realLinks: true },
  );
  await act(async () => undefined);
  return server;
}

const button = (name: 'Enable Now' | 'Set up later') =>
  screen.getByRole('button', { name });

/** Android back, which the OS hands the dialog's Modal, the title's ancestor. */
const androidBack = () => fireEvent(screen.getByRole('header'), 'requestClose');

/** What the enrolment stored, once the issue's answer has been handled. */
async function enrolled(server: EdgeServer) {
  await server.answered(IssueDeviceCredentialDocument);
  await act(async () => undefined);
  return memoryKeychain.slotOf(EMAIL);
}

beforeEach(() => {
  jest.clearAllMocks();
  memoryKeychain.reset();
  memoryKeychain.biometryIs('Face ID');
});

describe('BiometricSetupModal', () => {
  it('completes without enabling when biometrics are not available', async () => {
    memoryKeychain.withoutBiometrics();

    await open();

    expect(onComplete).toHaveBeenCalledWith(false);
    expect(screen.queryByRole('button', { name: 'Enable Now' })).toBeNull();
  });

  it('renders the title with Face ID when biometryType is Face ID', async () => {
    await open();

    expect(
      screen.getByRole('header', { name: 'Enable Face ID sign-in' }),
    ).toBeVisible();
  });

  it('renders the description for Face ID', async () => {
    await open();

    expect(
      screen.getByText(
        /Use Face ID to sign in to your account quickly and securely/,
      ),
    ).toBeVisible();
  });

  it('renders Enable Now and Set up later buttons', async () => {
    await open();

    expect(button('Enable Now')).toBeVisible();
    expect(button('Set up later')).toBeVisible();
  });

  it('calls onComplete(false) when Set up later is pressed', async () => {
    const user = userEvent.setup();
    await open();

    await user.press(button('Set up later'));

    expect(onComplete).toHaveBeenCalledWith(false);
  });

  it('stores an issued credential and calls onComplete(true) when Enable Now succeeds', async () => {
    const user = userEvent.setup();
    const server = await open();

    await user.press(button('Enable Now'));

    expect(await enrolled(server)).toBe('dc1:issued');
    expect(server.requestsFor(IssueDeviceCredentialDocument)).toEqual([
      { input: { deviceId: expect.any(String) } },
    ]);
    expect(onComplete).toHaveBeenCalledWith(true);
  });

  describe('in settings, with a sign-in already stored', () => {
    const enableWithSlot = async () => {
      memoryKeychain.hold(EMAIL, 'dc1:secret');
      const user = userEvent.setup();
      const server = await open('settings');
      expect(button('Enable Now')).toBeVisible();
      await user.press(button('Enable Now'));
      await act(async () => undefined);
      return server;
    };

    it('turns it on once the prompt unlocks the slot', async () => {
      const server = await enableWithSlot();

      expect(onComplete).toHaveBeenCalledWith(true);
      expect(server.requestsFor(IssueDeviceCredentialDocument)).toEqual([]);
    });

    // Dismissing the prompt is the person's answer, not a failure to explain.
    it('leaves it off without an alert when the prompt is dismissed', async () => {
      memoryKeychain.promptAnswers('cancelled');

      await enableWithSlot();

      expect(onComplete).toHaveBeenCalledWith(false);
      expect(alertService.alert).not.toHaveBeenCalled();
    });

    it('explains when the slot cannot be read', async () => {
      memoryKeychain.promptAnswers('unavailable');

      await enableWithSlot();

      expect(alertService.alert).toHaveBeenCalled();
      expect(onComplete).not.toHaveBeenCalled();
    });
  });

  // Back is the one dismissal the disabled Skip button does not cover: taken
  // mid-enrolment it completed false, then the enrolment completed true.
  it('ignores Android back while enrolment runs', async () => {
    const user = userEvent.setup();
    const server = await open(
      'settings',
      issuing().holds(IssueDeviceCredentialDocument),
    );

    await user.press(button('Enable Now'));
    await server.receives(IssueDeviceCredentialDocument);
    androidBack();
    expect(onComplete).not.toHaveBeenCalled();

    await server.release(IssueDeviceCredentialDocument);
    await enrolled(server);
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith(true);
  });

  it('takes Android back as a skip once nothing is running', async () => {
    await open('settings');
    expect(button('Enable Now')).toBeVisible();

    androidBack();

    expect(onComplete).toHaveBeenCalledWith(false);
  });

  // The enrolment reports nothing itself, so this alert is the only message.
  it('says setup failed exactly once when the credential cannot be saved', async () => {
    memoryKeychain.failNextSave(new Error('The keystore will not write'));
    const user = userEvent.setup();
    const server = await open('settings');

    await user.press(button('Enable Now'));

    expect(await enrolled(server)).toBeUndefined();
    expect(alertService.alert).toHaveBeenCalledTimes(1);
    expect(toastService.error).not.toHaveBeenCalled();
  });

  // A field that gates on non-empty and is then discarded reads as a security
  // step and is not one, so the card carries no text input of any kind. Settings
  // mode with nothing stored is the case that asked for a current password.
  it.each(['onboarding', 'settings'] as const)(
    'renders no text input in %s mode',
    async mode => {
      await open(mode);

      expect(button('Enable Now')).toBeVisible();
      // Every text input shows a display value, an empty one included.
      expect(screen.queryAllByDisplayValue(/.*/)).toEqual([]);
    },
  );

  it('renders Touch ID title when biometryType is Touch ID', async () => {
    memoryKeychain.biometryIs('Touch ID');

    await open();

    expect(
      screen.getByRole('header', { name: 'Enable Touch ID sign-in' }),
    ).toBeVisible();
  });

  // Android's `getSupportedBiometryType` answers with the first SENSOR it finds,
  // so a phone carrying both readers says "Fingerprint" for a face unlock. The
  // prompt takes any strong biometric, and the copy has to say so.
  it('names no modality on Android, where the type is a guess', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    memoryKeychain.biometryIs('Fingerprint');

    await open();

    expect(
      screen.getByRole('header', { name: 'Enable Biometric sign-in' }),
    ).toBeVisible();
    expect(
      screen.queryByRole('header', { name: 'Enable Fingerprint sign-in' }),
    ).toBeNull();
  });
});
