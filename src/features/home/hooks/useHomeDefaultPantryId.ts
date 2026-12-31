import { defaultPantryOf } from '#domain/homePantries';
import { useRowHome } from '#features/home/offline/useRowHome';

/** A home's default pantry (its default, else its first), from the pantries held. */
export function useHomeDefaultPantryId(homeId: string | null): string | null {
  return defaultPantryOf(useRowHome(homeId))?.id ?? null;
}
