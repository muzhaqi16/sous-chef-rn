import {
  loginSchema,
  signUpSchema,
  forgotPasswordSchema,
  emailVerificationSchema,
  resetPasswordSchema,
  changePasswordSchema,
} from '../auth';
import { changeLanguage } from '#i18n/config';
import { NEW_PASSWORD_RULES, newPasswordRule } from '../common';

describe('loginSchema', () => {
  it('validates a correct login', async () => {
    await expect(
      loginSchema.validate({ email: 'user@example.com', password: 'Pass1234' }),
    ).resolves.toBeTruthy();
  });

  it('rejects empty email', async () => {
    await expect(
      loginSchema.validate({ email: '', password: 'Pass1234' }),
    ).rejects.toThrow();
  });

  it('rejects invalid email', async () => {
    await expect(
      loginSchema.validate({ email: 'notanemail', password: 'Pass1234' }),
    ).rejects.toThrow('valid email');
  });

  it('rejects empty password', async () => {
    await expect(
      loginSchema.validate({ email: 'u@e.com', password: '' }),
    ).rejects.toThrow('required');
  });
});

describe('signUpSchema', () => {
  const valid = {
    name: 'John Doe',
    email: 'john@example.com',
    password: 'Pass1234',
  };

  it('validates correct sign-up', async () => {
    await expect(signUpSchema.validate(valid)).resolves.toBeTruthy();
  });

  it('rejects missing name', async () => {
    await expect(
      signUpSchema.validate({ ...valid, name: '' }),
    ).rejects.toThrow();
  });

  it('rejects name shorter than 2 chars', async () => {
    await expect(
      signUpSchema.validate({ ...valid, name: 'J' }),
    ).rejects.toThrow('2 characters');
  });

  // The show toggle and a saved password replace typing it twice.
  it('asks for the password once', async () => {
    await expect(signUpSchema.validate(valid)).resolves.toEqual(valid);
  });
});

describe('forgotPasswordSchema', () => {
  it('validates correct email', async () => {
    await expect(
      forgotPasswordSchema.validate({ email: 'user@e.com' }),
    ).resolves.toBeTruthy();
  });

  // Format cases belong here, not in the Detox suite: each e2e submit spends
  // one of `requestPasswordReset`'s five-per-hour budget, and the thing under
  // test is the client rule, which never reaches the server.
  it('accepts a plus-addressed email', async () => {
    await expect(
      forgotPasswordSchema.validate({ email: 'user+test@example.com' }),
    ).resolves.toBeTruthy();
  });

  it('accepts a long local part and domain', async () => {
    const longEmail = `${'a'.repeat(50)}@${'b'.repeat(50)}.com`;
    await expect(
      forgotPasswordSchema.validate({ email: longEmail }),
    ).resolves.toBeTruthy();
  });

  it('rejects empty email', async () => {
    await expect(
      forgotPasswordSchema.validate({ email: '' }),
    ).rejects.toThrow();
  });
});

describe('emailVerificationSchema', () => {
  // No translate function is threaded in; the schema resolves its messages
  // lazily from the active locale (English in tests).

  it('validates 6-digit code', async () => {
    await expect(
      emailVerificationSchema.validate({ code: '123456' }),
    ).resolves.toBeTruthy();
  });

  it('rejects non-6-digit code', async () => {
    await expect(
      emailVerificationSchema.validate({ code: '12345' }),
    ).rejects.toThrow('6 digits');
  });

  it('rejects non-numeric code', async () => {
    await expect(
      emailVerificationSchema.validate({ code: 'abcdef' }),
    ).rejects.toThrow('6 digits');
  });

  it('rejects empty code', async () => {
    await expect(
      emailVerificationSchema.validate({ code: '' }),
    ).rejects.toThrow('code is required');
  });
});

describe('resetPasswordSchema', () => {
  it('validates matching passwords', async () => {
    await expect(
      resetPasswordSchema.validate({
        newPassword: 'NewPass1',
        confirmPassword: 'NewPass1',
      }),
    ).resolves.toBeTruthy();
  });

  it('rejects mismatched passwords', async () => {
    await expect(
      resetPasswordSchema.validate({
        newPassword: 'NewPass1',
        confirmPassword: 'OtherPass1',
      }),
    ).rejects.toThrow('must match');
  });
});

/**
 * The server refuses anything outside 8-72 characters with a lowercase letter,
 * an uppercase letter and a digit. Checking it here is what keeps a doomed
 * round trip — and the rate budget it spends — off the sign-up path.
 */
