import type { StateCreator } from 'zustand';
import type { RootState } from '../index';
import type { TelemetryConfig } from '#services/telemetry/types';
import { Environment } from '#utils/environment';
import { getDeviceTimezone } from '#utils/deviceLocale';
import { deviceRegion } from '#domain/regionCurrency';
import { usageConsentRequiresOptIn } from '#domain/usageConsentRegion';

export interface TelemetryState {
  isEnabled: boolean;
  enableMetrics: boolean;
  enableLogs: boolean;
  enableConsoleInDev: boolean;
  /** The person's own answer; null until they give one. */
  userConsent: boolean | null;
  /** Where this device is, usage data names it only after a yes. */
  usageOptInRequired: boolean;

  setTelemetryEnabled: (enabled: boolean) => void;
  setMetricsEnabled: (enabled: boolean) => void;
  setLogsEnabled: (enabled: boolean) => void;
  setConsoleInDevEnabled: (enabled: boolean) => void;
  setUserConsent: (consent: boolean) => void;
  applyTelemetryDefaults: () => void;
  getTelemetryConfig: () => Partial<TelemetryConfig>;
  resetTelemetry: () => void;
}

// Derived on every launch, the flags from the build environment and the opt-in
// from where the device is, and intentionally NOT persisted (see partialize in
// store/index.ts): only `userConsent` is a real user choice. Persisting the
// flags once baked a stale `enableLogs: false` into every device's MMKV blob,
// which killed log shipping even after the in-code default changed.
export const telemetryDefaults = () => {
  const enabled =
    Environment.shouldEnableAnalytics() || Environment.isDevelopment();
  return {
    isEnabled: enabled,
    enableMetrics: enabled,
    enableLogs: enabled,
    usageOptInRequired: usageConsentRequiresOptIn({
      region: deviceRegion(),
      timezone: getDeviceTimezone(),
    }),
  };
};

/**
 * Whether usage data may name this device: the person's answer wherever the
 * device is, else yes only where no opt-in is needed. Every reader asks this.
 */
export const effectiveUsageConsent = ({
  userConsent,
  usageOptInRequired,
}: Pick<TelemetryState, 'userConsent' | 'usageOptInRequired'>): boolean =>
  userConsent ?? !usageOptInRequired;

// The flags are off until hydration applies `telemetryDefaults()`: the build
// environment is a platform service, and creating the store reads none.
// Telemetry holds what it records until then, since consent is unknown.
// The opt-in is required until the same step reads where the device is.
const initialTelemetryState = {
  isEnabled: false,
  enableMetrics: false,
  enableLogs: false,
  enableConsoleInDev: false,
  userConsent: null,
  usageOptInRequired: true,
};

export const createTelemetrySlice: StateCreator<
  RootState,
  [['zustand/immer', never]],
  [],
  TelemetryState
> = (set, get) => ({
  ...initialTelemetryState,

  setTelemetryEnabled: (enabled: boolean) =>
    set(state => {
      state.isEnabled = enabled;
      if (enabled) {
        // Re-derive instead of leaving whatever a previous disable zeroed —
        // otherwise a disable→enable round-trip leaves metrics/logs dead.
        const defaults = telemetryDefaults();
        state.enableMetrics = defaults.enableMetrics;
        state.enableLogs = defaults.enableLogs;
      } else {
        state.enableMetrics = false;
        state.enableLogs = false;
      }
    }),

  setMetricsEnabled: (enabled: boolean) =>
    set(state => {
      state.enableMetrics = enabled;
    }),

  setLogsEnabled: (enabled: boolean) =>
    set(state => {
      state.enableLogs = enabled;
    }),

  setConsoleInDevEnabled: (enabled: boolean) =>
    set(state => {
      state.enableConsoleInDev = enabled;
    }),

  setUserConsent: (consent: boolean) => set({ userConsent: consent }),

  applyTelemetryDefaults: () => set(telemetryDefaults()),

  getTelemetryConfig: (): Partial<TelemetryConfig> => {
    const state = get();
    return {
      enabled: state.isEnabled,
      enableMetrics: state.enableMetrics && state.isEnabled,
      enableLogs: state.enableLogs && state.isEnabled,
      enableConsoleInDev: state.enableConsoleInDev,
    };
  },

  resetTelemetry: () =>
    set({ ...initialTelemetryState, ...telemetryDefaults() }),
});
