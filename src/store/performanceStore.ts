import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import { useShallow } from 'zustand/react/shallow';
import type { PerformanceState } from './slices/performanceSlice';
import { createPerformanceSlice } from './slices/performanceSlice';

/**
 * Kept out of the root store so metric writes cannot re-render the app. Immer
 * only: `subscribeWithSelector` would re-render subscribers, and the data is
 * ephemeral so there is nothing to persist. `enableMapSet()` runs in `index.ts`.
 */
export const usePerformanceStore = create<PerformanceState>()(
  immer((set, get, store) => createPerformanceSlice(set, get, store)),
);

/** What the devtools switches track. */
export const usePerformanceTracking = () =>
  usePerformanceStore(
    useShallow(({ isEnabled, trackRenders, trackMemory, trackScreens }) => ({
      isEnabled,
      trackRenders,
      trackMemory,
      trackScreens,
    })),
  );

/** Turns tracking on or off, as a whole or one kind at a time. */
export const usePerformanceTrackingSwitches = () =>
  usePerformanceStore(
    useShallow(
      ({
        setPerformanceEnabled,
        setTrackRenders,
        setTrackMemory,
        setTrackScreens,
      }) => ({
        setPerformanceEnabled,
        setTrackRenders,
        setTrackMemory,
        setTrackScreens,
      }),
    ),
  );

/** The renders, screens and memory recorded so far. */
export const usePerformanceMetrics = () =>
  usePerformanceStore(
    useShallow(({ componentMetrics, screenMetrics, memorySnapshots }) => ({
      componentMetrics,
      screenMetrics,
      memorySnapshots,
    })),
  );

/** Forgets every metric recorded. */
export const useClearPerformanceData = () =>
  usePerformanceStore(state => state.clearPerformanceData);
