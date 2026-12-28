import { useScreenTransition } from '#hooks/performance/useScreenTransition';
import {
  useScreenTelemetry,
  type ReportedScreen,
  type ScreenReadyProperties,
} from '#hooks/performance/useScreenTelemetry';

interface UseTabScreenLifecycleOptions {
  screenName: ReportedScreen;
  telemetryProperties: () => ScreenReadyProperties;
}

/** The lifecycle hooks every tab screen calls identically. */
export function useTabScreenLifecycle({
  screenName,
  telemetryProperties,
}: UseTabScreenLifecycleOptions): void {
  useScreenTransition(screenName);
  useScreenTelemetry(screenName, telemetryProperties);
}
