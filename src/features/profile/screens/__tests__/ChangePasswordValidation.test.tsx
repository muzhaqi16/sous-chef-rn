'use no memo';
import React from 'react';
import { screen, userEvent } from '@testing-library/react-native';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { translateIn } from '#i18n';
import { ChangePasswordScreen } from '../ChangePasswordScreen';

const t = translateIn('profile');

/**
 * react-hook-form writes back only the changed field's error, so a rule left
 * un-run is a message missing from the field it belongs to.
 */

/** A password field, by the name a screen reader gives it. */
const field = (
  name: 'Current Password' | 'New Password' | 'Confirm New Password',
) => screen.getByLabelText(new RegExp(`^${name}`));

/** The field a screen reader says `error` is wrong with, if any. */
const fieldWith = (error: string) =>
  screen.queryByLabelText(t('a11y.fieldError', { error }), { exact: false });

describe('ChangePasswordScreen — submitting', () => {
  // Submit stays pressable: what is missing is said on each field, never by a
  // button that will not answer.
  it('says on each field what it still needs', async () => {
    const user = userEvent.setup();
    renderOnDevice(<ChangePasswordScreen />);

    const submit = screen.getByRole('button', { name: 'Save' });
    expect(submit).toBeEnabled();
    await user.press(submit);

    expect(fieldWith(t('auth.currentPasswordRequired'))).toBe(
      field('Current Password'),
    );
    expect(fieldWith(t('commonValidation.passwordRequired'))).toBe(
      field('New Password'),
    );
    expect(fieldWith(t('auth.newPasswordConfirmRequired'))).toBe(
      field('Confirm New Password'),
    );
  });
});

describe('ChangePasswordScreen — cross-field rules', () => {
  it('shows nothing under fields the user has not reached', async () => {
    // The sibling rules re-run on every keystroke; a "required" under a field
    // the user has not typed in yet is feedback on nothing they did.
    const user = userEvent.setup();
    renderOnDevice(<ChangePasswordScreen />);

    await user.type(field('Current Password'), 'O');
    expect(field('Current Password')).toHaveDisplayValue('O');

    expect(fieldWith(t('commonValidation.passwordRequired'))).toBeNull();
    expect(fieldWith(t('auth.newPasswordConfirmRequired'))).toBeNull();
  });

  it('clears the mismatch once the new password is edited to match', async () => {
    const user = userEvent.setup();
    renderOnDevice(<ChangePasswordScreen />);

    await user.type(field('Current Password'), 'OldPass123');
    await user.type(field('New Password'), 'NewPass123');
    await user.type(field('Confirm New Password'), 'NewPass1234');

    expect(fieldWith('Passwords must match')).toBe(
      field('Confirm New Password'),
    );

    // The fix belongs to the OTHER field: the rule reports on the confirmation
    // while reading the new password.
    await user.clear(field('New Password'));
    await user.type(field('New Password'), 'NewPass1234');

    expect(fieldWith('Passwords must match')).toBeNull();
  });

  it('raises the mismatch when the new password is edited away from it', async () => {
    const user = userEvent.setup();
    renderOnDevice(<ChangePasswordScreen />);

    await user.type(field('Current Password'), 'OldPass123');
    await user.type(field('New Password'), 'NewPass123');
    await user.type(field('Confirm New Password'), 'NewPass123');
    expect(fieldWith('Passwords must match')).toBeNull();

    await user.type(field('New Password'), '4');

    expect(fieldWith('Passwords must match')).toBe(
      field('Confirm New Password'),
    );
  });
});
