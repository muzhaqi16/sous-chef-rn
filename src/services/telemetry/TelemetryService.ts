import type {
  ActivityEvent,
  TelemetryConfig,
  LogEntry,
  LogExceptionDetails,
  MetricEntry,
  ErrorDetails,
  TelemetryTransport,
} from './types';
import { TransportSendError, defaultTelemetryConfig } from './types';
import { ConsoleTransport } from './transports/ConsoleTransport';
import { HttpTransport } from './transports/HttpTransport';
import { anonymizeLogEntry } from './anonymize';
import {
  declaredOnly,
  type EventArguments,
  type ProductEvent,
} from './productEvents';
import { scrubLogExtra, scrubString } from './scrub';
import { logger } from '#utils/environment';
import { serializeError } from '#utils/errorSerialization';
import { getDeviceId } from '#services/auth/deviceId';
import { keepUnsentEvents, unsentEvents } from '#store/unsentEventsStore';
import { generateId } from '#utils/generateId';
import { firstNonBlank } from '#domain/firstNonBlank';
import { backoffDelay } from '#utils/backoff';
import { requirePlatform } from '#platform/install';
import { env as buildEnv } from '#config/env';
import {
  isTelemetryDeviceOffline,
  onTelemetryConsentKnown,
  telemetryConsent,
  type TelemetryConsent,
} from './telemetryState';

/**
 * One id per app process. Distinguishes runs of the same install — a counter
 * reset or a cold start is otherwise invisible in the log stream.
 */
const SESSION_ID = generateId();

/**
 * The app version metric label. Labels stay BOUNDED: each combination is a new
 * Prometheus series times its buckets, so the commit SHA travels on LOGS as a
 * body field (see `log()`), never as a label.
 */
let appVersion: string | undefined;
function resolveAppVersion(): string {
  appVersion ??= safeNativeRead(
    () => requirePlatform('platformInfo').appVersion,
    'unknown',
  );
  return appVersion;
}

/**
 * Emulator or real hardware, never `device_model` (unbounded): the two disagree
 * too far on startup and list marks to share one series.
 */
let deviceType: string | undefined;
function resolveDeviceType(): string {
  deviceType ??= safeNativeRead(
    () =>
      requirePlatform('platformInfo').isEmulator ? 'emulator' : 'physical',
    'unknown',
  );
  return deviceType;
}

/**
 * On mobile both readers are blocking SYNCHRONOUS bridge calls (a binder IPC on
 * Android), so they stay lazy, out of the startup window this service measures. A throw
 * is swallowed: a missing label beats breaking every `import { Telemetry }`.
 */
function safeNativeRead<T>(read: () => T, fallback: T): T {
  let value;
  try {
    value = read();
  } catch {
    // Degrade to an unlabelled metric rather than breaking every consumer.
  }
  return value ?? fallback;
}

const LOG_LEVEL_PRIORITY: Record<LogEntry['level'], number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

// Bounded retry buffers: a downed OTLP gateway must not grow memory on a phone.
// Oldest first, so a very long outage slightly undercounts metric totals.
const MAX_LOG_BUFFER = 1000;
const MAX_METRIC_BUFFER = 2000;

// Without it a dead endpoint is retried every tick and on every error log's
// immediate flush. Recovery is the next allowed flush; jittered, as every
// device loses the endpoint at once.
const FLUSH_BACKOFF = { baseMs: 5_000, maxMs: 300_000, jitter: 0.25 };

/** A record and the consent it was made under, which its sending is held to. */
interface HeldLog {
  entry: LogEntry;
  recordedUnder: TelemetryConsent;
  /** Waits on the device for the next launch if this one cannot send it. */
  isProductRecord: boolean;
}

interface FlushBackoff {
  consecutiveFailures: number;
  /** Epoch ms before which flushes are skipped; 0 = no backoff active. */
  nextAttemptAt: number;
}

// Errors a transport hasn't classified (e.g. from a test double) default to
// retryable — dropping data needs an explicit permanent verdict.
const isRetryableReason = (reason: unknown): boolean =>
  reason instanceof TransportSendError ? reason.retryable : true;

