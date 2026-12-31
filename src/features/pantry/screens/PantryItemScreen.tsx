import React from 'react';

import type { StaticScreenProps } from '@react-navigation/native';
import type { PageName } from '#features/catalog/domain/itemForm';
import { PantryItemForm } from '#features/pantry/components/form/PantryItemForm';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { HeldDataGate } from '#components/templates/HeldDataGate';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { useTranslation } from '#i18n';

type PantryItemScreenParams = {
  itemId: string;
  /** The page of the form to open on; its first when absent. */
  page?: PageName;
};

/**
 * Edits one pantry item; `itemId` is always present (both callers of
 * `toPantryItem` pass one). Adding goes through `AddToPantrySheet`.
 */
const PantryItemScreenContent: React.FC<
  StaticScreenProps<PantryItemScreenParams>
> = ({ route: { params } }) => (
  <PantryItemForm itemId={params.itemId} startsOn={params.page} />
);

export const PantryItemScreen: typeof PantryItemScreenContent = props => {
  const { t } = useTranslation('pantry');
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
