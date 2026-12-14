import type { StateCreator } from 'zustand';

export interface RenderMetrics {
  componentName: string;
  renderCount: number;
  lastRenderTime: number; // ms
  avgRenderTime: number; // ms
  maxRenderTime: number; // ms
  totalRenderTime: number; // ms, sum of all renders
  lastRenderTimestamp: number;
}

export interface ScreenMetrics {
  screenName: string;
  transitionCount: number;
  lastInteractiveTime: number; // ms
  avgInteractiveTime: number; // ms
  maxInteractiveTime: number; // ms
  totalInteractiveTime: number; // ms, sum used for the average
  lastTransitionTimestamp: number;
}

export interface MemorySnapshot {
  timestamp: number;
  usedBytes: number;
  limitBytes?: number;
  usagePercent: number; // 0-100
  context?: string;
}

/** What is tracked until the devtools switches change it. */
export const PERFORMANCE_TRACKING = {
  enabled: true, // on everywhere; the telemetry pipeline handles routing
  trackRenders: true,
  trackMemory: false, // RN memory APIs are unreliable
  trackScreens: true,
};

export interface PerformanceState {
  // Configuration
  isEnabled: boolean;
  trackRenders: boolean;
  trackMemory: boolean;
  trackScreens: boolean;

  // Metrics data
  componentMetrics: Map<string, RenderMetrics>;
  screenMetrics: Map<string, ScreenMetrics>;
  memorySnapshots: MemorySnapshot[];

  // Actions
  setPerformanceEnabled: (enabled: boolean) => void;
  setTrackRenders: (enabled: boolean) => void;
  setTrackMemory: (enabled: boolean) => void;
  setTrackScreens: (enabled: boolean) => void;

  // Record metrics
  recordComponentRender: (componentName: string, renderTime: number) => void;
  recordScreenTransition: (screenName: string, interactiveTime: number) => void;
  addMemorySnapshot: (snapshot: MemorySnapshot) => void;

  // Selectors
  getSlowestComponents: (limit?: number) => RenderMetrics[];
  getSlowestScreens: (limit?: number) => ScreenMetrics[];
  getRecentMemorySnapshots: (limit?: number) => MemorySnapshot[];
  getComponentMetrics: (componentName: string) => RenderMetrics | undefined;
  getScreenMetrics: (screenName: string) => ScreenMetrics | undefined;

  // Utility
  clearPerformanceData: () => void;
  reset: () => void;
}

export const initialPerformanceState = {
  isEnabled: PERFORMANCE_TRACKING.enabled,
  trackRenders: PERFORMANCE_TRACKING.trackRenders,
  trackMemory: PERFORMANCE_TRACKING.trackMemory,
  trackScreens: PERFORMANCE_TRACKING.trackScreens,
  componentMetrics: new Map<string, RenderMetrics>(),
  screenMetrics: new Map<string, ScreenMetrics>(),
  memorySnapshots: [] as MemorySnapshot[],
};

const MAX_COMPONENTS = 50;
const MAX_SCREENS = 30;
const MAX_MEMORY_SNAPSHOTS = 100;

export const createPerformanceSlice: StateCreator<
  PerformanceState,
  [['zustand/immer', never]],
  [],
  PerformanceState
