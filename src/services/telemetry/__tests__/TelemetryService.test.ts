import { logger } from '#utils/environment';
import { ensureDeviceId } from '#services/auth/deviceId';
import { TelemetryService } from '../TelemetryService';
import {
  setTelemetryStateSource,
  type TelemetryStateSource,
} from '../telemetryState';
import type { TelemetryConfig } from '../types';

// Mutable so individual tests can simulate consent being given or not, not yet
// read, and the device going offline.
let mockUsageConsent = true;
let mockIsOnline = true;
let mockConsentKnown = true;
let mockAnnounceConsentKnown: (() => void) | undefined;
const stateSource: TelemetryStateSource = {
  consentKnown: () => mockConsentKnown,
  onConsentKnown: listener => {
    mockAnnounceConsentKnown = listener;
  },
  usageConsent: () => mockUsageConsent,
  isOnline: () => mockIsOnline,
};
setTelemetryStateSource(stateSource);

/** Past the first backoff window, jitter included. */
const FLUSH_RETRY_MS = 6_250;

/** The saved choices finish loading, as the store announces it. */
const readSavedConsent = (consent: boolean): void => {
  mockUsageConsent = consent;
  mockConsentKnown = true;
  mockAnnounceConsentKnown?.();
};

/** The OTLP collector at the other end of the network. */
const collector = jest.fn();
global.fetch = collector;

/** The collector's answer to a request: accepted below 300, else refused. */
const answer = (status: number) => ({
  ok: status < 300,
  status,
  statusText: '',
  text: () => Promise.resolve(''),
});
const NETWORK_DOWN = new TypeError('Network request failed');

/** Where the service ships, over its HTTP transport alone. */
const COLLECTOR = {
  endpoints: {
    logs: 'https://logs.collector.test',
    metrics: 'https://metrics.collector.test',
  },
  transports: { http: true, console: false },
} satisfies Partial<TelemetryConfig>;

const telemetry = (config: Partial<TelemetryConfig>) =>
  new TelemetryService({ ...COLLECTOR, ...config });

interface OtlpAttribute {
  key: string;
  value: { stringValue: string };
}
interface OtlpLogs {
  resourceLogs: {
    scopeLogs: {
      logRecords: {
        body: { stringValue: string };
        attributes: OtlpAttribute[];
      }[];
    }[];
  }[];
}
interface OtlpDataPoint {
  asDouble?: number;
  sum?: number;
  count?: string;
  explicitBounds?: number[];
  attributes: OtlpAttribute[];
}
interface OtlpMetrics {
  resourceMetrics: {
    scopeMetrics: {
      metrics: {
        name: string;
        sum?: { dataPoints: OtlpDataPoint[] };
        gauge?: { dataPoints: OtlpDataPoint[] };
        histogram?: { dataPoints: OtlpDataPoint[] };
      }[];
    }[];
  }[];
}

/** The bodies the collector received at `path`, one a request. */
const received = (path: string): string[] =>
  collector.mock.calls
    .filter(([url]) => String(url).endsWith(path))
    .map(([, init]) => String(init?.body));

const attributesOf = (attributes: OtlpAttribute[]) =>
  Object.fromEntries(
    attributes.map(({ key, value }) => [key, value.stringValue]),
  );

/** Each log request's records: level, message, the fields beside them, and the exception. */
const logBatches = () =>
  received('/v1/logs').map(body => {
    const payload: OtlpLogs = JSON.parse(body);
    return payload.resourceLogs
      .flatMap(({ scopeLogs }) => scopeLogs)
      .flatMap(({ logRecords }) => logRecords)
      .map(record => {
        const { level, message, ...extra } = JSON.parse(
          record.body.stringValue,
        );
        const {
          'exception.type': type,
          'exception.message': exceptionMessage,
          'exception.stacktrace': stacktrace,
        } = attributesOf(record.attributes);
        const exception =
          type === undefined
            ? {}
            : {
                exception: {
                  type,
                  message: exceptionMessage,
                  ...(stacktrace === undefined ? {} : { stacktrace }),
                },
              };
        return { level, message, extra, ...exception };
      });
  });

/** Each metrics request's series: running totals, as the collector reads them. */
const metricBatches = () =>
  received('/v1/metrics').map(body => {
    const payload: OtlpMetrics = JSON.parse(body);
    return payload.resourceMetrics
      .flatMap(({ scopeMetrics }) => scopeMetrics)
      .flatMap(({ metrics }) => metrics)
      .flatMap(({ name, sum, gauge, histogram }) => [
        ...(sum?.dataPoints ?? []).map(point => ({
          name,
          type: 'counter',
          value: point.asDouble,
          labels: attributesOf(point.attributes),
        })),
        ...(gauge?.dataPoints ?? []).map(point => ({
          name,
          type: 'gauge',
          value: point.asDouble,
          labels: attributesOf(point.attributes),
        })),
        ...(histogram?.dataPoints ?? []).map(point => ({
          name,
          type: 'histogram',
          value: point.sum,
          count: Number(point.count),
          bounds: point.explicitBounds,
          labels: attributesOf(point.attributes),
        })),
      ]);
  });

/** The fields of every record sent, oldest first. */
const sentExtras = () =>
  logBatches()
    .flat()
    .map(({ extra }) => extra);

/** What ties a record to an install and to its launch. */
const IDENTIFIED = {
  device_id: expect.any(String),
  session_id: expect.any(String),
};

const expectAnonymous = (extras: Record<string, unknown>[]) => {
  expect(extras).not.toEqual([]);
  for (const extra of extras) {
    expect(Object.keys(extra).filter(key => /_?id$/i.test(key))).toEqual([]);
  }
};

