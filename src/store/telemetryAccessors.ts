import type { TelemetryConfig } from '#services/telemetry/types';
import { useStore } from './index';

// Telemetry's settings OUTSIDE React, by name. Each reads when called.

/** What telemetry may send, from the build and the person's consent. */
export const telemetryConfig = (): Partial<TelemetryConfig> =>
  useStore.getState().getTelemetryConfig();