export class TelemetryService {
  private config: TelemetryConfig;
  private transports: TelemetryTransport[] = [];
  private logBuffer: HeldLog[] = [];
  private metricBuffer: MetricEntry[] = [];
  private isInitialized = false;
  private flushTimers: {
    logs?: ReturnType<typeof setInterval>;
    metrics?: ReturnType<typeof setInterval>;
  } = {};
  // The logs a flush is sending, which no other flush may start beside (the
  // error-triggered one can race the interval timer): concurrent flushes fire
  // duplicate failing requests and invert the re-buffer order.
  private logsInFlight: HeldLog[] | null = null;
  // The device's copy of the unsent product records: read, and not empty.
  private hasReadKept = false;
  private hasKept = false;
  private metricFlushInFlight = false;
  private logsBackoff: FlushBackoff = {
    consecutiveFailures: 0,
    nextAttemptAt: 0,
  };
  private metricsBackoff: FlushBackoff = {
    consecutiveFailures: 0,
    nextAttemptAt: 0,
  };
  // A metrics send failed: the entries are already folded into HttpTransport's
  // cumulative accumulators, so the retry must flush even with an empty buffer
  // (re-buffering the entries instead would double-count them).
  private metricsRetryPending = false;
  private awaitingConsent = false;
  // A flush came while consent was unknown, and runs once it is read.
  private flushOwed = false;

  constructor(config: Partial<TelemetryConfig> = {}) {
    this.config = { ...defaultTelemetryConfig(), ...config };
    this.setupTransports();
  }

  initialize(): void {
    if (this.isInitialized) {
      return;
    }

    logger.info('📊 Telemetry Service initialized', {
      enabled: this.config.enabled,
      environment: this.config.environment,
      transports: this.transports.map(t => t.getName()),
    });

    this.setupFlushTimers();
    this.setupErrorHandlers();
    this.isInitialized = true;
    void this.takeUpUnsent();

    this.trackEvent('app_telemetry_initialized', {
      enabled_transports: this.transports.filter(t => t.isAvailable()).length,
    });

    // `app_starts_total` belongs in `useCoreStartup`'s idle callback, NOT here:
    // as the cold start's first labelled metric it would resolve `device_type`
    // inside the window the startup metrics measure.
  }

  updateConfig(newConfig: Partial<TelemetryConfig>): void {
    this.config = { ...this.config, ...newConfig };
    this.setupTransports();

    if (this.isInitialized) {
      this.setupFlushTimers();
    }
  }

  /**
   * Whether a log at `level` would survive the gates in {@link log}. Lets a hot
   * path skip BUILDING a payload that would be discarded — the production floor
   * is `warn`, so a debug breadcrumb allocates its `extra` object for nothing.
   */
  isLevelEnabled(level: LogEntry['level']): boolean {
    if (!this.logsAllowed()) return false;
    return (
      LOG_LEVEL_PRIORITY[level] >= LOG_LEVEL_PRIORITY[this.config.minLogLevel]
    );
  }

  log(
    level: LogEntry['level'],
    message: string,
    extra?: Record<string, unknown>,
    exception?: LogExceptionDetails,
  ): void {
    if (!this.logsAllowed()) return;

    // Below the floor: never buffered, never shipped.
    if (
      LOG_LEVEL_PRIORITY[level] < LOG_LEVEL_PRIORITY[this.config.minLogLevel]
    ) {
      return;
    }

    this.bufferLog(level, message, extra, { exception });
  }

  private logsAllowed(): boolean {
    return this.config.enabled && this.config.enableLogs;
  }

