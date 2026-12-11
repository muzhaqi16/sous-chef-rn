import { useToday } from '#hooks/app/useToday';
import { useRowSoonestDated } from '../offline/useRowPantry';

/**
 * The name of the pantry's dated stock that expires first; null with nothing
 * dated, or nothing held.
 */
export function useSoonestDatedItem(
  pantryId: string | null | undefined,
  { skip = false }: { skip?: boolean } = {},
): string | null {
  const today = useToday();
  return useRowSoonestDated(skip ? null : pantryId ?? null, today);
}
