/**
 * The fully-drawn latch: WHEN `app_fully_drawn_ms` is allowed to fire.
 *
 * FlashList reports `onLoad` as soon as every visible index has been measured,
 * and a skeleton state that hands the list one sticky-header sentinel satisfies
 * that immediately. Keying first-meaningful-paint off `onLoad` alone therefore
 * timed the chrome. These tests hold that gate shut.
 */
import { act, renderHook } from '@testing-library/react-native';
import { useFlashListPerformance } from '../useFlashListPerformance';
import { NativePerformanceService } from '#services/performance/NativePerformanceService';
import { Telemetry } from '#services/telemetry';

const launch = globalThis as { __APP_START_TIMESTAMP?: number };

/** Each `app_fully_drawn_ms` the launch reported. */
const fullyDrawnReports = () =>
  jest
    .mocked(Telemetry.histogram)
    .mock.calls.filter(([name]) => name === 'app_fully_drawn_ms');

/** A new launch, just started, that has reported nothing yet. */
const launched = () => {
  jest.clearAllMocks();
  NativePerformanceService.resetStartupLatchesForTesting();
  launch.__APP_START_TIMESTAMP = Date.now();
};

/**
 * The service's own one-shot guard lifted, so only the hook's latch can keep a
 * second report back.
 */
const serviceLatchLifted = () =>
  NativePerformanceService.resetStartupLatchesForTesting();

afterAll(() => {
  delete launch.__APP_START_TIMESTAMP;
  NativePerformanceService.resetStartupLatchesForTesting();
});

/** Render the hook with a given content state, returning a rerender helper. */
const renderWithContent = (
  hasRealContent: boolean,
  onFirstContentLayout?: () => void,
  rowCount = 1,
) => {
  const ref = { current: null };
  return renderHook(
    (props: { hasRealContent: boolean; rowCount?: number }) =>
      useFlashListPerformance(ref, {
        componentName: 'TestList',
        reportInterval: 0,
        hasRealContent: props.hasRealContent,
        rowCount: props.rowCount ?? rowCount,
        onFirstContentLayout,
      }),
    { initialProps: { hasRealContent, rowCount } },
  );
};

describe('useFlashListPerformance — the fully-drawn latch', () => {
  beforeEach(launched);

  it('does not latch on a layout that completed over placeholders', () => {
    // The Pantry's skeleton state: one sentinel row, zero items. FlashList
    // measures it instantly and reports onLoad, but nothing a user would call
    // content is on screen.
    const { result } = renderWithContent(false);

    act(() => result.current.onLoad({ elapsedTimeInMs: 12 }));

    expect(fullyDrawnReports()).toHaveLength(0);
  });

  it('latches on the first commit where real content is present', () => {
    const { result, rerender } = renderWithContent(false);

    act(() => result.current.onLoad({ elapsedTimeInMs: 12 }));
    expect(fullyDrawnReports()).toHaveLength(0);

    // Items arrive on a later commit — which is the whole reason the latch is
    // an effect over both inputs rather than a branch inside onLoad.
    rerender({ hasRealContent: true });

    expect(fullyDrawnReports()).toHaveLength(1);
  });

  it('does not latch on content alone, before layout has finished', () => {
    // Content without a completed layout is not a painted frame.
    renderWithContent(true);

    expect(fullyDrawnReports()).toHaveLength(0);
  });

  it('latches when layout finishes on a list that already had content', () => {
    const { result } = renderWithContent(true);

    act(() => result.current.onLoad({ elapsedTimeInMs: 12 }));

    expect(fullyDrawnReports()).toHaveLength(1);
  });

  it('does not re-latch on later content changes', () => {
    // markFullyDrawn is one-shot itself, but calling it repeatedly from here
    // would hide a real ordering bug behind that guard.
    const { result, rerender } = renderWithContent(true);
    act(() => result.current.onLoad({ elapsedTimeInMs: 12 }));
    serviceLatchLifted();

    rerender({ hasRealContent: false });
    rerender({ hasRealContent: true });

    expect(fullyDrawnReports()).toHaveLength(1);
  });
});

