import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';

/**
 * A batch's Use, which takes a use from that batch alone; absent with
 * `pantryTrackingFoundation` off.
 */
export function useBatchUse(
  start: (batchId: string) => void,
): ((batchId: string) => void) | undefined {
  return useFeatureFlag('pantryTrackingFoundation') ? start : undefined;
}
