import { useEffect } from 'react';
import { usePantryState } from '#store/useAppStore';
import { defaultPantryOf } from '#domain/homePantries';
import { useCurrentHome } from '#features/pantry/hooks/useCurrentHome';
import type { Pantry } from '#entities/pantryItem/domain/pantry';

const NO_PANTRIES: readonly Pantry[] = [];

/**
 * Resolution order: the selected pantry, the home's default, the first, then a
 * minimal object.
 */
export function useCurrentPantry() {
  const { selectedPantryId, setSelectedPantryId } = usePantryState();
  const {
    currentHome,
    homeCount,
    homesLoading,
    selectedHomeId,
    isHomeSelectionReady,
  } = useCurrentHome();

  const pantries = currentHome?.pantries ?? NO_PANTRIES;

  const defaultPantry = isHomeSelectionReady
    ? defaultPantryOf(currentHome) ?? null
    : null;

  // Resolve pantry with fallback chain
  const pantry = (() => {
    if (!isHomeSelectionReady) return null;

    // 1. Try selected pantry
    if (selectedPantryId && pantries.length) {
      const found = pantries.find(p => p.id === selectedPantryId);
      if (found) return found;
    }

    // 2. Fall back to home's default
    if (defaultPantry) return defaultPantry;

    // 3. Minimal object — only while currentHome hasn't loaded yet.
    if (selectedPantryId && !currentHome) {
      return { id: selectedPantryId, name: 'Pantry', isDefault: false };
    }

    return null;
  })();

  // Post-gate reconciler, gated on `isHomeSelectionReady`. The pre-gate repair
  // in `useDefaultHome` is what closes the gate before a bad id is queried;
  // this one fixes the selection once queries are already allowed. Not a
  // duplicate of it.
  useEffect(() => {
    if (!isHomeSelectionReady || !currentHome) return;
    const isValid =
      selectedPantryId && pantries.some(p => p.id === selectedPantryId);
    if (isValid) return;
    const next = defaultPantry?.id ?? null;
    if (next !== selectedPantryId) {
      setSelectedPantryId(next);
    }
  }, [
    isHomeSelectionReady,
    selectedPantryId,
    currentHome,
    pantries,
    defaultPantry?.id,
    setSelectedPantryId,
  ]);

  if (!isHomeSelectionReady) {
    return {
      pantry: null,
      pantries: [],
      setSelectedPantryId,
      currentHome: null,
      selectedHomeId: null,
      homeCount,
      homesLoading,
      isReady: false,
    };
  }

  return {
    pantry,
    pantries,
    setSelectedPantryId,
    currentHome,
    selectedHomeId,
    homeCount,
    homesLoading,
    isReady: true,
  };
}
