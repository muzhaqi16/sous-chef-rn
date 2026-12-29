import { changeLanguage } from '#i18n';
import {
  formatDateRange,
  formatDayOfMonth,
  formatFullWeekdayMonthDay,
  formatMonthDay,
  formatMonthDayYear,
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

  it('formats in English by default', () => {
    expect(formatMonthDay(date)).toBe('Nov 4');
    expect(formatMonthDayYear(date)).toBe('Nov 4, 2026');
    expect(formatWeekdayMonthDay(date)).toBe('Wed, Nov 4');
    expect(formatFullWeekdayMonthDay(date)).toBe('Wednesday, November 4');
    expect(formatWeekdayShort(date)).toBe('Wed');
    expect(formatDayOfMonth(date)).toBe('4');
  });

  it('follows a language change, which is the whole point', async () => {
    await speak('es');
    expect(formatFullWeekdayMonthDay(date)).toBe('miércoles, noviembre 4');
    expect(formatWeekdayShort(date)).toBe('mié');

    await speak('it');
    expect(formatFullWeekdayMonthDay(date)).toBe('mercoledì, novembre 4');

    await speak('sq');
    expect(formatFullWeekdayMonthDay(date)).not.toBe('Wednesday, November 4');
  });

  it('reads the language on EVERY call, not once at import', async () => {
    // A formatter that captured the locale at module scope would return the
    // first language forever — which is what a module-level `format` bound to
    // a locale constant would do.
    expect(formatFullWeekdayMonthDay(date)).toBe('Wednesday, November 4');
    await speak('es');
    expect(formatFullWeekdayMonthDay(date)).toBe('miércoles, noviembre 4');
    await speak('en');
    expect(formatFullWeekdayMonthDay(date)).toBe('Wednesday, November 4');
  });

  it('falls back to English for a language it does not ship', async () => {
    await speak('de');
    expect(formatMonthDay(date)).toBe('Nov 4');
  });

  it('ignores a region suffix', async () => {
    await speak('es-MX');
    expect(formatFullWeekdayMonthDay(date)).toBe('miércoles, noviembre 4');
  });

  it('joins a range with an en dash, and names one day alone once', () => {
    expect(formatDateRange(date, new Date(2026, 10, 10))).toBe(
      'Nov 4 – Nov 10',
    );
    expect(formatDateRange(date, new Date(2026, 10, 4))).toBe('Nov 4');
  });
});
