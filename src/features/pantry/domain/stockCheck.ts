import type { ExpiryKind, StillGoodMove } from '#domain/expiry';
import type { Seen } from '#domain/seen';
import type {
  PantryItemBatch,
  StackWithUnit,
} from '#entities/pantryItem/domain/pantryItem';
import type { StockCount } from '#entities/pantryItem/domain/stockCount';
import type { WasteReason } from '#entities/pantryItem/domain/usage';

/**
 * One row's answer. "Some left" states what is there, more than recorded or
 * less, with the date of what is beyond the record; null for the rest's.
 */
export type StockCheckChoice =
  | { answer: 'STILL_HAVE' }
  | { answer: 'STILL_GOOD' }
  | {
      answer: 'SOME_LEFT';
      count: StockCount;
      expiresOn: string | null;
    }
  | { answer: 'USED_UP' }
  | { answer: 'THREW_OUT'; reason: WasteReason };

/** How a check found the stacks it recorded an answer for. */
export interface CheckFound {
  readonly right: number;
  readonly changed: number;
  readonly gone: number;
  readonly frozen: number;
}

/** Sums up a check's answers; stock bought beyond the record changes it. */
export function checkFound(
  answers: readonly {
    choice: StockCheckChoice;
    bought?: unknown;
    isFrozen?: boolean;
  }[],
): CheckFound {
  const found = { right: 0, changed: 0, gone: 0, frozen: 0 };
  for (const { choice, bought, isFrozen } of answers) {
    if (isFrozen) {
      found.frozen += 1;
      continue;
    }
    switch (choice.answer) {
      case 'STILL_HAVE':
      case 'STILL_GOOD':
        found[bought ? 'changed' : 'right'] += 1;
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
}
