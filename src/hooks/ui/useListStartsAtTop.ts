import { useLayoutEffect, useRef, type RefObject } from 'react';
import type { FlashListRef } from '@shopify/flash-list';

type RestartableList<T> = Pick<
  FlashListRef<T>,
  'props' | 'scrollToIndex' | 'scrollToOffset' | 'getFirstItemOffset'
>;

/**
 * Starts a mounted FlashList again at its top when `rowsKey` changes: a key
 * names which rows it shows and in what order, so under another one the kept
 * offset would land on an arbitrary slice.
 *
 * `scrollToIndex` draws the first rows before it scrolls to them, and a layout
 * effect does it before the new rows paint, so they replace the old ones in one
 * frame. After `scrollToOffset` FlashList draws them only once the scroll is
 * reported, and the page is blank until then (`docs/ui-layer.md` § Lists).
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
