import { skipToken, useQuery } from '@apollo/client/react';
import {
  useBatchesOfStacks,
  usePantryItemsIn,
} from '#entities/pantryItem/pantryItemData';
import {
  isUntouched,
  oldFoodOf,
  stacksOfBought,
  type BoughtFood,
} from '#features/pantry/domain/oldFood';
import { toDateKey } from '#domain/dateKey';
import { useToday } from '#hooks/app/useToday';
import { StockCheckOfStacksDocument } from './useStockCheck.generated';

/** The API's cap on the stacks one read names. */
const IDS_PER_READ = 100;

/** Old food that may be gone, by its stack. */
export interface OldFoodStack {
  readonly id: string;
  readonly name: string;
}

/**
 * The stacks of a pantry that food bought on `boughtOn` may have replaced, in
 * the order to ask about them. The phone knows a passed date and the last use;
 * whether somebody has checked the food since comes from the API, so until it
 * answers food in date is left out. `asking` while that answer is on its way.
 * One read names the first `IDS_PER_READ`: past those, only a passed date asks.
 */
export function useOldFood(
  pantryId: string | null,
  bought: readonly BoughtFood[],
  boughtOn: string,
): { stacks: readonly OldFoodStack[]; asking: boolean } {
  const today = useToday();
  const held = usePantryItemsIn(bought.length > 0 ? pantryId : null) ?? [];
  const stacks = stacksOfBought(held, bought);
  const batches = useBatchesOfStacks(stacks.map(({ id }) => id));
  const old = oldFoodOf(stacks, batches, { boughtOn, today });

  const ids = old.slice(0, IDS_PER_READ).map(({ stack }) => stack.id);
  const { data, previousData, loading } = useQuery(
    StockCheckOfStacksDocument,
    ids.length > 0 ? { variables: { ids, today } } : skipToken,
  );
  // A food added to the question keeps the answers already here.
  const isDoubted = new Map<string, boolean>();
  for (const answer of [previousData, data]) {
    for (const stack of answer?.pantryItemsByIds ?? []) {
      if (!stack?.stockConfidence) continue;
      const { reasons, lastConfirmedAt } = stack.stockConfidence;
      isDoubted.set(
        stack.id,
        reasons.includes('PAST_EXPIRY') ||
          isUntouched(toDateKey(new Date(lastConfirmedAt)), today),
      );
    }
  }

  return {
    stacks: old.flatMap(({ stack, reason }) =>
      isDoubted.get(stack.id) ?? reason === 'pastDate'
        ? [{ id: stack.id, name: stack.name }]
        : [],
    ),
    asking: loading && ids.length > 0,
  };
}
