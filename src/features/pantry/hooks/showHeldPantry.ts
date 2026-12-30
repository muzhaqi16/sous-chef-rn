import { heldHomeOfPantry } from '#entities/home/homeData';
import { selectHomeAndPantry } from '#store/navigationAccessors';

/** Shows `pantryId` in its home; one the device does not hold changes nothing. */
export const showHeldPantry = (pantryId: string): void => {
  const homeId = heldHomeOfPantry(pantryId);
  if (homeId) selectHomeAndPantry(homeId, pantryId);
};
