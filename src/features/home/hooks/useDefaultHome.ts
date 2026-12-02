import { useEffect, useRef } from 'react';
import type { ApolloCache } from '@apollo/client';
import { useApolloClient } from '@apollo/client/react';
import { safeEvictMany } from '#apollo/utils/cacheUpdaters';
import {
  usePantryState,
  useIsHomeSelectionReady,
  useSetIsHomeSelectionReady,
  useAppStore,
} from '#store/useAppStore';
import { useStore } from '#store';
import { holdsSessionTokens } from '#store/slices/authSlice';
import { usePreservedNodes } from '#hooks/apollo/usePreservedConnection';
import { pantriesOf, defaultPantryOf } from '#domain/homePantries';
import { logger } from '#utils/environment';
import { UseDefaultHome_HomeFragmentDoc } from './useDefaultHome.generated';
import { heldReplica } from '#replica/heldReplica';
import { rowPantryCheck } from '../offline/useRowHomes';
import { useHomesRead } from './useHomesRead';

/**
 * True only when the cached connection holds the whole set. `GetHomes` pages
 * pantries at `first: 10`, so absence from a partial page proves nothing.
 */
const isConnectionComplete = (connection: {
  totalCount?: number | null;
  edges?: readonly unknown[] | null;
}) =>
  typeof connection.totalCount === 'number' &&
  (connection.edges?.length ?? 0) === connection.totalCount;

/** The three answers a validation can have. `unknown` is not `invalid`. */
type SelectionCheck = 'valid' | 'invalid' | 'unknown';

/** `unknown` when the device holds too little to convict the selection. */
const checkPantryBelongsToHome = (
  cache: ApolloCache,
  homeId: string,
  pantryId: string,
): SelectionCheck => {
  const store = heldReplica();
  if (store) return rowPantryCheck(store, homeId, pantryId);
  const cacheId = cache.identify({ __typename: 'Home', id: homeId });
  const home =
    cacheId &&
    cache.readFragment({
      id: cacheId,
      fragment: UseDefaultHome_HomeFragmentDoc,
      optimistic: true,
    });

  const connection = home ? home.pantriesConnection : null;
  if (!connection) return 'unknown';
  if (!isConnectionComplete(connection)) return 'unknown';

  return connection.edges.some(edge => edge.node.id === pantryId)
    ? 'valid'
    : 'invalid';
};

/**
 * Manages home selection, default home resolution, and pantry ID tracking.
 * Effects only: mounted once, by `AuthenticatedDataProvider`.
 */
