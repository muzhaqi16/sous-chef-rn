import { roundedTotal, type Money } from '#domain/money';

/**
 * What `costs` leave of a budget, below zero when they pass it. A cost in
 * another currency is left out, as an unknown one is: a sum across currencies
 * is not a value.
 */
export const leftOfBudget = (
  budget: Money,
  costs: readonly (Money | null | undefined)[],
  decimalPlaces?: number,
): number =>
  roundedTotal(
    costs.reduce(
      (left, cost) =>
        cost?.currencyCode === budget.currencyCode ? left - cost.amount : left,
      budget.amount,
    ),
    decimalPlaces,
  );
