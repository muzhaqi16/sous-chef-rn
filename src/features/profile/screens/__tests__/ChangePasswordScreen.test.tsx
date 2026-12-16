'use no memo';
import { toastService } from '#services/toastService';
import { authService } from '#services/authService';
import React from 'react';
import { screen, userEvent } from '@testing-library/react-native';
import {
  EdgeServer,
  renderOnDevice,
  type AnswerOf,
} from '#/test-utils/builders/renderOnDevice';
import { drainTimers } from '#/test-utils/drainTimers';
import { ChangePasswordDocument } from '#operations/auth/auth.generated';
import { executeWithLoadingState } from '#utils/finallyHelpers';
import { useStore } from '#store';
import type { Header } from '#components/organisms/Header';
import type { PasswordInputProps } from '#components/molecules/PasswordInput';
import { ChangePasswordScreen } from '../ChangePasswordScreen';

type HeaderProps = React.ComponentProps<typeof Header>;

const mockToastError = jest.mocked(toastService.error);
const mockToastSuccess = jest.mocked(toastService.success);
const mockToastWarning = jest.mocked(toastService.warning);

jest.mock('#hooks/navigation/useAppNavigation');
const mockNav = jest
  .requireMock('#hooks/navigation/useAppNavigation')
  .useAppNavigation();

jest.mock('#utils/finallyHelpers');

jest.mock('#utils/validation/auth', () => ({
  changePasswordSchema: {
    __isYupSchema: true,
    validate: jest.fn().mockResolvedValue({}),
    validateSync: jest.fn(),
    cast: jest.fn((v: unknown) => v),
    describe: jest.fn(() => ({ type: 'object', fields: {} })),
  },
}));

// Accepts the form as filled, so the change sends what was typed.
jest.mock('@hookform/resolvers/yup', () => ({
  yupResolver: () => (values: unknown) =>
    Promise.resolve({ values, errors: {} }),
}));

jest.mock('#components/atoms/Icon', () => ({
  Icon: 'Icon',
}));

jest.mock('#components/organisms/Header', () => {
  const { View, Text, Pressable } = require('react-native');
  return {
    Header: ({ title, onBack }: Pick<HeaderProps, 'title' | 'onBack'>) => (
      <View testID="header">
        <Text>{title}</Text>
        {onBack ? (
          <Pressable testID="header-back" onPress={onBack}>
            <Text>Back</Text>
          </Pressable>
        ) : null}
      </View>
    ),
  };
});

jest.mock('#components/molecules/PasswordInput', () => {
  const { TextInput } = require('react-native');
  return {
    PasswordInput: ({
      value,
      onChangeText,
      placeholder,
      errorMessage,
    }: Pick<
      PasswordInputProps,
      'value' | 'onChangeText' | 'placeholder' | 'errorMessage'
    >) => (
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        testID={`password-input-${placeholder}`}
        accessibilityHint={errorMessage}
      />
    ),
  };
});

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

/** Fills the form and sends it to `server`. */
const submitChange = async (server: EdgeServer) => {
  jest
    .mocked(executeWithLoadingState)
    .mockImplementation(async (fn, setLoading, onError) => {
      setLoading(true);
      try {
        await fn();
      } catch (error) {
        onError?.(error);
      }
      setLoading(false);
    });
  const user = userEvent.setup();
  renderOnDevice(<ChangePasswordScreen />, { link: server.link });
  await user.type(
    screen.getByTestId('password-input-Enter your current password'),
    'OldPass1',
  );
  await user.type(
    screen.getByTestId('password-input-Enter your new password'),
    'NewPass1',
  );
  await user.type(
    screen.getByTestId('password-input-Confirm your new password'),
    'NewPass1',
  );
  await user.press(screen.getByRole('button', { name: 'Change Password' }));
};

/** Sends the change; the server does `during` before it answers. */
const submitWhile = async (during: () => void) => {
  await submitChange(
    new EdgeServer().answersFrom(ChangePasswordDocument, () => {
      during();
      return changed();
    }),
  );
  await drainTimers();
};

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('ChangePasswordScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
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
      'Current Password',
      'New Password',
      'Confirm New Password',
    ]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    expect(
      screen.getByRole('button', { name: 'Change Password' }),
    ).toBeTruthy();
  });

  it('goes back from the header', async () => {
    renderOnDevice(<ChangePasswordScreen />);

    await userEvent.setup().press(screen.getByTestId('header-back'));

    expect(mockNav.goBack).toHaveBeenCalledTimes(1);
  });

  // The server's `message` is English by construction, so the copy comes from
  // the field key, on the input rather than in a toast that names none.
  it('reports a refused password on the field, in the reader’s language', async () => {
    const SERVER_PROSE = 'Password must contain an uppercase letter';
    await submitChange(
      new EdgeServer().answers(ChangePasswordDocument, {
        changePassword: {
          __typename: 'ValidationError',
          code: 'VALIDATION_FAILED',
          message: SERVER_PROSE,
          issues: [{ path: 'newPassword' }],
        },
      }),
    );

    // The mocked PasswordInput surfaces its errorMessage as the a11y hint.
    await drainTimers();
    expect(
      screen.getByTestId('password-input-Enter your new password').props
        .accessibilityHint,
    ).toBe(
      'That password doesn’t meet the rules: 8–72 characters, with an uppercase letter, a lowercase letter and a number.',
    );
    expect(mockToastError).not.toHaveBeenCalledWith(SERVER_PROSE);
  });

  // The change keeps this device signed in; every other one is signed out.
  it('says other devices were signed out when this one stays signed in', async () => {
    await submitChange(changing());

    await drainTimers();
    expect(mockToastSuccess).toHaveBeenCalledWith(
      'Password changed. Your other devices have been signed out.',
    );
  });

  // The biometric sign-in the change revoked could not be renewed.
  it('says biometric sign-in is off when it could not be kept', async () => {
    jest
      .spyOn(authService, 'adoptPasswordChangeSession')
      .mockResolvedValueOnce('dropped');

    await submitChange(changing());

    await drainTimers();
    expect(mockToastWarning).toHaveBeenCalledWith(
      'Password changed. Your other devices have been signed out, and biometric sign-in is now off. Turn it back on in Settings.',
    );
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
