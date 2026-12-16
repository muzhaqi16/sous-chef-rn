import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';

/**
 * Whether the pantry's use sheet is compact: Use all beside the amount, the
 * purpose and notes behind optional details. Full with
 * `pantryTrackingFoundation` off.
 */
export const useCompactUseSheet = (): boolean =>
  useFeatureFlag('pantryTrackingFoundation');