  private bufferLog(
    level: LogEntry['level'],
    message: string,
    extra: Record<string, unknown> | undefined,
    {
      exception,
      isProductRecord = false,
    }: { exception?: LogExceptionDetails; isProductRecord?: boolean },
  ): void {
    const logEntry: LogEntry = {
      level,
      message: scrubString(message),
      timestamp: new Date().toISOString(),
      extra: {
        platform: requirePlatform('platformInfo').os,
        env: this.config.environment,
        ...scrubLogExtra(extra),
        // Last, so a caller's `extra` cannot shadow it. BODY fields, not Loki
        // labels, which would multiply streams; `device_id`, `app_version` and
        // `device_type` are stamped at FLUSH.
        session_id: SESSION_ID,
        // The commit the build came from; a body field, never a label. `-dirty`
        // means uncommitted changes, so the build is not reproducible.
        git_sha: buildEnv.GIT_SHA ?? 'unknown',
      },
    };

    if (exception) {
      logEntry.exception = {
        type: exception.type,
        message: scrubString(exception.message),
      };
      if (exception.stacktrace) {
        logEntry.exception.stacktrace = scrubString(exception.stacktrace);
      }
    }

    const recordedUnder = telemetryConsent();
    if (recordedUnder === 'unknown') this.awaitConsent();
    this.logBuffer.push({ entry: logEntry, recordedUnder, isProductRecord });
    // Cap at insert time too — the buffer also grows while flushes are
    // skipped (device offline, backoff window), not just on re-buffer.
    if (this.logBuffer.length > MAX_LOG_BUFFER) {
      this.logBuffer.shift();
    }

    if (level === 'error') {
      void this.flushLogs();
    }
  }

  /**
   * A record made before the stored choice was read takes that choice as it is
   * read, so an answer given later never names what was recorded before it.
   */
  private awaitConsent(): void {
    if (this.awaitingConsent) return;
    this.awaitingConsent = true;
    onTelemetryConsentKnown(() => {
      this.awaitingConsent = false;
      const stored = telemetryConsent();
      for (const held of this.logBuffer) {
        if (held.recordedUnder === 'unknown') held.recordedUnder = stored;
      }
      if (!this.flushOwed) return;
      this.flushOwed = false;
      void this.flush();
    });
  }

  /** Nothing leaves before the stored choice is read: it decides what a record carries. */
  private consentIsKnown(): boolean {
    if (telemetryConsent() !== 'unknown') return true;
    this.flushOwed = true;
    this.awaitConsent();
    return false;
  }

  incrementCounter(
    name: string,
    value = 1,
    labels: Record<string, string> = {},
  ): void {
    if (!this.config.enabled || !this.config.enableMetrics) {
      return;
    }

    this.addMetric({
      name,
      value,
      labels: {
        platform: requirePlatform('platformInfo').os,
        env: this.config.environment,
        version: resolveAppVersion(),
        device_type: resolveDeviceType(),
        ...labels,
      },
      timestamp: Date.now(),
      type: 'counter',
    });
  }

  recordGauge(
    name: string,
    value: number,
    labels: Record<string, string> = {},
  ): void {
    if (!this.config.enabled || !this.config.enableMetrics) {
      return;
    }

    this.addMetric({
      name,
      value,
      labels: {
        platform: requirePlatform('platformInfo').os,
        env: this.config.environment,
        version: resolveAppVersion(),
        device_type: resolveDeviceType(),
        ...labels,
      },
      timestamp: Date.now(),
      type: 'gauge',
    });
  }

  recordHistogram(
    name: string,
    value: number,
    labels: Record<string, string> = {},
    bounds?: number[],
  ): void {
    if (!this.config.enabled || !this.config.enableMetrics) {
      return;
    }

    this.addMetric({
      name,
      value,
      labels: {
        platform: requirePlatform('platformInfo').os,
        env: this.config.environment,
        version: resolveAppVersion(),
        device_type: resolveDeviceType(),
        ...labels,
      },
      timestamp: Date.now(),
      type: 'histogram',
      bounds,
    });
  }

  trackError(error: ErrorDetails): void {
    this.log(
      'error',
      error.message,
      {
        error_stack: error.stack,
        error_component: error.component,
        error_operation: error.operation,
        is_fatal: error.isFatal,
        ...error.context,
      },
      {
        type: firstNonBlank(error.name) ?? 'Error',
        message: error.message,
        stacktrace: error.stack,
      },
    );

    this.incrementCounter('app_errors_total', 1, {
      component: firstNonBlank(error.component) ?? 'unknown',
      operation: firstNonBlank(error.operation) ?? 'unknown',
      is_fatal: String(error.isFatal ?? false),
    });
  }

