import { useState } from 'react';
import type {
  AmountGivenBy,
  PantryActionSharedState,
} from '#features/pantry/types';
import { actionLevelOf } from '#features/pantry/utils/deductionLevel';
import {
  estimatedDrawOf,
  judgeDeduction,
  takesAllAsHeld,
  type DeductionVerb,
} from '#features/pantry/utils/judgeDeduction';
import { Telemetry } from '#services/telemetry';

/** The stock a use or a waste is held to, and what a typed amount takes of it. */
export function useDeduction(
  shared: PantryActionSharedState,
  { verb, fromBatch }: { verb: DeductionVerb; fromBatch: boolean },
) {
  // Once sent, the stock as it was: what was taken is already off the live one,
  // which would count it twice while the sheet closes.
  const [sentFrom, setSentFrom] = useState<PantryActionSharedState | null>(
    null,
  );

  /** What to send for `typed`; null where the stock can't give it. */
  const take = (typed: string, givenBy: AmountGivenBy) => {
    const judged = judgeDeduction(typed, shared, verb);
    if (!judged.ok) return null;
    setSentFrom(shared);
    const level = actionLevelOf(judged.amount, shared);
    const quantity = level?.amount ?? judged.amount;
    if (level?.of === 'package') {
      Telemetry.trackEvent('package_amount_stated', {
        where: verb === 'consume' ? 'use' : 'waste',
        by: givenBy,
      });
    }
    return {
      quantity,
      all: takesAllAsHeld(quantity, shared, fromBatch),
      usageUnitId: shared.activeUnitId,
      estimate: estimatedDrawOf(quantity, shared),
    };
  };

  return { stock: sentFrom ?? shared, take };
}
