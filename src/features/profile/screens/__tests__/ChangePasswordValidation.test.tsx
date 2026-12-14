'use no memo';
import React from 'react';
import { screen, userEvent } from '@testing-library/react-native';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { t } from '#i18n';
import { drainTimers } from '#/test-utils/drainTimers';
import type { PasswordInputProps } from '#components/molecules/PasswordInput';
import { ChangePasswordScreen } from '../ChangePasswordScreen';

/**
 * The rules run for real here — the sibling suite mocks the schema and the
 * resolver, which is what let a rule reporting on ANOTHER field go unnoticed.
 * react-hook-form writes back only the changed field's error, so a rule left
 * un-run is a message missing from the field it belongs to.
 */

jest.mock('#hooks/navigation/useAppNavigation');

jest.mock('#components/atoms/Icon', () => ({
  Icon: 'Icon',
}));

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

const CURRENT = 'password-input-Enter your current password';
const NEW = 'password-input-Enter your new password';
const CONFIRM = 'password-input-Confirm your new password';

const confirmError = () =>
  screen.getByTestId(CONFIRM).props.accessibilityHint as string | undefined;
const newError = () =>
  screen.getByTestId(NEW).props.accessibilityHint as string | undefined;

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('ChangePasswordScreen — submitting', () => {
  // Submit stays pressable: what is missing is said on each field, never by a
  // button that will not answer.
  it('says on each field what it still needs', async () => {
    const user = userEvent.setup();
    renderOnDevice(<ChangePasswordScreen />);

    const submit = screen.getByRole('button', { name: 'Change Password' });
    expect(submit).toBeEnabled();
    await user.press(submit);
    await drainTimers();

    expect(screen.getByTestId(CURRENT).props.accessibilityHint).toBe(
      t('auth.currentPasswordRequired'),
    );
    expect(newError()).toBe(t('commonValidation.passwordRequired'));
    expect(confirmError()).toBe(t('auth.newPasswordConfirmRequired'));
  });
});

describe('ChangePasswordScreen — cross-field rules', () => {
  it('shows nothing under fields the user has not reached', async () => {
    // The sibling rules re-run on every keystroke; a "required" under a field
    // the user has not typed in yet is feedback on nothing they did.
    const user = userEvent.setup();
    renderOnDevice(<ChangePasswordScreen />);

    await user.type(screen.getByTestId(CURRENT), 'O');
    await drainTimers();
    expect(screen.getByTestId(CURRENT).props.value).toBe('O');

    expect(newError()).toBeUndefined();
    expect(confirmError()).toBeUndefined();
  });

  it('clears the mismatch once the new password is edited to match', async () => {
    const user = userEvent.setup();
    renderOnDevice(<ChangePasswordScreen />);

    await user.type(screen.getByTestId(CURRENT), 'OldPass123');
    await user.type(screen.getByTestId(NEW), 'NewPass123');
    await user.type(screen.getByTestId(CONFIRM), 'NewPass1234');

    await drainTimers();
    expect(confirmError()).toBe('Passwords must match');

    // The fix belongs to the OTHER field: the rule reports on the confirmation
    // while reading the new password.
    await user.clear(screen.getByTestId(NEW));
    await user.type(screen.getByTestId(NEW), 'NewPass1234');

    await drainTimers();
    expect(confirmError()).toBeUndefined();
  });

  it('raises the mismatch when the new password is edited away from it', async () => {
    const user = userEvent.setup();
    renderOnDevice(<ChangePasswordScreen />);

    await user.type(screen.getByTestId(CURRENT), 'OldPass123');
    await user.type(screen.getByTestId(NEW), 'NewPass123');
    await user.type(screen.getByTestId(CONFIRM), 'NewPass123');
    await drainTimers();
    expect(confirmError()).toBeUndefined();

    await user.type(screen.getByTestId(NEW), '4');

    await drainTimers();
    expect(confirmError()).toBe('Passwords must match');
  });
});
