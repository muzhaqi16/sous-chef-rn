import { env as buildEnv } from '#config/env';
import { TelemetryService } from './TelemetryService';
import type { EventArguments, ProductEvent } from './productEvents';
import type { ActivityEvent, LogEntry, TelemetryConfig } from './types';
import { requirePlatform } from '#platform/install';
import { Environment } from '#utils/environment';
import { firstNonBlank } from '#domain/firstNonBlank';
import { markMetric } from '#utils/measureMarks';

const createTelemetryConfig = (): TelemetryConfig => {
  const env = Environment.getConfig();
  const { os, appVersion } = requirePlatform('platformInfo');

  return {
    enabled: Environment.shouldEnableAnalytics() || Environment.isDevelopment(),
    enableMetrics:
      Environment.shouldEnableAnalytics() || Environment.isDevelopment(),
    enableLogs: true,
    enableConsoleInDev: false,
    // Production ships only warn+error to Loki; staging adds info; dev keeps
    // everything. Prevents debug/info chatter (e.g. GraphQL traces) from
    // flooding Loki in production.
    minLogLevel: env.isProduction ? 'warn' : env.isStaging ? 'info' : 'debug',
    appName: 'sous-chef-app',
    environment: env.isProduction
      ? 'production'
      : env.isStaging
      ? 'staging'
      : 'development',
    platform: os,
    // Coarse instance id (platform + app version), NOT per-device: a
    // per-device id becomes the `instance` label on every series and
    // multiplies active series by the install base in Prometheus. Per-device
    // identity, when needed, belongs on logs (Loki), not metric labels.
    instanceId: `${os}_${appVersion}`,
    flushIntervals: {
      metrics: env.isDevelopment ? 5000 : 10000,
      logs: env.isDevelopment ? 2000 : 5000,
    },
    endpoints: {
      metrics: buildEnv.OTLP_METRICS_ENDPOINT,
      logs: buildEnv.OTLP_LOGS_ENDPOINT,
    },
    metricsAuth:
      buildEnv.OTLP_METRICS_AUTH_USERNAME && buildEnv.OTLP_METRICS_AUTH_PASSWORD
        ? {
            username: buildEnv.OTLP_METRICS_AUTH_USERNAME,
            password: buildEnv.OTLP_METRICS_AUTH_PASSWORD,
          }
        : undefined,
    logsAuth:
      buildEnv.OTLP_LOGS_AUTH_USERNAME && buildEnv.OTLP_LOGS_AUTH_PASSWORD
        ? {
            username: buildEnv.OTLP_LOGS_AUTH_USERNAME,
            password: buildEnv.OTLP_LOGS_AUTH_PASSWORD,
          }
        : undefined,
    transports: {
      http:
        (env.isDevelopment || env.isStaging || env.isProduction) &&
        firstNonBlank(
          buildEnv.OTLP_METRICS_ENDPOINT,
          buildEnv.OTLP_LOGS_ENDPOINT,
        ) !== undefined,
      console: false,
    },
  };
};

let telemetryService: TelemetryService | null = null;

function getService(): TelemetryService {
  telemetryService ??= new TelemetryService(createTelemetryConfig());
  return telemetryService;
}

export const Telemetry = {
  log: (message: string, extra?: Record<string, unknown>) =>
    getService().log('info', message, extra),

  info: (message: string, extra?: Record<string, unknown>) =>
    getService().log('info', message, extra),

  warn: (message: string, extra?: Record<string, unknown>) =>
    getService().log('warn', message, extra),

  error: (message: string, extra?: Record<string, unknown>) =>
    getService().log('error', message, extra),

  debug: (message: string, extra?: Record<string, unknown>) =>
    getService().log('debug', message, extra),

  /**
   * Would a log at this level survive `minLogLevel`? Guard a hot-path
   * breadcrumb with it so the payload is not built only to be discarded —
   * production's floor is `warn`, so every `debug` call there is pure waste.
   */
  isLevelEnabled: (level: LogEntry['level']) =>
    getService().isLevelEnabled(level),

  increment: (name: string, value = 1, labels: Record<string, string> = {}) => {
    markMetric(name, value, labels);
    getService().incrementCounter(name, value, labels);
  },

  gauge: (name: string, value: number, labels: Record<string, string> = {}) => {
    markMetric(name, value, labels);
    getService().recordGauge(name, value, labels);
  },

  histogram: (
    name: string,
    value: number,
    labels: Record<string, string> = {},
    bounds?: number[],
  ) => {
    markMetric(name, value, labels);
    getService().recordHistogram(name, value, labels, bounds);
  },

  /** Counts a product event, by a name and properties `PRODUCT_EVENTS` declares. */
  trackEvent: <Event extends ProductEvent>(
    event: Event,
    ...args: EventArguments<Event>
  ) => getService().trackEvent(event, ...args),

  trackActivity: (
    eventName: ActivityEvent,
    properties: Record<string, unknown> = {},
  ) => getService().trackActivity(eventName, properties),
  trackScreen: (screenName: string, properties: Record<string, unknown> = {}) =>
    getService().trackScreenView(screenName, properties),

  trackError: (error: Error | string, context?: Record<string, unknown>) => {
    const { component, operation, isFatal, ...rest } = context ?? {};
    const details = {
      message: typeof error === 'string' ? error : error.message,
      name: typeof error === 'string' ? undefined : error.name,
      stack: typeof error === 'string' ? undefined : error.stack,
      component: typeof component === 'string' ? component : undefined,
      operation: typeof operation === 'string' ? operation : undefined,
      isFatal: typeof isFatal === 'boolean' ? isFatal : undefined,
      context: Object.keys(rest).length > 0 ? rest : undefined,
    };
    getService().trackError(details);
  },

  flush: () => getService().flush(),

  updateConfig: (config: Partial<TelemetryConfig>) =>
    getService().updateConfig(config),

  initialize: () => getService().initialize(),
};
