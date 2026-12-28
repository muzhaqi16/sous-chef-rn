import { useEffect, useEffectEvent, useState } from 'react';
import { skipToken, useQuery } from '@apollo/client/react';
import { useSelectedHomeId, useUser } from '#store/useAppStore';
import {
  GETTING_STARTED_HIDDEN,
  GETTING_STARTED_RETIRED,
  stepKey,
} from '#entities/account/domain/tutorialProgress';
import {
  heldTutorialProgress,
  useChangeTutorialProgress,
  useTutorialProgress,
} from '#entities/account/tutorialProgressData';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { featureHintsSuppressed } from '#hooks/settings/useFeatureHint';
import { useIsScreenFocused } from '#hooks/utils/useIsScreenFocused';
import { onTutorialEvent } from '#domain/tutorialEvents';
import { Telemetry } from '#services/telemetry';
import type { GuideItem } from '#domain/guides';
import { usePantryPermissions } from '#features/pantry/hooks/usePantryPermissions';
import { useHomeHasPlannedMeal } from '#entities/mealPlan/mealPlanData';
import { GettingStartedDocument } from './useGettingStarted.generated';

/** The first things worth doing, in the order the card lists them. */
export type GettingStartedItem = GuideItem;

const ITEMS: GettingStartedItem[] = ['stock', 'shop', 'cook', 'plan'];

/** Both put food in the pantry, which some members of a home may not. */
const ADDS_TO_PANTRY: ReadonlySet<GettingStartedItem> = new Set([
  'stock',
  'shop',
]);

/**
 * The release that brought the card: an account older than it already knows
 * the app.
 */
const GETTING_STARTED_SINCE = '2026-11-10T00:00:00Z';

/**
 * Today's Getting started card for a new account. Each item is done from the
 * account's own activity, however it was done, and stays done on the account:
 * the pantry holds something, a bought item was moved to the pantry (seen on a
 * device), a recipe was cooked, a meal is planned. Null while the card is not
 * shown.
 */
export function useGettingStarted({
  pantryItemCount,
}: {
  /** The selected pantry's items, from Today's counts; null until read. */
  pantryItemCount: number | null;
}) {
  const user = useUser();
  const userId = user?.id;
  const flagOn = useFeatureFlag('gettingStarted');
  const { keys } = useTutorialProgress();
  const changeProgress = useChangeTutorialProgress();
  const hidden = keys.has(GETTING_STARTED_HIDDEN);
  const retired = keys.has(GETTING_STARTED_RETIRED);
  const homeId = useSelectedHomeId();
  const isFocused = useIsScreenFocused();
  const { canAddItems } = usePantryPermissions();

  const eligible =
    flagOn &&
    !!user?.createdAt &&
    !featureHintsSuppressed() &&
    Date.parse(user.createdAt) >= Date.parse(GETTING_STARTED_SINCE);
  // Once every item is done the card says so this visit, then retires.
  const [acknowledging, setAcknowledging] = useState(false);
  const showing = acknowledging || (eligible && !hidden && !retired);

  // Asked again each time Today shows, so what was done elsewhere ticks. A
  // failed read leaves each item as the device holds it, never undone.
  const { data, error } = useQuery(
    GettingStartedDocument,
    showing && !acknowledging && isFocused
      ? {
          fetchPolicy: 'cache-and-network',
          nextFetchPolicy: 'cache-first',
        }
      : skipToken,
  );
  useApolloErrorLogger(GettingStartedDocument, error);

  const plannedMeal = useHomeHasPlannedMeal(showing ? homeId : null);
  const doneNow: Record<GettingStartedItem, boolean> = {
    stock: (pantryItemCount ?? 0) > 0,
    shop: false,
    cook: (data?.me?.cookingStats?.totalRecipesCooked ?? 0) > 0,
    plan: plannedMeal,
  };
  const items = ITEMS.filter(id => canAddItems || !ADDS_TO_PANTRY.has(id)).map(
    id => ({ id, done: keys.has(stepKey(id)) || doneNow[id] }),
  );

  // Kept on the account, so a done item never reads as undone offline, and
  // counted as its key is added: the progress held now says which are new.
  const finish = useEffectEvent((done: readonly GettingStartedItem[]) => {
    const { keys: held } = heldTutorialProgress();
    const finished = done.filter(item => !held.has(stepKey(item)));
    if (finished.length === 0) return;
    changeProgress({ add: finished.map(stepKey) });
    for (const item of finished) {
      Telemetry.trackEvent('getting_started_item_done', { item });
    }
  });

  const newlyDone = items
    .filter(item => item.done && !keys.has(stepKey(item.id)))
    .map(item => item.id)
    .join(',');
  useEffect(() => {
    if (!userId || newlyDone === '') return;
    const done = new Set(newlyDone.split(','));
    finish(ITEMS.filter(item => done.has(item)));
  }, [userId, newlyDone]);

  // No server record says an item was put away, and without an account none
  // counts the recipes cooked, so the device notes both.
  useEffect(() => {
    if (!userId || !eligible) return;
    return onTutorialEvent(event => {
      if (event === 'list.movedToPantry') finish(['shop']);
      if (event === 'recipe.cooked') finish(['cook']);
    });
  }, [userId, eligible]);

  // Said once, while Today shows; the next visit finds the card gone.
  const allDone = items.length > 0 && items.every(item => item.done);
  if (showing && allDone && !acknowledging && isFocused) {
    setAcknowledging(true);
  }
  if (acknowledging && !isFocused) setAcknowledging(false);
  useEffect(() => {
    if (acknowledging && userId) {
      changeProgress({ add: [GETTING_STARTED_RETIRED] });
    }
  }, [acknowledging, userId, changeProgress]);

  return {
    card: showing
      ? {
          items,
          doneCount: items.filter(item => item.done).length,
          allDone,
        }
      : null,
    /** Hidden on every device until Replay tips. */
    hide: () => {
      changeProgress({ add: [GETTING_STARTED_HIDDEN] });
    },
  };
}
