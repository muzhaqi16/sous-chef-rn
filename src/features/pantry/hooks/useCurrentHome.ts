import { useSelectedHomeId, useIsHomeSelectionReady } from '#store/useAppStore';
import { useHomesRead } from '#features/home/hooks/useHomesRead';

/**
 * Separate from `useCurrentPantry` so a home-only consumer does not also run its
 * pantry-resolution effect, which writes `selectedPantryId`.
 */
export function useCurrentHome() {
  const selectedHomeId = useSelectedHomeId();
  const isHomeSelectionReady = useIsHomeSelectionReady();

  const { homes } = useHomesRead();

  const currentHome = isHomeSelectionReady
    ? homes?.find(h => h.id === selectedHomeId)
    : undefined;

  return {
    currentHome,
    // Null until every home the person reaches is held: offline that is not "no homes".
    homeCount: homes ? homes.length : null,
    selectedHomeId,
    isHomeSelectionReady,
  };
}
