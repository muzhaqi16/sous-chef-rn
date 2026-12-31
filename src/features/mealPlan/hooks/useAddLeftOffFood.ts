import { useUnitIndex } from '#entities/unit/unitData';
import {
  linesForLeftOff,
  type LeftOffFood,
} from '#features/mealPlan/domain/deriveShoppingListFromMealPlan';
import {
  withFoodLeftOff,
  withFoodListed,
  type LeftOffGroup,
} from '#features/mealPlan/domain/madeList';
import { updateMadeList } from '#features/mealPlan/store/madeLists';
import { useAddShoppingRows } from '#features/shoppingList/hooks/useAddShoppingRows';
import { useTranslation } from '#i18n';
import { toastService } from '#services/toastService';
import { generateEntityId } from '#utils/generateEntityId';

/** Puts a food left off the list made from a plan on that list after all. */
export function useAddLeftOffFood(listId: string) {
  const { t } = useTranslation('mealPlan');
  const { addLines } = useAddShoppingRows();
  const units = useUnitIndex();

  return async (food: LeftOffFood, group: LeftOffGroup): Promise<void> => {
    const lines = linesForLeftOff(food, { units, mintId: generateEntityId });
    // It leaves the foods left off at the tap, and is put back if refused.
    void updateMadeList(
      listId,
      held =>
        held &&
        withFoodListed(
          held,
          food,
          lines.map(({ id }) => id),
        ),
    );
    const refused = await addLines(listId, lines, t('errors.addItemFailed'));
    if (!refused) {
      toastService.success(
        t('generateShoppingList.leftOffAdded', { name: food.name }),
      );
      return;
    }
    void updateMadeList(
      listId,
      held => held && withFoodLeftOff(held, food, group),
    );
    toastService.error(refused.body);
  };
}
