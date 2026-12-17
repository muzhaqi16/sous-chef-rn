import { useState } from 'react';
import { useSelectedPantryId } from '#store/useAppStore';
import { useDataState } from '#hooks/app/useDataState';
import type { HomeListing } from '#entities/home/domain/home';
import { useHomesRead } from './useHomesRead';

const NO_HOMES: readonly HomeListing[] = [];

/**
 * The homes, read only once asked for: the "Move to Pantry" picker and the
 * list settings' home picker.
 */
export function useLazyHomeData() {
  const selectedPantryId = useSelectedPantryId();

  const [requested, setRequested] = useState(false);
  const {
    homes: held,
    loading,
    pantriesLoading,
    refetch,
  } = useHomesRead({ skip: !requested });

  const homes = held ?? NO_HOMES;
  const state = useDataState({
    loading,
    hasResult: held !== undefined,
    isEmpty: homes.length === 0,
    skipped: !requested,
  });
  // The homes' pantries, which arrive after them.
  const pantriesState = useDataState({
    loading: pantriesLoading,
    hasResult: held?.every(home => home.pantriesComplete) ?? false,
    isEmpty: homes.length === 0,
    skipped: !requested,
  });

  const fetchHomeData = () => {
    setRequested(true);
  };

  return {
    homes,
    selectedPantryId,
    isLoaded: held !== undefined,
    state,
    pantriesState,
    fetchHomeData,
    /** Asks again for what could not be read. */
    retry: refetch,
  };
}
