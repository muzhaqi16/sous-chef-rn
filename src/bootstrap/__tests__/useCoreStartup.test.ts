import { renderHook } from '@testing-library/react-native';
import { errorService } from '#services/errorService';
import { mockAppStore } from '#/test-utils/mockAppStore';
import { memoryLifecycle } from '#/test-utils/memoryPlatform';
import type { StartupHost } from '../startupHost';
import { useCoreStartup } from '../useCoreStartup';

jest.mock('#services/errorService');
jest.mock('#store/useAppStore', () =>
  mockAppStore({
    isHydrated: true,
    getTelemetryConfig: jest.fn(() => ({})),
  }),
);
jest.mock('#services/auth/deviceId', () => ({ ensureDeviceId: jest.fn() }));
jest.mock('#apollo/offlineQueue/queueFailureHandler', () => ({
  registerQueueFailureHandler: jest.fn(),
}));

const { Telemetry } = jest.requireMock<{
  Telemetry: Record<string, jest.Mock> & {
    trackActivity: jest.Mock;
    histogram: jest.Mock;
  };
}>('#services/telemetry');
const { ensureDeviceId } = jest.requireMock<{ ensureDeviceId: jest.Mock }>(
  '#services/auth/deviceId',
);
const { registerQueueFailureHandler } = jest.requireMock<{
  registerQueueFailureHandler: jest.Mock;
}>('#apollo/offlineQueue/queueFailureHandler');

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
  it('completes the core start-up', () => {
    renderHook(() => useCoreStartup(brokenHost));

    expect(ensureDeviceId).toHaveBeenCalledTimes(1);
    expect(registerQueueFailureHandler).toHaveBeenCalledTimes(1);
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
      .mocked(errorService.reportError)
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

    expect(Telemetry.updateConfig).toHaveBeenCalledWith({});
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
      Telemetry.trackActivity.mock.calls.find(
        ([event]) => event === 'app_launched',
      ) ?? [];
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
