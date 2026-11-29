import { useEffect, useEffectEvent, useRef } from 'react';
import type { LayoutChangeEvent, ScrollViewInstance } from 'react-native';
import {
  scrollTo,
  useAnimatedReaction,
  useAnimatedRef,
  useScrollOffset,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import type { ScrollMetrics } from '#hooks/ui/useScrollEdgeFades';
import { SCROLL_SLIDE } from '#constants/animations';
import { motion } from '#theme/motion';

interface ItemLayout {
  x: number;
  width: number;
}

interface UseCenterActiveItemParams<K> {
  /** The currently selected item's key — centering re-runs when it changes. */
  activeKey: K;
  /**
   * Live viewport/content widths, shared with `useScrollEdgeFades` so the same
   * numbers aren't measured twice.
   */
  metrics: React.RefObject<ScrollMetrics>;
}

/**
 * Where the strip rests for an item: centred, clamped so the first and last
 * items stay at their ends. Null until the item and the viewport are measured.
 */
function restingOffset(
  pos: ItemLayout | undefined,
  { viewportW, contentW }: ScrollMetrics,
): number | null {
  if (!pos || viewportW <= 0) return null;
  const centered = Math.max(0, pos.x - viewportW / 2 + pos.width / 2);
  const maxScroll = contentW > 0 ? Math.max(0, contentW - viewportW) : centered;
  return Math.min(centered, maxScroll);
}

/** A glide's length: grows with distance, clamped so a far jump eases in. */
function glideDuration(distance: number): number {
  'worklet';
  return Math.min(
    SCROLL_SLIDE.MAX_MS,
    Math.max(SCROLL_SLIDE.MIN_MS, distance * SCROLL_SLIDE.MS_PER_PX),
  );
}

/**
 * Centers a horizontal scroller's active item: instantly on first paint, glided
 * afterwards. Wire `animatedRef` and `onItemLayout`.
 */
export function useCenterActiveItem<K>({
  activeKey,
  metrics,
}: UseCenterActiveItemParams<K>) {
  const itemLayouts = useRef<Map<unknown, ItemLayout>>(new Map());

  const animatedRef = useAnimatedRef<ScrollViewInstance>();
  // The strip's real offset, on the UI thread: the JS copy lags it while the
  // strip moves, and a glide started from that copy jumps back first.
  const scrollOffset = useScrollOffset(animatedRef);
  // Where the strip rests for the active item; null until it is measured.
  const resting = useSharedValue<number | null>(null);
  const position = useSharedValue(0);
  const gliding = useSharedValue(false);

  // On the UI thread, where the strip's position is known: the first placement
  // is instant (no visible scroll on appear), a glide under way bends toward
  // the new place, and a strip at rest glides from wherever it is, scrolled by
  // hand or not.
  useAnimatedReaction(
    () => resting.get(),
    (dest, previous) => {
      if (dest === null || dest === previous) return;
      if (previous === null) {
        position.set(dest);
        return;
      }
      if (!gliding.get()) position.set(scrollOffset.get());
      gliding.set(true);
      position.set(
        withTiming(
          dest,
          {
            duration: glideDuration(Math.abs(dest - position.get())),
            easing: motion.easing.decelerate,
          },
          finished => {
            if (finished) gliding.set(false);
          },
        ),
      );
    },
  );
  // Nothing scrolls before the first placement, so the strip is never pulled
  // to 0 before it is measured.
  useAnimatedReaction(
    () => (resting.get() === null ? null : position.get()),
    x => {
      if (x !== null) scrollTo(animatedRef, x, 0, false);
    },
  );

  const placeActive = (): boolean => {
    const dest = restingOffset(
      itemLayouts.current.get(activeKey),
      metrics.current,
    );
    if (dest === null) return false;
    resting.set(dest);
    return true;
  };

  // Reads the latest layouts without being what re-runs the effect: the
  // selection changing is (React's "Separating Events from Effects").
  const onSelectionCommitted = useEffectEvent(() => placeActive());

  useEffect(() => {
    let cancelled = false;
    let rafId: number | null = null;
    // After the commit that changed the selection, once its items are laid
    // out; retried briefly while they measure.
    const tryPlace = (attempt: number) => {
      if (cancelled || onSelectionCommitted()) return;
      if (attempt < 5) {
        rafId = requestAnimationFrame(() => tryPlace(attempt + 1));
      }
    };
    rafId = requestAnimationFrame(() => tryPlace(0));
    return () => {
      cancelled = true;
      if (rafId != null) cancelAnimationFrame(rafId);
    };
  }, [activeKey]);

  const onItemLayout = (key: K, e: LayoutChangeEvent) => {
    const { x, width } = e.nativeEvent.layout;
    itemLayouts.current.set(key, { x, width });
    // The active item measured for the first time, or resizing as its
    // selection animates (a chip's check opening): follow its centre.
    if (key === activeKey) placeActive();
  };

  return {
    animatedRef,
    onItemLayout,
  };
}