describe('useFlashListPerformance — the first-content-layout latch', () => {
  beforeEach(launched);

  it('does not latch on a commit that laid out only placeholders', () => {
    // The sentinel-only skeleton layout runs a full commitLayout too — that
    // commit fires onCommitLayoutEffect, but nothing on it is content, and a
    // skeleton overlay released on it would expose the blank window.
    const { result } = renderWithContent(false);

    act(() => result.current.onCommitLayoutEffect());

    expect(result.current.hasContentLayout).toBe(false);
  });

  it('latches on the first commit that lands with real content', () => {
    const onFirstContentLayout = jest.fn();
    const { result, rerender } = renderWithContent(false, onFirstContentLayout);

    act(() => result.current.onCommitLayoutEffect());
    rerender({ hasRealContent: true });
    act(() => result.current.onCommitLayoutEffect());

    expect(result.current.hasContentLayout).toBe(true);
    expect(onFirstContentLayout).toHaveBeenCalledTimes(1);
  });

  // The empty pantry shipped a permanent skeleton: FlashList commits once for
  // data that goes empty to empty, that commit lands while the skeletons are
  // still up, and the placeholder guard above discards it — so the list that
  // needs no layout was the one that waited for one forever.
  it('reports a layout for a settled EMPTY list, which never commits again', () => {
    const { result, rerender } = renderWithContent(false, undefined, 0);

    act(() => result.current.onCommitLayoutEffect());
    rerender({ hasRealContent: true });

    expect(result.current.hasContentLayout).toBe(true);
  });

  it('still waits for the commit when the settled list has rows', () => {
    const { result, rerender } = renderWithContent(false, undefined, 3);

    act(() => result.current.onCommitLayoutEffect());
    rerender({ hasRealContent: true });

    expect(result.current.hasContentLayout).toBe(false);
  });

  it('is one-shot: later commits do not re-fire the callback', () => {
    // FlashList re-fires onCommitLayoutEffect on every stable layout commit;
    // an un-guarded setState there is the upstream-documented loop.
    const onFirstContentLayout = jest.fn();
    const { result } = renderWithContent(true, onFirstContentLayout);

    act(() => result.current.onCommitLayoutEffect());
    act(() => result.current.onCommitLayoutEffect());
    act(() => result.current.onCommitLayoutEffect());

    expect(result.current.hasContentLayout).toBe(true);
    expect(onFirstContentLayout).toHaveBeenCalledTimes(1);
  });

  it('re-arms when the list loses its content, and waits for the next layout', () => {
    // Switching pantry tabs re-arms skeletons: `hasRealContent` goes
    // true -> false -> true. The latch was set once per MOUNT and never reset,
    // so from the second switch on it was already true while the data flag
    // re-armed — and `PantryContent`'s
    // `overlayVisible = initialSkeletons || !hasContentLayout` collapsed to the
    // data flag alone. The cover then came down as soon as the data landed,
    // before FlashList released its cells from `opacity: 0`: the 300ms+ blank
    // frame it exists to hide, on every switch after the first.
    const onFirstContentLayout = jest.fn();
    const { result, rerender } = renderWithContent(true, onFirstContentLayout);

    act(() => result.current.onCommitLayoutEffect());
    expect(result.current.hasContentLayout).toBe(true);

    // Away from the tab: content goes, the latch must go with it.
    rerender({ hasRealContent: false });
    expect(result.current.hasContentLayout).toBe(false);

    // Back: data alone is not enough — the cover holds until layout commits.
    rerender({ hasRealContent: true });
    expect(result.current.hasContentLayout).toBe(false);

    act(() => result.current.onCommitLayoutEffect());
    expect(result.current.hasContentLayout).toBe(true);
    expect(onFirstContentLayout).toHaveBeenCalledTimes(2);
  });

  it('re-arming does not re-fire the startup metric', () => {
    // `app_fully_drawn_ms` is a STARTUP metric and latches once. Only the
    // overlay's latch re-arms.
    const { result, rerender } = renderWithContent(true);

    act(() => result.current.onLoad({ elapsedTimeInMs: 12 }));
    expect(fullyDrawnReports()).toHaveLength(1);
    serviceLatchLifted();

    rerender({ hasRealContent: false });
    rerender({ hasRealContent: true });
    act(() => result.current.onLoad({ elapsedTimeInMs: 8 }));

    expect(fullyDrawnReports()).toHaveLength(1);
  });

  it('does not disturb the fully-drawn latch', () => {
    // The two latches ride different signals (commit layout vs onLoad) and
    // must stay independent: fully-drawn fires from onLoad + content alone.
    const { result } = renderWithContent(true);

    act(() => result.current.onCommitLayoutEffect());
    expect(fullyDrawnReports()).toHaveLength(0);

    act(() => result.current.onLoad({ elapsedTimeInMs: 12 }));
    expect(fullyDrawnReports()).toHaveLength(1);
  });
});
