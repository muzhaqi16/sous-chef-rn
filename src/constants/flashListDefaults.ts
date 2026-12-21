import { Dimensions } from 'react-native';
import type { FlashListProps } from '@shopify/flash-list';

type FlashListPerformanceProps = Required<
  Pick<
    FlashListProps<unknown>,
    'drawDistance' | 'maxItemsInRecyclePool' | 'onEndReachedThreshold'
  >
>;

type FlashListPreset =
  | 'fullScreen'
  | 'bottomSheet'
  | 'analyticsHeavyFullScreen';

// FlashList keeps the rows in view where they were when its data changes: a
// list whose filters or answers replace its rows turns that off, or it reopens
// partway down. (@shopify/flash-list 2.3.3: on by default; seen on an emulator)
export const MVCP_DISABLED = { disabled: true };

// onEndReachedThreshold: 0.5 fires pagination when the user is half a viewport
// away from the end — early enough to hide network latency, late enough to
// avoid double-fetches on rubber-banding scrolls. The "analyticsHeavy" preset
// uses 0.8 for screens whose next-page render is expensive (Skia charts) and
// benefits from earlier prefetch.
export const FLASHLIST_DEFAULTS: Record<
  FlashListPreset,
  FlashListPerformanceProps
> = {
  fullScreen: {
    drawDistance: Math.round(Dimensions.get('window').height * 2),
    maxItemsInRecyclePool: 15,
    onEndReachedThreshold: 0.5,
  },
  bottomSheet: {
    drawDistance: 250,
    maxItemsInRecyclePool: 12,
    onEndReachedThreshold: 0.5,
  },
  analyticsHeavyFullScreen: {
    drawDistance: Math.round(Dimensions.get('window').height * 2),
    maxItemsInRecyclePool: 15,
    onEndReachedThreshold: 0.8,
  },
};
