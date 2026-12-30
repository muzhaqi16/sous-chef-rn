import {
  commaTagsRule,
  emailRule,
  fieldError,
  homeNameRule,
  lazyMessage,
  nameRule,
  optionalMoneyRule,
  parseMoneyInput,
  passwordRule,
  positiveDecimalRule,
  quantityRule,
  reportValidationErrors,
  wholeNumberRule,
} from '../common';
import { requirePlatform } from '#platform/install';

describe('emailRule', () => {
  it('accepts valid email', async () => {
    await expect(emailRule.validate('user@example.com')).resolves.toBe(
      'user@example.com',
    );
  });

  it('rejects empty string', async () => {
    await expect(emailRule.validate('')).rejects.toThrow('required');
  });

  it('rejects invalid email format', async () => {
    await expect(emailRule.validate('notanemail')).rejects.toThrow(
      'valid email',
    );
  });

  // The API's EmailAddress scalar refuses these before any resolver runs.
  it.each([
    'user@gmailcom',
    'a@b.c',
    'a..b@example.com',
    'a!b@example.com',
    `${'a'.repeat(250)}@example.com`,
  ])('rejects %p, which the API refuses', async email => {
    await expect(emailRule.validate(email)).rejects.toThrow('valid email');
  });

  it.each(["o'neil@example.com", 'first.last+tag@mail.example.co'])(
    'accepts %p',
    async email => {
      await expect(emailRule.validate(email)).resolves.toBe(email);
    },
  );
});

// Sign-in only asserts the field is filled: the server checks non-emptiness and
// nothing more, so every rule below it would refuse a password an account has.
describe('passwordRule', () => {
  it('accepts valid password', async () => {
    await expect(passwordRule.validate('MyPass12')).resolves.toBe('MyPass12');
  });

  it('rejects empty', async () => {
    await expect(passwordRule.validate('')).rejects.toThrow('required');
  });

  it.each(['Ab1', '12345678', 'Abcdefgh', 'a'])(
    'accepts %p, which the SET policy would refuse',
    async password => {
      await expect(passwordRule.validate(password)).resolves.toBe(password);
    },
  );
});

describe('nameRule', () => {
  it('accepts valid name', async () => {
    await expect(nameRule.validate('John')).resolves.toBe('John');
  });

  it('accepts hyphens and apostrophes', async () => {
    await expect(nameRule.validate("O'Brien-Smith")).resolves.toBeTruthy();
  });

  it.each(['José', 'Çelik', 'Zoë', '李', 'Ngũgĩ', 'Mary Ann'])(
    'accepts %p, a name in its own script',
    async name => {
      await expect(nameRule.validate(name)).resolves.toBe(name);
    },
  );

  it('cleans a name instead of refusing it', () => {
    expect(nameRule.cast('  José \t María\n')).toBe('José María');
    expect(nameRule.cast('O’Brien')).toBe("O'Brien");
    expect(nameRule.cast('Ana\u0000')).toBe('Ana');
  });

  // The API's cap on a first or last name (UpdateProfileInput).
  it('takes up to 255 characters', async () => {
    await expect(nameRule.validate('A'.repeat(255))).resolves.toBeTruthy();
    await expect(nameRule.validate('A'.repeat(256))).rejects.toThrow(
      'Keep the name to 255 characters',
    );
  });
});

// The API's rule for CreateHomeInput.name and UpdateHomeInput.name.
describe('homeNameRule', () => {
  it('cleans a name in any script', () => {
    expect(homeNameRule.cast('  Shtëpia \t e  Re\n')).toBe('Shtëpia e Re');
  });

  it('requires a name that is blank once cleaned', async () => {
    await expect(homeNameRule.validate(' \t ')).rejects.toThrow(
      'Please enter a home name',
    );
  });

  it('takes up to 100 characters', async () => {
    await expect(homeNameRule.validate('a'.repeat(100))).resolves.toBeTruthy();
    await expect(homeNameRule.validate('a'.repeat(101))).rejects.toThrow(
      'Keep the name to 100 characters',
    );
  });
});

describe('fieldError', () => {
  it('gives the message a rule reports, and null when it passes', () => {
    expect(fieldError(homeNameRule, '')).toBe('Please enter a home name');
    expect(fieldError(homeNameRule, 'Our Flat')).toBeNull();
  });
});

describe('lazyMessage', () => {
  it('resolves its key when the rule reports, not when it is built', () => {
    const message = lazyMessage('errors.invalidQuantity');
    expect(message()).toBe('Please enter a valid quantity');
  });
});

describe('quantityRule', () => {
  const rule = quantityRule(lazyMessage('errors.invalidQuantity'));

  it.each(['2', '0.5', '1 1/4'])('accepts %p', async value => {
    await expect(rule.validate(value)).resolves.toBe(value);
  });

  it.each(['0', '-1', 'abc', '', '  '])('refuses %p', async value => {
    await expect(rule.validate(value)).rejects.toThrow(
      'Please enter a valid quantity',
    );
  });

  it('takes zero only where it is allowed', async () => {
    const withZero = quantityRule(lazyMessage('errors.invalidQuantity'), {
      allowZero: true,
    });
    await expect(withZero.validate('0')).resolves.toBe('0');
    await expect(withZero.validate('-1')).rejects.toThrow();
  });

  // The API refuses more in any unit, list or stock.
  it('takes up to 999,999 and refuses more, saying the cap', async () => {
    await expect(rule.validate('999999')).resolves.toBe('999999');
    await expect(rule.validate('999999.5')).rejects.toThrow(
      'Quantity cannot exceed 999,999',
    );
  });
});

