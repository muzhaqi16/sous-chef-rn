import React from 'react';

import type { StaticScreenProps } from '@react-navigation/native';
import { PantryItemForm } from '#features/pantry/components/form/PantryItemForm';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { HeldDataGate } from '#components/templates/HeldDataGate';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { useTranslation } from '#i18n';

type PantryItemScreenParams = {
  itemId: string;
};

/**
 * Edits one pantry item; `itemId` is always present (both callers of
 * `toPantryItem` pass one). Adding goes through `AddToPantrySheet`.
 */
const PantryItemScreenContent: React.FC<
  StaticScreenProps<PantryItemScreenParams>
> = ({ route }) => {
  const { goBack } = useAppNavigation();

  return <PantryItemForm itemId={route.params.itemId} onSuccess={goBack} />;
};

export const PantryItemScreen: typeof PantryItemScreenContent = props => {
  const { t } = useTranslation();
  const { goBack } = useAppNavigation();
  return (
    <HeldDataGate
      header={{ title: t('itemForm.editTitle'), back: goBack }}
      testID={pantryTestIDs.editItemModal}
    >
      <PantryItemScreenContent {...props} />
    </HeldDataGate>
  );
};
