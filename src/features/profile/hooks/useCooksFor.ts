import { useAccount } from '#entities/account/accountData';

/** How many people the user cooks for, from their profile; null when not answered. */
export function useCooksFor(): number | null {
  return useAccount().account?.dietaryProfile?.cooksFor ?? null;
}
