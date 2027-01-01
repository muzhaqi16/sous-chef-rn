import { useState } from 'react';
import { useAccount } from '#entities/account/accountData';

/**
 * The person's nutrition goals, set over the plan that tracks them. `open` is
 * undefined for a plan that tracks someone else's profile, whose goals are not
 * theirs to set.
 */
export function useSetNutritionGoals(dietaryProfileId: string | null) {
  const [visible, setVisible] = useState(false);
  const ownProfileId = useAccount().account?.dietaryProfile?.id;
  const isOwn = !!ownProfileId && ownProfileId === dietaryProfileId;
  return {
    visible,
    open: isOwn ? () => setVisible(true) : undefined,
    close: () => setVisible(false),
  };
}

export type SetNutritionGoals = ReturnType<typeof useSetNutritionGoals>;
