import { useAccount } from '#entities/account/accountData';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';

/**
 * Opens the person's nutrition goals; undefined for a plan that tracks someone
 * else's profile, whose goals are not theirs to set.
 */
export function useSetNutritionGoals(
  dietaryProfileId: string | null,
): (() => void) | undefined {
  const { toDietaryProfile } = useAppNavigation();
  const ownProfileId = useAccount().account?.dietaryProfile?.id;
  return ownProfileId && ownProfileId === dietaryProfileId
    ? () => toDietaryProfile()
    : undefined;
}
