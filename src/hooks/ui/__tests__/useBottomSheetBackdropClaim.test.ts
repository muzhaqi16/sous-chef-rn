import { createElement, type ReactNode } from 'react';
import { act, render, renderHook, screen } from '@testing-library/react-native';
import { useAnimatedReaction } from 'react-native-reanimated';
import {
  GlobalBackdrop,
  OverlayBackdropProvider,
} from '#components/providers/OverlayBackdropProvider';
import { kitTestIDs } from '#components/testIDs';
import { useBottomSheetBackdropClaim } from '../useBottomSheetBackdropClaim';

/** The app's root: the dim's provider, the screen, and the dim over it. */
function AppRoot({ children }: { children?: ReactNode }) {
  return createElement(
    OverlayBackdropProvider,
    null,
    children,
    createElement(GlobalBackdrop),
  );
}

/** Whether the dim covers the screen, taking every tap meant for it. */
const dimmed = (): boolean =>
  screen.queryByTestId(kitTestIDs.overlayBackdrop) !== null;

const makeRef = () => ({ current: { dismiss: jest.fn() } });

/** The hook as a sheet holds it, under the app's root. */
const renderSheet = () =>
  renderHook(() => useBottomSheetBackdropClaim(makeRef()), {
    wrapper: AppRoot,
  });

const SHEET_REF = { current: { dismiss: jest.fn() } };
const sheetHandles = jest.fn<
  void,
  [ReturnType<typeof useBottomSheetBackdropClaim>]
>();

/** A sheet on screen, handing the test what the hook returns. */
function Sheet() {
  sheetHandles(useBottomSheetBackdropClaim(SHEET_REF));
  return null;
}

/** The app's root with the sheet on screen or gone. */
function ScreenWithSheet({ sheetShown }: { sheetShown: boolean }) {
  return createElement(AppRoot, null, sheetShown ? createElement(Sheet) : null);
}

// Capture the release reaction's `react` callback so tests can simulate the
// sheet's `animatedIndex` settling at the closed anchor (-1). That reaction is
// the BACKSTOP release for interrupted closes; the primary, reliable release for
// a BottomSheetModal is gorhom's `onChange(-1)` (asserted separately below).
// The sheet's reaction is the one whose input is a boolean (closed or not);
// the provider's own reads a number. `scheduleOnRN` is auto-mocked to invoke
// its function synchronously (__mocks__/react-native-worklets.js).
let reactToClose:
  | ((closed: boolean, previous: boolean | null) => void)
  | undefined;

beforeEach(() => {
  sheetHandles.mockClear();
  reactToClose = undefined;
  jest
    .mocked(useAnimatedReaction)
    .mockImplementation((prepare: () => unknown, react) => {
      if (typeof prepare() === 'boolean') reactToClose = react;
    });
});

/**
 * Drive the release reaction with an explicit input pair.
 *
 * The reaction releases only on the open → closed TRANSITION — `closed` true
 * with `previous` false. Reanimated also invokes it with `previous === null`
 * (first run) and can re-invoke it while already closed (`previous === true`),
 * and the sheet reopening arrives as `closed === false`. Driving only the
 * transition would leave the `previous === false` guard and its absence
 * indistinguishable, so every input the signature admits is driven below.
 */
const driveReaction = (closed: boolean, previous: boolean | null) => {
  act(() => {
    reactToClose?.(closed, previous);
  });
};

/** Simulate `animatedIndex` settling at the closed anchor (open → closed). */
const driveClose = () => driveReaction(true, false);

