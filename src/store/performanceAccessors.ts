import type { MemorySnapshot } from './slices/performanceSlice';
import { usePerformanceStore } from './performanceStore';

// The performance metrics OUTSIDE React, by name. Each records when called,
// and only what tracking is on for.

/** Records one commit of `componentName`, `renderTime` ms after the last. */
export const recordComponentRender = (
  componentName: string,
  renderTime: number,
): void => {
  usePerformanceStore
    .getState()
    .recordComponentRender(componentName, renderTime);
};

/** Records how long `screenName` took to become interactive, in ms. */
export const recordScreenTransition = (
  screenName: string,
  interactiveTime: number,
): void => {
  usePerformanceStore
    .getState()
    .recordScreenTransition(screenName, interactiveTime);
};

/** Keeps a memory reading, the oldest dropped past the cap. */
export const recordMemorySnapshot = (snapshot: MemorySnapshot): void => {
  usePerformanceStore.getState().addMemorySnapshot(snapshot);
};
