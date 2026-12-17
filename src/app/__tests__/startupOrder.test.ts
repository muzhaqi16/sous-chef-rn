jest.mock('#native/storage/keychain', () =>
  jest.requireActual('#/test-utils/memoryKeychain').memoryKeychainModule(),
);
jest.mock('react-native-launch-arguments', () => ({
  LaunchArguments: { value: jest.fn() },
}));

import { act, renderHook } from '@testing-library/react-native';
import { LaunchArguments } from 'react-native-launch-arguments';
import { useStore } from '#store';
import { Environment } from '#utils/environment';
import { Telemetry } from '#services/telemetry';
import { HapticService } from '#services/haptic/HapticService';
import { NativePerformanceService } from '#services/performance/NativePerformanceService';
import { getDeviceId } from '#services/auth/deviceId';
import { RegisterDeviceDocument } from '#operations/auth/device.generated';
import * as keychain from '#native/storage/keychain';
import { deviceClient } from '#/test-utils/builders/deviceClient';
import { EdgeServer } from '#/test-utils/builders/edgeServer';
import { useCoreStartup } from '#bootstrap/useCoreStartup';
import { useMobileStartupHost } from '../mobileStartupHost';

/** The start-up the mobile root runs: the core's, with this device's steps. */
const useStartupInit = () => useCoreStartup(useMobileStartupHost());

/**
 * The order start-up depends on, whichever side of the core a step sits on:
 * launch-argument injection first (it signs an end-to-end run in and turns its
 * telemetry off), and telemetry configured, then started, then reporting. Each
 * step runs once, and the device registers once, in the background.
 */
const calls: string[] = [];
let server: EdgeServer;

const record =
  <T>(name: string, result: T) =>
  (...args: unknown[]): T => {
    const [first] = args;
    calls.push(
      typeof first === 'string' && name.endsWith('.') ? name + first : name,
    );
    return result;
  };

beforeEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
  calls.length = 0;
  useStore.setState({
    isHydrated: true,
    user: {
      id: 'u-1',
      email: 'cook@example.com',
      isEmailVerified: true,
      isOnboarded: true,
    },
    accessToken: 'token-1',
    refreshToken: 'refresh-1',
  });
  jest
    .mocked(LaunchArguments.value)
    .mockImplementation(record('launchArguments', {}));
  jest.mocked(Environment.allowsLaunchArgAuth).mockReturnValue(true);
  jest
    .spyOn(keychain, 'getLastBiometricEmail')
    .mockImplementation(record('storedCredentialCheck', Promise.resolve(null)));
  jest
    .mocked(Telemetry.updateConfig)
    .mockImplementation(record('telemetry.configure', undefined));
  jest
    .mocked(Telemetry.initialize)
    .mockImplementation(record('telemetry.start', undefined));
  jest
    .mocked(Telemetry.increment)
    .mockImplementation(record('telemetry.', undefined));
  jest
    .mocked(Telemetry.histogram)
    .mockImplementation(record('telemetry.', undefined));
  jest
    .mocked(Telemetry.trackEvent)
    .mockImplementation(record('telemetry.', undefined));
  jest
    .mocked(Telemetry.trackActivity)
    .mockImplementation(record('telemetry.', undefined));
  jest
    .spyOn(HapticService, 'initialize')
    .mockImplementation(record('haptics', undefined));
  jest
    .spyOn(NativePerformanceService, 'initialize')
    .mockImplementation(record('nativePerformance', undefined));
  jest
    .spyOn(NativePerformanceService, 'cleanup')
    .mockImplementation(record('nativePerformance.stop', undefined));
  jest.spyOn(globalThis, 'requestIdleCallback').mockImplementation(callback => {
    callback({ didTimeout: false, timeRemaining: () => 50 });
    return 0;
  });
  server = new EdgeServer().answers(RegisterDeviceDocument, {
    registerDevice: {
      __typename: 'RegisterDevicePayload',
      device: { __typename: 'Device', id: 'srv-1' },
    },
  });
  deviceClient({ server });
});

const before = (first: string, second: string) => {
  expect(steps()).toContain(first);
  expect(steps()).toContain(second);
  expect(steps().indexOf(first)).toBeLessThan(steps().indexOf(second));
};

const START_UP = [
  'launchArguments',
  'storedCredentialCheck',
  'telemetry.configure',
  'telemetry.start',
  'telemetry.app_starts_total',
  'telemetry.app_launched',
  'haptics',
  'nativePerformance',
].sort();

// What the app's client reports for its requests is not a start-up step, nor
// `app_startup_duration_ms`, which reports once per process: its own suite holds it.
const steps = () => calls.filter(call => START_UP.includes(call));

it('runs each start-up step once', async () => {
  renderHook(() => useStartupInit());
  await server.receives(RegisterDeviceDocument);

  expect([...steps()].sort()).toEqual(START_UP);
  expect(server.requestsFor(RegisterDeviceDocument)).toHaveLength(1);
});

it('waits for the store to hydrate', async () => {
  useStore.setState({ isHydrated: false });
  renderHook(() => useStartupInit());
  expect(steps()).toEqual([]);

  act(() => {
    useStore.setState({ isHydrated: true });
  });
  await server.receives(RegisterDeviceDocument);

  expect([...steps()].sort()).toEqual(START_UP);
  expect(server.requestsFor(RegisterDeviceDocument)).toHaveLength(1);
});

it('stops the host when the root goes', () => {
  const { unmount } = renderHook(() => useStartupInit());

  unmount();

  expect(calls).toContain('nativePerformance.stop');
});

it('injects launch arguments before the core reads the session or telemetry', () => {
  renderHook(() => useStartupInit());

  before('launchArguments', 'telemetry.configure');
});

it('configures telemetry, then starts it, then reports through it', () => {
  renderHook(() => useStartupInit());

  before('telemetry.configure', 'telemetry.start');
  before('telemetry.start', 'telemetry.app_starts_total');
  before('telemetry.start', 'telemetry.app_launched');
  before('telemetry.start', 'haptics');
  before('telemetry.start', 'nativePerformance');
});

it('registers the device under the identity start-up settled', async () => {
  renderHook(() => useStartupInit());
  await server.receives(RegisterDeviceDocument);

  const [registration] = server.requestsFor(RegisterDeviceDocument);
  expect(registration?.input).toMatchObject({ deviceId: getDeviceId() });
  expect(getDeviceId()).toEqual(expect.stringMatching(/^device_/));
});
