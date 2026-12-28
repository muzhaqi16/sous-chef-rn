import type { ExpiryKind, StillGoodMove } from '#domain/expiry';
import type { Measure } from '#domain/measure';
import type { Seen } from '#domain/seen';
import type { OpenPackage } from '#entities/pantryItem/domain/openPackage';
import type { WasteReason } from '#entities/pantryItem/domain/usage';

/**
 * One row's answer. "Some left" states what is there, in the stack's unit;
 * with `contents`, the packages found and what they hold, as a recount does.
 */
export type StockCheckChoice =
  | { answer: 'STILL_HAVE' }
  | { answer: 'STILL_GOOD' }
  | {
      answer: 'SOME_LEFT';
      quantity: number;
      contents?: { amount: number; unitId: string };
    }
  | { answer: 'USED_UP' }
  | { answer: 'THREW_OUT'; reason: WasteReason };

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
  readonly seen: Seen;
}

/** A held stack as a stock check asks about it, and what the person sees of it. */
export interface StackToCheck extends DatedStack {
  readonly amountLeft: Measure;
  /** The stack's own unit, which "Some left" is counted in. */
  readonly unitSymbol: string;
  /** The unit what a package holds is counted in: "Some left" can count it too. */
  readonly contents: {
    readonly unitId: string;
    readonly unitSymbol: string;
    readonly isDisplayedAsFraction: boolean | null;
  } | null;
  /**
   * The package "Some left" can say the level of: a count moves the open one
   * first. Null where the stack's purchases hold packages of different sizes.
   */
  readonly openPackage: OpenPackage | null;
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
