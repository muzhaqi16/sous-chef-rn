import { t } from '#i18n';
import { UnitSystem } from '#graphql/generated/schemaTypes';
import {
  amountAsShown,
  currencySymbol,
  formatApproximateCurrency,
  formatCurrency,
  formatDistance,
  UNKNOWN_AMOUNT,
  formatDecimal,
  formatRating,
  formatNumberForInput,
  resetNumberFormatterCache,
} from '../number';
import { parseDecimalInput } from '#utils/parseDecimalInput';
import { resetDeviceLocaleCache } from '#utils/deviceLocale';

const realNumberFormat = Intl.NumberFormat;

function setNumberFormat(impl: typeof Intl.NumberFormat) {
  (Intl as { NumberFormat: typeof Intl.NumberFormat }).NumberFormat = impl;
}

function onLocale(locale: string) {
  resetDeviceLocaleCache();
  resetNumberFormatterCache();
  setNumberFormat(function NumberFormatShim(
    _requested?: unknown,
    options?: Intl.NumberFormatOptions,
  ) {
    return new realNumberFormat(locale, options);
  } as unknown as typeof Intl.NumberFormat);
}

function withoutIntl() {
  resetDeviceLocaleCache();
  resetNumberFormatterCache();
  setNumberFormat((() => {
    throw new Error('Intl.NumberFormat is not available');
  }) as unknown as typeof Intl.NumberFormat);
}

afterEach(() => {
  setNumberFormat(realNumberFormat);
  resetDeviceLocaleCache();
  resetNumberFormatterCache();
});

describe('formatNumberForInput', () => {
  it('uses the separator the keypad offers', () => {
    onLocale('en-US');
    expect(formatNumberForInput(4.99)).toBe('4.99');

    onLocale('es-ES');
    expect(formatNumberForInput(4.99)).toBe('4,99');
  });

  it('omits grouping, which is unusable mid-edit', () => {
    onLocale('es-ES');
    expect(formatNumberForInput(1234.56)).toBe('1234,56');
  });

  it('never rounds, so opening an edit sheet cannot alter the value', () => {
    onLocale('es-ES');
    expect(formatNumberForInput(1.23456789)).toBe('1,23456789');
  });

  it('is empty for values a field cannot show', () => {
    expect(formatNumberForInput(null)).toBe('');
    expect(formatNumberForInput(undefined)).toBe('');
    expect(formatNumberForInput(NaN)).toBe('');
    expect(formatNumberForInput(Infinity)).toBe('');
  });

  describe('round-trips through the parser it feeds', () => {
    it.each([
      ['en-US', 4.99],
      ['en-US', 1234.5],
      ['en-US', 0.5],
      ['en-US', 12],
      ['es-ES', 4.99],
      ['es-ES', 1234.5],
      ['es-ES', 0.5],
      ['es-ES', 12],
      // The value that made the ambiguity rule necessary, from both sides.
      ['en-US', 1.234],
      ['es-ES', 1.234],
      ['en-US', 1234],
      ['es-ES', 1234],
    ])('%s: %p survives format -> parse', (locale, value) => {
      onLocale(locale);
      expect(parseDecimalInput(formatNumberForInput(value))).toBe(value);
    });
  });
});

