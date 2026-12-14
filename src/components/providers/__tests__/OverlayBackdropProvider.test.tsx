import React, { useEffect } from 'react';
import { View } from 'react-native';
import { render, screen, userEvent, act } from '@testing-library/react-native';
import { makeMutable } from 'react-native-reanimated';
import { Text } from '#components/atoms/Text';
import { Pressable } from '#components/atoms/themedComponents';
import { kitTestIDs } from '#components/testIDs';
import {
  OverlayBackdropProvider,
  useOverlayBackdropOptional,
  useBackdropClaim,
  GlobalBackdrop,
  BackdropCoveredView,
} from '../OverlayBackdropProvider';

jest.mock('react-native-worklets', () => ({
  scheduleOnRN: jest.fn(
    <Args extends unknown[], R>(fn: (...args: Args) => R, ...args: Args) =>
      fn(...args),
  ),
}));

jest.mock('#constants/animations', () => ({
  SHEET: { BACKDROP_FADE_IN: 200, BACKDROP_FADE_OUT: 150 },
}));

const mockListeners: Record<string, Array<() => void>> = {};
jest.mock('#services/NavigationService', () => ({
  navigationRef: {
    addListener: jest.fn((event: string, cb: () => void) => {
      mockListeners[event] = mockListeners[event] || [];
      mockListeners[event].push(cb);
      return () => {
        const arr = mockListeners[event] || [];
        const idx = arr.indexOf(cb);
        if (idx >= 0) arr.splice(idx, 1);
      };
    }),
  },
}));

const fireNavState = () => {
  (mockListeners.state || []).forEach(cb => cb());
};

beforeEach(() => {
  Object.keys(mockListeners).forEach(k => delete mockListeners[k]);
});

const ImperativeConsumer: React.FC = () => {
  const { claim, release } = useOverlayBackdropOptional();
  const idRef = React.useRef<string | null>(null);
  return (
    <View>
      <Pressable
        testID="claim-btn"
        onPress={() => {
          idRef.current = claim({ opacity: 0.5 });
        }}
      >
        <Text>Claim</Text>
      </Pressable>
      <Pressable
        testID="release-btn"
        onPress={() => {
          if (idRef.current) {
            release(idRef.current);
            idRef.current = null;
          }
        }}
      >
        <Text>Release</Text>
      </Pressable>
    </View>
  );
};

const DeclarativeConsumer: React.FC<{ active: boolean }> = ({ active }) => {
  useBackdropClaim(active, { opacity: 0.5 });
  return <Text>declarative</Text>;
};