describe('commaTagsRule', () => {
  const rule = commaTagsRule(2);

  it('holds a comma-separated field to its count', async () => {
    await expect(rule.validate('a, b')).resolves.toBe('a, b');
    await expect(rule.validate('a, b, c')).rejects.toThrow('At most 2 tags');
  });

  it('holds each tag to 50 characters, trimmed', async () => {
    await expect(rule.validate(` ${'x'.repeat(50)} `)).resolves.toBeDefined();
    await expect(rule.validate('x'.repeat(51))).rejects.toThrow(
      'Each tag can be at most 50 characters',
    );
  });
});

describe('positiveDecimalRule', () => {
  const rule = positiveDecimalRule(lazyMessage('errors.invalidQuantity'));

  it('accepts a decimal above zero', async () => {
    await expect(rule.validate('1.5')).resolves.toBe('1.5');
  });

  // A fraction is refused rather than guessed at: `1 1/2` minus its space reads
  // as 11/2.
  it.each(['0', '-2', 'abc', '1 1/2', ''])('refuses %p', async value => {
    await expect(rule.validate(value)).rejects.toThrow(
      'Please enter a valid quantity',
    );
  });

  it('leaves an optional one blank', async () => {
    const optional = positiveDecimalRule(
      lazyMessage('errors.invalidQuantity'),
      {
        optional: true,
      },
    );
    await expect(optional.validate(' ')).resolves.toBe(' ');
    await expect(optional.validate('0')).rejects.toThrow();
  });
});

describe('wholeNumberRule', () => {
  const rule = wholeNumberRule(lazyMessage('errors.field.servingsMade'), {
    min: 1,
  });

  it.each(['', '1', '12', '1,200', '2147483647'])('accepts %p', async value => {
    await expect(rule.validate(value)).resolves.toBe(value);
  });

  it.each(['0', '-1', '1.5', '1/2', 'two', '2147483648'])(
    'refuses %p',
    async value => {
      await expect(rule.validate(value)).rejects.toThrow(
        'Enter a whole number of servings greater than zero',
      );
    },
  );

  it('refuses past the most it is given', async () => {
    const toTwelve = wholeNumberRule(lazyMessage('errors.field.servingsMade'), {
      min: 1,
      max: 12,
    });
    await expect(toTwelve.validate('12')).resolves.toBe('12');
    await expect(toTwelve.validate('13')).rejects.toThrow();
  });
});

describe('parseMoneyInput', () => {
  it.each(['', '  '])('reads %p as unstated', value => {
    expect(parseMoneyInput(value)).toBeNull();
  });

  it.each([
    ['3.49', 3.49],
    ['4,99', 4.99],
    ['0', 0],
    [' 12 ', 12],
  ])('reads %p as %p', (value, amount) => {
    expect(parseMoneyInput(value)).toBe(amount);
  });

  // `parseFloat` reads a leading number and drops the rest.
  it.each(['-3', '4,99x', 'abc', '$3', '.', '1/2'])(
    'reads %p as unusable',
    value => {
      expect(parseMoneyInput(value)).toBeUndefined();
    },
  );
});

describe('optionalMoneyRule', () => {
  const rule = optionalMoneyRule(lazyMessage('errors.invalidAmountPaid'));

  it.each(['', '3.49', '0'])('accepts %p', async value => {
    await expect(rule.validate(value)).resolves.toBe(value);
  });

  it.each(['-3', '4,99x'])('refuses %p', async value => {
    await expect(rule.validate(value)).rejects.toThrow(
      'Enter the amount paid, like 3.49, or leave it empty.',
    );
  });

  it('takes up to 999,999,999 and refuses more', async () => {
    await expect(rule.validate('999999999')).resolves.toBe('999999999');
    await expect(rule.validate('1000000000')).rejects.toThrow(
      'Amount cannot exceed 999,999,999',
    );
  });
});

describe('reportValidationErrors', () => {
  it('has the screen reader speak the first message, once', () => {
    const announce = jest.spyOn(requirePlatform('screenReader'), 'announce');

    reportValidationErrors({
      itemName: { type: 'required', message: 'Please enter an item name' },
      brand: { type: 'max', message: 'Brand is too long' },
    });

    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith('Please enter an item name');
    announce.mockRestore();
  });

  it('speaks nothing for an error with no message of its own', () => {
    const announce = jest.spyOn(requirePlatform('screenReader'), 'announce');

    reportValidationErrors({ lines: { type: 'array' } });

    expect(announce).not.toHaveBeenCalled();
    announce.mockRestore();
  });
});