describe('formatDecimal', () => {
  it('follows the device separator', () => {
    onLocale('en-US');
    expect(formatDecimal(4.5)).toBe('4.5');

    onLocale('es-ES');
    expect(formatDecimal(4.5)).toBe('4,5');
  });

  it('drops a zero fraction by default and keeps it when asked', () => {
    onLocale('en-US');
    expect(formatDecimal(3)).toBe('3');
    expect(
      formatDecimal(3, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    ).toBe('3.00');
  });

  it('is empty for values there is nothing to show for', () => {
    expect(formatDecimal(null)).toBe('');
    expect(formatDecimal(NaN)).toBe('');
  });

  it('still matches the input separator with no Intl', () => {
    withoutIntl();
    // The fallback separator is `.`, so both sides agree on the degraded path.
    expect(formatDecimal(4.5)).toBe('4.5');
    expect(
      formatDecimal(3, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    ).toBe('3.00');
  });
});

describe('formatRating', () => {
  it('keeps one decimal, in the device separator', () => {
    onLocale('en-US');
    expect(formatRating(4)).toBe('4.0');

    onLocale('es-ES');
    expect(formatRating(4.46)).toBe('4,5');
  });
});

describe('formatApproximateCurrency', () => {
  it('rounds to whole units, in the locale’s placement', () => {
    onLocale('en-US');
    expect(formatApproximateCurrency(7.6, 'USD')).toBe(
      formatCurrency(8, 'USD', undefined).replace('.00', ''),
    );

    onLocale('es-ES');
    expect(formatApproximateCurrency(1234.5, 'EUR')).toContain('1235');
    expect(formatApproximateCurrency(1234.5, 'EUR')).not.toContain(',');
  });
});

describe('formatCurrency', () => {
  it('places the symbol where the locale places it', () => {
    onLocale('en-US');
    const enUS = formatCurrency(1234.5, 'USD', undefined);
    expect(enUS).toContain('1,234.50');
    expect(enUS.indexOf('$')).toBeLessThan(enUS.indexOf('1'));

    onLocale('es-ES');
    // Spanish groups only from five digits up, so 1234,50 carries no grouping
    // separator — one more thing a hand-rolled `$${n.toFixed(2)}` got wrong.
    const esES = formatCurrency(1234.5, 'EUR', undefined);
    expect(esES).toContain('1234,50');
    expect(esES.indexOf('€')).toBeGreaterThan(esES.indexOf('1'));

    expect(formatCurrency(12345.5, 'EUR', undefined)).toContain('12.345,50');
  });

  it('falls back to the bare code for a currency Intl rejects', () => {
    onLocale('en-US');
    expect(formatCurrency(4.5, 'NOTACURRENCY', undefined)).toBe(
      'NOTACURRENCY 4.50',
    );
  });

  it('formats a plain amount when no currency is known', () => {
    onLocale('en-US');
    expect(formatCurrency(4.5, null, undefined)).toBe('4.50');
  });

  it('reads a missing amount as unknown, never as an amount of zero', () => {
    onLocale('en-US');
    // The API withholds a figure it cannot state — no cost recorded, or costs
    // in two currencies. Rendering that as $0.00 asserts something it did not.
    expect(formatCurrency(null, 'USD', undefined)).toBe(UNKNOWN_AMOUNT);
    expect(formatCurrency(undefined, 'USD', undefined)).toBe(UNKNOWN_AMOUNT);
    expect(formatCurrency(NaN, 'USD', undefined)).toBe(UNKNOWN_AMOUNT);
    expect(formatCurrency(null, 'USD', undefined)).not.toContain('0.00');
  });

  it('shows a recorded zero as an amount', () => {
    onLocale('en-US');
    expect(formatCurrency(0, 'USD', undefined)).toContain('0.00');
  });

  it("without a stated precision, uses Intl's for the code, not a fixed two places", () => {
    onLocale('en-US');
    // JPY has no minor unit. Forcing two places invents a precision the
    // currency's smallest coin does not have.
    const jpy = formatCurrency(1234, 'JPY', undefined);
    expect(jpy).toContain('1,234');
    expect(jpy).not.toContain('1,234.00');
    // A three-decimal currency keeps all three.
    expect(formatCurrency(1.234, 'BHD', undefined)).toContain('1.234');
  });

  it('shows the precision the server states for the currency', () => {
    onLocale('en-US');
    // Intl's places for IDR differ by platform; the server's precision wins.
    expect(formatCurrency(15000, 'IDR', 0)).not.toMatch(/15,000\.\d/);
    expect(formatCurrency(15000, 'IDR', 2)).toContain('15,000.00');
    expect(formatCurrency(1234, null, 0)).toBe('1,234');
    expect(formatCurrency(4.5, 'NOTACURRENCY', 3)).toBe('NOTACURRENCY 4.500');
  });

  it.each([
    [0.0042, 2, '0.0042'],
    [-0.0042, 2, '0.0042'],
    [0.049, 2, '0.049'],
    [0.05, 2, '0.05'],
    [0.126, 2, '0.13'],
    [2.8439631822, 2, '2.84'],
    [0.42, 0, '0.42'],
    [298, 0, '298'],
  ])(
    'writes %p to two figures at least, where the currency has %p places',
    (amount, places, written) => {
      onLocale('en-US');
      const shown = formatCurrency(amount, 'USD', places);
      expect(shown.replace(/[^\d.]/g, '')).toBe(written);
      expect(Math.abs(amountAsShown(amount, places))).toBe(Number(written));
    },
  );
});

describe('currencySymbol', () => {
  it("reads the currency's own symbol, never a dollar sign", () => {
    onLocale('en-US');
    expect(currencySymbol('USD')).toBe('$');
    expect(currencySymbol('EUR')).toBe('€');
    expect(currencySymbol('JPY')).toBe('¥');
  });

  it('reads the symbol where the locale writes it after the amount', () => {
    onLocale('es-ES');
    expect(currencySymbol('EUR')).toBe('€');
  });

  it('falls back to the code for a currency Intl rejects', () => {
    onLocale('en-US');
    expect(currencySymbol('NOTACURRENCY')).toBe('NOTACURRENCY');
  });

  it('falls back to the code without Intl', () => {
    withoutIntl();
    expect(currencySymbol('EUR')).toBe('EUR');
  });
});

describe('formatDistance', () => {
  it('reads miles for imperial and kilometres for metric', () => {
    expect(formatDistance(6.4, UnitSystem.Imperial, t)).toBe('4 mi');
    expect(formatDistance(6.4, UnitSystem.Metric, t)).toBe('6 km');
  });

  // A store round the corner reads its distance, not "0 mi".
  it('keeps one decimal under one unit', () => {
    expect(formatDistance(0.5, UnitSystem.Imperial, t)).toBe('0.3 mi');
    expect(formatDistance(0.5, UnitSystem.Metric, t)).toBe('0.5 km');
    expect(formatDistance(0.02, UnitSystem.Imperial, t)).toBe('0.1 mi');
    expect(formatDistance(0, UnitSystem.Metric, t)).toBe('0.1 km');
  });
});
