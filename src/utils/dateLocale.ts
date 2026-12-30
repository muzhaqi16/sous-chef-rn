import type { Locale } from 'date-fns';
import { enUS } from 'date-fns/locale/en-US';
import { es } from 'date-fns/locale/es';
import { it } from 'date-fns/locale/it';
import { sq } from 'date-fns/locale/sq';
import { getResolvedLanguage } from '#i18n';
import type { SupportedLanguage } from '#i18n/config';

/** How a language orders a date's parts, as date-fns patterns. */
interface DatePatterns {
  monthDay: string;
  monthDayYear: string;
  weekdayMonthDay: string;
  fullWeekdayMonthDay: string;
  /** In figures alone. */
  shortDate: string;
}

const DAY_FIRST: DatePatterns = {
  monthDay: 'd MMM',
  monthDayYear: 'd MMM yyyy',
  weekdayMonthDay: 'EEE, d MMM',
  fullWeekdayMonthDay: 'EEEE, d MMMM',
  shortDate: 'dd/MM/yyyy',
};

interface DateLanguage {
  locale: Locale;
  patterns: DatePatterns;
}

// Orders as CLDR gives them: a date-fns locale words a date without a year in
// no order of its own, and its Albanian one orders every date as English does.
const ENGLISH: DateLanguage = {
  locale: enUS,
  patterns: {
    monthDay: 'MMM d',
    monthDayYear: 'MMM d, yyyy',
    weekdayMonthDay: 'EEE, MMM d',
    fullWeekdayMonthDay: 'EEEE, MMMM d',
    shortDate: 'MM/dd/yyyy',
  },
};

const DATE_LANGUAGES: Record<SupportedLanguage, DateLanguage> = {
  en: ENGLISH,
  es: {
    locale: es,
    patterns: { ...DAY_FIRST, fullWeekdayMonthDay: "EEEE, d 'de' MMMM" },
  },
  it: {
    locale: it,
    patterns: {
      ...DAY_FIRST,
      weekdayMonthDay: 'EEE d MMM',
      fullWeekdayMonthDay: 'EEEE d MMMM',
    },
  },
  sq: { locale: sq, patterns: { ...DAY_FIRST, shortDate: 'dd.MM.yyyy' } },
};

/**
 * How dates read in the LIVE i18n language, so a component re-rendering on a
 * language change picks up the new one. Anything the app does not ship reads
 * as English.
 */
export function getDateLanguage(): DateLanguage {
  const language = getResolvedLanguage();
  return isShippedLanguage(language) ? DATE_LANGUAGES[language] : ENGLISH;
}

// Own keys only, so an inherited name like `constructor` is not a language.
function isShippedLanguage(language: string): language is SupportedLanguage {
  return Object.prototype.hasOwnProperty.call(DATE_LANGUAGES, language);
}
