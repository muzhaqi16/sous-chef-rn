import { StoreLineMatch } from '#graphql/generated/schemaTypes';
import type { SavingsLineKind } from '#features/shoppingList/domain/savings';

/** A kind this build doesn't know reads as no price, never as a blank. */
export const savingsLineKindOf = (kind: StoreLineMatch): SavingsLineKind => {
  switch (kind) {
    case StoreLineMatch.Same:
      return 'same';
    case StoreLineMatch.Similar:
      return 'similar';
    case StoreLineMatch.Estimated:
      return 'estimated';
    case StoreLineMatch.None:
    default:
      return 'none';
  }
};
