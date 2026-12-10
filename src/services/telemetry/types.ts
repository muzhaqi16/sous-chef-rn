import { requirePlatform } from '#platform/install';

export interface TelemetryConfig {
  enabled: boolean;
  enableMetrics: boolean;
  enableLogs: boolean;
  enableConsoleInDev: boolean;
  /**
   * Lowest log level shipped to transports. Levels below this are dropped at
   * `log()` time so debug/info chatter never reaches Loki in production.
   */
  minLogLevel: LogEntry['level'];
  appName: string;
  environment: string;
  platform: string;
  instanceId?: string;
  flushIntervals: {
    metrics: number;
    logs: number;
  };
  endpoints: {
    metrics?: string;
    logs?: string;
  };
  metricsAuth?: {
    username?: string;
    password?: string;
  };
  logsAuth?: {
    username?: string;
    password?: string;
  };
  transports: {
    http: boolean;
    console: boolean;
  };
}

/**
 * What `trackActivity` ships past the log floor: a device in use, and a
 * sign-in attempt with its success. Nothing else.
 */
export type ActivityEvent =
  | 'app_launched'
  | 'app_foregrounded'
  | 'login_attempt'
  | 'login_success';

/**
 * OpenTelemetry exception semantic-convention fields carried on an error
 * log record. `HttpTransport` emits them as the `exception.type` /
 * `exception.message` / `exception.stacktrace` OTLP log-record attributes
 * so Grafana's exception views can read error logs natively.
 */
export interface LogExceptionDetails {
  type: string;
  message: string;
  stacktrace?: string;
}

export interface LogEntry {
  level: 'debug' | 'info' | 'warn' | 'error';
  message: string;
  timestamp: string;
  extra?: Record<string, unknown>;
  exception?: LogExceptionDetails;
}

export interface MetricEntry {
  name: string;
  value: number;
  labels: Record<string, string>;
  timestamp: number;
  type: 'counter' | 'gauge' | 'histogram';
  /**
   * Explicit histogram bucket upper bounds. Only meaningful for `histogram`
   * metrics; when omitted the transport's default latency bounds are used. Set
   * this for non-latency histograms (ratios 0-1, byte sizes, long durations)
   * so `histogram_quantile` resolves real percentiles instead of saturating.
   */
  bounds?: number[];
}

export interface ErrorDetails {
  message: string;
  /** Error class name (`error.name`), emitted as `exception.type`. */
  name?: string;
  stack?: string;
  component?: string;
  operation?: string;
  isFatal?: boolean;
  context?: Record<string, unknown>;
}

export interface GraphQLOperationDetails {
  operationName: string;
  operationType: 'query' | 'mutation' | 'subscription';
  variables?: Record<string, unknown>;
  duration?: number;
  hasErrors?: boolean;
  errorCount?: number;
}

export interface TelemetryTransport {
  sendLogs(logs: LogEntry[]): Promise<void>;
  sendMetrics(metrics: MetricEntry[]): Promise<void>;
  isAvailable(): boolean;
  getName(): string;
}

/**
 * `retryable` is the transport's verdict on whether re-sending the SAME payload
 * can ever succeed: transient failures (network, timeout, 408/429/5xx) yes,
 * other 4xx no. `TelemetryService` re-buffers the first and drops the second,
 * applying flush backoff either way.
 */
export class TransportSendError extends Error {
  readonly retryable: boolean;

  constructor(message: string, options: { retryable: boolean }) {
    super(message);
    this.name = 'TransportSendError';
    this.retryable = options.retryable;
  }
}

export interface TelemetryEventData {
  eventName: string;
  properties?: Record<string, unknown>;
  timestamp?: string;
}

export interface ScreenViewData {
  screenName: string;
  properties?: Record<string, unknown>;
}

export const defaultTelemetryConfig = (): TelemetryConfig => ({
  enabled: false,
  enableMetrics: false,
  enableLogs: false,
  enableConsoleInDev: true,
  minLogLevel: 'debug',
  appName: 'sous-chef-app',
  environment: 'development',
  platform: requirePlatform('platformInfo').os,
  flushIntervals: {
    metrics: 10000,
    logs: 5000,
  },
  endpoints: {},
  transports: {
    http: false,
    console: true,
  },
});
