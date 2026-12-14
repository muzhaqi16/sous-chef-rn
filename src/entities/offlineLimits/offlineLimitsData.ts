import type { OfflineLimits } from '#domain/reference';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import { offlineLimitsRows } from './offlineLimitsRows.generated';

/** The limits the server shares; null until the reference data is held. */
export const offlineLimitsIn = (
  store: RowStore | null,
): OfflineLimits | null => {
  const row = store
    ? rowDb(store)
        .select({
          historyWindowDays: offlineLimitsRows.historyWindowDays,
          replayWindowDays: offlineLimitsRows.replayWindowDays,
        })
        .from(offlineLimitsRows)
        .get()
    : undefined;
  return row ?? null;
};
