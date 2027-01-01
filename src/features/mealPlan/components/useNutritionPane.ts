import { useWindowDimensions } from 'react-native';
import { COMPACT_HEIGHT } from '#constants/layout';
import { useTextScale } from '#hooks/ui/useTextEnlarged';
import { useNutritionBesideMeals } from '#store/displaySettings';
import { useUsesWithoutAccount } from '#store/useAppStore';

/** A day's meals as wide as a phone shows them, and the nutrition beside them. */
const PANES = 360 + 280;
/** The page's gutters and the gap between the two. */
const SPACES = 56;

/**
 * Whether a day's nutrition can stand beside its meals: in a window with a
 * tablet's room, which a phone on its side is too short for and large text needs
 * more of. Without an account there are no figures to stand there. It is open
 * until the person folds it.
 */
export const useNutritionPane = (): { hasRoom: boolean; isOpen: boolean } => {
  const { width, height } = useWindowDimensions();
  const panes = PANES * Math.max(1, useTextScale());
  const withoutAccount = useUsesWithoutAccount();
  const shown = useNutritionBesideMeals();
  const hasRoom =
    !withoutAccount && width >= SPACES + panes && height >= COMPACT_HEIGHT;
  return { hasRoom, isOpen: hasRoom && shown };
};
