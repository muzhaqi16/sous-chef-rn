import { differenceInCalendarDays } from 'date-fns';
import type { Translate } from '#i18n/types';
import { addDaysToKey, fromDateKey } from '#domain/dateKey';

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
 * changes the words, never the state or the tone, so the counts still agree.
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

/** The longest span, in days, a guess counts as perishable over, as the API's. */
const PERISHABLE_WITHIN_DAYS = 30;

/** The kind a guess `days` ahead is. */
export const estimateKindOf = (days: number): ExpiryKind =>
  days <= PERISHABLE_WITHIN_DAYS ? 'PERISHABLE_ESTIMATE' : 'LONG_LIFE_ESTIMATE';

/**
 * The date a package takes when it is opened `today`: its opened life from then,
 * where that ends sooner and no person set the date it has. Null keeps its date.
 */
export const dateOnceOpened = (
  {
    expiresOn,
    isExpiryManual,
  }: { expiresOn: string | null; isExpiryManual: boolean },
  openedDays: number | null,
  today: string,
): { expiresOn: string; expiryKind: ExpiryKind } | null => {
  if (isExpiryManual || openedDays === null || openedDays <= 0) return null;
  const opened = addDaysToKey(today, openedDays);
  return expiresOn !== null && expiresOn <= opened
    ? null
    : { expiresOn: opened, expiryKind: estimateKindOf(openedDays) };
};

/**
 * Whether the API discards a package of this date with its stack's expired
 * stock: a guess goes on its day of grace too, as the person has asked. An
 * undated one stays.
 */
export const isDiscardedOn = (
  expiresOn: string | null,
  today: string,
): boolean => expiresOn !== null && daysUntilExpiry(expiresOn, today) < 0;

/**
 * Whether a date is past, as the API marks food expired: a stated one from the
 * next day, a guess of either kind once its day of grace is over too.
 */
export const hasPassed = (
  expiresOn: string,
  kind: ExpiryKind | null | undefined,
  today: string,
): boolean =>
  daysUntilExpiry(expiresOn, today) <
  (isEstimateKind(kind) ? -ESTIMATE_GRACE_DAYS : 0);

/** Whether food is past its date, which freezing it then leaves as it is. */
export const isPastDate = (
  {
    expiresOn,
    expiryKind,
  }: { expiresOn: string | null; expiryKind: ExpiryKind | null },
  today: string,
): boolean => expiresOn !== null && hasPassed(expiresOn, expiryKind, today);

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

/** Whether food may still be cooked: kept frozen, a passed date is only its best. */
export const isStillUsable = (reading: ExpiryReading | null): boolean =>
  reading?.frozen === true || expiryAlert(reading) !== 'danger';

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
  if (reading.frozen) {
    if (days < 0) return t('labels.pastBest');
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
 * What a row says of its date: one that alerts, as the counts take it in, or a
 * guess that asks for a check. Any other date is noise on a list.
 */
export const expiryStatus = (
  reading: ExpiryReading | null,
  t: Translate<'common'>,
): { tone: 'error' | 'warning' | 'neutral'; text: string } | null => {
  const alert = expiryAlert(reading);
  if (!reading || (!alert && reading.state !== 'check')) return null;
  return {
    tone: alert === 'danger' ? 'error' : alert ?? 'neutral',
    text: expiryLabel(reading, t),
  };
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
  /** The days the person gives it; null for the API's own step. */
  statedDays: number | null;
}

interface VouchedStack {
  expiresOn?: string | null;
  stillGoodStepDays?: number | null;
  stillGoodKind?: ExpiryKind | null;
}

/** The most days the API lets one Still good give any food. */
export const MAX_STILL_GOOD_DAYS = 365;

/**
 * Whether food may be unsafe with no sign of it: the API gives fewer days to
 * raw meat and fish, and to food that keeps four days or fewer.
 */
export const spoilsUnseen = ({
  stillGoodMaxDays,
}: {
  stillGoodMaxDays: number;
}): boolean => stillGoodMaxDays < MAX_STILL_GOOD_DAYS;

/** Whether a Still good would move this stack's date: it has come, and has a step. */
export const isStillGoodDue = (stack: VouchedStack, today: string): boolean =>
  !!stack.expiresOn &&
  stack.stillGoodStepDays != null &&
  !!stack.stillGoodKind &&
  daysUntilExpiry(stack.expiresOn, today) <= 0;

/** A few days, and another week: offered beside the API's step. */
const STILL_GOOD_DAYS = [3, 7];

interface StackToVouch extends VouchedStack {
  /** The most days the API lets one answer give: few for food that spoils fast. */
  stillGoodMaxDays: number;
  /** How long the food keeps unopened; null when unknown. */
  shelfLifeDays: number | null;
  /** Kept frozen, where only its quality is at stake. */
  isKeptFrozen: boolean;
}

/**
 * The most days offered: what the API allows and, where the shelf life is
 * known, no more than half of it or the step, whichever is longer.
 */
const stillGoodLimit = (
  step: number,
  { shelfLifeDays, stillGoodMaxDays }: StackToVouch,
): number =>
  shelfLifeDays === null
    ? stillGoodMaxDays
    : Math.min(Math.max(step, Math.ceil(shelfLifeDays / 2)), stillGoodMaxDays);

/**
 * The dates a Still good may set once the date has come, soonest first; none
 * while it is ahead. The step, its kind and the most days are the API's
 * (`PantryItem.stillGoodStepDays`, `stillGoodKind`, `stillGoodMaxDays`).
 */
export const stillGoodMoves = (
  stack: StackToVouch,
  today: string,
): StillGoodMove[] => {
  const { stillGoodStepDays: step, stillGoodKind } = stack;
  if (!isStillGoodDue(stack, today) || step == null || !stillGoodKind) {
    return [];
  }
  const limit = stillGoodLimit(step, stack);
  const own = Math.min(step, limit);
  // One within a day of the step is no other choice.
  const others = stack.isKeptFrozen
    ? []
    : STILL_GOOD_DAYS.filter(days => days <= limit && Math.abs(days - own) > 1);
  return [own, ...others]
    .sort((a, b) => a - b)
    .map(days => ({
      expiresOn: addDaysToKey(today, days),
      expiryKind: days === step ? stillGoodKind : estimateKindOf(days),
      statedDays: days === step ? null : days,
    }));
};

/** The one a check that offers no choice sets: the API's step, within the limit. */
export const stillGoodMove = (
  stack: StackToVouch,
  today: string,
): StillGoodMove | null => {
  const moves = stillGoodMoves(stack, today);
  return moves.find(move => move.statedDays === null) ?? moves.at(-1) ?? null;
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
