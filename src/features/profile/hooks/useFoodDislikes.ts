import { useApolloClient } from '@apollo/client/react';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { MAX_DISLIKED_FOODS } from '#entities/dislikedFood/domain/dislikedFood';
import { useDislikedFoods } from '#entities/dislikedFood/dislikedFoodData';
import {
  movedFoodRow,
  newDislikedFoodRow,
} from '#features/profile/offline/dislikedFoodRow';
import {
  removeDietaryRestrictionWrite,
  updateFoodDislikeWrite,
} from '#features/profile/offline/localWrites';
import { heldReadLoading, useFeedStalled } from '#hooks/data/feedState';
import { useCatalogName } from '#hooks/data/useCatalogName';
import { useTranslation } from '#i18n';
import { alertService } from '#services/alertService';
import { useIsApiUnavailable, useUserId } from '#store/useAppStore';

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
  const offline = useIsApiUnavailable();
  const stalled = useFeedStalled();
  const { foods: listed, held } = useDislikedFoods();
  const foods: readonly ShownFood[] = listed.map(food => ({
    id: food.id,
    name: nameOf(food),
  }));
  const unread = heldReadLoading({ held, offline, stalled })
    ? t('dataState.loading')
    : t(offline ? 'dataState.offlineBody' : 'dataState.errorBody');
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
  // One sentence tells either step's refusal, once both have settled.
  const moveFailed = t('dislikedFoods.moveFailed', {
    list: t('dietaryProfile.avoidListTitle'),
  });
  const disliking = useLocalWrite(updateFoodDislikeWrite, {
    fallback: moveFailed,
    present: 'none',
  });
  const noLongerAvoiding = useLocalWrite(removeDietaryRestrictionWrite, {
    fallback: moveFailed,
    removal: true,
    present: 'none',
  });

  const isListed = (id: string) => foods.some(food => food.id === id);
  const isFull = foods.length >= MAX_DISLIKED_FOODS;

  const add = async (food: ShownFood): Promise<void> => {
    if (isListed(food.id) || !userId) return;
    await adding.send(
      { input: { itemId: food.id, isDisliked: true } },
      {
        userId,
        row: newDislikedFoodRow(client.cache, userId, food.id),
        fields: { itemName: food.name },
      },
    );
  };

  /** Adds them all, each settling by itself: the API takes one at a time. */
  const addAll = async (picked: readonly ShownFood[]): Promise<void> => {
    await Promise.all(picked.map(add));
  };

  /**
   * Moves a food avoided by choice here. The restriction goes only behind the
   * dislike, and only while no allergy, so a refusal leaves the food avoided; one
   * listed already is sent too, as its own dislike may yet be refused.
   */
  const moveHere = async (
    food: ShownFood,
    restrictionId: string,
  ): Promise<void> => {
    if (!userId) return;
    if (isFull && !isListed(food.id)) {
      alertService.alert(t('dislikedFoods.title'), listFull);
      return;
    }
    const disliked = disliking.send(
      { input: { itemId: food.id, isDisliked: true } },
      {
        userId,
        row: movedFoodRow(userId, restrictionId),
        fields: { itemName: food.name },
      },
    );
    const removed = await noLongerAvoiding.send(
      { input: { id: restrictionId, expectedSeverity: 'PREFERENCE' } },
      { movedFoodId: food.id },
      {
        ready: async write =>
          (await disliked).status === 'failed' ? null : write,
      },
    );
    if (removed.status === 'failed') {
      alertService.alert(t('labels.error'), moveFailed);
    }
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
    /** Why the foods aren't known yet; null once they are. */
    unread: held ? null : unread,
    /** Why no food can be added; null when one can. */
    fullReason: isFull ? listFull : null,
    /** How many more foods the list holds. */
    room: MAX_DISLIKED_FOODS - foods.length,
    addAll,
    moveHere,
    takeOff,
  };
}
