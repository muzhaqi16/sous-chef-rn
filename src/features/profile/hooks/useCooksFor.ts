import { useAccountRow } from '#entities/user/accountRow';
import { useUser } from '#store/useAppStore';

/** How many people the user cooks for, from their profile; null when not answered. */
export function useCooksFor(): number | null {
  return useAccountRow(useUser()?.id ?? null)?.dietaryProfile?.cooksFor ?? null;
}
