import { memoryLifecycle } from '#/test-utils/memoryPlatform';
import { apiReachabilityBreaker } from '../apiReachabilityBreaker';
import { useStore } from '#store';
import { queueManager } from '../../offlineQueue/queueManager';
import { probeApiHealth } from '../apiHealthProbe';

jest.mock('#store', () => ({ useStore: { getState: jest.fn() } }));
jest.mock('../../offlineQueue/queueManager', () => ({
  queueManager: { requestDrain: jest.fn() },
}));
jest.mock('../apiHealthProbe', () => ({ probeApiHealth: jest.fn() }));

const mockedGetState = useStore.getState as jest.Mock;
const mockedProbe = probeApiHealth as jest.Mock;
const setApiReachable = jest.fn();
const INITIAL_PROBE_MS = 20_000;

function setAppState(state: 'active' | 'background') {
  memoryLifecycle().moveTo(state);
}

function mockState(
  apiReachable: boolean | null = true,
  isOnline = true,
  deviceProfile: { id: string } | null = null,
) {
  mockedGetState.mockReturnValue({
    setApiReachable,
    apiReachable,
    isOnline,
    deviceProfile,
  });
}

/** Flush the microtask chain behind an async probe under fake timers. */
async function flushProbe() {
  for (let i = 0; i < 5; i++) {
    await Promise.resolve();
  }
}

/** Drive the breaker to the open state (3 consecutive failures). */
function trip() {
  apiReachabilityBreaker.recordFailure();
  apiReachabilityBreaker.recordFailure();
  apiReachabilityBreaker.recordFailure();
}

