import { object, string } from 'yup';
import {
  emailRule,
  lazyMessage,
  newPasswordRule,
  passwordRule,
} from './common';
import type { KeyUnder } from '#i18n';

const msg = (
  key: KeyUnder<'auth', 'common'>,
  options?: Record<string, unknown>,
) => lazyMessage(`auth.${key}`, options);

// ----------------------------------------------------------------------------

// 1) login (email + password)
export const loginSchema = object({
  email: emailRule,
  password: passwordRule,
});

// ----------------------------------------------------------------------------

// 2) sign-up (name + email + password): the show toggle and a saved
// password replace typing it twice
export const signUpSchema = object({
  name: string().required(msg('fullNameRequired')).min(2, msg('fullNameMin')),
  email: emailRule,
  password: newPasswordRule,
});

// ----------------------------------------------------------------------------

// 3) forgot-password (email only)
export const forgotPasswordSchema = object({
  email: emailRule,
});

// ----------------------------------------------------------------------------

// 4) email-verification (6-digit code)

export const emailVerificationSchema = object({
  code: string()
    .required(msg('codeRequired'))
    .matches(/^\d{6}$/, msg('codeMustBeSixDigits')),
});

// ----------------------------------------------------------------------------

// 5) reset-password (new password + confirm)
export const resetPasswordSchema = object({
  newPassword: newPasswordRule,
  confirmPassword: string()
    .required(msg('newPasswordConfirmRequired'))
    // A test of its own, not `oneOf`: yup checks `oneOf` before `required`, so
    // an empty confirmation would read as a mismatch.
    .test(
      'matchesNewPassword',
      msg('passwordsMustMatch'),
      (value, context: { parent: { newPassword?: string } }) =>
        value === context.parent.newPassword,
    ),
});

// ----------------------------------------------------------------------------

// 6) change-password (current password + new password + confirm)
export const changePasswordSchema = object({
  currentPassword: string().required(msg('currentPasswordRequired')),
  // A test, not `notOneOf`: yup checks `notOneOf` before `required`, so two
  // empty fields would read as "must be different".
  newPassword: newPasswordRule.test(
    'differsFromCurrent',
    msg('newPasswordMustDiffer'),
    (value, context: { parent: { currentPassword?: string } }) =>
      !value || value !== context.parent.currentPassword,
  ),
  confirmPassword: string()
    .required(msg('newPasswordConfirmRequired'))
    // A test of its own, not `oneOf`: yup checks `oneOf` before `required`, so
    // an empty confirmation would read as a mismatch.
    .test(
      'matchesNewPassword',
      msg('passwordsMustMatch'),
      (value, context: { parent: { newPassword?: string } }) =>
        value === context.parent.newPassword,
    ),
});