describe('TelemetryService', () => {
  beforeAll(async () => {
    await ensureDeviceId();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    collector.mockReset();
    collector.mockResolvedValue(answer(200));
    jest.useFakeTimers();
    mockUsageConsent = true; // default: usage data may name the device
    mockIsOnline = true; // default: device online
    mockConsentKnown = true; // default: the saved choices are read
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // ------------------------------------------------------------------ constructor
  describe('constructor', () => {
    it('uses the default config when no config is provided', async () => {
      const printed = jest.spyOn(console, 'info').mockImplementation(() => {});
      const service = new TelemetryService();
      // Default has enabled: false, so logging should be a no-op
      service.log('info', 'should not buffer');
      await service.flush();
      expect(printed).not.toHaveBeenCalled();
      expect(collector).not.toHaveBeenCalled();
      printed.mockRestore();
    });

    it('merges provided config with defaults', async () => {
      const service = telemetry({ enabled: true, enableLogs: true });
      service.log('info', 'buffered');
      // The log is buffered, so nothing is sent until flush
      expect(logBatches()).toEqual([]);
      await service.flush();
      expect(logBatches()).toEqual([
        [
          expect.objectContaining({
            message: 'buffered',
            extra: expect.objectContaining({ env: 'development' }),
          }),
        ],
      ]);
    });

    it('prints to the console in development when transports.console is true', async () => {
      const printed = jest.spyOn(console, 'info').mockImplementation(() => {});
      const service = new TelemetryService({ enabled: true, enableLogs: true });
      service.log('info', 'hello');
      await service.flush();
      expect(printed).toHaveBeenCalledWith(
        expect.stringContaining('[TELEMETRY-INFO]'),
        'hello',
        expect.objectContaining({ platform: 'ios' }),
      );
      expect(collector).not.toHaveBeenCalled();
      printed.mockRestore();
    });

    it('sends to the collector when transports.http is true', async () => {
      const service = new TelemetryService({
        enabled: true,
        enableLogs: true,
        ...COLLECTOR,
      });
      service.log('warn', 'hello');
      await service.flush();
      expect(collector).toHaveBeenCalledWith(
        `${COLLECTOR.endpoints.logs}/v1/logs`,
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });

  // ------------------------------------------------------------------ initialize
  describe('initialize', () => {
    it('sets isInitialized and tracks app_telemetry_initialized event', async () => {
      const service = telemetry({
        enabled: true,
        enableLogs: true,
        enableMetrics: true,
      });
      service.initialize();
      // Calling initialize again should be a no-op (guard against double init)
      service.initialize();
      // logger.info is called once during initialize
      expect(logger.info).toHaveBeenCalledTimes(1);

      await service.flush();
      expect(metricBatches()).toContainEqual(
        expect.arrayContaining([
          expect.objectContaining({
            name: 'app_events_total',
            type: 'counter',
          }),
        ]),
      );
    });

    it('emits no metric of its own from initialize()', async () => {
      // `initialize()` is called synchronously from the startup hydration
      // effect, so anything it emits is the FIRST labelled metric of a cold
      // start — and resolving `device_type` means `isEmulatorSync()`, a binder
      // IPC on Android hardware and free on an emulator. Emitting from here put
      // that read inside the very window `app_startup_duration_ms` and
      // `app_fully_drawn_ms` measure, on real devices only, biasing the
      // comparison the label exists to enable. `app_starts_total` now comes
      // from `useCoreStartup`'s idle callback instead.
      const service = telemetry({
        enabled: true,
        enableLogs: true,
        enableMetrics: true,
      });

      service.initialize();
      await service.flush();

      const metricNames = metricBatches()
        .flat()
        .map(m => m.name);
      expect(metricNames).not.toContain('app_starts_total');
    });

    it('starts flush timers when logs are enabled', () => {
      const service = telemetry({
        enabled: true,
        enableLogs: true,
        flushIntervals: { logs: 5000, metrics: 10000 },
      });
      service.initialize();
      service.log('info', 'test message');

      jest.advanceTimersByTime(5000);
      expect(logBatches()).not.toEqual([]);
    });

    it('starts flush timers when metrics are enabled', async () => {
      const service = telemetry({
        enabled: true,
        enableMetrics: true,
        flushIntervals: { logs: 5000, metrics: 10000 },
      });
      service.initialize();
      service.incrementCounter('test_counter');

      jest.advanceTimersByTime(10000);
      // Allow promises to resolve
      await Promise.resolve();
      expect(metricBatches()).not.toEqual([]);
    });
  });

  // ------------------------------------------------------------------ updateConfig
  describe('updateConfig', () => {
    it('merges new config and rebuilds transports', async () => {
      // On the console alone, until the update points it at the collector.
      const service = new TelemetryService({ enabled: true, enableLogs: true });
      service.updateConfig(COLLECTOR);
      service.log('warn', 'after update');
      await service.flush();
      expect(logBatches()).toEqual([
        [expect.objectContaining({ message: 'after update' })],
      ]);
    });

    it('re-sets flush timers if already initialized', () => {
      const service = telemetry({
        enabled: true,
        enableLogs: true,
        flushIntervals: { logs: 5000, metrics: 10000 },
      });
      service.initialize();
      // Update with new flush intervals
      service.updateConfig({
        flushIntervals: { logs: 2000, metrics: 10000 },
      });
      service.log('info', 'after update');
      jest.advanceTimersByTime(2000);
      expect(logBatches()).not.toEqual([]);
    });

    it('does not set flush timers if not yet initialized', () => {
      const service = telemetry({
        enabled: true,
        enableLogs: true,
      });
      // Not calling initialize()
      service.updateConfig({
        flushIntervals: { logs: 1000, metrics: 1000 },
      });
      service.log('info', 'test');
      jest.advanceTimersByTime(1000);
      // No timer-based flush should have occurred
      expect(logBatches()).toEqual([]);
    });
  });

  // ------------------------------------------------------------------ log
  describe('log', () => {
    it('is a no-op when enabled is false', async () => {
      const service = telemetry({
        enabled: false,
        enableLogs: true,
      });
      service.log('info', 'ignored');
      // Nothing buffered, flush should send nothing
      await service.flush();
      expect(logBatches()).toEqual([]);
    });

    it('is a no-op when enableLogs is false', async () => {
      const service = telemetry({
        enabled: true,
        enableLogs: false,
      });
      service.log('info', 'ignored');
      await service.flush();
      expect(logBatches()).toEqual([]);
    });

    it('carries the commit SHA so a log is traceable to code', async () => {
      // The counterpart to keeping the SHA off metric labels: on logs it is a
      // body field, searchable with `| json | git_sha="..."`, and it is what
      // ties a run to the build that produced it.
      const service = telemetry({
        enabled: true,
        enableLogs: true,
      });
      service.log('info', 'hello');
      await service.flush();
      expect(logBatches()).toContainEqual(
        expect.arrayContaining([
          expect.objectContaining({
            extra: expect.objectContaining({ git_sha: expect.any(String) }),
          }),
        ]),
      );
    });

    it('names the build and the device type on every record, as the dashboards filter by them', async () => {
      const service = telemetry({
        enabled: true,
        enableLogs: true,
      });
      service.log('warn', 'Slow GraphQL query: GetPantry');
      await service.flush();
      expect(logBatches()).toContainEqual([
        expect.objectContaining({
          extra: expect.objectContaining({
            app_version: expect.any(String),
            device_type: 'physical',
          }),
        }),
      ]);
    });

    it('buffers log entries when enabled', async () => {
      const service = telemetry({
        enabled: true,
        enableLogs: true,
      });
      service.log('info', 'hello');
      await service.flush();
      expect(logBatches()).toContainEqual(
        expect.arrayContaining([
          expect.objectContaining({ level: 'info', message: 'hello' }),
        ]),
      );
    });

    it('auto-flushes on error level', () => {
      const service = telemetry({
        enabled: true,
        enableLogs: true,
      });
      service.log('error', 'critical failure');
      expect(logBatches()).toContainEqual(
        expect.arrayContaining([
          expect.objectContaining({
            level: 'error',
            message: 'critical failure',
          }),
        ]),
      );
    });

    it('drops entries below minLogLevel before buffering', async () => {
      const service = telemetry({
        enabled: true,
        enableLogs: true,
        minLogLevel: 'warn',
      });
      service.log('debug', 'dbg');
      service.log('info', 'nfo');
      await service.flush();
      expect(logBatches()).toEqual([]);

      service.log('warn', 'warning');
      await service.flush();
      expect(logBatches()).toContainEqual(
        expect.arrayContaining([
          expect.objectContaining({ level: 'warn', message: 'warning' }),
        ]),
      );
    });

    // `isLevelEnabled` exists so a hot-path caller can skip BUILDING a payload
    // that `log` would discard on the next line. If it ever inverted, those
    // call sites would go silent in development with nothing failing, so both
    // directions are pinned here.
    describe('isLevelEnabled', () => {
      const prodLike = () =>
        telemetry({
          enabled: true,
          enableLogs: true,
          minLogLevel: 'warn',
        });

      it('reports the floor that log() actually enforces', () => {
        const service = prodLike();
        expect(service.isLevelEnabled('debug')).toBe(false);
        expect(service.isLevelEnabled('info')).toBe(false);
        expect(service.isLevelEnabled('warn')).toBe(true);
        expect(service.isLevelEnabled('error')).toBe(true);
      });

      it('agrees with log() for every level', async () => {
        const service = prodLike();
        for (const level of ['debug', 'info', 'warn', 'error'] as const) {
          collector.mockClear();
          service.log(level, `msg-${level}`);
          await service.flush();
          expect(logBatches().length > 0).toBe(service.isLevelEnabled(level));
        }
      });

      it('is false when logging is off entirely, whatever the level', () => {
        expect(
          telemetry({
            enabled: false,
            enableLogs: true,
            minLogLevel: 'debug',
          }).isLevelEnabled('error'),
        ).toBe(false);
        expect(
          telemetry({
            enabled: true,
            enableLogs: false,
            minLogLevel: 'debug',
          }).isLevelEnabled('error'),
        ).toBe(false);
      });

      it('does not depend on consent', () => {
        mockUsageConsent = false;
        expect(prodLike().isLevelEnabled('warn')).toBe(true);
      });
    });

    describe('before the saved consent is read', () => {
      const createService = (): TelemetryService =>
        telemetry({
          enabled: true,
          enableLogs: true,
          enableMetrics: true,
        });

      it('holds an error, then sends it once consent is read', async () => {
        mockConsentKnown = false;
        const service = createService();

        service.log('error', 'early failure'); // error would normally auto-flush
        await service.flush();
        expect(logBatches()).toEqual([]);

        readSavedConsent(true);
        await jest.runOnlyPendingTimersAsync();

        expect(logBatches()).toContainEqual([
          expect.objectContaining({ message: 'early failure' }),
        ]);
      });

      it('drops the oldest held log first when it holds more than the buffer allows', async () => {
        mockConsentKnown = false;
        const service = createService();

        for (let at = 0; at <= 1000; at++) {
          service.log('warn', `held ${at}`);
        }
        await service.flush();
        expect(logBatches()).toEqual([]);
        readSavedConsent(true);
        await service.flush();

        const [sent] = logBatches();
        expect(sent).toHaveLength(1000);
        expect(sent?.[0]?.message).toBe('held 1');
        expect(sent?.[999]?.message).toBe('held 1000');
      });

      it('takes the saved choice as the one it was made under', async () => {
        mockConsentKnown = false;
        const service = createService();
        service.log('error', 'early failure');
        readSavedConsent(true);
        await jest.runOnlyPendingTimersAsync();

        expect(sentExtras()).toEqual([expect.objectContaining(IDENTIFIED)]);
      });

      it('stays anonymous when the person says yes before it is sent', async () => {
        mockConsentKnown = false;
        mockIsOnline = false; // the flush keeps what it holds
        const service = createService();
        service.log('warn', 'made before the choice was read');
        readSavedConsent(false);

        mockUsageConsent = true;
        mockIsOnline = true;
        await service.flush();

        expectAnonymous(sentExtras());
      });

      // A push handled with the app closed: nothing else loads the store.
      it('holds before the store supplies its state, and asks the host to load it once', async () => {
        let Unconnected!: typeof TelemetryService;
        let state!: typeof import('../telemetryState');
        jest.isolateModules(() => {
          state =
            require('../telemetryState') as typeof import('../telemetryState');
          ({ TelemetryService: Unconnected } =
            require('../TelemetryService') as typeof import('../TelemetryService'));
        });
        const loadStore = jest.fn();
        state.registerTelemetryStateLoader(loadStore);
        const service = new Unconnected({
          ...COLLECTOR,
          enabled: true,
          enableLogs: true,
          enableMetrics: true,
        });

        service.log('error', 'background failure');
        service.incrementCounter('background_total');
        await service.flush();
        expect(logBatches()).toEqual([]);
        expect(loadStore).toHaveBeenCalledTimes(1);

        let announce: (() => void) | undefined;
        state.setTelemetryStateSource({
          consentKnown: () => announce !== undefined,
          onConsentKnown: listener => {
            announce = listener;
          },
          usageConsent: () => true,
          isOnline: () => true,
        });
        announce?.();
        await jest.runOnlyPendingTimersAsync();

        expect(loadStore).toHaveBeenCalledTimes(1);
        expect(logBatches()).toContainEqual([
          expect.objectContaining({ message: 'background failure' }),
        ]);
        expect(metricBatches()).not.toEqual([]);
      });
    });

    it('redacts sensitive values before buffering', async () => {
      const service = telemetry({
        enabled: true,
        enableLogs: true,
      });

      service.log('warn', 'login for jane@example.com failed', {
        password: 'hunter2',
        note: 'contact bob@corp.io',
      });
      await service.flush();

      const [[sent] = []] = logBatches();
      expect(sent?.message).toBe('login for [REDACTED] failed');
      expect(sent?.extra.password).toBe('[REDACTED]');
      expect(sent?.extra.note).toBe('contact [REDACTED]');
    });

    it('includes platform and environment in extra', async () => {
      const service = telemetry({
        enabled: true,
        enableLogs: true,
        environment: 'test-env',
      });
      service.log('info', 'msg', { custom: 'data' });
      await service.flush();
      expect(logBatches()).toContainEqual(
        expect.arrayContaining([
          expect.objectContaining({
            extra: expect.objectContaining({
              platform: 'ios',
              env: 'test-env',
              custom: 'data',
            }),
          }),
        ]),
      );
    });
  });

  // ------------------------------------------------------------------ incrementCounter
  describe('incrementCounter', () => {
    it('is a no-op when disabled', async () => {
      const service = telemetry({
        enabled: false,
        enableMetrics: true,
      });
      service.incrementCounter('test');
      await service.flush();
      expect(metricBatches()).toEqual([]);
    });

    it('adds counter metric with default value of 1', async () => {
      const service = telemetry({
        enabled: true,
        enableMetrics: true,
      });
      service.incrementCounter('requests_total');
      await service.flush();
      expect(metricBatches()).toContainEqual(
        expect.arrayContaining([
          expect.objectContaining({
            name: 'requests_total',
            value: 1,
            type: 'counter',
          }),
        ]),
      );
    });

    it('includes platform and environment labels', async () => {
      const service = telemetry({
        enabled: true,
        enableMetrics: true,
        environment: 'production',
      });
      service.incrementCounter('test', 5, { region: 'us' });
      await service.flush();
      expect(metricBatches()).toContainEqual(
        expect.arrayContaining([
          expect.objectContaining({
            labels: expect.objectContaining({
              platform: 'ios',
              env: 'production',
              region: 'us',
            }),
            value: 5,
          }),
        ]),
      );
    });

    it('labels metrics with the app version, so a build is attributable', async () => {
      // Without this label nothing on a metric says which build produced it:
      // the only other version-bearing dimension is `service.instance.id`, and
      // every Grafana startup panel collapses it with `sum(...) by (le)`.
      const service = telemetry({
        enabled: true,
        enableMetrics: true,
        environment: 'production',
      });
      service.incrementCounter('test', 1);
      await service.flush();
      expect(metricBatches()).toContainEqual(
        expect.arrayContaining([
          expect.objectContaining({
            labels: expect.objectContaining({ version: expect.any(String) }),
          }),
        ]),
      );
    });

    it('keeps the commit SHA OFF metric labels', async () => {
      // Every unique label combination is a Prometheus series, multiplied again
      // by histogram buckets. A commit SHA is unbounded — the textbook
      // cardinality bomb. It belongs on logs, where per-run identity already
      // lives as a body field, and this test is what stops it drifting back.
      const service = telemetry({
        enabled: true,
        enableMetrics: true,
        environment: 'production',
      });
      service.incrementCounter('test', 1);
      await service.flush();
      const metrics = metricBatches().at(-1) ?? [];
      expect(metrics).not.toEqual([]);
      for (const metric of metrics) {
        expect(Object.keys(metric.labels)).not.toContain('git_sha');
      }
    });
  });

  // ------------------------------------------------------------------ recordGauge
  describe('recordGauge', () => {
    it('is a no-op when enableMetrics is false', async () => {
      const service = telemetry({
        enabled: true,
        enableMetrics: false,
      });
      service.recordGauge('memory_usage', 42);
      await service.flush();
      expect(metricBatches()).toEqual([]);
    });

    it('adds gauge metric', async () => {
      const service = telemetry({
        enabled: true,
        enableMetrics: true,
      });
      service.recordGauge('memory_usage', 1024);
      await service.flush();
      expect(metricBatches()).toContainEqual(
        expect.arrayContaining([
          expect.objectContaining({
            name: 'memory_usage',
            value: 1024,
            type: 'gauge',
          }),
        ]),
      );
    });
  });

  // ------------------------------------------------------------------ recordHistogram
  describe('recordHistogram', () => {
    it('creates a single histogram metric entry with the raw value', async () => {
      const service = telemetry({
        enabled: true,
        enableMetrics: true,
      });
      service.recordHistogram('request_duration', 75);
      await service.flush();

      expect(metricBatches()).toEqual([
        [
          expect.objectContaining({
            name: 'request_duration',
            value: 75,
            count: 1,
            type: 'histogram',
          }),
        ],
      ]);
    });

    it('forwards explicit histogram bounds to the metric entry', async () => {
      const service = telemetry({
        enabled: true,
        enableMetrics: true,
      });
      service.recordHistogram('ratio', 0.5, {}, [0.25, 0.5, 0.75, 1.0]);
      await service.flush();

      expect(metricBatches()).toEqual([
        [expect.objectContaining({ bounds: [0.25, 0.5, 0.75, 1.0] })],
      ]);
    });

    it('includes platform and environment labels', async () => {
      const service = telemetry({
        enabled: true,
        enableMetrics: true,
        environment: 'production',
      });
      service.recordHistogram('latency', 100, { host: 'api.test' });
      await service.flush();

      expect(metricBatches()).toEqual([
        [
          expect.objectContaining({
            labels: expect.objectContaining({
              platform: 'ios',
              env: 'production',
              host: 'api.test',
            }),
          }),
        ],
      ]);
    });

    it('is a no-op when disabled', async () => {
      const service = telemetry({
        enabled: false,
        enableMetrics: true,
      });
      service.recordHistogram('test', 50);
      await service.flush();
      expect(metricBatches()).toEqual([]);
    });
  });

  // ------------------------------------------------------------------ trackError
  describe('trackError', () => {
    it('logs at error level and increments app_errors_total counter', async () => {
      const service = telemetry({
        enabled: true,
        enableLogs: true,
        enableMetrics: true,
      });
      service.trackError({
        message: 'Something went wrong',
        component: 'Login',
        operation: 'submit',
        isFatal: false,
      });

      // error-level log triggers auto-flush
      expect(logBatches()).toContainEqual(
        expect.arrayContaining([
          expect.objectContaining({
            level: 'error',
            message: 'Something went wrong',
          }),
        ]),
      );

      await service.flush();
      expect(metricBatches()).toContainEqual(
        expect.arrayContaining([
          expect.objectContaining({
            name: 'app_errors_total',
            labels: expect.objectContaining({
              component: 'Login',
              operation: 'submit',
              is_fatal: 'false',
            }),
          }),
        ]),
      );
    });

    it('attaches OTel exception fields to the error log record', () => {
      const service = telemetry({
        enabled: true,
        enableLogs: true,
      });
      service.trackError({
        name: 'TypeError',
        message: 'x is not a function',
        stack: 'TypeError: x is not a function\n  at foo.js:1',
      });

      expect(logBatches()).toContainEqual(
        expect.arrayContaining([
          expect.objectContaining({
            exception: {
              type: 'TypeError',
              message: 'x is not a function',
              stacktrace: expect.stringContaining('foo.js'),
            },
          }),
        ]),
      );
    });

    it('defaults exception.type to Error when no name is given', () => {
      const service = telemetry({
        enabled: true,
        enableLogs: true,
      });
      service.trackError({ message: 'plain failure' });

      expect(logBatches()).toContainEqual(
        expect.arrayContaining([
          expect.objectContaining({
            exception: { type: 'Error', message: 'plain failure' },
          }),
        ]),
      );
    });
  });

  // ------------------------------------------------------------------ trackEvent
  describe('trackActivity', () => {
    const prodLike = () =>
      telemetry({
        enabled: true,
        enableLogs: true,
        enableMetrics: true,
        minLogLevel: 'warn',
      });

    it('ships its record past a warn floor, naming the build and the device type', async () => {
      const service = prodLike();
      service.trackActivity('app_launched', { cold: true });
      await service.flush();

      expect(logBatches()).toContainEqual([
        expect.objectContaining({
          level: 'info',
          message: 'Activity: app_launched',
          extra: expect.objectContaining({
            cold: true,
            event_name: 'app_launched',
            app_version: expect.any(String),
            device_type: 'physical',
          }),
        }),
      ]);
    });

    it('counts the event, by the method a sign-in names', async () => {
      const service = prodLike();
      service.trackActivity('login_attempt', { method: 'biometric' });
      await service.flush();

      expect(metricBatches()).toContainEqual(
        expect.arrayContaining([
          expect.objectContaining({
            name: 'app_events_total',
            labels: expect.objectContaining({
              event_name: 'login_attempt',
              method: 'biometric',
            }),
          }),
        ]),
      );
    });

    it('ships no record when logs are switched off', async () => {
      const service = telemetry({
        enabled: true,
        enableLogs: false,
        minLogLevel: 'warn',
      });
      service.trackActivity('app_launched');
      await service.flush();

      expect(logBatches()).toEqual([]);
    });
  });

  describe('trackEvent', () => {
    it('ships its record past a warn floor and counts app_events_total', async () => {
      const service = telemetry({
        enabled: true,
        enableLogs: true,
        enableMetrics: true,
        minLogLevel: 'warn',
      });
      service.trackEvent('getting_started_item_done', { item: 'cook' });
      await service.flush();

      expect(logBatches()).toContainEqual([
        expect.objectContaining({
          level: 'info',
          message: 'Event: getting_started_item_done',
          extra: expect.objectContaining({
            item: 'cook',
            event_name: 'getting_started_item_done',
            app_version: expect.any(String),
            device_type: 'physical',
          }),
        }),
      ]);
      expect(metricBatches()).toContainEqual(
        expect.arrayContaining([
          expect.objectContaining({
            name: 'app_events_total',
            labels: expect.objectContaining({
              event_name: 'getting_started_item_done',
              item: 'cook',
            }),
          }),
        ]),
      );
    });

    it('counts a number by its range, and an identifier on the record alone', async () => {
      const service = telemetry({
        enabled: true,
        enableLogs: true,
        enableMetrics: true,
        minLogLevel: 'warn',
      });
      service.trackEvent('week_list_made', { dinners: 5, lines: 12 });
      service.trackEvent('meal_plan_created_from_template', {
        template_id: 'template-1',
        copied_meals: 0,
      });
      await service.flush();

      expect(metricBatches().flat()).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            name: 'app_events_total',
            labels: expect.objectContaining({
              event_name: 'week_list_made',
              dinners: '4-10',
              lines: '11+',
            }),
          }),
          expect.objectContaining({
            name: 'app_events_total',
            labels: expect.objectContaining({
              event_name: 'meal_plan_created_from_template',
              copied_meals: '0',
            }),
          }),
        ]),
      );
      expect(JSON.stringify(metricBatches())).not.toContain('template-1');
      expect(logBatches().flat()).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            extra: expect.objectContaining({ dinners: 5, lines: 12 }),
          }),
          expect.objectContaining({
            extra: expect.objectContaining({ template_id: 'template-1' }),
          }),
        ]),
      );
    });

    it('labels an event with its install source, and sends nothing undeclared', async () => {
      const service = telemetry({
        enabled: true,
        enableLogs: true,
        enableMetrics: true,
        minLogLevel: 'warn',
      });
      const referral = {
        acq_source: 'reddit',
        acq_medium: 'social',
        campaign: 'launch',
      } as const;
      service.trackEvent('install_attributed', referral);
      await service.flush();

      const metrics = metricBatches().at(-1);
      expect(metrics).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            name: 'app_events_total',
            labels: expect.objectContaining({
              event_name: 'install_attributed',
              acq_source: 'reddit',
              acq_medium: 'social',
            }),
          }),
        ]),
      );
      expect(JSON.stringify([metrics, logBatches()])).not.toContain('launch');
    });
  });

  // ------------------------------------------------------------------ trackScreenView
  describe('trackScreenView', () => {
    it('ships its record past a warn floor and counts screen_views_total', async () => {
      const service = telemetry({
        enabled: true,
        enableLogs: true,
        enableMetrics: true,
        minLogLevel: 'warn',
      });
      service.trackScreenView('HomeScreen', { tab: 'recipes' });
      await service.flush();

      expect(logBatches()).toContainEqual([
        expect.objectContaining({
          level: 'info',
          message: 'Screen: HomeScreen',
          extra: expect.objectContaining({
            tab: 'recipes',
            screen_name: 'HomeScreen',
            app_version: expect.any(String),
          }),
        }),
      ]);

      expect(metricBatches()).toContainEqual(
        expect.arrayContaining([
          expect.objectContaining({
            name: 'screen_views_total',
            labels: expect.objectContaining({ screen_name: 'HomeScreen' }),
          }),
        ]),
      );
    });
  });

  // ------------------------------------------------------------------ consent
  describe('consent', () => {
    const started = () =>
      telemetry({
        enabled: true,
        enableLogs: true,
        enableMetrics: true,
        minLogLevel: 'warn',
      });

    it('names the install, the launch and the data with consent', async () => {
      const service = started();
      service.trackEvent('delete_item', { item_id: 'milk' });
      await service.flush();

      expect(sentExtras()).toEqual([
        expect.objectContaining({ ...IDENTIFIED, item_id: 'milk' }),
      ]);
    });

    it('counts a person who has not consented, naming nothing of theirs', async () => {
      mockUsageConsent = false;
      const service = started();
      service.trackScreenView('PantryMain');
      service.trackActivity('app_launched');
      service.trackEvent('delete_item', { item_id: 'milk' });
      service.log('error', 'it broke', { pantry_id: 'pantry-1' });
      await service.flush();

      expectAnonymous(sentExtras());
      expect(
        logBatches()
          .flat()
          .map(({ message }) => message),
      ).toEqual([
        'Screen: PantryMain',
        'Activity: app_launched',
        'Event: delete_item',
        'it broke',
      ]);
      expect(sentExtras()[0]).toMatchObject({
        screen_name: 'PantryMain',
        app_version: expect.any(String),
        device_type: 'physical',
      });
      expect(metricBatches().flat()).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'screen_views_total', value: 1 }),
          expect.objectContaining({
            name: 'app_events_total',
            value: 1,
            labels: expect.objectContaining({ event_name: 'delete_item' }),
          }),
        ]),
      );
      expect(JSON.stringify(metricBatches())).not.toContain('milk');
    });

    it('sends what it holds anonymously once consent is withdrawn', async () => {
      const service = started();
      collector.mockRejectedValueOnce(NETWORK_DOWN);
      service.log('warn', 'made under consent');
      await service.flush(); // refused, so held again

      mockUsageConsent = false;
      jest.advanceTimersByTime(FLUSH_RETRY_MS);
      collector.mockClear();
      await service.flush();

      expectAnonymous(sentExtras());
    });

    it('names only what is recorded from a yes on', async () => {
      mockUsageConsent = false;
      const service = started();
      collector.mockRejectedValueOnce(NETWORK_DOWN);
      service.log('warn', 'before the yes');
      await service.flush(); // refused, so held again

      mockUsageConsent = true;
      service.log('warn', 'after the yes');
      jest.advanceTimersByTime(FLUSH_RETRY_MS);
      collector.mockClear();
      await service.flush();

      const [before, after] = sentExtras();
      expectAnonymous([before!]);
      expect(after).toMatchObject(IDENTIFIED);
    });
  });

  // ------------------------------------------------------------------ flush
  describe('flush', () => {
    it('sends buffered logs and metrics to available transports', async () => {
      const service = telemetry({
        enabled: true,
        enableLogs: true,
        enableMetrics: true,
      });
      service.log('info', 'test log');
      service.incrementCounter('test_metric');
      await service.flush();

      expect(logBatches()).not.toEqual([]);
      expect(metricBatches()).not.toEqual([]);
    });

    it('does not call transports when buffers are empty', async () => {
      const service = telemetry({
        enabled: true,
        enableLogs: true,
        enableMetrics: true,
      });
      await service.flush();
      expect(logBatches()).toEqual([]);
      expect(metricBatches()).toEqual([]);
    });

    it('re-buffers logs for retry when a transport send fails (no data loss)', async () => {
      const service = telemetry({
        enabled: true,
        enableLogs: true,
      });

      // First flush rejects → the batch must be re-queued, not dropped.
      collector.mockRejectedValueOnce(NETWORK_DOWN);
      service.log('warn', 'keep me');
      await service.flush();

      // The failure opens a backoff window — advance past it.
      jest.advanceTimersByTime(5000);

      // Next successful flush ships the re-buffered batch.
      collector.mockResolvedValue(answer(200));
      await service.flush();

      expect(logBatches().at(-1)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ level: 'warn', message: 'keep me' }),
        ]),
      );
    });
  });

  // ------------------------------------------------------------------ flush gating
  describe('flush gating (offline + backoff)', () => {
    // No jitter, so each backoff window ends on its exact tick.
    let random: jest.SpyInstance;
    beforeEach(() => {
      random = jest.spyOn(Math, 'random').mockReturnValue(0);
    });

    afterEach(() => {
      random.mockRestore();
    });

    it('spreads the backoff window up to a quarter past its length', async () => {
      random.mockReturnValue(1);
      const service = telemetry({
        enabled: true,
        enableLogs: true,
      });
      collector.mockRejectedValue(NETWORK_DOWN);

      service.log('warn', 'x');
      await service.flush(); // failure → a 5s window, 6.25s with full jitter
      jest.advanceTimersByTime(5000);
      await service.flush();
      expect(logBatches()).toHaveLength(1);

      jest.advanceTimersByTime(1250);
      await service.flush();
      expect(logBatches()).toHaveLength(2);
    });

    it('skips log flushes while the device is offline and drains after reconnect', async () => {
      mockIsOnline = false;
      const service = telemetry({
        enabled: true,
        enableLogs: true,
      });

      service.log('warn', 'buffered offline');
      await service.flush();
      expect(logBatches()).toEqual([]);

      mockIsOnline = true;
      await service.flush();
      expect(logBatches()).toContainEqual(
        expect.arrayContaining([
          expect.objectContaining({ message: 'buffered offline' }),
        ]),
      );
    });

    it('skips the error-triggered immediate flush while offline', () => {
      mockIsOnline = false;
      const service = telemetry({
        enabled: true,
        enableLogs: true,
      });

      service.log('error', 'offline error');
      expect(logBatches()).toEqual([]);
    });

    it('holds the events of an offline trip, and sends every one after reconnect, even past the app closing', async () => {
      mockIsOnline = false;
      const config: Partial<TelemetryConfig> = {
        enabled: true,
        enableLogs: true,
        enableMetrics: true,
        minLogLevel: 'warn',
      };
      // Each launch loads the app anew: only the device's storage is the same.
      const launch = async () => {
        let launched!: TelemetryService;
        jest.isolateModules(() => {
          const state =
            require('../telemetryState') as typeof import('../telemetryState');
          state.setTelemetryStateSource({
            ...stateSource,
            onConsentKnown: () => undefined,
          });
          const { TelemetryService: Launched } =
            require('../TelemetryService') as typeof import('../TelemetryService');
          launched = new Launched({ ...COLLECTOR, ...config });
        });
        launched.initialize();
        await jest.advanceTimersByTimeAsync(0);
        return launched;
      };
      const ticks = () =>
        logBatches()
          .flat()
          .filter(({ message }) => message === 'Event: store_mode_item_ticked');
      const service = await launch();

      service.trackEvent('store_mode_item_ticked', { via: 'tap' });
      service.trackEvent('store_mode_item_ticked', { via: 'tap' });
      await service.flush();
      expect([...logBatches(), ...metricBatches()]).toEqual([]);

      mockIsOnline = true;
      await service.flush();
      expect(metricBatches().flat()).toContainEqual(
        expect.objectContaining({
          name: 'app_events_total',
          value: 2,
          labels: expect.objectContaining({
            event_name: 'store_mode_item_ticked',
            via: 'tap',
          }),
        }),
      );
      expect(ticks()).toHaveLength(2);

      mockIsOnline = false;
      service.trackEvent('store_mode_item_ticked', { via: 'scan' });
      service.trackEvent('delete_item', { item_id: 'item-1' });
      // The app leaves the screen, then is closed.
      await service.flush();
      collector.mockClear();

      const next = await launch();
      mockIsOnline = true;
      await next.flush();
      expect(ticks()).toHaveLength(1);
      expect(ticks()[0]?.extra).toMatchObject({ via: 'scan' });
      // Kept on the device, a record names no one.
      expect(received('/v1/logs').join()).not.toContain('item-1');

      collector.mockClear();
      const after = await launch();
      await after.flush();
      expect(ticks()).toEqual([]);
      for (const launched of [service, next, after]) launched.destroy();
    });

    it('backs off after a failed log flush instead of retrying on every tick', async () => {
      const service = telemetry({
        enabled: true,
        enableLogs: true,
      });

      collector.mockRejectedValueOnce(NETWORK_DOWN);
      service.log('warn', 'first');
      await service.flush(); // fails → 5s backoff window opens
      expect(logBatches()).toHaveLength(1);

      // Inside the window: neither a manual flush nor the error-triggered
      // immediate flush fires a request.
      jest.advanceTimersByTime(4000);
      await service.flush();
      service.log('error', 'during backoff');
      expect(logBatches()).toHaveLength(1);

      // Past the window: the retry carries the re-buffered batch plus the
      // entries that arrived during the backoff.
      jest.advanceTimersByTime(1000);
      await service.flush();
      expect(logBatches()).toHaveLength(2);
      expect(logBatches().at(-1)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ message: 'first' }),
          expect.objectContaining({ message: 'during backoff' }),
        ]),
      );
    });

    it('doubles the backoff on consecutive failures', async () => {
      const service = telemetry({
        enabled: true,
        enableLogs: true,
      });
      collector.mockRejectedValue(NETWORK_DOWN);

      service.log('warn', 'x');
      await service.flush(); // failure 1 → 5s window
      jest.advanceTimersByTime(5000);
      await service.flush(); // failure 2 → 10s window
      expect(logBatches()).toHaveLength(2);

      jest.advanceTimersByTime(5000); // only halfway through the 10s window
      await service.flush();
      expect(logBatches()).toHaveLength(2);

      jest.advanceTimersByTime(5000);
      await service.flush();
      expect(logBatches()).toHaveLength(3);
    });

    it('drops the batch on a non-retryable transport error instead of retrying it forever', async () => {
      const service = telemetry({
        enabled: true,
        enableLogs: true,
      });

      collector.mockResolvedValueOnce(answer(404));
      service.log('warn', 'poisoned');
      await service.flush();

      jest.advanceTimersByTime(5000);
      collector.mockResolvedValue(answer(200));
      service.log('warn', 'fresh');
      await service.flush();

      // Only the new entry ships — the poisoned batch was dropped.
      expect(logBatches().at(-1)).toEqual([
        expect.objectContaining({ message: 'fresh' }),
      ]);
    });

    it('retries metrics after a failed send without re-buffering (no double count)', async () => {
      const service = telemetry({
        enabled: true,
        enableMetrics: true,
      });

      collector.mockResolvedValueOnce(answer(500));
      service.incrementCounter('requests_total');
      await service.flush();
      expect(metricBatches()).toHaveLength(1);

      jest.advanceTimersByTime(5000);
      await service.flush();
      // The retry re-sends the running total, counted once.
      expect(metricBatches()).toHaveLength(2);
      expect(metricBatches().at(-1)).toEqual([
        expect.objectContaining({ name: 'requests_total', value: 1 }),
      ]);
    });

    it('logs the outage once and the recovery once (no per-attempt error wall)', async () => {
      const service = telemetry({
        enabled: true,
        enableLogs: true,
      });
      collector.mockRejectedValue(NETWORK_DOWN);

      service.log('warn', 'x');
      await service.flush(); // failure 1
      jest.advanceTimersByTime(5000);
      await service.flush(); // failure 2
      jest.advanceTimersByTime(10000);
      await service.flush(); // failure 3
      expect(logger.error).toHaveBeenCalledTimes(1);

      collector.mockResolvedValue(answer(200));
      jest.advanceTimersByTime(20000);
      await service.flush();
      expect(logger.info).toHaveBeenCalledWith(
        expect.stringContaining('recovered after 3'),
      );
    });
  });

  // ------------------------------------------------------------------ destroy
  describe('destroy', () => {
    it('clears flush timers and flushes remaining data', async () => {
      const service = telemetry({
        enabled: true,
        enableLogs: true,
        enableMetrics: true,
        flushIntervals: { logs: 5000, metrics: 10000 },
      });
      service.initialize();
      service.log('info', 'before destroy');
      service.destroy();

      // After destroy, advancing timers should not trigger additional flushes
      collector.mockClear();
      jest.advanceTimersByTime(15000);
      expect(logBatches()).toEqual([]);
    });

    it('allows re-initialization after destroy', () => {
      const service = telemetry({
        enabled: true,
        enableLogs: true,
      });
      service.initialize();
      service.destroy();

      jest.mocked(logger.info).mockClear();

      service.initialize();
      // logger.info should be called again for the second initialize
      expect(logger.info).toHaveBeenCalledTimes(1);
    });
  });
});
