import type { ExpiryKind, StillGoodMove } from '#domain/expiry';
import type { Seen } from '#domain/seen';
import type {
  PantryItemBatch,
  StackWithUnit,
} from '#entities/pantryItem/domain/pantryItem';
import type { StockCheckAnswer } from '#entities/pantryItem/domain/stockCheck';
import type { CountRecorded } from '#entities/pantryItem/domain/countEntry';
import type { WasteReason } from '#entities/pantryItem/domain/usage';

/**
 * What a row can be answered: the server's answers, and that it was frozen, in
 * time or only once its date had passed.
 */
export type GivenAnswer = StockCheckAnswer | 'FROZE_IT' | 'FROZE_LATE';

/** The answers a row opens on; Gone is Used up, a correction to zero. */
export type FirstAnswer = Extract<
  GivenAnswer,
  'STILL_GOOD' | 'STILL_HAVE' | 'USED_UP' | 'FROZE_IT'
>;

/** What a row's answers turn on. */
interface AskedStack {
  /** Where Still good moves its date, once the date has come. */
  readonly stillGood: StillGoodMove | null;
  readonly isPastDate: boolean;
  /** It can be unsafe with nothing to see or smell. */
  readonly spoilsUnseen: boolean;
}

/** A row whose date has come is vouched for, Still good, rather than only held. */
export const stillOf = ({ stillGood }: Pick<AskedStack, 'stillGood'>) =>
  stillGood ? 'STILL_GOOD' : 'STILL_HAVE';

/**
 * The row's held answer: as picked once picked, since a Still good's save moves
 * the date on at once and the row then reads as not yet due.
 */
const heldAnswerOf = (
  row: Pick<AskedStack, 'stillGood'>,
  picked: GivenAnswer | null,
) =>
  picked === 'STILL_GOOD' || picked === 'STILL_HAVE' ? picked : stillOf(row);

/** The first answer a picked answer shows as chosen. */
export function chosenFirst(
  row: Pick<AskedStack, 'stillGood'>,
  picked: GivenAnswer | null,
): FirstAnswer | null {
  switch (picked) {
    case null:
      return null;
    case 'FROZE_IT':
    case 'FROZE_LATE':
      return 'FROZE_IT';
    case 'USED_UP':
    case 'THREW_OUT':
      return 'USED_UP';
    case 'STILL_HAVE':
    case 'STILL_GOOD':
    case 'SOME_LEFT':
      return heldAnswerOf(row, picked);
  }
}

/** The first answers a row offers, the freezer's where it may be frozen. */
export function firstAnswers(
  row: Pick<AskedStack, 'stillGood'>,
  picked: GivenAnswer | null,
  offersFreezer: boolean,
): FirstAnswer[] {
  // Saving it moves its date on, and the answer given stays shown.
  const showsFreezer = offersFreezer || chosenFirst(row, picked) === 'FROZE_IT';
  const answers: FirstAnswer[] = [heldAnswerOf(row, picked), 'USED_UP'];
  return showsFreezer ? [...answers, 'FROZE_IT'] : answers;
}

/** The answer one tap further than the one picked, or the way back from it. */
export interface Refinement {
  readonly to: GivenAnswer;
  /** It opens a detail, rather than going back to the first answer. */
  readonly opens: boolean;
}

/**
 * Still have opens another amount, Gone opens Threw out with its reason, and
 * Froze it asks of food past its date whether it went in before.
 */
export function refinementOf(
  row: Pick<AskedStack, 'stillGood' | 'isPastDate'>,
  picked: GivenAnswer | null,
): Refinement | null {
  switch (picked) {
    case null:
      return null;
    case 'STILL_HAVE':
    case 'STILL_GOOD':
      return { to: 'SOME_LEFT', opens: true };
    case 'SOME_LEFT':
      return { to: stillOf(row), opens: false };
    case 'USED_UP':
      return { to: 'THREW_OUT', opens: true };
    case 'THREW_OUT':
      return { to: 'USED_UP', opens: false };
    case 'FROZE_IT':
      return row.isPastDate ? { to: 'FROZE_LATE', opens: true } : null;
    case 'FROZE_LATE':
      return { to: 'FROZE_IT', opens: false };
  }
}

