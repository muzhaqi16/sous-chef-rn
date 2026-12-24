import { addDays, differenceInCalendarDays } from 'date-fns';
import type { Translate } from '#i18n/types';
import { fromDateKey, toDateKey } from '#domain/dateKey';

/** Where a date came from: the label, or a shelf-life guess. */
export type ExpiryKind = 'LABEL' | 'LONG_LIFE_ESTIMATE' | 'PERISHABLE_ESTIMATE';

/**
 * The server's expiring-soon window (`PantryStats.expiringCount`): dated today
 * through this many days on. The badge, the filter and the row all use it, so
 * none of them marks an item another does not count.
 */
export const EXPIRING_SOON_DAYS = 7;

/**
 * Calendar days from `today` to an `expiresOn` date: 0 is today, negative is
 * past. `today` is required: a compiled component that read the clock here
 * would keep the day it first rendered on — render paths pass `useToday()`.
 */
export const daysUntilExpiry = (expiresOn: string, today: string): number =>
  differenceInCalendarDays(fromDateKey(expiresOn), fromDateKey(today));

/**
 * How a date stands today. `check` is a long-life estimate whose date passed:
 * it is never expired, today or soon, as the API's counts never count it.
 */
export type ExpiryState = 'passed' | 'today' | 'soon' | 'later' | 'check';

export interface ExpiryReading {
  /** Calendar days from today: 0 is today, negative is past. */
  days: number;
  state: ExpiryState;
  /** A shelf-life guess, never the label's date. */
  estimate: boolean;
  /** Kept frozen: the date is when quality drops, never when food is unsafe. */
  frozen: boolean;
}

/** Whether a date of this kind is a shelf-life guess, never the label's date. */
export const isEstimateKind = (kind: ExpiryKind | null | undefined): boolean =>
  kind === 'PERISHABLE_ESTIMATE' || kind === 'LONG_LIFE_ESTIMATE';

/**
 * A date `days` away, read by its kind. No kind (a date older than kinds, or a
 * reminder that names none) reads as stated, as the API counts it. Freezing
 * changes the words and tone, never the state, so the counts still agree.
 */
export const expiryFromDays = (
  days: number,
  kind: ExpiryKind | null | undefined,
  frozen = false,
): ExpiryReading => {
  const estimate = isEstimateKind(kind);
  if (kind === 'LONG_LIFE_ESTIMATE') {
    return { days, estimate, frozen, state: days < 0 ? 'check' : 'later' };
  }
  const state: ExpiryState =
    days < 0
      ? 'passed'
      : days === 0
      ? 'today'
      : days <= EXPIRING_SOON_DAYS
      ? 'soon'
      : 'later';
  return { days, estimate, frozen, state };
};

/** The one reading of a stack's or package's date; null with no date. */
export const readExpiry = (
  expiresOn: string | null | undefined,
  kind: ExpiryKind | null | undefined,
  today: string,
  frozen = false,
): ExpiryReading | null =>
  expiresOn
    ? expiryFromDays(daysUntilExpiry(expiresOn, today), kind, frozen)
    : null;

/** How far past a guessed date food is checked, not called expired. */
const ESTIMATE_GRACE_DAYS = 1;

/** A guess that has only just passed, or a long-life one that has at all. */
export const isDueCheck = ({ state, estimate, days }: ExpiryReading): boolean =>
  state === 'check' ||
  (state === 'passed' && estimate && days >= -ESTIMATE_GRACE_DAYS);

/**
 * What a date raises: danger once passed, a warning today and soon. A guess
 * that has only just passed stays at a warning.
 */
export type ExpiryAlert = 'danger' | 'warning';

export const expiryAlert = (
  reading: ExpiryReading | null,
): ExpiryAlert | null => {
  if (!reading) return null;
  const { state } = reading;
  if (state === 'passed') {
    return isDueCheck(reading) ? 'warning' : 'danger';
  }
  return state === 'today' || state === 'soon' ? 'warning' : null;
};

const estimated = (
  reading: ExpiryReading,
  text: string,
  t: Translate<'common'>,
) => (reading.estimate ? t('labels.expiryEstimate', { text }) : text);

const DAYS_PER_MONTH = 30;

/** A span of days as a sentence says it, in months from two on. */
export const spanOf = (days: number, t: Translate<'common'>): string =>
  days < 2 * DAYS_PER_MONTH
    ? t('labels.durationDays', { count: days })
    : t('labels.durationMonths', { count: Math.round(days / DAYS_PER_MONTH) });

