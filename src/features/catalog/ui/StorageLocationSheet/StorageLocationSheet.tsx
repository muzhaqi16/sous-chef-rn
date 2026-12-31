import React from 'react';
import { StorageLocationForm } from '#features/catalog/ui/StorageLocationForm';
import type {
  StorageLocationFormValues,
  StorageLocationInitialData,
} from '#features/catalog/utils/storageLocationFormConfig';
import type { StorageType } from '#entities/storageLocation/domain/storageLocation';
import { Sheet } from '#components/templates/Sheet';

interface StorageLocationSheetProps {
  visible: boolean;
  onClose: () => void;
  onSubmit: (data: StorageLocationFormValues) => Promise<boolean | void>;
  initialData?: StorageLocationInitialData | null;
  availableLocations: Array<{
    id: string;
    name: string;
    type: StorageType;
  }>;
  isSubmitting?: boolean;
}

export const StorageLocationSheet: React.FC<StorageLocationSheetProps> = ({
  visible,
  onClose,
  onSubmit,
  initialData,
  availableLocations,
  isSubmitting = false,
}) => (
  // The form owns the bar: its confirm submits the form's own state.
  <Sheet mode="form" visible={visible} onDismiss={onClose} headerFromContent>
    <StorageLocationForm
      initialData={initialData}
      onSubmit={onSubmit}
      onClose={onClose}
      isSubmitting={isSubmitting}
      availableLocations={availableLocations}
    />
  </Sheet>
);
