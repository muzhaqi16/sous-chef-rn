import React from 'react';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import type { PantryJobs } from '#features/pantry/hooks/usePantryJobs';
import { ConsumePantryItemModal } from './ConsumePantryItemModal';
import { RecordWastePantryItemModal } from './RecordWastePantryItemModal';
import { RestockPantryItemModal } from './RestockPantryItemModal';

/** The sheets `usePantryJobs` opens, one at a time, over the list or an item's page. */
export const PantryJobSheets: React.FC<{ jobs: PantryJobs }> = ({
  jobs: {
    consumeModal,
    wasteModal,
    restockModal,
    handleConfirmConsume,
    handleConfirmWaste,
    handleConfirmRestock,
  },
}) => {
  // The compact use sheet ships with the stock check.
  const compactUse = useFeatureFlag('pantryTrackingFoundation');

  return (
    <>
      {consumeModal.visible ? (
        <ConsumePantryItemModal
          compact={compactUse}
          visible
          pantryItemId={consumeModal.itemId}
          onClose={consumeModal.close}
          onConfirm={handleConfirmConsume}
        />
      ) : null}
      {wasteModal.visible ? (
        <RecordWastePantryItemModal
          visible
          pantryItemId={wasteModal.itemId}
          onClose={wasteModal.close}
          onConfirm={handleConfirmWaste}
        />
      ) : null}
      {restockModal.visible ? (
        <RestockPantryItemModal
          visible
          pantryItemId={restockModal.itemId}
          reason={restockModal.reason}
          onClose={restockModal.close}
          onConfirm={handleConfirmRestock}
        />
      ) : null}
    </>
  );
};
