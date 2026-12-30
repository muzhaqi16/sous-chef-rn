import { changeLanguage } from '#i18n';
import {
  formatDateRange,
  formatDateTime,
  formatDayOfMonth,
  formatFullWeekdayMonthDay,
  formatMonthDay,
  formatMonthDayYear,
  formatShortDate,
  formatWeekdayMonthDay,
  formatWeekdayShort,
} from '../date';

/**
 * `format(date, 'MMM d')` with no `locale` renders English whatever the app is
 * set to — not as a fallback, but as date-fns' default, permanently. These
 * assertions are the difference: they read the LIVE language, so a date shown
 * to a Spanish reader is Spanish.
 */
const speak = (language: string) => changeLanguage(language);

// 4 November 2026 was a Wednesday.
const date = new Date(2026, 10, 4);

describe('display date formatters', () => {
  beforeEach(() => speak('en'));
  afterAll(() => speak('en'));

  it('writes a weekday or a day of the month alone', async () => {
    expect(formatWeekdayShort(date)).toBe('Wed');
    expect(formatDayOfMonth(date)).toBe('4');
    await speak('es');
    expect(formatWeekdayShort(date)).toBe('mié');
  });

  it.each([
    [
      'en',
      ['Nov 4', 'Nov 4, 2026', 'Wed, Nov 4', 'Wednesday, November 4'],
      ['11/04/2026', 'Nov 4, 2026, 6:30 PM'],
    ],
    [
      'es',
      ['4 nov', '4 nov 2026', 'mié, 4 nov', 'miércoles, 4 de noviembre'],
      ['04/11/2026', '4 nov 2026, 18:30'],
    ],
    [
      'it',
      ['4 nov', '4 nov 2026', 'mer 4 nov', 'mercoledì 4 novembre'],
      ['04/11/2026', '4 nov 2026, 18:30'],
    ],
    [
      'sq',
      ['4 Nën', '4 Nën 2026', 'Mër, 4 Nën', 'Mërkurë, 4 Nëntor'],
      ['04.11.2026', '4 Nën 2026, 6:30 MD'],
    ],
  ])(
    "writes a date in the words and the order of '%s'",
    async (language, worded, [figures, withTime]) => {
      await speak(language);

      expect([
        formatMonthDay(date),
        formatMonthDayYear(date),
        formatWeekdayMonthDay(date),
        formatFullWeekdayMonthDay(date),
      ]).toEqual(worded);
      expect(formatShortDate(date)).toBe(figures);
      expect(formatDateTime(new Date(2026, 10, 4, 18, 30))).toBe(withTime);
    },
  );

  it('reads the language on EVERY call, not once at import', async () => {
    // A formatter that captured the locale at module scope would return the
    // first language forever — which is what a module-level `format` bound to
    // a locale constant would do.
    expect(formatFullWeekdayMonthDay(date)).toBe('Wednesday, November 4');
    await speak('es');
    expect(formatFullWeekdayMonthDay(date)).toBe('miércoles, 4 de noviembre');
    await speak('en');
    expect(formatFullWeekdayMonthDay(date)).toBe('Wednesday, November 4');
  });

  it('falls back to English for a language it does not ship', async () => {
    await speak('de');
    expect(formatMonthDay(date)).toBe('Nov 4');
  });

  it('ignores a region suffix', async () => {
    await speak('es-MX');
    expect(formatFullWeekdayMonthDay(date)).toBe('miércoles, 4 de noviembre');
  });

  it('joins a range with an en dash, and names one day alone once', () => {
    expect(formatDateRange(date, new Date(2026, 10, 10))).toBe(
      'Nov 4 – Nov 10',
    );
    expect(formatDateRange(date, new Date(2026, 10, 4))).toBe('Nov 4');
  });
});
