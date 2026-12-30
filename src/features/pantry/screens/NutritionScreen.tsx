import React from 'react';
import type { StaticScreenProps } from '@react-navigation/native';
import { NutritionSummary } from '#features/catalog/ui/NutritionSummary';
import { NutritionDetailList } from '#features/pantry/components/NutritionDetailList';
import { SubScreen } from '#components/templates/SubScreen';
import type { NamedItem } from '#domain/items/itemNames';
import type { NutritionFactsValues } from '#domain/nutrition';
import { useTypicalForLabel } from '#hooks/settings/useTypicalForLabel';
import { Text } from '#components/atoms/Text';

type NutritionScreenParams = {
  itemId: string;
  itemName: string;
  nutritionFacts: NutritionFactsValues;
  /** The concept these values are typical of; absent for the item's own. */
  typicalOf?: NamedItem | null;
};

export const NutritionScreen: React.FC<
  StaticScreenProps<NutritionScreenParams>
> = ({ route }) => {
  const typicalForLabel = useTypicalForLabel();
  const { itemName, nutritionFacts, typicalOf } = route.params;

  return (
    <SubScreen title={itemName}>
      {!!typicalOf && (
        <Text role="bodyStrong">{typicalForLabel(typicalOf)}</Text>
      )}
      {/* Macro Summary at top (without navigation). Typical values make no
          health claim for the product. */}
      <NutritionSummary
        nutritionFacts={nutritionFacts}
        showHighlights={!typicalOf}
      />
      <NutritionDetailList nutritionFacts={nutritionFacts} />
    </SubScreen>
  );
};