  trackEvent<Event extends ProductEvent>(
    event: Event,
    ...[properties = {}]: EventArguments<Event>
  ): void {
    const { fields, labels } = declaredOnly(event, properties);
    this.bufferProductRecord(`Event: ${event}`, fields);
    this.incrementCounter('app_events_total', 1, labels);
  }

  /**
   * A device in use or a sign-in: what the dashboards count devices, launches
   * and sign-in success from. `Activity:` keeps it apart from product events.
   */
  trackActivity(
    eventName: ActivityEvent,
    properties: Record<string, unknown> = {},
  ): void {
    this.bufferProductRecord(`Activity: ${eventName}`, {
      ...properties,
      event_name: eventName,
    });
    // A sign-in names its method, from the sign-in screens' closed set.
    this.incrementCounter('app_events_total', 1, {
      event_name: eventName,
      ...(typeof properties.method === 'string'
        ? { method: properties.method }
        : {}),
    });
  }

  trackScreenView(
    screenName: string,
    properties: Record<string, unknown> = {},
  ): void {
    this.bufferProductRecord(`Screen: ${screenName}`, {
      ...properties,
      screen_name: screenName,
    });
    this.incrementCounter('screen_views_total', 1, {
      screen_name: screenName,
    });
  }

  /**
   * A product record ships at ANY log floor, `enableLogs` still applying:
   * production's `warn` floor is for diagnostics, and Loki counts
   * use from these records, which a counter cannot do, as each process
   * re-sends its own running total.
   */
  private bufferProductRecord(
    message: string,
    fields: Record<string, unknown>,
  ): void {
    if (!this.logsAllowed()) return;
    this.bufferLog('info', message, fields, { isProductRecord: true });
  }

  /** Sends what is held, as the app leaves the screen and may be closed. */
  async flush(): Promise<void> {
    // First, since the system may stop the app while the send is out.
    this.keepUnsent();
    await Promise.all([this.flushLogs(), this.flushMetrics()]);
  }

  private keepUnsent(): void {
    // Before the last launch's are read, this would write over them.
    if (!this.hasReadKept) return;
    const unsent = [...(this.logsInFlight ?? []), ...this.logBuffer].flatMap(
      ({ entry, isProductRecord }) =>
        isProductRecord ? [anonymizeLogEntry(entry)] : [],
    );
    if (unsent.length === 0 && !this.hasKept) return;
    this.hasKept = unsent.length > 0;
    keepUnsentEvents(unsent);
  }

  /** Holds again the product records an earlier launch closed before sending. */
  private async takeUpUnsent(): Promise<void> {
    if (this.hasReadKept || !this.logsAllowed()) return;
    const unsent = await unsentEvents();
    this.hasReadKept = true;
    this.hasKept = unsent.length > 0;
    this.logBuffer = [
      ...unsent.map(
        (entry): HeldLog => ({
          entry,
          recordedUnder: 'anonymous',
          isProductRecord: true,
        }),
      ),
      ...this.logBuffer,
    ].slice(-MAX_LOG_BUFFER);
  }

  private setupTransports(): void {
    this.transports = [];

    if (this.config.transports.console) {
      this.transports.push(
        new ConsoleTransport(this.config.enableConsoleInDev),
      );
    }

    if (this.config.transports.http) {
      this.transports.push(new HttpTransport(this.config));
    }
  }

  private setupFlushTimers(): void {
    this.clearFlushTimers();

    if (this.config.enableLogs) {
      this.flushTimers.logs = setInterval(() => {
        void this.flushLogs();
      }, this.config.flushIntervals.logs);
    }

    if (this.config.enableMetrics) {
      this.flushTimers.metrics = setInterval(() => {
        void this.flushMetrics();
      }, this.config.flushIntervals.metrics);
    }
  }

