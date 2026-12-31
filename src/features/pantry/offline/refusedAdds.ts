import { useSyncExternalStore } from 'react';
import { queueStore } from '#apollo/offlineQueue/queueStore';
import { queuedSubject } from '#apollo/offlineQueue/queuedSubject';
import { discardRefusedChange } from '#apollo/offlineQueue/refusedChanges';
import type { QueuedMutation } from '#apollo/offlineQueue/types';

/** An add the server refused after it had waited to be sent. */
export interface RefusedAdd {
  readonly code?: string;
  /** The input it was refused on, by its last name alone (`size`). */
  readonly field?: string;
  /** Lets go of the add the queue still keeps, and of those refused with it. */
  readonly forget: () => void;
}

const subscribe = (listener: () => void) => queueStore.subscribe(listener);

const byRow = (
  entries: readonly QueuedMutation[],
): ReadonlyMap<string, RefusedAdd> =>
  new Map(
    entries.flatMap(entry =>
      queuedSubject(entry).mintedIds.map(id => {
        const refusal = entry.lastError?.rows?.[id] ?? entry.lastError;
        return [
          id,
          {
            code: refusal?.code,
            field: refusal?.field,
            forget: () => discardRefusedChange(entry.id),
          },
        ];
      }),
    ),
  );

/** The refused adds as they stand now, by the row each was for. */
export const refusedAddsNow = () => byRow(queueStore.getRefused());

/** The same, live. */
export const useRefusedAdds = () =>
  byRow(useSyncExternalStore(subscribe, () => queueStore.getRefused()));

/** The add of row `id` has not reached the server yet. */
export const isAddWaiting = (id: string): boolean =>
  queueStore.getUndeliveredIds().has(id);
