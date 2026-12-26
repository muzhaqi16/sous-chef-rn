import React, { useState } from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Icon } from '#components/atoms/Icon';
import { QuickAddButton } from '#components/atoms/QuickAddButton';
import { RowCard } from '#components/atoms/RowCard';
import { RowGroup } from '#components/atoms/RowGroup';
import { Text } from '#components/atoms/Text';
import { ListItem } from '#components/molecules/ListItem';
import { SectionHeaderRow } from '#components/molecules/SectionHeaderRow';
import { Sheet } from '#components/templates/Sheet';
import { SheetHeader } from '#components/templates/SheetHeader';
import { useUnitIndex } from '#entities/unit/unitData';
import {
  linesForLeftOff,
  type LeftOffFood,
} from '#features/mealPlan/domain/deriveShoppingListFromMealPlan';
import {
  withFoodLeftOff,
  withFoodListed,
  type LeftOffGroup,
  type MadeList,
} from '#features/mealPlan/domain/madeList';
import {
  updateMadeList,
  useMadeList,
} from '#features/mealPlan/store/madeLists';
import { leftOffText } from '#features/mealPlan/utils/heldFoodText';
import { useAddShoppingRows } from '#features/shoppingList/hooks/useAddShoppingRows';
import { useTranslation } from '#i18n';
import { toastService } from '#services/toastService';
import { accessibilityLabelOf } from '#utils/accessibilityLabel';
import { generateEntityId } from '#utils/generateEntityId';

interface ListLeftOffProps {
  listId: string;
  /** The list's lines still to buy. */
  toBuyIds: readonly string[];
  /** Why this person cannot add to the list, which a tap on an add says. */
  addDisabledReason?: string;
}

/**
 * The last row of a list made from a plan on this device: the food left off
 * it, while the list still has some of that plan's to buy.
 */
export const ListLeftOff: React.FC<ListLeftOffProps> = ({
  toBuyIds,
  ...list
}) => {
  const made = useMadeList(list.listId);
  const isStillToBuy = made?.lineIds.some(id => toBuyIds.includes(id));
  return made && isStillToBuy ? <LeftOffRow made={made} {...list} /> : null;
};

const LeftOffRow: React.FC<
  Omit<ListLeftOffProps, 'toBuyIds'> & { made: MadeList }
> = ({ listId, addDisabledReason, made }) => {
  const { t } = useTranslation('mealPlan');
  const [isOpen, setIsOpen] = useState(false);
  const { addLines } = useAddShoppingRows();
  const units = useUnitIndex();
  const { atHome, toCheck } = made;
  const foods = [...atHome, ...toCheck];
  const hasFoods = foods.length > 0;

  const addToList = async (food: LeftOffFood, group: LeftOffGroup) => {
    if (addDisabledReason) {
      toastService.info(addDisabledReason);
      return;
    }
    const lines = linesForLeftOff(food, { units, mintId: generateEntityId });
    // Off the sheet at the tap, as its line is on the list, and back if refused.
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

  const counts = [
    ...(atHome.length > 0
      ? [t('generateShoppingList.atHome', { count: atHome.length })]
      : []),
    ...(toCheck.length > 0
      ? [t('generateShoppingList.toCheck', { count: toCheck.length })]
      : []),
  ];

  return (
    <>
      {hasFoods ? (
        <RowCard>
          <ListItem
            title={counts.join(' · ')}
            subtitle={foods.map(({ name }) => name).join(', ')}
            leftIcon="home-outline"
            rightElement={
              <Icon name="chevron-forward" size="sm" tone="textSecondary" />
            }
            onPress={() => setIsOpen(true)}
          />
        </RowCard>
      ) : null}
      <Sheet
        visible={isOpen ? hasFoods : false}
        onDismiss={() => setIsOpen(false)}
        header={
          <SheetHeader
            title={t('generateShoppingList.leftOffTitle')}
            onClose={() => setIsOpen(false)}
          />
        }
        contentContainerStyle={styles.content}
      >
        {made.isPartlyChecked ? (
          <Text role="footnote" tone="secondary">
            {t('generateShoppingList.pantryPartlyChecked')}
          </Text>
        ) : null}
        <LeftOffFoods
          heading={t('generateShoppingList.atHomeHeading')}
          foods={atHome}
          addDisabledReason={addDisabledReason}
          onAdd={food => {
            void addToList(food, 'atHome');
          }}
        />
        <LeftOffFoods
          heading={t('generateShoppingList.toCheckHeading')}
          foods={toCheck}
          addDisabledReason={addDisabledReason}
          onAdd={food => {
            void addToList(food, 'toCheck');
          }}
        />
      </Sheet>
    </>
  );
};

/** One group of the foods left off, each with what is held and needed of it. */
const LeftOffFoods: React.FC<{
  heading: string;
  foods: readonly LeftOffFood[];
  addDisabledReason: string | undefined;
  onAdd: (food: LeftOffFood) => void;
}> = ({ heading, foods, addDisabledReason, onAdd }) => {
  const { t } = useTranslation('mealPlan');
  const units = useUnitIndex();
  if (foods.length === 0) return null;
  return (
    <View>
      <SectionHeaderRow title={heading} />
      <RowGroup>
        {foods.map(food => (
          <RowCard key={food.itemId ?? food.name}>
            <ListItem
              title={food.name}
              subtitle={leftOffText(food, { t, units })}
              subtitleNumberOfLines={2}
              trailingActions={
                <QuickAddButton
                  onPress={() => onAdd(food)}
                  accessibilityLabel={accessibilityLabelOf(
                    t('labels.addNamed', { name: food.name }),
                    addDisabledReason,
                  )}
                />
              }
            />
          </RowCard>
        ))}
      </RowGroup>
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  content: {
    gap: theme.layout.sectionGap,
    paddingBottom: theme.spacing.md,
  },
}));
