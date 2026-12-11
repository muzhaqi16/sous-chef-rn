import React from 'react';
import { useTranslation } from '#i18n';
import { SegmentedControl } from '#components/molecules/SegmentedControl';
import type { StorageState } from '#entities/pantryItem/domain/pantryItem';

// Excludes `NONE`: it has no label, so it renders as a blank segment.
const STORAGE_STATE_OPTIONS: readonly StorageState[] = [
  'AMBIENT',
  'FROZEN',
  'REFRIGERATED',
];

interface StorageStateControlProps {
  value: StorageState;
  onChange: (state: StorageState) => void;
}

export const StorageStateControl: React.FC<StorageStateControlProps> = ({
  value,
  onChange,
}) => {
  const { t } = useTranslation();

  const storageStateLabel: Record<StorageState, string> = {
    AMBIENT: t('labels.storageAmbient'),
    REFRIGERATED: t('storageState.REFRIGERATED'),
    FROZEN: t('labels.storageFrozen'),
    NONE: '',
  };

  return (
    <SegmentedControl
      label={t('moveToPantry.storageType')}
      options={STORAGE_STATE_OPTIONS}
      value={value}
      onChange={onChange}
      formatLabel={state => storageStateLabel[state]}
    />
  );
};
