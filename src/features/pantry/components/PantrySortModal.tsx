import { pantryTestIDs } from '#features/pantry/testIDs';
import React from 'react';
import { View } from 'react-native';
import { useTranslation, type TranslationKey } from '#i18n';
import { Text } from '#components/atoms/Text';
import { StyleSheet } from 'react-native-unistyles';
import { Sheet } from '#components/templates/Sheet';
import { RadioRow } from '#components/molecules/RadioRow';
import { SegmentedControl } from '#components/molecules/SegmentedControl';
import type { SortOption, SortDirection } from './pantryDisplay/types';
import {
  PantrySortOption,
  PantrySortDirection,
} from '#features/pantry/domain/pantrySort';

interface PantrySortModalProps {
  visible: boolean;
  sortOption: SortOption;
  sortDirection: SortDirection;
  onSelect: (option: SortOption) => void;
  onSelectDirection: (direction: SortDirection) => void;
  onClose: () => void;
}

/** Each field's label, and what each direction means for it. */
const SORT_OPTIONS: ReadonlyArray<{
  key: SortOption;
  labelKey: TranslationKey<'pantry'>;
  directionKeys: Readonly<Record<SortDirection, TranslationKey<'pantry'>>>;
}> = [
  {
    key: PantrySortOption.NAME,
    labelKey: 'pantrySort.sortName',
    directionKeys: {
      [PantrySortDirection.ASC]: 'pantrySort.nameAsc',
      [PantrySortDirection.DESC]: 'pantrySort.nameDesc',
    },
  },
  {
    key: PantrySortOption.EXPIRY,
    labelKey: 'pantrySort.sortExpiryDate',
    directionKeys: {
      [PantrySortDirection.ASC]: 'pantrySort.expiryAsc',
      [PantrySortDirection.DESC]: 'pantrySort.expiryDesc',
    },
  },
  {
    key: PantrySortOption.QUANTITY,
    labelKey: 'labels.quantity',
    directionKeys: {
      [PantrySortDirection.ASC]: 'pantrySort.quantityAsc',
      [PantrySortDirection.DESC]: 'pantrySort.quantityDesc',
    },
  },
  {
    key: PantrySortOption.RECENT,
    labelKey: 'pantrySort.sortRecentlyAdded',
    directionKeys: {
      [PantrySortDirection.ASC]: 'pantrySort.recentAsc',
      [PantrySortDirection.DESC]: 'pantrySort.recentDesc',
    },
  },
];

const DIRECTIONS: readonly SortDirection[] = [
  PantrySortDirection.ASC,
  PantrySortDirection.DESC,
];

/** The label of a sort option, for a control that names the active sort. */
export const sortOptionLabelKey = (
  option: SortOption,
): TranslationKey<'pantry'> =>
  SORT_OPTIONS.find(entry => entry.key === option)?.labelKey ??
  'pantrySort.sortName';

export const PantrySortModal: React.FC<PantrySortModalProps> = ({
  visible,
  sortOption,
  sortDirection,
  onSelect,
  onSelectDirection,
  onClose,
}) => {
  const { t } = useTranslation('pantry');
  const directionKeys = SORT_OPTIONS.find(
    option => option.key === sortOption,
  )?.directionKeys;

  return (
    <Sheet visible={visible} onDismiss={onClose} title={t('pantrySort.title')}>
      <View testID={pantryTestIDs.sortModal} style={styles.content}>
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel={t('pantrySort.title')}
        >
          {SORT_OPTIONS.map(option => (
            <RadioRow
              key={option.key}
              // Derived from the option key, so a new sort option is reachable
              // from a test the moment it is added.
              testID={pantryTestIDs.sortOption(option.key)}
              selected={sortOption === option.key}
              onPress={() => onSelect(option.key)}
              style={styles.sortOption}
            >
              <Text role="body" style={styles.sortOptionLabel}>
                {t(option.labelKey)}
              </Text>
            </RadioRow>
          ))}
        </View>
        {directionKeys ? (
          <SegmentedControl
            label={t('pantrySort.direction')}
            options={DIRECTIONS}
            value={sortDirection}
            onChange={onSelectDirection}
            formatLabel={direction => t(directionKeys[direction])}
            testID={pantryTestIDs.sortDirection}
          />
        ) : null}
      </View>
    </Sheet>
  );
};

PantrySortModal.displayName = 'PantrySortModal';

const styles = StyleSheet.create(theme => ({
  content: {
    gap: theme.layout.stackGap,
  },
  sortOption: {
    minHeight: theme.sizes.touchTarget.md,
    paddingVertical: theme.spacing.sm,
    gap: theme.spacing.md,
  },
  sortOptionLabel: {
    flex: 1,
  },
}));