/** What is said of a passed date that an answer of frozen leaves standing. */
export type FrozenNote = 'countedBefore' | 'staysPast' | 'unseen';

/** What an answer of frozen does to a date that had passed. */
export function frozenNotesOf(
  row: Pick<AskedStack, 'isPastDate' | 'spoilsUnseen'>,
  picked: GivenAnswer | null,
): FrozenNote[] {
  if (picked === 'FROZE_LATE') return ['staysPast'];
  if (picked !== 'FROZE_IT' || !row.isPastDate) return [];
  return row.spoilsUnseen ? ['countedBefore', 'unseen'] : ['countedBefore'];
}

/**
 * One row's answer. "Some left" states what is there, more than recorded or
 * less, and Still good does where more of it was just bought.
 */
export type StockCheckChoice =
  | { answer: 'STILL_HAVE' }
  | { answer: 'STILL_GOOD'; counted?: CountRecorded }
  | { answer: 'SOME_LEFT'; counted: CountRecorded }
  | { answer: 'USED_UP' }
  | { answer: 'THREW_OUT'; reason: WasteReason };

/** How a check found the stacks it recorded an answer for. */
export interface CheckFound {
  readonly right: number;
  readonly changed: number;
  readonly gone: number;
  readonly frozen: number;
}

/** Sums up a check's answers; a stack more was bought of has changed. */
export function checkFound(
  answers: readonly { choice: StockCheckChoice; isFrozen?: boolean }[],
): CheckFound {
  const found = { right: 0, changed: 0, gone: 0, frozen: 0 };
  for (const { choice, isFrozen } of answers) {
    if (isFrozen) {
      found.frozen += 1;
      continue;
    }
    switch (choice.answer) {
      case 'STILL_HAVE':
        found.right += 1;
        break;
      case 'STILL_GOOD':
        found[choice.counted ? 'changed' : 'right'] += 1;
        break;
      case 'SOME_LEFT':
        found.changed += 1;
        break;
      case 'USED_UP':
      case 'THREW_OUT':
        found.gone += 1;
        break;
    }
  }
  return found;
}

/** A held stack and its dates, which "Still good" moves whatever it is counted in. */
export interface DatedStack {
  readonly id: string;
  /** The pantry its answer is recorded in. */
  readonly pantryId: string;
  readonly name: string;
  readonly expiresOn: string | null;
  readonly expiryKind: ExpiryKind | null;
  readonly heldQuantity: number;
  readonly ifFrozenExpiresOn: string | null;
  readonly ifFrozenExpiryKind: ExpiryKind | null;
  readonly stillGoodStepDays: number | null;
  readonly stillGoodKind: ExpiryKind | null;
  /** The most days one Still good may give it. */
  readonly stillGoodMaxDays: number;
  /** How long the food keeps unopened; null when unknown. */
  readonly shelfLifeDays: number | null;
  readonly isKeptFrozen: boolean;
  /** In the freezer now, whether or not it went in before its date passed. */
  readonly isInFreezer: boolean;
  readonly seen: Seen;
}

/** A held stack as a stock check asks about it, and what the person sees of it. */
export interface StackToCheck extends DatedStack {
  readonly stack: StackWithUnit;
  readonly batches: readonly PantryItemBatch[];
}

/** One stack's answer, judged from what the person saw of it. */
export interface StackAnswer {
  readonly id: string;
  /** What a refusal names the row by. */
  readonly name: string;
  readonly seen: Seen;
  /** Where Still good moves its date, once the date has come. */
  readonly stillGood: StillGoodMove | null;
  readonly choice: StockCheckChoice;
  /** It went into the freezer, which moves the dates the answer leaves. */
  readonly isFrozen?: boolean;
}
