import { useEffect } from 'react';
import { useHomeOfPantry } from '#entities/home/homeData';
import { readFeedAgain } from '#hooks/data/feedState';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useLinkedParam } from '#hooks/navigation/useLinkedId';
import { useIsApiUnavailable } from '#store/useAppStore';
import { showHeldPantry } from '#features/pantry/hooks/showHeldPantry';

/**
 * Shows the pantry a notification names. One in a home just joined is not held
 * yet: it is shown as it arrives, and given up once a read leaves it out or the
 * person leaves the tab.
 * @returns gives it up, for a pantry picked meanwhile.
 */
export function useLinkedPantry(): () => void {
  const { navigation } = useAppNavigation();
  const { id, drop } = useLinkedParam('pantryId');
  const isHeld = useHomeOfPantry(id) !== null;
  const offline = useIsApiUnavailable();

  useEffect(() => {
    if (!id) return;
    const settle = () => {
      showHeldPantry(id);
      drop();
    };
    if (isHeld) {
      settle();
      return;
    }
    const stopListening = navigation.addListener('blur', drop);
    let waiting = !offline;
    if (waiting) {
      // A read that fails settles nothing, so the next one to land does.
      void readFeedAgain().then(({ error }) => {
        if (waiting && !error) settle();
      });
    }
    return () => {
      waiting = false;
      stopListening();
    };
  }, [id, isHeld, offline, drop, navigation]);

  return drop;
}
