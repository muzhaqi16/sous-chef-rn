'use no memo';
import { toastService } from '#services/toastService';
import { authService } from '#services/authService';
import React from 'react';
import { screen, userEvent } from '@testing-library/react-native';
import {
  renderWithApollo,
  type MockedResponse,
} from '#/test-utils/apolloMockProvider';
import { drainTimers } from '#/test-utils/drainTimers';
import { ChangePasswordDocument } from '#operations/auth/auth.generated';
import {
  ErrorCode,
  PasswordActionStatus,
} from '#graphql/generated/schemaTypes';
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

jest.mock('@hookform/resolvers/yup', () => ({
  yupResolver: () => jest.fn().mockResolvedValue({ values: {}, errors: {} }),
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
    emailVerified: true,
    onBoarded: true,
  },
  accessToken: 'old-access',
  refreshToken: 'old-refresh',
};

// The change answers with a fresh pair; `during` runs while it is in flight.
const changeAnswering = (during: () => void = () => undefined) => [
  {
    request: { query: ChangePasswordDocument, variables: () => true },
    result: () => {
      during();
      return {
        data: {
          changePassword: {
            __typename: 'ChangePasswordPayload',
            status: PasswordActionStatus.Completed,
            session: {
              __typename: 'SessionTokens',
              accessToken: 'new-access',
              refreshToken: 'new-refresh',
            },
          },
        },
      };
    },
  },
];

const submitChange = async (operationMocks: MockedResponse[]) => {
  (executeWithLoadingState as jest.Mock).mockImplementation(
    async (fn: () => Promise<void>, setLoading: (v: boolean) => void) => {
      setLoading(true);
      await fn();
      setLoading(false);
    },
  );
  const user = userEvent.setup();
  renderWithApollo(<ChangePasswordScreen />, { operationMocks });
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

  it('renders the header with title', () => {
    renderWithApollo(<ChangePasswordScreen />);
    expect(screen.getByTestId('header')).toBeTruthy();
    // Both header and button contain "Change Password" text
    expect(
      screen.getAllByText('Change Password').length,
    ).toBeGreaterThanOrEqual(1);
  });

  it('renders the description text', () => {
    renderWithApollo(<ChangePasswordScreen />);
    expect(
      screen.getByText(
        /Enter your current password and choose a new secure password/,
      ),
    ).toBeTruthy();
  });

  it('renders Current Password field', () => {
    renderWithApollo(<ChangePasswordScreen />);
    expect(screen.getByText('Current Password')).toBeTruthy();
  });

  it('renders New Password field', () => {
    renderWithApollo(<ChangePasswordScreen />);
    expect(screen.getByText('New Password')).toBeTruthy();
  });

  it('renders Confirm New Password field', () => {
    renderWithApollo(<ChangePasswordScreen />);
    expect(screen.getByText('Confirm New Password')).toBeTruthy();
  });

  it('renders the submit button text', () => {
    renderWithApollo(<ChangePasswordScreen />);
    // "Change Password" appears in both header title and submit button
    const elements = screen.getAllByText('Change Password');
    expect(elements.length).toBe(2);
  });

  it('calls goBack when header back button is pressed', async () => {
    const user = userEvent.setup();
    renderWithApollo(<ChangePasswordScreen />);
    await user.press(screen.getByTestId('header-back'));
    expect(mockNav.goBack).toHaveBeenCalledTimes(1);
  });

  // The server refuses a weak password with a ValidationError naming the field.
  // Its `message` is English by construction, so the copy has to come from the
  // field key — and it belongs on the input, not in a toast that covers the
  // form and, once dismissed, cannot say which input it meant.
  it('reports a refused password on the field, in the reader’s language', async () => {
    (executeWithLoadingState as jest.Mock).mockImplementation(
      async (
        fn: () => Promise<void>,
        setLoading: (v: boolean) => void,
        onError?: (e: unknown) => void,
      ) => {
        setLoading(true);
        try {
          await fn();
        } catch (error) {
          onError?.(error);
        } finally {
          setLoading(false);
        }
      },
    );

    const SERVER_PROSE = 'Password must contain an uppercase letter';
    const operationMocks: MockedResponse[] = [
      {
        request: {
          query: ChangePasswordDocument,
          variables: () => true,
        },
        result: {
          data: {
            changePassword: {
              __typename: 'ValidationError',
              code: ErrorCode.ValidationFailed,
              message: SERVER_PROSE,
              issues: [{ path: 'newPassword' }],
            },
          },
        },
      },
    ];

    const user = userEvent.setup();
    renderWithApollo(<ChangePasswordScreen />, { operationMocks });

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
    (executeWithLoadingState as jest.Mock).mockImplementation(
      async (fn: () => Promise<void>, setLoading: (v: boolean) => void) => {
        setLoading(true);
        await fn();
        setLoading(false);
      },
    );
    const operationMocks: MockedResponse[] = [
      {
        request: { query: ChangePasswordDocument, variables: () => true },
        result: {
          data: {
            changePassword: {
              __typename: 'ChangePasswordPayload',
              status: PasswordActionStatus.Completed,
              session: {
                __typename: 'SessionTokens',
                accessToken: 'new-access',
                refreshToken: 'new-refresh',
              },
            },
          },
        },
      },
    ];

    const user = userEvent.setup();
    renderWithApollo(<ChangePasswordScreen />, { operationMocks });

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
    (executeWithLoadingState as jest.Mock).mockImplementation(
      async (fn: () => Promise<void>, setLoading: (v: boolean) => void) => {
        setLoading(true);
        await fn();
        setLoading(false);
      },
    );
    const operationMocks: MockedResponse[] = [
      {
        request: { query: ChangePasswordDocument, variables: () => true },
        result: {
          data: {
            changePassword: {
              __typename: 'ChangePasswordPayload',
              status: PasswordActionStatus.Completed,
              session: {
                __typename: 'SessionTokens',
                accessToken: 'new-access',
                refreshToken: 'new-refresh',
              },
            },
          },
        },
      },
    ];

    const user = userEvent.setup();
    renderWithApollo(<ChangePasswordScreen />, { operationMocks });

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

    await drainTimers();
    expect(mockToastWarning).toHaveBeenCalledWith(
      'Password changed. Your other devices have been signed out, and biometric sign-in is now off. Turn it back on in Settings.',
    );
  });

  // The change revoked every earlier token, the rotated one included.
  it('keeps this device signed in when a refresh rotated the pair during the change', async () => {
    await submitChange(
      changeAnswering(() => useStore.setState({ refreshToken: 'rotated' })),
    );

    await drainTimers();
    expect(mockToastSuccess).toHaveBeenCalledWith(
      'Password changed. Your other devices have been signed out.',
    );
    expect(useStore.getState().accessToken).toBe('new-access');
    expect(useStore.getState().refreshToken).toBe('new-refresh');
  });

  it('adopts nothing for a session that ended during the change', async () => {
    await submitChange(
      changeAnswering(() =>
        useStore.setState({
          user: null,
          accessToken: null,
          refreshToken: null,
        }),
      ),
    );

    await drainTimers();
    expect(mockToastSuccess).toHaveBeenCalledWith(
      'Password changed successfully!',
    );
    expect(useStore.getState().accessToken).toBeNull();
    expect(useStore.getState().refreshToken).toBeNull();
  });

  it('renders password input placeholders', () => {
    renderWithApollo(<ChangePasswordScreen />);
    expect(
      screen.getByPlaceholderText('Enter your current password'),
    ).toBeTruthy();
    expect(screen.getByPlaceholderText('Enter your new password')).toBeTruthy();
    expect(
      screen.getByPlaceholderText('Confirm your new password'),
    ).toBeTruthy();
  });
});
