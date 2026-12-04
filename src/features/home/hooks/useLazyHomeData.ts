import { useState } from 'react';
import { useSelectedPantryId } from '#store/useAppStore';
import { usePreservedNodes } from '#hooks/apollo/usePreservedConnection';
import { useDataState } from '#hooks/data/useDataState';
import { useHomesRead } from './useHomesRead';

/**
 * useLazyHomeData - Lazy-loads home data only when explicitly requested.
 *
 * Used in ShoppingListMain for "Move to Pantry" feature.
 * Prevents unnecessary home queries during shopping list refresh.
 */
export function useLazyHomeData() {
  const selectedPantryId = useSelectedPantryId();

  const [requested, setRequested] = useState(false);
  const { data: homesData, loading } = useHomesRead({ skip: !requested });

  const homes = usePreservedNodes(homesData?.me?.homesConnection, 'GetHomes');
  const state = useDataState({
    loading,
    hasResult: homes.length > 0 || !!homesData,
    isEmpty: homes.length === 0,
    skipped: !requested,
  });

  const fetchHomeData = () => {
    setRequested(true);
  };

  return {
    homes,
    selectedPantryId,
    isLoaded: !!homesData,
    state,
    fetchHomeData,
  };
}