describe('apiReachabilityBreaker', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    // No jitter, so each probe lands on its schedule's exact tick.
    jest.spyOn(Math, 'random').mockReturnValue(0);
    setAppState('active');
    mockState();
    apiReachabilityBreaker.reset(); // singleton — clear state between tests
    jest.clearAllMocks();
    mockState();
    mockedProbe.mockResolvedValue(false);
  });

  afterEach(() => {
    setAppState('active');
    mockState();
    apiReachabilityBreaker.reset();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('opens after the first failure once the /health probe confirms the API is down', async () => {
    mockedProbe.mockResolvedValue(false);
    apiReachabilityBreaker.recordFailure();
    // The probe is the arbiter — not opened synchronously on one failure.
    expect(apiReachabilityBreaker._getState()).toBe('closed');

    await flushProbe();
    expect(mockedProbe).toHaveBeenCalledTimes(1);
    expect(apiReachabilityBreaker._getState()).toBe('open');
    expect(setApiReachable).toHaveBeenCalledWith(false);
  });

  describe('device offline — the probe loop is the only way back', () => {
    // With no link, no traffic is allowed, so nothing can fail, so the circuit
    // can never open — and the probe loop only ran while it was open. Nothing
    // probed, and the only way out was NetInfo changing its own mind. If NetInfo
    // is wrong (it probes a generic endpoint, not our API) that never came.

    it('keeps probing while the device is offline and the circuit is closed', async () => {
      mockState(null, false);
      mockedProbe.mockResolvedValue(false);

      apiReachabilityBreaker.onDeviceOffline();
      jest.advanceTimersByTime(INITIAL_PROBE_MS);
      await flushProbe();
      expect(mockedProbe).toHaveBeenCalledTimes(1);

      // A failed probe with no link says nothing about the API, so the circuit
      // must NOT open — but the loop has to survive to try again.
      expect(apiReachabilityBreaker._getState()).toBe('closed');
      expect(setApiReachable).not.toHaveBeenCalledWith(false);

      jest.advanceTimersByTime(INITIAL_PROBE_MS * 2);
      await flushProbe();
      expect(mockedProbe).toHaveBeenCalledTimes(2);
    });

    it('proves the API reachable when a probe succeeds despite NetInfo', async () => {
      mockState(null, false);
      mockedProbe.mockResolvedValue(true);

      apiReachabilityBreaker.onDeviceOffline();
      jest.advanceTimersByTime(INITIAL_PROBE_MS);
      await flushProbe();

      // This is what reopens the app: `apiReachable === true` is proof, and
      // `shouldTreatAsOffline` lets proof outrank NetInfo.
      expect(setApiReachable).toHaveBeenCalledWith(true);
    });
  });

  it('sends no probe of its own for a person with no account, only for a sign-in', async () => {
    mockState(false, false, { id: 'device-1' });

    apiReachabilityBreaker.onDeviceOffline();
    apiReachabilityBreaker.onAppForeground();
    jest.advanceTimersByTime(INITIAL_PROBE_MS * 10);
    await flushProbe();
    expect(mockedProbe).not.toHaveBeenCalled();

    apiReachabilityBreaker.checkNow();
    await flushProbe();
    expect(mockedProbe).toHaveBeenCalledTimes(1);
  });

  it('forgives a lone failure when the /health probe succeeds (transient blip)', async () => {
    mockedProbe.mockResolvedValue(true);
    apiReachabilityBreaker.recordFailure();
    await flushProbe();

    expect(mockedProbe).toHaveBeenCalledTimes(1);
    expect(apiReachabilityBreaker._getState()).toBe('closed');
    expect(setApiReachable).not.toHaveBeenCalledWith(false);
  });

  it('still opens at the threshold when the arbiter probe cannot resolve', () => {
    // Probe hangs (e.g. /health missing) — the FAILURE_THRESHOLD fallback must
    // still open so a dead API doesn't stay marked reachable.
    mockedProbe.mockImplementation(() => new Promise<boolean>(() => {}));
    apiReachabilityBreaker.recordFailure();
    apiReachabilityBreaker.recordFailure();
    expect(apiReachabilityBreaker._getState()).toBe('closed');
    expect(setApiReachable).not.toHaveBeenCalledWith(false);

    apiReachabilityBreaker.recordFailure();
    expect(apiReachabilityBreaker._getState()).toBe('open');
    expect(setApiReachable).toHaveBeenCalledWith(false);
  });

  it('a success resets the consecutive-failure count', () => {
    apiReachabilityBreaker.recordFailure();
    apiReachabilityBreaker.recordFailure();
    apiReachabilityBreaker.recordSuccess();
    apiReachabilityBreaker.recordFailure();
    apiReachabilityBreaker.recordFailure();
    expect(apiReachabilityBreaker._getState()).toBe('closed');
  });

  it('ignores failures while the app is backgrounded (suspension noise)', () => {
    setAppState('background');
    trip();
    expect(apiReachabilityBreaker._getState()).toBe('closed');
    expect(setApiReachable).not.toHaveBeenCalledWith(false);
  });

  it('probes /health after the delay and closes + drains on success', async () => {
    mockedProbe.mockResolvedValue(true);
    trip();
    expect(apiReachabilityBreaker._getState()).toBe('open');

    jest.advanceTimersByTime(INITIAL_PROBE_MS);
    await flushProbe();

    expect(mockedProbe).toHaveBeenCalledTimes(1);
    expect(apiReachabilityBreaker._getState()).toBe('closed');
    expect(setApiReachable).toHaveBeenLastCalledWith(true);
    expect(queueManager.requestDrain).toHaveBeenCalledTimes(1);
  });

  it('spreads the probe up to a quarter past its delay', async () => {
    jest.mocked(Math.random).mockReturnValue(1);
    trip();
    // The first failure's arbiter probe is off the schedule, whose first step
    // is 20s, and 25s at full jitter.
    await flushProbe();
    expect(mockedProbe).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(INITIAL_PROBE_MS);
    await flushProbe();
    expect(mockedProbe).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(INITIAL_PROBE_MS / 4);
    await flushProbe();
    expect(mockedProbe).toHaveBeenCalledTimes(2);
  });

  it('stays open on a failed probe and backs off the next one', async () => {
    trip();

    jest.advanceTimersByTime(INITIAL_PROBE_MS);
    await flushProbe();
    expect(mockedProbe).toHaveBeenCalledTimes(1);
    expect(apiReachabilityBreaker._getState()).toBe('open');

    // Backoff doubles: the next probe fires at 40s, not 20s.
    jest.advanceTimersByTime(INITIAL_PROBE_MS);
    await flushProbe();
    expect(mockedProbe).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(INITIAL_PROBE_MS);
    await flushProbe();
    expect(mockedProbe).toHaveBeenCalledTimes(2);

    // Only a scheduled probe lengthens the wait: 80s next, whatever is asked
    // for in between.
    for (let i = 0; i < 3; i++) {
      apiReachabilityBreaker.checkNow();
      await flushProbe();
    }
    expect(mockedProbe).toHaveBeenCalledTimes(5);
    jest.advanceTimersByTime(INITIAL_PROBE_MS * 4);
    await flushProbe();
    expect(mockedProbe).toHaveBeenCalledTimes(6);
  });

  it('closes + drains on a real traffic success while open (beats the scheduled probe)', () => {
    trip();
    // The first-failure arbiter probe fired during the burst; capture that
    // baseline so we can assert the SCHEDULED backoff probe adds nothing.
    const probeCalls = mockedProbe.mock.calls.length;
    apiReachabilityBreaker.recordSuccess();

    expect(apiReachabilityBreaker._getState()).toBe('closed');
    expect(setApiReachable).toHaveBeenLastCalledWith(true);
    expect(queueManager.requestDrain).toHaveBeenCalledTimes(1);

    // The pending scheduled probe was cancelled with the circuit.
    jest.advanceTimersByTime(INITIAL_PROBE_MS);
    expect(mockedProbe).toHaveBeenCalledTimes(probeCalls);
  });

  it('a success while already closed still repairs the store flag, without draining', () => {
    // The desync the stuck-offline bug hinged on: store says unreachable,
    // breaker singleton thinks it is closed. Any success must heal the flag.
    mockState(false);
    apiReachabilityBreaker.recordSuccess();

    expect(setApiReachable).toHaveBeenCalledWith(true);
    expect(queueManager.requestDrain).not.toHaveBeenCalled();
  });

  it('checkNow probes at once with no session, and a success clears the offline decision', async () => {
    // Signed out: the store holds no session, only the device's network.
    mockState(null, false);
    mockedProbe.mockResolvedValue(true);

    apiReachabilityBreaker.checkNow();
    await flushProbe();

    expect(mockedProbe).toHaveBeenCalledTimes(1);
    expect(setApiReachable).toHaveBeenCalledWith(true);
  });

  it('onAppForeground probes immediately when the circuit is open', async () => {
    mockedProbe.mockResolvedValue(true);
    trip();
    mockState(false);

    apiReachabilityBreaker.onAppForeground();
    await flushProbe();

    expect(mockedProbe).toHaveBeenCalledTimes(1);
    expect(apiReachabilityBreaker._getState()).toBe('closed');
    expect(setApiReachable).toHaveBeenLastCalledWith(true);
  });

  it('onAppForeground probes a stuck-false flag even when the circuit is closed', async () => {
    mockState(false);
    mockedProbe.mockResolvedValue(true);

    apiReachabilityBreaker.onAppForeground();
    await flushProbe();

    expect(mockedProbe).toHaveBeenCalledTimes(1);
    expect(setApiReachable).toHaveBeenCalledWith(true);
  });

  it('onAppForeground re-opens the circuit when the stuck-flag probe also fails', async () => {
    mockState(false);

    apiReachabilityBreaker.onAppForeground();
    await flushProbe();

    // The probe loop now owns recovery instead of the flag dangling.
    expect(apiReachabilityBreaker._getState()).toBe('open');
  });

  it('onAppForeground does nothing when closed and reachable', async () => {
    apiReachabilityBreaker.onAppForeground();
    await flushProbe();
    expect(mockedProbe).not.toHaveBeenCalled();
  });

  it('reset() returns to closed + reachable and cancels the pending probe', async () => {
    trip();
    expect(apiReachabilityBreaker._getState()).toBe('open');
    const probeCalls = mockedProbe.mock.calls.length;

    apiReachabilityBreaker.reset();
    expect(apiReachabilityBreaker._getState()).toBe('closed');
    expect(setApiReachable).toHaveBeenLastCalledWith(true);

    // The scheduled probe was cancelled; the in-flight arbiter probe resolving
    // post-reset doesn't re-open (counter zeroed, flag reachable) or re-probe.
    jest.advanceTimersByTime(INITIAL_PROBE_MS);
    await flushProbe();
    expect(mockedProbe).toHaveBeenCalledTimes(probeCalls);
    expect(apiReachabilityBreaker._getState()).toBe('closed');
  });

  it('a stale probe failure resolving after reset() does not re-open', async () => {
    let resolveProbe: (reachable: boolean) => void = () => {};
    mockedProbe.mockImplementation(
      () =>
        new Promise<boolean>(resolve => {
          resolveProbe = resolve;
        }),
    );
    trip();
    jest.advanceTimersByTime(INITIAL_PROBE_MS); // probe now in flight

    apiReachabilityBreaker.reset(); // connectivity transition mid-probe
    mockState(true); // reset() made the store reachable again
    setApiReachable.mockClear(); // isolate calls made by the stale resolution

    resolveProbe(false);
    await flushProbe();

    expect(apiReachabilityBreaker._getState()).toBe('closed');
    expect(setApiReachable).not.toHaveBeenCalledWith(false);
  });
});
