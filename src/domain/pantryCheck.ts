import { daysBetweenKeys, toDateKey } from './dateKey';

/** How close a person finds the pantry to their kitchen, closest first. */
export type PantryAccuracy = 'SPOT_ON' | 'CLOSE' | 'WAY_OFF';
export const PANTRY_ACCURACIES: readonly PantryAccuracy[] = [
  'SPOT_ON',
  'CLOSE',
  'WAY_OFF',
];

/** A home's age and how many stacks its pantries hold. */
export interface HomeStock {
  readonly createdAt: string;
  readonly stackCount: number;
}

/** One account's last check: when it was shown, and answered or put away. */
export interface PantryCheckMoments {
  readonly shownAt: number;
  /** Null while it waits for an answer. */
  readonly settledAt: number | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** Days a home is given to fill its pantry before it is asked. */
export const SETTLED_AFTER_DAYS = 14;
/** Fewer stacks than this say little about how well a pantry is kept. */
export const STACKS_WORTH_ASKING = 10;
/** Days between checks for one account. */
export const DAYS_BETWEEN_CHECKS = 30;

/** Whether a home has kept a pantry long enough, and full enough, to be asked. */
export const isSettledHome = (
  { createdAt, stackCount }: HomeStock,
  today: string,
): boolean =>
  stackCount >= STACKS_WORTH_ASKING &&
  daysBetweenKeys(toDateKey(new Date(createdAt)), today) >= SETTLED_AFTER_DAYS;

/** Whether an account may be asked again; one left unanswered counts as asked. */
export const isPantryCheckDue = (
  last: PantryCheckMoments | undefined,
  now: number,
): boolean =>
  !last ||
  now - (last.settledAt ?? last.shownAt) >= DAYS_BETWEEN_CHECKS * DAY_MS;

/**
 * Whether the pantry check and the rating request stay out of each other's
 * session: a day apart is longer than any.
 */
export const isDayApart = (
  otherAskedAt: number | null | undefined,
  now: number,
): boolean => otherAskedAt == null || now - otherAskedAt >= DAY_MS;
