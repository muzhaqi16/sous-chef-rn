import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';

/** Where a learned walking order came from, for the line above the aisles. */
export interface AisleRouteNote {
  /** Learned from this household's own trips, else from every shopper's. */
  ownTrips: boolean;
  storeName: string;
}

/** The note, where the build or the server has learned routes on; else null. */
export function useLearnedRouteNote(
  note: AisleRouteNote | null,
): AisleRouteNote | null {
  const learnedRoutes = useFeatureFlag('storeRoutes');
  return learnedRoutes ? note : null;
}