describe('the password policy for a password being SET', () => {
  const LEGACY = 'abcdefg1'; // no uppercase: the server refuses it
  const TOO_LONG = `Aa1${'x'.repeat(70)}`; // 73 characters

  const setters = [
    {
      name: 'signUpSchema',
      validate: (password: string) =>
        signUpSchema.validate({
          name: 'John Doe',
          email: 'john@example.com',
          password,
        }),
    },
    {
      name: 'resetPasswordSchema',
      validate: (password: string) =>
        resetPasswordSchema.validate({
          newPassword: password,
          confirmPassword: password,
        }),
    },
    {
      name: 'changePasswordSchema',
      validate: (password: string) =>
        changePasswordSchema.validate({
          currentPassword: 'OldPass1',
          newPassword: password,
          confirmPassword: password,
        }),
    },
  ];

  it.each(setters)(
    '$name rejects a password with no uppercase',
    async ({ validate }) => {
      await expect(validate(LEGACY)).rejects.toThrow('uppercase');
    },
  );

  it.each(setters)(
    '$name rejects a password with no lowercase',
    async ({ validate }) => {
      await expect(validate('ABCDEFG1')).rejects.toThrow('lowercase');
    },
  );

  it.each(setters)(
    '$name rejects a password with no digit',
    async ({ validate }) => {
      await expect(validate('Abcdefgh')).rejects.toThrow('number');
    },
  );

  it.each(setters)(
    '$name rejects a password over 72 characters',
    async ({ validate }) => {
      await expect(validate(TOO_LONG)).rejects.toThrow('72 characters');
    },
  );

  // 38 characters but 73 UTF-8 bytes: "é" is two bytes, and the server's
  // bcrypt bound is in bytes.
  const TOO_MANY_BYTES = `Aa1${'é'.repeat(35)}`;
  const AT_THE_BYTE_LIMIT = `Aa1${'é'.repeat(34)}x`; // 72 bytes

  it.each(setters)(
    '$name rejects a password under 72 characters but over 72 bytes',
    async ({ validate }) => {
      await expect(validate(TOO_MANY_BYTES)).rejects.toThrow('too long');
    },
  );

  it.each(setters)(
    '$name accepts a password of exactly 72 bytes',
    async ({ validate }) => {
      await expect(validate(AT_THE_BYTE_LIMIT)).resolves.toBeTruthy();
    },
  );

  it.each(setters)(
    '$name accepts a policy-compliant password',
    async ({ validate }) => {
      await expect(validate('NewPass1')).resolves.toBeTruthy();
    },
  );

  // Sign-in reads back a password the account already has, so any POLICY rule
  // the client adds here refuses a real password with no way in — the reset
  // flow needs the account it cannot reach. The 72 cap is the one exception,
  // covered below: bcrypt's limit, which the server enforces on login too.
  it.each([LEGACY, 'short', 'ALLCAPS', '12345678'])(
    'loginSchema accepts %p, which the SET policy refuses',
    async password => {
      await expect(
        loginSchema.validate({ email: 'u@e.com', password }),
      ).resolves.toBeTruthy();
    },
  );

  it('loginSchema still rejects an empty password', async () => {
    await expect(
      loginSchema.validate({ email: 'u@e.com', password: '' }),
    ).rejects.toThrow('required');
  });

  // The one bound sign-in shares with the SET policy. Verified against the dev
  // API: a 75-character password answers `VALIDATION_FAILED` on `password`
  // ("password must be at most 72 characters"), so accepting it here only buys
  // a doomed round trip.
  it('loginSchema rejects a password over 72 characters', async () => {
    await expect(
      loginSchema.validate({ email: 'u@e.com', password: TOO_LONG }),
    ).rejects.toThrow('72 characters');
  });
});

describe('changePasswordSchema', () => {
  const valid = {
    currentPassword: 'OldPass1',
    newPassword: 'NewPass2',
    confirmPassword: 'NewPass2',
  };

  it('validates correct change', async () => {
    await expect(changePasswordSchema.validate(valid)).resolves.toBeTruthy();
  });

  it('rejects same old and new password', async () => {
    await expect(
      changePasswordSchema.validate({
        ...valid,
        newPassword: 'OldPass1',
        confirmPassword: 'OldPass1',
      }),
    ).rejects.toThrow('different');
  });

  it('rejects missing current password', async () => {
    await expect(
      changePasswordSchema.validate({ ...valid, currentPassword: '' }),
    ).rejects.toThrow();
  });

  // Two empty fields are "the same" password: the empty one is still missing.
  it('asks for a new password left empty, not for a different one', async () => {
    await expect(
      changePasswordSchema.validateAt('newPassword', {
        currentPassword: '',
        newPassword: '',
        confirmPassword: '',
      }),
    ).rejects.toThrow('Password is required');
  });
});

describe('lazy localization across language switches', () => {
  afterEach(async () => {
    await changeLanguage('en');
  });

  it('resolves a schema message in the language active at validation time', async () => {
    // The schemas are built once at module import (English active). The lazy
    // msg() lookup must reflect a later language switch, not the import-time
    // language.
    await changeLanguage('es');
    await expect(
      signUpSchema.validate({
        name: 'J',
        email: 'john@example.com',
        password: 'Pass1234',
      }),
    ).rejects.toThrow('al menos 2 caracteres');
  });

  it('resolves a shared common rule message in the active language', async () => {
    await changeLanguage('it');
    await expect(
      loginSchema.validate({ email: 'notanemail', password: 'Pass1234' }),
    ).rejects.toThrow('indirizzo email valido');
  });
});

describe("iOS's rules for a suggested password", () => {
  it('state the same policy as newPasswordRule', () => {
    const tests = newPasswordRule.describe().tests;
    const bound = (name: string, key: string) =>
      tests.find(test => test.name === name)?.params?.[key];

    expect(NEW_PASSWORD_RULES).toBe(
      `minlength: ${String(bound('min', 'min'))}; maxlength: ${String(
        bound('max', 'max'),
      )}; required: lower; required: upper; required: digit;`,
    );
  });

  it.each([
    ['a lowercase letter', 'ABCDEFG1'],
    ['an uppercase letter', 'abcdefg1'],
    ['a digit', 'Abcdefgh'],
  ])('require %s, as newPasswordRule does', async (_, missing) => {
    await expect(newPasswordRule.validate(missing)).rejects.toThrow();
    await expect(newPasswordRule.validate('Abcdefg1')).resolves.toBe(
      'Abcdefg1',
    );
  });
});
