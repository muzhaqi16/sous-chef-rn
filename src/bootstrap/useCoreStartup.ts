import { useEffect, useRef } from 'react';
import { registerQueueFailureHandler } from '#apollo/offlineQueue/queueFailureHandler';
import { ensureDeviceId } from '#services/auth/deviceId';
import { startInstallReferral } from '#domain/acquisition';
import { Telemetry } from '#services/telemetry';
import { requirePlatform } from '#platform/install';
import { useAppStore, useIsHydrated } from '#store/useAppStore';
import { scheduleIdle } from '#utils/scheduleIdle';
import { guardedStartupHost, type StartupHost } from './startupHost';

/** One-shot guard for `app_startup_duration_ms` across Fast Refresh remounts. */
let reportedStartupDuration = false;

// Left in place after reading: `store/index.ts` and the fully-drawn mark read
// the same origin later. Returned for the launch record, which Loki takes the
// median of; the histogram's series is shared by every device of a version.
const reportStartupDuration = (): number | undefined => {
  const startedAt = (globalThis as { __APP_START_TIMESTAMP?: number })
    .__APP_START_TIMESTAMP;
  if (!startedAt || reportedStartupDuration) return undefined;
  reportedStartupDuration = true;
  const durationMs = Date.now() - startedAt;
  Telemetry.histogram('app_startup_duration_ms', durationMs, {
    type: 'js_to_hydrated',
  });
  return durationMs;
};

/**
 * A return from the background is activity too: a device that keeps the app
 * in memory for days launches once, and would otherwise read as inactive.
 */
const recordForegrounds = (): (() => void) => {
  const lifecycle = requirePlatform('appLifecycle');
  let wasInBackground = lifecycle.current() === 'background';
  return lifecycle.subscribe(state => {
    if (state === 'background') wasInBackground = true;
    if (state !== 'active') return;
    if (wasInBackground) Telemetry.trackActivity('app_foregrounded');
    wasInBackground = false;
  });
};

/**
 * The core's start-up, once storage has hydrated: the host's `beforeStart`,
 * then the device identity, offline-queue failure handling and telemetry,
 * then the host's `afterStart`. Ref-guarded, so a re-run of the effect does
 * not start anything twice; its cleanup stops what the host started.
 */
export function useCoreStartup(host: StartupHost): void {
  const isHydrated = useIsHydrated();
  const getTelemetryConfig = useAppStore(state => state.getTelemetryConfig);
  const startedRef = useRef(false);

  useEffect(() => {
    const steps = guardedStartupHost(host);
    if (isHydrated && !startedRef.current) {
      startedRef.current = true;
      const options = steps.beforeStart();

      void ensureDeviceId();
      registerQueueFailureHandler();

      const telemetryConfig = getTelemetryConfig();
      if (options?.telemetry === false) {
        telemetryConfig.enableLogs = false;
        telemetryConfig.enableMetrics = false;
      }
      Telemetry.updateConfig(telemetryConfig);
      Telemetry.initialize();
      scheduleIdle(() => Telemetry.increment('app_starts_total'));
      const startupMs = reportStartupDuration();
      Telemetry.trackActivity('app_launched', {
        ...steps.launchProperties(),
        timestamp: new Date().toISOString(),
        ...(startupMs === undefined ? {} : { startup_ms: startupMs }),
      });
      scheduleIdle(() => {
        void startInstallReferral();
      });

      steps.afterStart();
    }
    return () => steps.stop();
  }, [isHydrated, getTelemetryConfig, host]);

  useEffect(() => {
    if (!isHydrated) return;
    return recordForegrounds();
  }, [isHydrated]);
}