  private clearFlushTimers(): void {
    if (this.flushTimers.logs) {
      clearInterval(this.flushTimers.logs);
      delete this.flushTimers.logs;
    }

    if (this.flushTimers.metrics) {
      clearInterval(this.flushTimers.metrics);
      delete this.flushTimers.metrics;
    }
  }

  private addMetric(metric: MetricEntry): void {
    this.metricBuffer.push(metric);
    if (this.metricBuffer.length > MAX_METRIC_BUFFER) {
      this.metricBuffer.shift();
    }
  }

  /**
   * NOT gated on `apiReachable`, which tracks the GraphQL host: telemetry ships
   * to Loki/Mimir, whose health the flush backoff handles.
   */
  private isDeviceOffline(): boolean {
    return isTelemetryDeviceOffline();
  }

  private inBackoff(backoff: FlushBackoff): boolean {
    return Date.now() < backoff.nextAttemptAt;
  }

  private noteFlushSuccess(backoff: FlushBackoff, pipeline: string): void {
    if (backoff.consecutiveFailures > 0) {
      logger.info(
        `Telemetry ${pipeline} pipeline recovered after ${backoff.consecutiveFailures} failed flush(es)`,
      );
    }
    backoff.consecutiveFailures = 0;
    backoff.nextAttemptAt = 0;
  }

  private noteFlushFailure(
    backoff: FlushBackoff,
    pipeline: string,
    transports: string,
    reason: unknown,
    detail?: string,
  ): void {
    backoff.consecutiveFailures += 1;
    const delay = backoffDelay(backoff.consecutiveFailures - 1, FLUSH_BACKOFF);
    backoff.nextAttemptAt = Date.now() + delay;
    const summary = `Failed to send ${pipeline} via ${transports} (attempt ${
      backoff.consecutiveFailures
    }, next flush in ${Math.round(delay / 1000)}s${
      detail ? `; ${detail}` : ''
    })`;
    // One loud line per outage; repeats go to debug so a dead endpoint does
    // not produce an error wall on every flush attempt.
    if (backoff.consecutiveFailures === 1) {
      logger.error(summary, reason);
    } else {
      logger.debug(summary, reason);
    }
  }

  private async flushLogs(): Promise<void> {
    if (this.logBuffer.length === 0 || this.logsInFlight) {
      return;
    }
    if (!this.consentIsKnown()) {
      return;
    }
    // Keep buffering (capped) instead of firing requests that cannot succeed.
    // Gates both the interval timer and the error-triggered immediate flush.
    if (this.isDeviceOffline() || this.inBackoff(this.logsBackoff)) {
      return;
    }

    // Stamped here rather than per entry: before hydration the accessor answers
    // null, and a literal substitute would pool every launch's earliest logs
    // into one cross-device bucket that the `device_id=` filter cannot separate.
    // The build and device type ride every record, so each dashboard panel
    // filters by them; their native reads stay out of the startup window.
    // A record names the install only with consent both when made and now.
    const deviceId = getDeviceId();
    const build = {
      app_version: resolveAppVersion(),
      device_type: resolveDeviceType(),
    };
    const identified = telemetryConsent() === 'identified';
    const held = this.logBuffer;
    const logs = held.map(({ entry, recordedUnder }) => {
      const stamped = { ...entry, extra: { ...entry.extra, ...build } };
      if (!identified || recordedUnder === 'anonymous') {
        return anonymizeLogEntry(stamped);
      }
      return deviceId
        ? { ...stamped, extra: { ...stamped.extra, device_id: deviceId } }
        : stamped;
    });
    this.logBuffer = [];
    this.logsInFlight = held;

    const availableTransports = this.transports.filter(t => t.isAvailable());

    try {
      const results = await Promise.allSettled(
        availableTransports.map(transport => transport.sendLogs(logs)),
      );

      const failures = results
        .map((result, index) => ({
          result,
          name: availableTransports[index]?.getName() ?? 'unknown',
        }))
        .filter(
          (entry): entry is { result: PromiseRejectedResult; name: string } =>
            entry.result.status === 'rejected',
        );

      const [firstFailure] = failures;
      if (!firstFailure) {
        this.noteFlushSuccess(this.logsBackoff, 'logs');
        return;
      }

      // A non-retryable 4xx fails the same batch forever, so only a retryable
      // failure re-buffers it, as recorded, before entries that arrived
      // meanwhile; the cap drops the oldest in a sustained outage.
      const retryable = failures.some(f => isRetryableReason(f.result.reason));
      if (retryable) {
        this.logBuffer = [...held, ...this.logBuffer].slice(-MAX_LOG_BUFFER);
      }
      this.noteFlushFailure(
        this.logsBackoff,
        'logs',
        failures.map(f => f.name).join(', '),
        firstFailure.result.reason,
        retryable
          ? undefined
          : `dropped ${logs.length} entries (non-retryable)`,
      );
    } finally {
      this.logsInFlight = null;
      // What went, or was dropped, is not sent again by the next launch.
      if (this.hasKept) this.keepUnsent();
    }
  }

