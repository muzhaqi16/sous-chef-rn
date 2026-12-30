'use no memo';
jest.mock('#native/storage/keychain', () =>
  jest.requireActual('#/test-utils/memoryKeychain').memoryKeychainModule(),
);

import { toastService } from '#services/toastService';
import { alertService } from '#services/alertService';
import React from 'react';
import { screen, userEvent } from '@testing-library/react-native';
import {
  EdgeServer,
  renderOnDevice,
  standIn,
  standInText,
  type AnswerOf,
} from '#/test-utils/builders/renderOnDevice';
import {
  ChangePasswordDocument,
  IssueDeviceCredentialDocument,
} from '#operations/auth/auth.generated';
import { ErrorCode, ErrorDisposition } from '#graphql/generated/schemaTypes';
import { useStore } from '#store';
import { t } from '#i18n';
import { kitTestIDs } from '#components/testIDs';
import { focusedInputs } from '#/test-utils/focusedInputs';
import { memoryKeychain } from '#/test-utils/memoryKeychain';
import { registerMobileSessionHost } from '#app/mobileSessionHost';
import { ChangePasswordScreen } from '../ChangePasswordScreen';

// The change renews the stored sign-in through the step the app registers.
registerMobileSessionHost();

const mockToastError = jest.mocked(toastService.error);
const mockToastSuccess = jest.mocked(toastService.success);
const mockToastWarning = jest.mocked(toastService.warning);

const signedIn = {
  user: {
    id: 'user-1',
    email: 'test@example.com',
    isEmailVerified: true,
    isOnboarded: true,
  },
  accessToken: 'old-access',
  refreshToken: 'old-refresh',
};

/** The change's answer: completed, with a fresh pair. */
const changed = (): AnswerOf<typeof ChangePasswordDocument> => ({
  changePassword: {
    __typename: 'ChangePasswordPayload',
    status: 'COMPLETED',
    session: { accessToken: 'new-access', refreshToken: 'new-refresh' },
  },
});

/** A server whose change answers with a fresh pair. */
const changing = () =>
  new EdgeServer().answers(ChangePasswordDocument, changed());

/** Profile, which the screen was opened from, beneath it. */
const profile = () =>
  screen.getByText(standInText('Profile'), { includeHiddenElements: true });

/** Fills the form, sends it to `server`, and waits for the change's answer. */
const submitChange = async (server: EdgeServer) => {
  const user = userEvent.setup();
  renderOnDevice(<ChangePasswordScreen />, {
    link: server.link,
    realLinks: true,
    from: { name: 'Profile' },
    // Laid out, so a field's error opens to its height.
    layout: { x: 16, y: 120, width: 343, height: 44 },
  });
  await user.type(
    screen.getByPlaceholderText('Enter your current password'),
    'OldPass1',
  );
  await user.type(
    screen.getByPlaceholderText('Enter your new password'),
    'NewPass1',
  );
  await user.type(
    screen.getByPlaceholderText('Confirm your new password'),
    'NewPass1',
  );
  await user.press(screen.getByRole('button', { name: 'Save' }));
  await server.answered(ChangePasswordDocument);
};

/** Sends the change; the server does `during` before it answers. */
const submitWhile = async (during: () => void) => {
  await submitChange(
    new EdgeServer().answersFrom(ChangePasswordDocument, () => {
      during();
      return changed();
    }),
  );
};

