import { useEffect, useEffectEvent, useState } from 'react';
import {
  pantryItemsNow,
  usePantryItems,
} from '#entities/pantryItem/pantryItemData';
import { heldLinesToBuy } from '#entities/shoppingList/shoppingListData';
import { useUnitIndex } from '#entities/unit/unitData';
import { afterCheck } from '#features/mealPlan/domain/checkedFood';
import { stacksToCheck } from '#features/mealPlan/domain/deriveShoppingListFromMealPlan';
import {
  withFoodFound,
  withFoodPutAway,
  withFoodStillListed,
  type FoodToConfirm,
} from '#features/mealPlan/domain/madeList';
import {
  heldMealPlan,
  heldPlanMeals,
} from '#features/mealPlan/offline/useRowMealPlans';
import {
  madeListNow,
  noteCheckOffered,
  updateMadeList,
  useMadeList,
} from '#features/mealPlan/store/madeLists';
import { whyListedText } from '#features/mealPlan/utils/heldFoodText';
import { usePantryPermissions } from '#features/pantry/hooks/usePantryPermissions';
import { useCheckedListLines } from '#features/shoppingList/hooks/useCheckedListLines';
import { useShoppingListDetails } from '#features/shoppingList/hooks/useShoppingListDetails';
import { useShoppingListPermissions } from '#features/shoppingList/hooks/useShoppingListPermissions';
import { useToday } from '#hooks/app/useToday';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';
import { useTranslation } from '#i18n';
import { Telemetry } from '#services/telemetry';
import { toastService } from '#services/toastService';
import {
  useIsApiUnavailable,
  useSelectedPantryId,
  useUserId,
} from '#store/useAppStore';

/** The most stacks one check asks about. */
const STACKS_PER_ROUND = 5;

const NO_FOODS: readonly FoodToConfirm[] = [];

interface ListToCheck {
  listId: string | null;
  /** The list's lines still to buy. */
  toBuyIds: readonly string[];
  /** Nothing covers the list, so an offer on it is seen. */
  inView: boolean;
}

/** One opening of the check: its stacks stay as asked while answers land. */
interface Round {
  readonly listId: string;
  readonly pantryItemIds: readonly string[];
}

/**
 * The check of the food a made list may not need, and what an answered round
 * changes on it. None where it could not be answered: the API or the list's
 * pantry is away, or the person may not edit that pantry or the list.
 */
export function useListStockCheck({ listId, toBuyIds, inView }: ListToCheck) {
  const { t } = useTranslation('mealPlan');
  const isEnabled = useFeatureFlag('pantryTrackingFoundation');
  const isApiUnavailable = useIsApiUnavailable();
  const pantryId = useSelectedPantryId();
  const { canEditItems } = usePantryPermissions();
  const userId = useUserId();
  const { shoppingList } = useShoppingListDetails(listId ?? undefined);
  const { canRemoveItems } = useShoppingListPermissions(
    shoppingList,
    userId ?? undefined,
  );
  const today = useToday();
  const units = useUnitIndex();
  const system = useReadingSystem();
  const { takeOff, rewriteNote } = useCheckedListLines();
  const made = useMadeList(listId);
  const [round, setRound] = useState<Round | null>(null);
  const [isOpen, setIsOpen] = useState(false);

  const canAnswer =
    isEnabled &&
    !isApiUnavailable &&
    canEditItems &&
    canRemoveItems &&
    made?.pantryId === pantryId;
  const listed = (canAnswer ? made.inDoubt : NO_FOODS).filter(({ lines }) =>
    lines.some(({ id }) => toBuyIds.includes(id)),
  );
  // A stack used up since has nothing left to ask.
  const held = usePantryItems(listed.flatMap(food => [...stacksToCheck(food)]));
  const askable = new Set(
    held.flatMap(({ id, heldQuantity }) => (heldQuantity > 0 ? [id] : [])),
  );
  const hasAny = (food: FoodToConfirm, ids: ReadonlySet<string>) =>
    [...stacksToCheck(food)].some(id => ids.has(id));
  const foods = listed.filter(food => hasAny(food, askable));
  const count = foods.length;

  const isSeen = inView && count > 0;
  const noteSeen = useEffectEvent((seenListId: string) => {
    if (!noteCheckOffered(seenListId)) return;
    Telemetry.trackEvent('list_stock_check_shown', { foods: count });
  });
  useEffect(() => {
    if (isSeen && listId) noteSeen(listId);
  }, [isSeen, listId]);

  const open = () => {
    if (!listId) return;
    Telemetry.trackEvent('list_stock_check_taken', { foods: count });
    setRound({
      listId,
      pantryItemIds: [...askable].slice(0, STACKS_PER_ROUND),
    });
    setIsOpen(true);
  };

  const notNow = () => {
    if (!listId) return;
    void updateMadeList(listId, kept => kept && withFoodPutAway(kept, foods));
  };

  /** What the recorded answers of a round on `checkedListId` change on it. */
  const applyAnswers = async (
    checkedListId: string,
    recordedIds: ReadonlySet<string>,
  ) => {
    const before = madeListNow(checkedListId)?.inDoubt ?? NO_FOODS;
    const { off, notes, inDoubt } = afterCheck(before, {
      recordedIds,
      pantry: {
        stacks: pantryItemsNow(
          before.flatMap(({ needs }) =>
            needs.flatMap(({ cover }) => cover.stacks.map(({ id }) => id)),
          ),
        ),
        units,
        system,
      },
      mealsOf: id => (heldMealPlan(id) ? heldPlanMeals(id) : null),
      toBuy: heldLinesToBuy(checkedListId),
      today,
      noteOf: why => whyListedText(why, { t, units }),
    });
    // At home as its line leaves the list, and listed again if that is refused.
    void updateMadeList(
      checkedListId,
      kept => kept && withFoodFound(kept, off, inDoubt),
    );
    for (const { lineId, note } of notes) void rewriteNote(lineId, note);
    const isTakenOff =
      off.length === 0 ||
      (await takeOff(
        checkedListId,
        off.map(({ lineId }) => lineId),
      ));
    Telemetry.trackEvent('list_stock_check_saved', {
      foods_checked: before.filter(food => hasAny(food, recordedIds)).length,
      foods_taken_off: isTakenOff ? off.length : 0,
    });
    if (!isTakenOff) {
      void updateMadeList(
        checkedListId,
        kept => kept && withFoodStillListed(kept, off, before),
      );
      return;
    }
    if (off.length > 0) {
      toastService.success(
        t('generateShoppingList.cameOff', { count: off.length }),
      );
    } else {
      toastService.info(t('generateShoppingList.nothingCameOff'));
    }
  };

  return {
    /** The foods it would ask about. */
    count,
    open,
    notNow,
    /** The sheet's props, or null until a round is opened. */
    sheet: round && {
      visible: isOpen,
      pantryItemIds: round.pantryItemIds,
      onDismiss: () => setIsOpen(false),
      onSaved: (recordedIds: readonly string[]) => {
        if (recordedIds.length === 0) return;
        void applyAnswers(round.listId, new Set(recordedIds));
      },
    },
  };
}