  private async flushMetrics(): Promise<void> {
    if (this.metricFlushInFlight) {
      return;
    }
    // `metricsRetryPending` forces a flush even with an empty buffer: after a
    // failed send the retry payload lives in HttpTransport's cumulative
    // accumulators, not in this buffer.
    if (this.metricBuffer.length === 0 && !this.metricsRetryPending) {
      return;
    }
    if (!this.consentIsKnown()) {
      return;
    }
    if (this.isDeviceOffline() || this.inBackoff(this.metricsBackoff)) {
      return;
    }

    const metrics = [...this.metricBuffer];
    this.metricBuffer = [];
    this.metricFlushInFlight = true;

    const availableTransports = this.transports.filter(t => t.isAvailable());

    try {
      const results = await Promise.allSettled(
        availableTransports.map(transport => transport.sendMetrics(metrics)),
      );

      const failures = results
        .map((result, index) => ({
          result,
          name: availableTransports[index]?.getName() ?? 'unknown',
        }))
        .filter(
          (entry): entry is { result: PromiseRejectedResult; name: string } =>
            entry.result.status === 'rejected',
        );

      const [firstFailure] = failures;
      if (!firstFailure) {
        this.metricsRetryPending = false;
        this.noteFlushSuccess(this.metricsBackoff, 'metrics');
        return;
      }

      // No re-buffering: HttpTransport's cumulative accumulators already hold
      // these, so pushing them back double-counts. The next allowed flush
      // re-ships the running totals instead.
      this.metricsRetryPending = failures.some(f =>
        isRetryableReason(f.result.reason),
      );
      this.noteFlushFailure(
        this.metricsBackoff,
        'metrics',
        failures.map(f => f.name).join(', '),
        firstFailure.result.reason,
      );
    } finally {
      this.metricFlushInFlight = false;
    }
  }

  private setupErrorHandlers(): void {
    // HermesInternal is a Hermes engine-specific global not in the RN type defs;
    // narrow it to just the API we touch instead of casting through `any`.
    const hermesGlobal = globalThis as typeof globalThis & {
      HermesInternal?: {
        enablePromiseRejectionTracker?: (options: {
          allRejections: boolean;
          onUnhandled: (id: unknown, reason: unknown) => void;
        }) => void;
      };
    };
    if (hermesGlobal.HermesInternal) {
      hermesGlobal.HermesInternal.enablePromiseRejectionTracker?.({
        allRejections: true,
        onUnhandled: (id: unknown, reason: unknown) => {
          // Track dedicated counter for dashboard compatibility
          this.incrementCounter('unhandled_promise_rejections_total');
          // Not String(reason): a rejected non-Error object stringifies to
          // "[object Object]", losing its message, stack and GraphQL fields.
          const serialized = serializeError(reason);
          this.trackError({
            message: `Unhandled Promise Rejection: ${serialized.message}`,
            name: serialized.name,
            stack: serialized.stack,
            context: {
              rejection_id: id,
              reason: serialized,
            },
          });
        },
      });
    }
  }

  destroy(): void {
    this.clearFlushTimers();
    void this.flush();
    this.isInitialized = false;
  }
}
