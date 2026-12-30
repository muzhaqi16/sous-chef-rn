import { env } from '#config/env';

/**
 * Timing marks for a measuring build (`MEASURE_LIST_TIMINGS=true`), read from
 * the device log under `[measure]`. Without it every mark does nothing.
 */
const measuring = (): boolean => env.MEASURE_LIST_TIMINGS === 'true';

/** A warning, as a release bundle strips `console.log` and `console.info`. */
const report = (line: string): void => {
  console.warn(`[measure] ${line}`);
};

const marked = new Set<string>();

/** Once per launch: how long after the JS bundle started `name` happened. */
export function markSinceStart(name: string): void {
  if (marked.has(name) || !measuring()) return;
  marked.add(name);
  const { __APP_START_TIMESTAMP: startedAt } = globalThis as {
    __APP_START_TIMESTAMP?: number;
  };
  if (startedAt !== undefined) report(`${name} ${Date.now() - startedAt}ms`);
}

const spans = new Map<string, number>();

/** Starts a span that `endSpansAtPaint` ends under the same key. */
export function startSpan(key: string): void {
  if (measuring()) spans.set(key, performance.now());
}

/**
 * Ends the spans started under `${prefix}:${id}` for these rows, on the next
 * frame, as the change they waited for paints.
 */
export function endSpansAtPaint(
  name: string,
  prefix: string,
  rows: readonly { id: string }[],
): void {
  if (spans.size === 0) return;
  for (const { id } of rows) {
    const key = `${prefix}:${id}`;
    const startedAt = spans.get(key);
    if (startedAt === undefined) continue;
    spans.delete(key);
    requestAnimationFrame(() => {
      report(`${name} ${(performance.now() - startedAt).toFixed(1)}ms`);
    });
  }
}

/** A metric as telemetry records it, its labels in braces. */
export function markMetric(
  name: string,
  value: number,
  labels: Record<string, string>,
): void {
  if (!measuring()) return;
  const tags = Object.entries(labels)
    .map(([key, label]) => `${key}=${label}`)
    .join(',');
  report(`${name}{${tags}} ${value.toFixed(1)}`);
}

/** A duration timed where the work ran. */
export function markDuration(name: string, ms: number): void {
  if (measuring()) report(`${name} ${ms.toFixed(1)}ms`);
}

let sampling = false;

/**
 * The JS thread's frame rate over the next `ms`, and its longest frame, as a
 * scroll runs: the thread FlashList renders cells on. One sample at a time.
 */
export function sampleFrames(name: string, ms: number): void {
  if (sampling || !measuring()) return;
  sampling = true;
  const started = performance.now();
  let last = started;
  let frames = 0;
  let longest = 0;
  const tick = (now: number) => {
    frames += 1;
    longest = Math.max(longest, now - last);
    last = now;
    const elapsed = now - started;
    // A frame can carry the start's own timestamp: no time yet to rate.
    if (elapsed < ms || elapsed <= 0) {
      requestAnimationFrame(tick);
      return;
    }
    sampling = false;
    const fps = frames / (elapsed / 1000);
    report(`${name} ${fps.toFixed(1)}fps longest ${longest.toFixed(1)}ms`);
  };
  requestAnimationFrame(tick);
}
