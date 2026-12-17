import { Telemetry } from '#services/telemetry';

/**
 * One histogram observation. Metro's inline requires load the telemetry
 * service at the first emit, not with the caller. Best-effort: a failure never
 * reaches the caller.
 */
export function emitHistogram(
  name: string,
  value: number,
  labels?: Record<string, string>,
): void {
  try {
    Telemetry.histogram(name, value, labels);
  } catch {
    // Telemetry is best-effort; never block startup on failures.
  }
}
