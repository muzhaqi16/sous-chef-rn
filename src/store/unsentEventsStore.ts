import { create } from 'zustand';
import { createJSONStorage } from 'zustand/middleware';
import { zustandStorage } from '#store/deviceStorage';
import {
  hydrateWhenStarted,
  persistStore,
  storeLoaded,
} from '#store/persistedStores';
import { registerSessionScopedStore } from '#store/sessionScopedStores';
import type { LogEntry } from '#services/telemetry/types';

const MAX_KEPT = 500;

interface UnsentEventsState {
  /** Oldest first, each anonymous: they outlive the launch that made them. */
  events: readonly LogEntry[];
}

const useUnsentEventsStore = create<UnsentEventsState>()(
  persistStore((): UnsentEventsState => ({ events: [] }), {
    name: 'sous-chef-unsent-events',
    storage: createJSONStorage(() => zustandStorage),
    skipHydration: true,
    version: 1,
  }),
);

hydrateWhenStarted(useUnsentEventsStore);

/** Keeps the product events not sent yet, in place of those kept before. */
export const keepUnsentEvents = (events: readonly LogEntry[]): void => {
  useUnsentEventsStore.setState({ events: events.slice(-MAX_KEPT) });
};

/** The product events this device holds unsent, once its copy has loaded. */
export async function unsentEvents(): Promise<readonly LogEntry[]> {
  await storeLoaded(useUnsentEventsStore);
  return useUnsentEventsStore.getState().events;
}

registerSessionScopedStore('unsentEvents', () => keepUnsentEvents([]));