> = (set, get) => ({
  ...initialPerformanceState,

  setPerformanceEnabled: (enabled: boolean) =>
    set(state => {
      state.isEnabled = enabled;
      if (!enabled) {
        state.trackRenders = false;
        state.trackMemory = false;
        state.trackScreens = false;
      }
    }),

  setTrackRenders: (enabled: boolean) =>
    set(state => {
      state.trackRenders = enabled;
    }),

  setTrackMemory: (enabled: boolean) =>
    set(state => {
      state.trackMemory = enabled;
    }),

  setTrackScreens: (enabled: boolean) =>
    set(state => {
      state.trackScreens = enabled;
    }),

  recordComponentRender: (componentName: string, renderTime: number) =>
    set(state => {
      if (!state.isEnabled || !state.trackRenders) {
        return;
      }

      const existing = state.componentMetrics.get(componentName);
      const now = Date.now();

      if (existing) {
        // Update existing metrics
        existing.renderCount += 1;
        existing.lastRenderTime = renderTime;
        existing.totalRenderTime += renderTime;
        existing.avgRenderTime =
          existing.totalRenderTime / existing.renderCount;
        existing.maxRenderTime = Math.max(existing.maxRenderTime, renderTime);
        existing.lastRenderTimestamp = now;
      } else {
        // Create new metrics
        const newMetrics: RenderMetrics = {
          componentName,
          renderCount: 1,
          lastRenderTime: renderTime,
          avgRenderTime: renderTime,
          maxRenderTime: renderTime,
          totalRenderTime: renderTime,
          lastRenderTimestamp: now,
        };
        state.componentMetrics.set(componentName, newMetrics);

        // Trim if too many components
        if (state.componentMetrics.size > MAX_COMPONENTS) {
          // Remove oldest (by last render timestamp)
          let oldestKey: string | null = null;
          let oldestTime = Infinity;

          for (const [key, metrics] of state.componentMetrics) {
            if (metrics.lastRenderTimestamp < oldestTime) {
              oldestTime = metrics.lastRenderTimestamp;
              oldestKey = key;
            }
          }

          if (oldestKey !== null) {
            state.componentMetrics.delete(oldestKey);
          }
        }
      }
    }),

  recordScreenTransition: (screenName: string, interactiveTime: number) =>
    set(state => {
      if (!state.isEnabled || !state.trackScreens) {
        return;
      }

      const existing = state.screenMetrics.get(screenName);
      const now = Date.now();

      if (existing) {
        // Update existing metrics
        existing.transitionCount += 1;
        existing.lastInteractiveTime = interactiveTime;
        existing.totalInteractiveTime += interactiveTime;
        existing.avgInteractiveTime =
          existing.totalInteractiveTime / existing.transitionCount;
        existing.maxInteractiveTime = Math.max(
          existing.maxInteractiveTime,
          interactiveTime,
        );
        existing.lastTransitionTimestamp = now;
      } else {
        // Create new metrics
        const newMetrics: ScreenMetrics = {
          screenName,
          transitionCount: 1,
          lastInteractiveTime: interactiveTime,
          avgInteractiveTime: interactiveTime,
          maxInteractiveTime: interactiveTime,
          totalInteractiveTime: interactiveTime,
          lastTransitionTimestamp: now,
        };
        state.screenMetrics.set(screenName, newMetrics);

        // Trim if too many screens
        if (state.screenMetrics.size > MAX_SCREENS) {
          // Remove oldest (by last transition timestamp)
          let oldestKey: string | null = null;
          let oldestTime = Infinity;

          for (const [key, metrics] of state.screenMetrics) {
            if (metrics.lastTransitionTimestamp < oldestTime) {
              oldestTime = metrics.lastTransitionTimestamp;
              oldestKey = key;
            }
          }

          if (oldestKey !== null) {
            state.screenMetrics.delete(oldestKey);
          }
        }
      }
    }),

  addMemorySnapshot: (snapshot: MemorySnapshot) =>
    set(state => {
      if (!state.isEnabled || !state.trackMemory) {
        return;
      }

      state.memorySnapshots.push(snapshot);

      // Trim if too many snapshots
      if (state.memorySnapshots.length > MAX_MEMORY_SNAPSHOTS) {
        state.memorySnapshots = state.memorySnapshots.slice(
          -MAX_MEMORY_SNAPSHOTS,
        );
      }
    }),

  getSlowestComponents: (limit = 10): RenderMetrics[] => {
    const state = get();
    return Array.from(state.componentMetrics.values())
      .sort((a, b) => b.avgRenderTime - a.avgRenderTime)
      .slice(0, limit);
  },

  getSlowestScreens: (limit = 10): ScreenMetrics[] => {
    const state = get();
    return Array.from(state.screenMetrics.values())
      .sort((a, b) => b.avgInteractiveTime - a.avgInteractiveTime)
      .slice(0, limit);
  },

  getRecentMemorySnapshots: (limit = 20): MemorySnapshot[] => {
    const state = get();
    return state.memorySnapshots.slice(-limit);
  },

  getComponentMetrics: (componentName: string): RenderMetrics | undefined => {
    const state = get();
    return state.componentMetrics.get(componentName);
  },

  getScreenMetrics: (screenName: string): ScreenMetrics | undefined => {
    const state = get();
    return state.screenMetrics.get(screenName);
  },

  clearPerformanceData: () =>
    set(state => {
      state.componentMetrics = new Map();
      state.screenMetrics = new Map();
      state.memorySnapshots = [];
    }),

  reset: () =>
    set({
      ...initialPerformanceState,
      componentMetrics: new Map(),
      screenMetrics: new Map(),
      memorySnapshots: [],
    }),
});
