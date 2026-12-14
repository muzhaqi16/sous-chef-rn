/**
 * The days before expiry the API's reminder ladder fires on (today, tomorrow,
 * 3 and 7 days out), the only thresholds it can act on. The API skips a rung
 * whose days exceed `expirationDaysThreshold`, so a threshold BETWEEN two
 * rungs silently behaves as the rung below it — offering 5 gives the same
 * notifications as 3, under a label that never comes true.
 */
export const EXPIRATION_THRESHOLD_DAYS: readonly number[] = [0, 1, 3, 7];
