import React from 'react';
import { DetailLine } from '#features/shoppingList/components/DetailLine';
import { StorePickLine } from '#features/shoppingList/components/StorePickLine';
import type { PurchaseStore } from '#entities/shoppingList/domain/purchase';
import { useTranslation } from '#i18n';

interface BoughtAtLineProps {
  store: PurchaseStore | null;
  /** The household whose usual stores the field lists first. */
  homeId: string | null;
  /** Whether the person may say it was bought at another. */
  canChange: boolean;
  onPick: (store: PurchaseStore) => void;
  testID: string;
  fieldTestID: string;
}

/** Where something was bought, opening the field to pick another where it may change. */
export const BoughtAtLine: React.FC<BoughtAtLineProps> = ({
  store,
  homeId,
  canChange,
  onPick,
  testID,
  fieldTestID,
}) => {
  const { t } = useTranslation('shoppingList');
  const text = store
    ? t('shoppingListScreens.boughtAt', { store: store.name })
    : t('shoppingListScreens.addBoughtAt');

  return canChange ? (
    <StorePickLine
      storeName={store?.name ?? null}
      homeId={homeId}
      onPick={onPick}
      testID={testID}
      fieldTestID={fieldTestID}
    >
      {text}
    </StorePickLine>
  ) : (
    <DetailLine icon="storefront-outline" testID={testID}>
      {text}
    </DetailLine>
  );
};
