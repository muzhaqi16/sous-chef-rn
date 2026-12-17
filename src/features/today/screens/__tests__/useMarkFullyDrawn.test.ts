import { renderHook } from '@testing-library/react-native';
import { NativePerformanceService } from '#services/performance/NativePerformanceService';
import { Telemetry } from '#services/telemetry';
import { useMarkFullyDrawn } from '../useMarkFullyDrawn';

const launch = globalThis as { __APP_START_TIMESTAMP?: number };

const LAUNCHED_AT = new Date('2026-12-01T08:00:00Z').getTime();
/** How long after launch Today has content. */
const DRAWN_AFTER_MS = 1500;

/** Each `app_fully_drawn_ms` the launch reported. */
const fullyDrawnReports = () =>
  jest
    .mocked(Telemetry.histogram)
    .mock.calls.filter(([name]) => name === 'app_fully_drawn_ms');

// A new launch, which has reported nothing yet.
beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ now: LAUNCHED_AT + DRAWN_AFTER_MS });
  NativePerformanceService.resetStartupLatchesForTesting();
  launch.__APP_START_TIMESTAMP = LAUNCHED_AT;
});

afterEach(() => {
  jest.useRealTimers();
});

afterAll(() => {
  delete launch.__APP_START_TIMESTAMP;
  NativePerformanceService.resetStartupLatchesForTesting();
});

it('marks nothing while Today shows a spinner', () => {
  renderHook(() => useMarkFullyDrawn(false));

  expect(fullyDrawnReports()).toEqual([]);
});

it('marks the launch drawn once Today shows its content', () => {
  const { rerender } = renderHook(
    ({ drawn }: { drawn: boolean }) => useMarkFullyDrawn(drawn),
    { initialProps: { drawn: false } },
  );

  rerender({ drawn: true });
  rerender({ drawn: true });

  expect(fullyDrawnReports()).toEqual([['app_fully_drawn_ms', DRAWN_AFTER_MS]]);
});
