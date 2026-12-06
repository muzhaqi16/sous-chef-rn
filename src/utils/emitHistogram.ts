/**
 * One histogram observation. The telemetry service loads at the first emit,
 * not with the caller, so its transports stay off the import graph a cold
 * start and the tests load. Best-effort: a failure never reaches the caller.
 */
export function emitHistogram(
  name: string,
  value: number,
  labels?: Record<string, string>,
): void {
  import('#services/telemetry')
    .then(({ Telemetry }) => Telemetry.histogram(name, value, labels))
    .catch(() => {
      // Telemetry is best-effort; never block startup on failures.
    });
}
