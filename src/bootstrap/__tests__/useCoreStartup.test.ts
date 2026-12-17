import { renderHook } from '@testing-library/react-native';
import { Telemetry } from '#services/telemetry';
import { getDeviceId } from '#services/auth/deviceId';
import { memoryLifecycle } from '#/test-utils/memoryPlatform';
import { settledInAct } from '#/test-utils/settledInAct';
import type { StartupHost } from '../startupHost';
import { useCoreStartup } from '../useCoreStartup';

const failing = (step: string) => () => {
  throw new Error(`${step} failed`);
};

/** A host whose every step throws as it is called. */
const brokenHost: StartupHost = {
  beforeStart: failing('beforeStart'),
  afterStart: failing('afterStart'),
  launchProperties: failing('launchProperties'),
  stop: failing('stop'),
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('useCoreStartup with a failing host', () => {
  it('completes the core start-up', async () => {
    renderHook(() => useCoreStartup(brokenHost));
    await settledInAct(async () => undefined);

    // The identity the request headers and the socket present.
    expect(getDeviceId()).toEqual(expect.stringMatching(/^device_/));
    expect(Telemetry.initialize).toHaveBeenCalledTimes(1);
    expect(Telemetry.trackActivity).toHaveBeenCalledWith(
      'app_launched',
      expect.objectContaining({ timestamp: expect.any(String) }),
    );
  });

  it('reports each failed step by name', () => {
    const { unmount } = renderHook(() => useCoreStartup(brokenHost));
    unmount();

    const operations = jest
      .mocked(Telemetry.trackError)
      .mock.calls.map(([, context]) => context?.operation);
    expect(operations).toEqual([
      'startupHost.beforeStart',
      'startupHost.launchProperties',
      'startupHost.afterStart',
      'startupHost.stop',
    ]);
  });

  it('keeps telemetry on when the host asks nothing of it', () => {
    renderHook(() => useCoreStartup(brokenHost));

    expect(Telemetry.updateConfig).toHaveBeenCalledWith(
      expect.objectContaining({ enableLogs: true, enableMetrics: true }),
    );
  });
});

describe('useCoreStartup host services', () => {
  const steps: string[] = [];
  const recordingHost = (name: string): StartupHost => ({
    beforeStart: () => undefined,
    afterStart: () => steps.push(`${name} started`),
    launchProperties: () => ({}),
    stop: () => steps.push(`${name} stopped`),
  });

  beforeEach(() => {
    steps.length = 0;
  });

  it('stops each host it started, and starts the one it is handed next', () => {
    const { rerender, unmount } = renderHook(
      ({ host }: { host: StartupHost }) => useCoreStartup(host),
      { initialProps: { host: recordingHost('first') } },
    );
    rerender({ host: recordingHost('second') });
    unmount();

    expect(steps).toEqual([
      'first started',
      'first stopped',
      'second started',
      'second stopped',
    ]);
  });
});

describe('useCoreStartup launch record', () => {
  const startGlobal = globalThis as { __APP_START_TIMESTAMP?: number };

  afterEach(() => {
    delete startGlobal.__APP_START_TIMESTAMP;
  });

  it('carries the startup duration the histogram records', () => {
    startGlobal.__APP_START_TIMESTAMP = Date.now() - 1500;
    renderHook(() => useCoreStartup(brokenHost));

    const [, launch] =
      jest
        .mocked(Telemetry.trackActivity)
        .mock.calls.find(([event]) => event === 'app_launched') ?? [];
    expect(launch).toEqual(
      expect.objectContaining({ startup_ms: expect.any(Number) }),
    );
    expect(Telemetry.histogram).toHaveBeenCalledWith(
      'app_startup_duration_ms',
      (launch as { startup_ms: number }).startup_ms,
      { type: 'js_to_hydrated' },
    );
  });
});

describe('useCoreStartup activity', () => {
  const host: StartupHost = {
    beforeStart: () => undefined,
    afterStart: () => {},
    launchProperties: () => ({}),
    stop: () => {},
  };

  afterEach(() => {
    memoryLifecycle().moveTo('active');
  });

  it('records a return from the background', () => {
    renderHook(() => useCoreStartup(host));
    jest.clearAllMocks();

    memoryLifecycle().moveTo('background');
    memoryLifecycle().moveTo('inactive');
    memoryLifecycle().moveTo('active');

    expect(Telemetry.trackActivity).toHaveBeenCalledTimes(1);
    expect(Telemetry.trackActivity).toHaveBeenCalledWith('app_foregrounded');
  });

  it('records nothing when the app only went inactive', () => {
    renderHook(() => useCoreStartup(host));
    jest.clearAllMocks();

    memoryLifecycle().moveTo('inactive');
    memoryLifecycle().moveTo('active');

    expect(Telemetry.trackActivity).not.toHaveBeenCalled();
  });

  it('stops listening once unmounted', () => {
    const { unmount } = renderHook(() => useCoreStartup(host));
    unmount();
    jest.clearAllMocks();

    memoryLifecycle().moveTo('background');
    memoryLifecycle().moveTo('active');

    expect(Telemetry.trackActivity).not.toHaveBeenCalled();
  });
});
