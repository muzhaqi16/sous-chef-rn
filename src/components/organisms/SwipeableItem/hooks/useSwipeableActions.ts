import type { ComponentRef } from 'react';
import { useLayoutEffect, useRef } from 'react';
import type Swipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import { useRecyclingState } from '@shopify/flash-list';

type SwipeableRef = React.RefObject<ComponentRef<typeof Swipeable> | null>;

interface UseSwipeableActionsProps {
  itemId?: string;
  onSwipeableWillOpen?: (ref: SwipeableRef) => void;
  onSwipeableClose?: () => void;
}

export const useSwipeableActions = ({
  itemId,
  onSwipeableWillOpen,
  onSwipeableClose,
}: UseSwipeableActionsProps) => {
  const swipeableRef = useRef<ComponentRef<typeof Swipeable>>(null);

  const [hasSwipeStarted, setHasSwipeStarted] = useRecyclingState(false, [
    itemId,
  ]);
  // A recycled cell closes the row the last item left open, before paint. Not
  // on mount: `close()` reports `onSwipeableClose` even for a closed row.
  const shownItem = useRef(itemId);
  useLayoutEffect(() => {
    if (shownItem.current === itemId) return;
    shownItem.current = itemId;
    swipeableRef.current?.close();
  }, [itemId]);

  const handleSwipeableWillOpen = () => {
    onSwipeableWillOpen?.(swipeableRef);
  };

  const handleSwipeableClose = () => {
    onSwipeableClose?.();
    setHasSwipeStarted(false);
  };

  const handleSwipeOpenStartDrag = () => {
    setHasSwipeStarted(true);
  };

  return {
    swipeableRef,
    handleSwipeableWillOpen,
    handleSwipeableClose,
    hasSwipeStarted,
    handleSwipeOpenStartDrag,
  };
};
