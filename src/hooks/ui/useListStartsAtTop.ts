import { useLayoutEffect, useRef, type RefObject } from 'react';
import type { FlashListRef } from '@shopify/flash-list';

type RestartableList<T> = Pick<
  FlashListRef<T>,
  'props' | 'scrollToIndex' | 'scrollToOffset' | 'getFirstItemOffset'
>;

/**
 * Starts a mounted FlashList again at its top when `rowsKey`, which names its
 * rows and their order, changes. By `scrollToIndex`: after `scrollToOffset` the
 * page is blank until the scroll is reported (`docs/ui-layer.md` § Lists).
 */
export function useListStartsAtTop<T>(
  listRef: RefObject<RestartableList<T> | null>,
  rowsKey: string | undefined,
) {
  const shownKeyRef = useRef(rowsKey);

  useLayoutEffect(() => {
    if (shownKeyRef.current === rowsKey) return;
    shownKeyRef.current = rowsKey;
    const list = listRef.current;
    if (!list) return;
    // With no row to go to, `scrollToIndex` leaves the list where it is.
    if (!list.props.data?.length) {
      list.scrollToOffset({ offset: 0, animated: false });
      return;
    }
    // The first row stands below the list's header; the top is above both.
    void list.scrollToIndex({
      index: 0,
      animated: false,
      viewOffset: -list.getFirstItemOffset(),
    });
  }, [listRef, rowsKey]);
}
