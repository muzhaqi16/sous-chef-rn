import React from 'react';
import {
  StorageLocationForm,
  type StorageLocationFormValues,
} from '#features/catalog/ui/StorageLocationForm';
import type { StorageState } from '#entities/pantryItem/domain/pantryItem';
import type { StorageType } from '#entities/storageLocation/domain/storageLocation';
import { Sheet } from '#components/templates/Sheet';

/** The location the sheet edits, as far as its form reads it. */
export interface StorageLocationInitialData {
  readonly id: string;
  readonly name: string;
  readonly type: StorageType;
  readonly capacity?: number | null;
  readonly capacityUnitText?: string | null;
  readonly color?: string | null;
  readonly description?: string | null;
  readonly isClimateControlled?: boolean;
  readonly isDefault?: boolean;
  readonly parentLocationId?: string | null;
  readonly storageState?: StorageState | null;
}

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
