import { isSameQuantity } from './quantityText';

// Amounts of what is never split, such as an egg. `each` is how much of the
// amount's unit one of it is: 1 of pieces, 1/12 of a dozen.

/** The amount in whole ones nearest to `amount`. */
export const toWholeOnes = (amount: number, each: number): number =>
  Math.round(amount / each) * each;

/** Whether `amount` takes a part of one; 0.333 of a dozen is four of them. */
export const splitsOne = (amount: number, each: number): boolean =>
  !isSameQuantity(amount, toWholeOnes(amount, each));
