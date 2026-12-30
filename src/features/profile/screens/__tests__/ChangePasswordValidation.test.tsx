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
  name: 'Current password' | 'New password' | 'Confirm new password',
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
      field('Current password'),
    );
    expect(fieldWith(t('commonValidation.passwordRequired'))).toBe(
      field('New password'),
    );
    expect(fieldWith(t('auth.newPasswordConfirmRequired'))).toBe(
      field('Confirm new password'),
    );
  });
});

describe('ChangePasswordScreen — cross-field rules', () => {
  it('says nothing about any field before the first save', async () => {
    const user = userEvent.setup();
    renderOnDevice(<ChangePasswordScreen />);

    await user.type(field('New password'), 'NewPass123');
    await user.type(field('Confirm new password'), 'N');
    expect(field('Confirm new password')).toHaveDisplayValue('N');

    expect(fieldWith(t('auth.currentPasswordRequired'))).toBeNull();
    expect(fieldWith('Passwords must match')).toBeNull();
  });

  it('clears the mismatch once the new password is edited to match', async () => {
    const user = userEvent.setup();
    renderOnDevice(<ChangePasswordScreen />);

    await user.type(field('Current password'), 'OldPass123');
    await user.type(field('New password'), 'NewPass123');
    await user.type(field('Confirm new password'), 'NewPass1234');
    await user.press(screen.getByRole('button', { name: 'Save' }));

    expect(fieldWith('Passwords must match')).toBe(
      field('Confirm new password'),
    );

    // The fix belongs to the OTHER field: the rule reports on the confirmation
    // while reading the new password.
    await user.clear(field('New password'));
    await user.type(field('New password'), 'NewPass1234');

    expect(fieldWith('Passwords must match')).toBeNull();
  });

  it('raises the mismatch when the new password is edited away from it', async () => {
    const user = userEvent.setup();
    renderOnDevice(<ChangePasswordScreen />);

    // Refused blank, so each field is checked again as it changes.
    await user.press(screen.getByRole('button', { name: 'Save' }));
    await user.type(field('Current password'), 'OldPass123');
    await user.type(field('New password'), 'NewPass123');
    await user.type(field('Confirm new password'), 'NewPass123');
    expect(fieldWith('Passwords must match')).toBeNull();

    await user.type(field('New password'), '4');

    expect(fieldWith('Passwords must match')).toBe(
      field('Confirm new password'),
    );
  });
});