describe('useBottomSheetBackdropClaim', () => {
  it('dims at the START of the open animation via onAnimate(toIndex >= 0)', () => {
    const { result } = renderSheet();

    // gorhom fires onAnimate before it begins driving animatedPosition.
    act(() => result.current.onAnimate(-1, 0));

    expect(dimmed()).toBe(true);
  });

  it('claims once when onChange(open) follows onAnimate(open)', () => {
    const { result } = renderSheet();

    act(() => {
      result.current.onAnimate(-1, 0); // open start
      result.current.onChange(0); // open settle (idempotent backstop)
    });
    act(() => result.current.onChange(-1));

    expect(dimmed()).toBe(false);
  });

  it('dims via the onChange backstop when onAnimate is skipped', () => {
    // gorhom suppresses onAnimate when toIndex === currentIndex (a present()
    // while already open). The onChange(index >= 0) backstop must still claim.
    const { result } = renderSheet();

    act(() => result.current.onChange(0));

    expect(dimmed()).toBe(true);
  });

  it('keeps the dim on onAnimate(toIndex === -1) (close start)', () => {
    const { result } = renderSheet();

    act(() => {
      result.current.onAnimate(-1, 0); // claim
      result.current.onAnimate(0, -1); // close START — must keep the dim through the ramp-down
    });

    expect(dimmed()).toBe(true);
  });

  it('lifts the dim on the settled-closed onChange(-1) — the reliable modal path', () => {
    const { result } = renderSheet();

    act(() => result.current.onAnimate(-1, 0)); // claim
    act(() => result.current.onChange(-1)); // settled closed → release

    expect(dimmed()).toBe(false);
  });

  it('also lifts the dim via the animatedIndex backstop (interrupted closes)', () => {
    const { result } = renderSheet();

    act(() => result.current.onAnimate(-1, 0)); // claim
    driveClose(); // SV reaches -1 without an onChange(-1) callback

    expect(dimmed()).toBe(false);
  });

  it.each([
    ['the reaction runs for the first time', true, null],
    ['the sheet is re-evaluated while already closed', true, true],
    ['the sheet is open', false, true],
  ] as const)('holds the dim when %s', (_case, closed, previous) => {
    const { result } = renderSheet();

    act(() => result.current.onAnimate(-1, 0)); // claim
    driveReaction(closed, previous);

    expect(dimmed()).toBe(true);
  });

  it('keeps the re-opened dim when the reaction re-fires while closed', () => {
    // The stale-release race the `previous === false` guard exists for: the
    // sheet closes and releases, then reopens onto a FRESH slot. A reaction
    // re-firing while `animatedIndex` is still parked at the closed anchor
    // must not tear down the new claim, or the reopened sheet loses its dim.
    const { result } = renderSheet();

    act(() => result.current.onAnimate(-1, 0)); // claim
    driveClose(); // release
    expect(dimmed()).toBe(false);

    act(() => result.current.onAnimate(-1, 0)); // re-open → a fresh claim
    driveReaction(true, true); // stale re-fire against the live claim

    expect(dimmed()).toBe(true);
  });

  it('treats a snap 0 -> 1 (multi-detent expand) as a no-op (already claimed)', () => {
    const { result } = renderSheet();

    act(() => {
      result.current.onAnimate(-1, 0); // claim
      result.current.onAnimate(0, 1); // expand to a larger snap point — still >= 0
    });
    expect(dimmed()).toBe(true);

    act(() => result.current.onChange(-1));
    expect(dimmed()).toBe(false);
  });

  it('dims again after a full close (refocus / re-open)', () => {
    const { result } = renderSheet();

    act(() => result.current.onAnimate(-1, 0));
    driveClose(); // settled closed → release
    expect(dimmed()).toBe(false);

    act(() => result.current.onAnimate(-1, 0)); // re-open
    expect(dimmed()).toBe(true);
  });

  it('defensively lifts the dim when the sheet unmounts', () => {
    const view = render(createElement(ScreenWithSheet, { sheetShown: true }));
    const [sheet] = sheetHandles.mock.lastCall ?? [];

    act(() => sheet?.onAnimate(-1, 0));
    expect(dimmed()).toBe(true);

    view.rerender(createElement(ScreenWithSheet, { sheetShown: false }));

    expect(dimmed()).toBe(false);

    // gorhom still animates a sheet whose owner has left.
    act(() => sheet?.onAnimate(-1, 0));
    expect(dimmed()).toBe(false);
  });

  it('exposes animatedIndex, onChange, onAnimate and release', () => {
    const { result } = renderSheet();

    expect(result.current.animatedIndex).toBeDefined();
    expect(typeof result.current.onChange).toBe('function');
    expect(typeof result.current.onAnimate).toBe('function');
    expect(typeof result.current.release).toBe('function');
  });

  // `release` is for a caller that already knows the sheet is going away — a
  // modal dismiss can unmount the portal before onChange(-1) or onDismiss reach
  // JS, and a slot left claimed is an invisible full-screen tap blocker.
  it('lifts the dim on demand', () => {
    const { result } = renderSheet();
    act(() => result.current.onAnimate(-1, 0));

    act(() => result.current.release());

    expect(dimmed()).toBe(false);
  });

  it('ignores a release when no claim is held', () => {
    const { result } = renderSheet();

    act(() => {
      result.current.release();
      result.current.release();
    });
    expect(dimmed()).toBe(false);

    act(() => result.current.onAnimate(-1, 0));
    expect(dimmed()).toBe(true);
  });

  it('keeps a stable release identity across renders', () => {
    const { result, rerender } = renderSheet();
    const first = result.current.release;

    rerender({});

    expect(result.current.release).toBe(first);
  });

  it('dims again after a release, and lifts the new dim', () => {
    const { result } = renderSheet();
    act(() => result.current.onAnimate(-1, 0));
    act(() => result.current.release());

    act(() => result.current.onAnimate(-1, 0));
    expect(dimmed()).toBe(true);
    act(() => result.current.release());

    expect(dimmed()).toBe(false);
  });
});