describe('ChangePasswordScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    memoryKeychain.reset();
    useStore.setState(signedIn);
  });

  it('asks for the current password and a new one, twice', () => {
    renderOnDevice(<ChangePasswordScreen />);

    expect(
      screen.getByText(
        /Enter your current password and choose a new secure password/,
      ),
    ).toBeTruthy();
    for (const label of [
      'Current password',
      'New password',
      'Confirm new password',
    ]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
  });

  it('says what is missing on Save, on the first field, until it is typed', async () => {
    const user = userEvent.setup();
    renderOnDevice(<ChangePasswordScreen />, { from: { name: 'Profile' } });
    const current = screen.getByPlaceholderText('Enter your current password');
    const missing = () => screen.queryByText(t('auth.currentPasswordRequired'));

    await user.type(current, 'O');
    await user.clear(current);
    expect(missing()).toBeNull();

    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(missing()).toBeTruthy();
    expect(focusedInputs().at(-1)).toMatchObject({
      placeholder: 'Enter your current password',
    });

    await user.type(current, 'OldPass1');
    expect(missing()).toBeNull();
  });

  // Opened alone by its email link, nothing is beneath it: close leaves for
  // the screen the app starts on.
  it('closes to the screen the app starts on when its link opened it alone', async () => {
    renderOnDevice(<ChangePasswordScreen />, { screens: { Home: standIn } });

    await userEvent
      .setup()
      .press(screen.getByTestId(kitTestIDs.headerCloseButton));

    expect(screen.getByText(standInText('Home'))).toBeVisible();
  });

  it('asks before dropping a typed password', async () => {
    const user = userEvent.setup();
    renderOnDevice(<ChangePasswordScreen />, { from: { name: 'Profile' } });
    await user.type(
      screen.getByPlaceholderText('Enter your current password'),
      'OldPass1',
    );

    await user.press(screen.getByTestId(kitTestIDs.headerCloseButton));

    expect(alertService.alert).toHaveBeenCalledWith(
      'Discard changes?',
      'Are you sure you want to discard your changes?',
      expect.anything(),
    );
    expect(profile()).not.toBeVisible();
  });

  // The server's `message` is English by construction, so the copy comes from
  // the field key, on the input rather than in a toast that names none.
  it.each([
    {
      path: 'currentPassword',
      prose: 'Current password is incorrect',
      copy: 'That current password isn’t right. Check it and try again.',
    },
    {
      path: 'newPassword',
      prose: 'Password must contain an uppercase letter',
      copy: 'That password doesn’t meet the rules: 8–72 characters, with an uppercase letter, a lowercase letter and a number.',
    },
  ])(
    'reports a refused $path on its field, in the reader’s language',
    async ({ path, prose, copy }) => {
      await submitChange(
        new EdgeServer().answers(ChangePasswordDocument, {
          changePassword: {
            __typename: 'ValidationError',
            code: 'VALIDATION_FAILED',
            message: prose,
            issues: [{ path }],
          },
        }),
      );

      expect(screen.getByText(copy)).toBeVisible();
      expect(mockToastError).not.toHaveBeenCalled();
    },
  );

  // The change keeps this device signed in; every other one is signed out.
  it('says other devices were signed out when this one stays signed in, and leaves', async () => {
    await submitChange(changing());

    expect(mockToastSuccess).toHaveBeenCalledWith(
      'Password changed. Your other devices have been signed out.',
    );
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(profile()).toBeVisible();
  });

  // The biometric sign-in the change revoked could not be renewed.
  it('says biometric sign-in is off when it could not be kept', async () => {
    memoryKeychain.hold('test@example.com', 'dc1:before-the-change');

    const server = changing().answers(IssueDeviceCredentialDocument, {
      issueDeviceCredential: {
        __typename: 'ForbiddenError',
        code: ErrorCode.Forbidden,
        disposition: ErrorDisposition.Fail,
        message: 'No',
      },
    });

    await submitChange(server);
    await server.answered(IssueDeviceCredentialDocument);

    expect(server.requestsFor(IssueDeviceCredentialDocument)).toHaveLength(1);
    expect(mockToastWarning).toHaveBeenCalledWith(
      'Password changed. Your other devices have been signed out, and biometric sign-in is now off. Turn it back on in Settings.',
    );
    expect(memoryKeychain.slotOf('test@example.com')).toBeUndefined();
  });

  // The change revoked every earlier token, the rotated one included.
  it('keeps this device signed in when a refresh rotated the pair during the change', async () => {
    await submitWhile(() => useStore.setState({ refreshToken: 'rotated' }));

    expect(mockToastSuccess).toHaveBeenCalledWith(
      'Password changed. Your other devices have been signed out.',
    );
    expect(useStore.getState().accessToken).toBe('new-access');
    expect(useStore.getState().refreshToken).toBe('new-refresh');
  });

  it('adopts nothing for a session that ended during the change', async () => {
    await submitWhile(() =>
      useStore.setState({ user: null, accessToken: null, refreshToken: null }),
    );

    expect(mockToastSuccess).toHaveBeenCalledWith(
      'Password changed successfully!',
    );
    expect(useStore.getState().accessToken).toBeNull();
    expect(useStore.getState().refreshToken).toBeNull();
  });
});