describe('OverlayBackdropProvider', () => {
  it('renders children', () => {
    render(
      <OverlayBackdropProvider>
        <Text>Child content</Text>
      </OverlayBackdropProvider>,
    );
    expect(screen.getByText('Child content')).toBeTruthy();
  });

  it('exposes claim/release via context', () => {
    render(
      <OverlayBackdropProvider>
        <ImperativeConsumer />
      </OverlayBackdropProvider>,
    );
    expect(screen.getByText('Claim')).toBeTruthy();
    expect(screen.getByText('Release')).toBeTruthy();
  });

  it('does not throw when claim/release are called', async () => {
    const user = userEvent.setup();
    render(
      <OverlayBackdropProvider>
        <ImperativeConsumer />
      </OverlayBackdropProvider>,
    );
    await expect(
      (async () => {
        await user.press(screen.getByTestId('claim-btn'));
        await user.press(screen.getByTestId('release-btn'));
      })(),
    ).resolves.not.toThrow();
  });

  it('makes the backdrop interactive while a declarative claim is active', () => {
    const { rerender } = render(
      <OverlayBackdropProvider>
        <DeclarativeConsumer active={false} />
        <GlobalBackdrop />
      </OverlayBackdropProvider>,
    );

    // active=false → no backdrop to press
    expect(screen.queryByTestId(kitTestIDs.overlayBackdrop)).toBeNull();

    rerender(
      <OverlayBackdropProvider>
        <DeclarativeConsumer active={true} />
        <GlobalBackdrop />
      </OverlayBackdropProvider>,
    );

    expect(screen.getByTestId(kitTestIDs.overlayBackdrop)).toBeOnTheScreen();
  });

  it("runs a claim's onPress for a tap on it, an unseen claim included", async () => {
    const onPress = jest.fn();
    const Unseen: React.FC = () => {
      useBackdropClaim(true, { opacity: 0, onPress });
      return null;
    };
    render(
      <OverlayBackdropProvider>
        <Unseen />
        <GlobalBackdrop />
      </OverlayBackdropProvider>,
    );

    await userEvent
      .setup()
      .press(screen.getByTestId(kitTestIDs.overlayBackdrop));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('releases when the consumer unmounts (no manual hide call required)', () => {
    const { rerender } = render(
      <OverlayBackdropProvider>
        <DeclarativeConsumer active={true} />
        <GlobalBackdrop />
      </OverlayBackdropProvider>,
    );

    expect(screen.getByTestId(kitTestIDs.overlayBackdrop)).toBeOnTheScreen();

    // Consumer unmounts → effect cleanup → release → backdrop hides.
    rerender(
      <OverlayBackdropProvider>
        <GlobalBackdrop />
      </OverlayBackdropProvider>,
    );

    expect(screen.queryByTestId(kitTestIDs.overlayBackdrop)).toBeNull();
  });

  it('keeps the backdrop active while at least one claim remains', () => {
    const Two: React.FC<{ a: boolean; b: boolean }> = ({ a, b }) => (
      <>
        {!!a && <DeclarativeConsumer active={true} />}
        {!!b && <DeclarativeConsumer active={true} />}
      </>
    );

    const { rerender } = render(
      <OverlayBackdropProvider>
        <Two a={true} b={true} />
        <GlobalBackdrop />
      </OverlayBackdropProvider>,
    );

    expect(screen.getByTestId(kitTestIDs.overlayBackdrop)).toBeOnTheScreen();

    // Drop one claim — still one left.
    rerender(
      <OverlayBackdropProvider>
        <Two a={false} b={true} />
        <GlobalBackdrop />
      </OverlayBackdropProvider>,
    );
    expect(screen.getByTestId(kitTestIDs.overlayBackdrop)).toBeOnTheScreen();

    // Drop the second — backdrop hides.
    rerender(
      <OverlayBackdropProvider>
        <Two a={false} b={false} />
        <GlobalBackdrop />
      </OverlayBackdropProvider>,
    );
    expect(screen.queryByTestId(kitTestIDs.overlayBackdrop)).toBeNull();
  });

  it('does not subscribe to navigation state changes', () => {
    // A `navigationRef` listener that force-cleared all slots on every
    // navigation state change breaks the AddToPantrySheet → BarcodeStack →
    // back flow: the slot is released on push into Barcode, the sheet stays
    // at index 0, and on return the sheet is visible with no dim layer
    // because the hook's slotIdRef is still held but no slot exists. The
    // imperative onChange-driven claim/release model, plus the hook's
    // defensive unmount cleanup, covers what such a listener would — so
    // there must be none.
    render(
      <OverlayBackdropProvider>
        <DeclarativeConsumer active={true} />
        <GlobalBackdrop />
      </OverlayBackdropProvider>,
    );

    expect(mockListeners.state?.length ?? 0).toBe(0);

    // Firing the (non-existent) listener is a no-op; the backdrop stays
    // active because the consumer is still mounted.
    act(() => {
      fireNavState();
    });
    expect(screen.getByTestId(kitTestIDs.overlayBackdrop)).toBeOnTheScreen();
  });

  it('handles mixed static + dynamic claims simultaneously', () => {
    // The provider supports two claim paths: static (number → provider
    // animates internal SV) and dynamic (caller supplies a SharedValue
    // that's externally driven, e.g. from a sheet's animatedIndex).
    // This test exercises both paths active at the same time — the
    // failure mode is that the slot bookkeeping might treat them
    // differently or fail to track both.
    const externalSV = makeMutable(0.3);

    let staticId: string | null = null;
    let dynamicId: string | null = null;
    let releaseRef: ((id: string) => void) | null = null;
    let staticOnPressFired = false;
    let dynamicOnPressFired = false;

    const MixedConsumer: React.FC = () => {
      const { claim, release } = useOverlayBackdropOptional();
      useEffect(() => {
        releaseRef = release;
        staticId = claim({
          opacity: 0.5,
          onPress: () => {
            staticOnPressFired = true;
          },
        });
        dynamicId = claim({
          opacity: externalSV,
          onPress: () => {
            dynamicOnPressFired = true;
          },
        });
      }, [claim, release]);
      return null;
    };

    render(
      <OverlayBackdropProvider>
        <MixedConsumer />
        <GlobalBackdrop />
      </OverlayBackdropProvider>,
    );

    // Both claims should be active — backdrop is interactive.
    expect(screen.getByTestId(kitTestIDs.overlayBackdrop)).toBeOnTheScreen();
    expect(staticId).not.toBeNull();
    expect(dynamicId).not.toBeNull();
    expect(staticId).not.toBe(dynamicId);

    // Drop the static claim — dynamic remains, backdrop stays active.
    act(() => {
      releaseRef?.(staticId!);
    });
    expect(screen.getByTestId(kitTestIDs.overlayBackdrop)).toBeOnTheScreen();

    // Drop the dynamic claim too — backdrop hides.
    act(() => {
      releaseRef?.(dynamicId!);
    });
    expect(screen.queryByTestId(kitTestIDs.overlayBackdrop)).toBeNull();

    // Sanity: silenced unused-var warnings — these would assert onPress
    // routing if we wired Pressable taps, but tap dispatch through the
    // animated backdrop View isn't reliable in test-renderer. The mixed-
    // path slot bookkeeping is what we actually care about here.
    expect(staticOnPressFired).toBe(false);
    expect(dynamicOnPressFired).toBe(false);
  });

  it('removes an external-SV slot when released before slotsRef syncs (fast claim→release race)', () => {
    // Repro for the "navigate away before it settles" leak: a sheet/tray
    // claims the backdrop, then is torn down so fast that `release` runs in
    // the SAME synchronous tick as `claim` — before the provider's
    // post-commit effect has synced `slotsRef`. The old `release` looked the
    // slot up in the stale `slotsRef`, found nothing, and silently returned,
    // stranding the slot (with its frozen non-zero external SV) → permanent
    // dim + hidden tab bar. `removeSlot`'s `setSlots` updater reads
    // authoritative state, so the removal must still go through.
    let claimFn: ((opts?: { opacity: unknown }) => string) | null = null;
    let releaseFn: ((id: string) => void) | null = null;
    const Capture: React.FC = () => {
      const ctx = useOverlayBackdropOptional();
      useEffect(() => {
        claimFn = ctx.claim as typeof claimFn;
        releaseFn = ctx.release;
      }, [ctx]);
      return null;
    };

    // A non-zero external SV models a sheet that unmounted mid-open, leaving
    // its animatedIndex-derived opacity frozen above 0.
    const frozenSV = makeMutable(0.5);

    render(
      <OverlayBackdropProvider>
        <Capture />
        <GlobalBackdrop />
      </OverlayBackdropProvider>,
    );

    // Claim then release in one synchronous act() — slotsRef is still stale
    // (pre-claim) when release runs.
    act(() => {
      const id = claimFn!({ opacity: frozenSV });
      releaseFn!(id);
    });

    expect(screen.queryByTestId(kitTestIDs.overlayBackdrop)).toBeNull();
  });

  it('release is a no-op for unknown ids', () => {
    let releaseFn: ((id: string) => void) | null = null;
    const Capture: React.FC = () => {
      const ctx = useOverlayBackdropOptional();
      useEffect(() => {
        releaseFn = ctx.release;
      }, [ctx]);
      return null;
    };

    render(
      <OverlayBackdropProvider>
        <Capture />
        <GlobalBackdrop />
      </OverlayBackdropProvider>,
    );

    expect(() => releaseFn?.('nonexistent-id')).not.toThrow();
  });
});

describe('overHost', () => {
  type Backdrop = ReturnType<typeof useOverlayBackdropOptional>;
  const CaptureBackdrop: React.FC<{ onReady: (b: Backdrop) => void }> = ({
    onReady,
  }) => {
    const backdrop = useOverlayBackdropOptional();
    useEffect(() => onReady(backdrop), [backdrop, onReady]);
    return null;
  };

  const renderBackdrop = (): Backdrop => {
    let captured: Backdrop | undefined;
    render(
      <OverlayBackdropProvider>
        <CaptureBackdrop
          onReady={b => {
            captured = b;
          }}
        />
      </OverlayBackdropProvider>,
    );
    if (!captured) throw new Error('backdrop context not captured');
    return captured;
  };

  const claimOver = (backdrop: Backdrop, external = true) => {
    const overHost = makeMutable(false);
    let id = '';
    act(() => {
      id = backdrop.claim({
        opacity: external ? makeMutable(0.5) : 0.5,
        overHost,
      });
    });
    return { id, overHost };
  };

  it('marks a claim made while another is live, and only that one', () => {
    const backdrop = renderBackdrop();

    const host = claimOver(backdrop);
    const pushed = claimOver(backdrop);

    expect(host.overHost.get()).toBe(false);
    expect(pushed.overHost.get()).toBe(true);
  });

  it('opens over nothing once every earlier claim is released', () => {
    const backdrop = renderBackdrop();

    const host = claimOver(backdrop);
    act(() => backdrop.release(host.id));

    expect(claimOver(backdrop).overHost.get()).toBe(false);
  });

  it('treats a released claim still fading out as no host', () => {
    const backdrop = renderBackdrop();

    // A provider-owned claim keeps its slot through the fade-out.
    const tray = claimOver(backdrop, false);
    act(() => backdrop.release(tray.id));

    expect(claimOver(backdrop).overHost.get()).toBe(false);
  });
});

describe('BackdropCoveredView', () => {
  const App: React.FC<{ sheetOpen: boolean }> = ({ sheetOpen }) => (
    <OverlayBackdropProvider>
      <BackdropCoveredView>
        <Text>Screen behind</Text>
      </BackdropCoveredView>
      {!!sheetOpen && <DeclarativeConsumer active={true} />}
    </OverlayBackdropProvider>
  );

  it('leaves the screen to screen readers while nothing covers it', () => {
    render(<App sheetOpen={false} />);
    expect(screen.getByText('Screen behind')).toBeTruthy();
  });

  it('hides the screen from screen readers while a sheet covers it', () => {
    const { rerender } = render(<App sheetOpen={false} />);

    rerender(<App sheetOpen={true} />);
    expect(screen.queryByText('Screen behind')).toBeNull();
    expect(
      screen.getByText('Screen behind', { includeHiddenElements: true }),
    ).toBeTruthy();
    expect(screen.getByText('declarative')).toBeTruthy();

    rerender(<App sheetOpen={false} />);
    expect(screen.getByText('Screen behind')).toBeTruthy();
  });
});

describe('GlobalBackdrop', () => {
  it('renders nothing when used outside provider', () => {
    const { toJSON } = render(<GlobalBackdrop />);
    expect(toJSON()).toBeNull();
  });

  // A press target the size of the screen stays in the accessibility tree even
  // when it takes no touches, so with nothing open there is none.
  it('leaves no press target with nothing open', () => {
    render(
      <OverlayBackdropProvider>
        <GlobalBackdrop />
      </OverlayBackdropProvider>,
    );
    expect(
      screen.queryByTestId(kitTestIDs.overlayBackdrop, {
        includeHiddenElements: true,
      }),
    ).toBeNull();
  });
});
