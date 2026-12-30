import { useApolloClient } from '@apollo/client/react';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { MAX_DISLIKED_FOODS } from '#entities/dislikedFood/domain/dislikedFood';
import { useDislikedFoods } from '#entities/dislikedFood/dislikedFoodData';
import { newDislikedFoodRow } from '#features/profile/offline/dislikedFoodRow';
import { updateFoodDislikeWrite } from '#features/profile/offline/localWrites';
import { useCatalogName } from '#hooks/data/useCatalogName';
import { useTranslation } from '#i18n';
import { useUserId } from '#store/useAppStore';

/** A food as a list shows it: by its name in the app's language. */
interface ShownFood {
  readonly id: string;
  readonly name: string;
}

/**
 * The foods the person doesn't like, and their writes. Each shows on the list
 * at once and is told here when refused; it resolves whether it stands.
 */
export function useFoodDislikes() {
  const { t } = useTranslation('profile');
  const client = useApolloClient();
  const userId = useUserId();
  const nameOf = useCatalogName();
  const foods: readonly ShownFood[] = useDislikedFoods().map(food => ({
    id: food.id,
    name: nameOf(food),
  }));
  const listFull = t('dislikedFoods.full', { max: MAX_DISLIKED_FOODS });
  const adding = useLocalWrite(updateFoodDislikeWrite, {
    fallback: t('dietaryProfile.addFoodFailed'),
    // The API refuses a product and a private item by the same code, and the
    // picker offers neither.
    copy: {
      VALIDATION_FAILED: { title: t('labels.error'), body: listFull },
      NOT_FOUND: {
        title: t('labels.error'),
        body: t('dislikedFoods.foodGone'),
      },
    },
  });
  const takingOff = useLocalWrite(updateFoodDislikeWrite, {
    fallback: t('dislikedFoods.removeFailed'),
  });

  const add = async ({ id, name }: ShownFood): Promise<boolean> => {
    if (foods.some(food => food.id === id)) return true;
    if (!userId) return false;
    const settled = await adding.send(
      { input: { itemId: id, isDisliked: true } },
      {
        userId,
        row: newDislikedFoodRow(client.cache, userId, id),
        fields: { itemName: name },
      },
    );
    return settled.status !== 'failed';
  };

  const takeOff = async ({ id, name }: ShownFood): Promise<boolean> => {
    if (!userId) return false;
    const settled = await takingOff.send(
      { input: { itemId: id, isDisliked: false } },
      { userId, fields: { itemName: name } },
    );
    return settled.status !== 'failed';
  };

  return {
    /** Oldest first. */
    foods,
    /** Why no food can be added; null when one can. */
    fullReason: foods.length >= MAX_DISLIKED_FOODS ? listFull : null,
    add,
    takeOff,
  };
}