/** The one phrase for a date, an estimate marked as one. */
export const expiryLabel = (
  reading: ExpiryReading,
  t: Translate<'common'>,
): string => {
  const { days, state } = reading;
  if (state === 'check') return t('labels.expiryDueCheck');
  // Frozen food past a date reads as any other: freezing leaves a date that had
  // already passed alone, and nothing tells the two apart.
  if (reading.frozen && days >= 0) {
    const text =
      days === 0
        ? t('labels.bestToday')
        : t('labels.bestWithin', { duration: spanOf(days, t) });
    return estimated(reading, text, t);
  }
  if (isDueCheck(reading)) return t('labels.expiryDueCheck');
  // A guess never names the day it runs out.
  if (reading.estimate && (state === 'today' || state === 'soon')) {
    return t('labels.mayExpireSoon');
  }
  const text =
    days < 0
      ? t('labels.expiredDaysAgo', { count: -days })
      : days === 0
      ? t('labels.expiresToday')
      : days === 1
      ? t('labels.expiresTomorrow')
      : t('labels.expiresInDays', { count: days });
  return estimated(reading, text, t);
};

/**
 * A package's phrase: beside other packages of its stack, a guess close to its
 * date says about when on a second line, or two of them would read alike.
 */
export const packageExpiryLabel = (
  reading: ExpiryReading,
  t: Translate<'common'>,
): string => {
  const label = expiryLabel(reading, t);
  const isNearGuess =
    reading.estimate && (reading.state === 'today' || reading.state === 'soon');
  return isNearGuess && !reading.frozen
    ? `${label}\n${expiryWhen(reading, t)}`
    : label;
};

/** When the date falls, for a heading that names the state; an estimate marked. */
export const expiryWhen = (
  reading: ExpiryReading,
  t: Translate<'common'>,
): string => {
  const { days } = reading;
  const text =
    days < 0
      ? t('labels.daysAgo', { count: -days })
      : days === 0
      ? t('labels.today')
      : days === 1
      ? t('labels.tomorrow')
      : reading.frozen
      ? spanOf(days, t)
      : t('labels.durationDays', { count: days });
  return estimated(reading, text, t);
};

/** Where a Still good moves a date, and the kind it is then. */
export interface StillGoodMove {
  expiresOn: string;
  expiryKind: ExpiryKind;
}

/**
 * The date a Still good would set, once the date has come (today or past); null
 * while it is ahead, or with no date. The step and its kind are the API's
 * (`PantryItem.stillGoodStepDays`, `stillGoodKind`).
 */
export const stillGoodMove = (
  stack: {
    expiresOn?: string | null;
    stillGoodStepDays?: number | null;
    stillGoodKind?: ExpiryKind | null;
  },
  today: string,
): StillGoodMove | null => {
  const { expiresOn, stillGoodStepDays, stillGoodKind } = stack;
  if (!expiresOn || stillGoodStepDays == null || !stillGoodKind) return null;
  if (daysUntilExpiry(expiresOn, today) > 0) return null;
  return {
    expiresOn: toDateKey(addDays(fromDateKey(today), stillGoodStepDays)),
    expiryKind: stillGoodKind,
  };
};

/** The date a stack has once frozen, and the kind it is then. */
export interface FrozenDate {
  expiresOn: string;
  expiryKind: ExpiryKind;
}

interface FreezableStack {
  heldQuantity: number;
  expiresOn: string | null;
  expiryKind: ExpiryKind | null;
  ifFrozenExpiresOn: string | null;
  ifFrozenExpiryKind: ExpiryKind | null;
}

/**
 * The date freezing would set; null for a stack used up, past its date, or that
 * the API gives no freezer date (already frozen, or freezes badly). The date is
 * the API's, the same whichever day the stack is moved.
 */
export const freezeMove = (
  stack: FreezableStack,
  today: string,
): FrozenDate | null => {
  const { expiresOn, ifFrozenExpiresOn, ifFrozenExpiryKind } = stack;
  if (!ifFrozenExpiresOn || !ifFrozenExpiryKind) return null;
  if (stack.heldQuantity <= 0) return null;
  if (expiresOn && daysUntilExpiry(expiresOn, today) < 0) return null;
  return { expiresOn: ifFrozenExpiresOn, expiryKind: ifFrozenExpiryKind };
};

/** How near its date a row suggests freezing, inside the expiring-soon window. */
const FREEZE_SUGGESTION_DAYS = 3;

/** The date freezing would set, for a row near enough its date to suggest it. */
export const suggestedFreeze = (
  stack: FreezableStack,
  today: string,
): FrozenDate | null => {
  const reading = readExpiry(stack.expiresOn, stack.expiryKind, today);
  return reading &&
    expiryAlert(reading) === 'warning' &&
    reading.days <= FREEZE_SUGGESTION_DAYS
    ? freezeMove(stack, today)
    : null;
};

/** About how long freezing would keep a stack from today, as a sentence says it. */
export const frozenDuration = (
  { expiresOn }: FrozenDate,
  today: string,
  t: Translate<'common'>,
): string => spanOf(daysUntilExpiry(expiresOn, today), t);

/** Earliest date first, an undated one last. */
export const compareExpiry = (
  a: string | null | undefined,
  b: string | null | undefined,
): number => {
  if (a === b || (!a && !b)) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return a < b ? -1 : 1;
};