export const useDefaultHome = () => {
  const client = useApolloClient();
  const {
    selectedHomeId,
    setSelectedHomeId,
    selectedPantryId,
    setSelectedPantryId,
  } = usePantryState();
  const canAttemptQueries = useAppStore(holdsSessionTokens);

  // Track if we've already initialized defaults to prevent cascading re-renders
  const hasInitializedRef = useRef(false);
  // Track if we've already triggered auto-select for first home
  const hasAutoSelectedRef = useRef(false);
  // The account default the selection last adopted. A later answer naming
  // another (a stale first paint corrected, a switch on another device) is
  // followed while the selection is still that home; one picked this session
  // (a join, a deep link) is left alone.
  const adoptedDefaultRef = useRef<string | null>(null);

  // Home selection ready state - gates pantry queries
  const isHomeSelectionReady = useIsHomeSelectionReady();
  const setIsHomeSelectionReady = useSetIsHomeSelectionReady();

  // Cache-first: a same-user cold start paints from the persisted cache, and a
  // fresh login misses (logout clears the store) and fetches that user's homes.
  const {
    data: homes,
    loading,
    refetch: refetchHomes,
  } = useHomesRead({
    skip: !canAttemptQueries,
    fetchPolicy: 'cache-first',
    errorPolicy: 'ignore',
  });

  // Opens the pantry query alongside GetHomes when the persisted pair checks
  // out against the restored cache. `unknown` takes no shortcut and repairs
  // nothing; the ready effect below re-answers it once GetHomes lands.
  useEffect(() => {
    if (
      !canAttemptQueries ||
      !selectedHomeId ||
      !selectedPantryId ||
      isHomeSelectionReady
    ) {
      return;
    }

    if (
      checkPantryBelongsToHome(
        client.cache,
        selectedHomeId,
        selectedPantryId,
      ) !== 'valid'
    ) {
      return;
    }

    logger.debug('⚡ Early ready: using persisted home/pantry IDs');
    setIsHomeSelectionReady(true);
  }, [
    canAttemptQueries,
    selectedHomeId,
    selectedPantryId,
    isHomeSelectionReady,
    setIsHomeSelectionReady,
    client,
  ]);

  // The app-wide "core data is loading" signal the reference-data warmers wait
  // on. Read non-reactively: a reactive read re-renders PantryMainScreen when it
  // flips.
  useEffect(() => {
    const {
      hasInitializedHomeData: hasInitialized,
      setHasInitializedHomeData,
    } = useStore.getState();
    if (canAttemptQueries && !hasInitialized) {
      setHasInitializedHomeData(true);
    }
  }, [canAttemptQueries]);

  // Preserved across a failed query so consumers keep their homes.
  const homesList = usePreservedNodes(homes?.me?.homesConnection, 'GetHomes');

  // Derive default home from isDefault field (no separate query needed)
  const remoteDefaultHomeId = homesList.find(h => h.isDefault)?.id ?? null;

  const defaultPantryId =
    defaultPantryOf(homesList.find(h => h.isDefault))?.id ?? null;

  // Validate that selectedHomeId still exists in the homes list
  const isSelectedHomeValid = (() => {
    if (!selectedHomeId || homesList.length === 0) return false;
    return homesList.some(h => h.id === selectedHomeId);
  })();

  // The selected PANTRY must belong to the selected HOME: a cold start can
  // restore a pantry from a home the user left, and `GetPantry` would read it.
  // Judged only on a complete connection: empty means "not loaded", not "absent".
  const selectedHome = homesList.find(h => h.id === selectedHomeId);
  const selectedHomePantries = pantriesOf(selectedHome);
  const selectedHomeHasCompletePantries = !!(
    selectedHome?.pantriesConnection &&
    isConnectionComplete(selectedHome.pantriesConnection)
  );
  const isSelectedPantryStale = !!(
    selectedPantryId &&
    isSelectedHomeValid &&
    selectedHomeHasCompletePantries &&
    !selectedHomePantries.some(p => p.id === selectedPantryId)
  );

  // True when the selected home is absent from a list that can convict it.
  const needsClearing = !!(
    selectedHomeId &&
    homesList.length > 0 &&
    !isSelectedHomeValid
  );

  // Clear stale selectedHomeId if home was deleted while app was in background
  // Also reset ready state to force re-initialization
  useEffect(() => {
    if (needsClearing) {
      logger.warn(
        '[HomeSelector] Selected home no longer exists, clearing selection',
      );

      // Evict stale Home and Pantry entities from Apollo cache
      // This prevents cache-only queries from returning deleted entities
      const itemsToEvict: Array<{ typename: string; id: string }> = [
        { typename: 'Home', id: selectedHomeId },
      ];
      if (selectedPantryId) {
        itemsToEvict.push({ typename: 'Pantry', id: selectedPantryId });
      }
      safeEvictMany(client.cache, itemsToEvict);

      setSelectedHomeId(null);
      setSelectedPantryId(null);
      setIsHomeSelectionReady(false);
      hasInitializedRef.current = false;
      hasAutoSelectedRef.current = false;
    }
  }, [
    needsClearing,
    selectedHomeId,
    selectedPantryId,
    setSelectedHomeId,
    setSelectedPantryId,
    setIsHomeSelectionReady,
    client,
  ]);

  // Repointed, never evicted: it is usually another home's live pantry, whose
  // edge eviction would drop (`mergeConnectionByNodeId`). `needsClearing` evicts
  // once the server confirms the home gone. Lowering also closes an open gate.
  const staleSelectedPantryId = isSelectedPantryStale ? selectedPantryId : null;
  useEffect(() => {
    if (!staleSelectedPantryId) return;
    logger.warn(
      '[HomeSelector] Selected pantry does not belong to the selected home, repointing',
    );
    setIsHomeSelectionReady(false);
    setSelectedPantryId(defaultPantryOf(selectedHome)?.id ?? null);
  }, [
    staleSelectedPantryId,
    selectedHome,
    setSelectedPantryId,
    setIsHomeSelectionReady,
  ]);

  // A home is selected but the list came back EMPTY, as when the fetch ran
  // before onboarding created the home. Refetch once per selected home; a
  // genuinely empty list stays empty without re-triggering.
  const hasSelectionButNoHomes = !!(
    canAttemptQueries &&
    !loading &&
    selectedHomeId &&
    homesList.length === 0
  );
  const refetchedForHomeIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!hasSelectionButNoHomes || !selectedHomeId) return;
    if (refetchedForHomeIdRef.current === selectedHomeId) return;
    refetchedForHomeIdRef.current = selectedHomeId;
    logger.debug(
      '🏠 Selected home missing from an empty homes list, refetching:',
      selectedHomeId,
    );
    refetchHomes().catch(() => {
      logger.warn('Failed to refetch homes for selected home');
    });
  }, [hasSelectionButNoHomes, selectedHomeId, refetchHomes]);

  // Sync remote defaults to local store (one-time initialization)
  // CONSOLIDATED: Both home and pantry are set in a single effect to prevent
  // cascading re-renders that cause duplicate queries
  useEffect(() => {
    // Wait for remote data to be available
    if (!remoteDefaultHomeId) return;

    if (hasInitializedRef.current) {
      const adopted = adoptedDefaultRef.current;
      if (selectedHomeId === remoteDefaultHomeId) {
        adoptedDefaultRef.current = remoteDefaultHomeId;
        return;
      }
      // A default since deleted left the selection on a stand-in, not a pick.
      const onAdopted =
        selectedHomeId === adopted ||
        (adopted !== null && !homesList.some(h => h.id === adopted));
      if (remoteDefaultHomeId === adopted || !onAdopted) return;
      adoptedDefaultRef.current = remoteDefaultHomeId;
      setSelectedHomeId(remoteDefaultHomeId);
      // With no pantry known yet, the stale-pantry check repoints it.
      if (defaultPantryId) setSelectedPantryId(defaultPantryId);
      logger.debug('🏠 Followed the account default:', remoteDefaultHomeId);
      return;
    }

    let didUpdate = false;

    // Restore home to remote default if not set or if it differs
    // (e.g., invitation acceptance sets a non-default home that shouldn't persist across restarts)
    if (!selectedHomeId || selectedHomeId !== remoteDefaultHomeId) {
      setSelectedHomeId(remoteDefaultHomeId);
      didUpdate = true;
      logger.debug('🏠 Auto-selected default home:', remoteDefaultHomeId);
    }

    // When home changed, always sync pantry (old pantry belongs to old home).
    // When home already correct, fill in pantry only if missing.
    if (didUpdate && defaultPantryId) {
      setSelectedPantryId(defaultPantryId);
      logger.debug('🏠 Auto-selected default pantry:', defaultPantryId);
    } else if (!selectedPantryId && defaultPantryId) {
      setSelectedPantryId(defaultPantryId);
      didUpdate = true;
      logger.debug('🏠 Auto-selected default pantry:', defaultPantryId);
    }

    // Mark as initialized once we've processed
    // Either we made updates, or selections already exist
    if (
      didUpdate ||
      (selectedHomeId && (selectedPantryId || !defaultPantryId))
    ) {
      hasInitializedRef.current = true;
      adoptedDefaultRef.current = remoteDefaultHomeId;
    }
  }, [
    remoteDefaultHomeId,
    homesList,
    defaultPantryId,
    selectedHomeId,
    selectedPantryId,
    setSelectedHomeId,
    setSelectedPantryId,
  ]);

  // AUTO-SELECT FIRST HOME: homes exist but none is the account default. The
  // selection is local only: the server makes a first created or joined home
  // the default itself, and this can see a home whose create is still in flight.
  useEffect(() => {
    if (hasAutoSelectedRef.current || loading || !canAttemptQueries) return;
    const [firstHome] = homesList;
    if (!firstHome || selectedHomeId || remoteDefaultHomeId) return;

    logger.debug('🏠 Auto-selecting first home:', firstHome.id);

    hasAutoSelectedRef.current = true;
    adoptedDefaultRef.current = firstHome.id;
    setSelectedHomeId(firstHome.id);

    const localDefaultPantry = defaultPantryOf(firstHome);
    if (localDefaultPantry?.id && !selectedPantryId) {
      setSelectedPantryId(localDefaultPantry.id);
    }

    hasInitializedRef.current = true;
  }, [
    loading,
    canAttemptQueries,
    homesList,
    selectedHomeId,
    selectedPantryId,
    remoteDefaultHomeId,
    setSelectedHomeId,
    setSelectedPantryId,
  ]);

  // SET HOME SELECTION READY: Only when initialization is truly complete
  // This gates pantry queries to prevent race conditions
  useEffect(() => {
    // Don't update before the homes are asked for
    if (!canAttemptQueries) return;

    // Don't update while loading
    if (loading) return;

    // Don't update while clearing stale IDs (wait for state to propagate)
    if (needsClearing) return;

    // Same for a pantry that outlived its home: flipping ready here is what
    // lets `usePantryQuery` fire on it.
    if (isSelectedPantryStale) return;

    // Case 1: no homes. `errorPolicy: 'ignore'` makes "no homes" and "the list
    // failed to load" the same empty array, so a selection this list cannot
    // convict waits only until the refetch below settles.
    if (homesList.length === 0) {
      // Nothing can validate a pantry with no home, and `usePantryQuery` gates
      // on this flag alone.
      if (selectedPantryId && !selectedHomeId) {
        logger.warn(
          '[HomeSelector] Pantry selected with no home, clearing before ready',
        );
        setSelectedPantryId(null);
        return;
      }

      if (selectedHomeId) {
        const refetchSettled =
          refetchedForHomeIdRef.current === selectedHomeId && !loading;
        if (!refetchSettled) return;
      }

      if (!isHomeSelectionReady) {
        setIsHomeSelectionReady(true);
      }
      return;
    }

    // Case 2: Valid home is selected - ready
    const hasValidSelection =
      selectedHomeId && homesList.some(h => h.id === selectedHomeId);
    if (hasValidSelection) {
      if (!isHomeSelectionReady) {
        setIsHomeSelectionReady(true);
      }
      return;
    }

    // Case 3: Homes exist but none selected yet - wait for auto-selection
    // Don't set ready yet, let the auto-select effects run first
  }, [
    canAttemptQueries,
    loading,
    homesList,
    selectedHomeId,
    selectedPantryId,
    isHomeSelectionReady,
    needsClearing,
    isSelectedPantryStale,
    setIsHomeSelectionReady,
    setSelectedPantryId,
  ]);

  // Recovery: if ready but no home selected and homes exist, allow auto-select retry
  useEffect(() => {
    if (
      isHomeSelectionReady &&
      !selectedHomeId &&
      homesList.length > 0 &&
      !remoteDefaultHomeId &&
      !needsClearing
    ) {
      hasAutoSelectedRef.current = false;
    }
  }, [
    isHomeSelectionReady,
    selectedHomeId,
    homesList,
    remoteDefaultHomeId,
    needsClearing,
  ]);
};
