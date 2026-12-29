import React from 'react';
import { useTranslation } from '#i18n';
import { SegmentedControl } from '#components/molecules/SegmentedControl';
import type { StorageState } from '#entities/pantryItem/domain/pantryItem';

// Excludes `NONE`: it has no label, so it renders as a blank segment.
const STORAGE_STATES: readonly StorageState[] = [
  'AMBIENT',
  'FROZEN',
  'REFRIGERATED',
];

const USUAL = 'USUAL';
const WITH_USUAL: readonly (StorageState | typeof USUAL)[] = [
  USUAL,
  ...STORAGE_STATES,
];

type StorageStateControlProps = {
  label: string;
  testID?: string;
} & (
  | {
      value: StorageState;
      onChange: (state: StorageState) => void;
      offersUsual?: false;
    }
  /** With one more answer, null: where each product is usually kept. */
  | {
      value: StorageState | null;
      onChange: (state: StorageState | null) => void;
      offersUsual: true;
    }
);

/** Where food is kept: in the dry pantry, the freezer or the fridge. */
export const StorageStateControl: React.FC<
  StorageStateControlProps
> = props => {
  const { t } = useTranslation('catalog');
  const { label, testID } = props;
  const formatLabel = (state: StorageState | typeof USUAL): string => {
    switch (state) {
      case USUAL:
        return t('storageStateControl.usual');
      case 'AMBIENT':
        return t('storageState.AMBIENT');
      case 'REFRIGERATED':
        return t('storageState.REFRIGERATED');
      case 'FROZEN':
        return t('storageState.FROZEN');
      case 'NONE':
        return '';
    }
  };

  if (props.offersUsual) {
    const { value, onChange } = props;
    return (
      <SegmentedControl<StorageState | typeof USUAL>
        label={label}
        options={WITH_USUAL}
        value={value ?? USUAL}
        onChange={state => onChange(state === USUAL ? null : state)}
        formatLabel={formatLabel}
        testID={testID}
      />
    );
  }
  return (
    <SegmentedControl<StorageState>
      label={label}
      options={STORAGE_STATES}
      value={props.value}
      onChange={props.onChange}
      formatLabel={formatLabel}
      testID={testID}
    />
  );
};
