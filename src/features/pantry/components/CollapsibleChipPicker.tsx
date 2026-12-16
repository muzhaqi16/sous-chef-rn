import React, { useState } from 'react';
import { View } from 'react-native';
import { AppPressable } from '#components/atoms/AppPressable';
import { Reveal } from '#components/atoms/Reveal';
import { StyleSheet } from 'react-native-unistyles';
import { commonStyles } from '#styles/commonStyles';

import { Text } from '#components/atoms/Text';
import { ExpandChevron } from '#components/atoms/ExpandChevron';
import { Chip } from '#components/molecules/Chip';

interface CollapsibleChipPickerProps<T extends string> {
  label: string;
  options: Array<{ label: string; value: T }>;
  selectedValue: T;
  onSelect: (value: T) => void;
}

export const CollapsibleChipPicker = <T extends string>({
  label,
  options,
  selectedValue,
  onSelect,
}: CollapsibleChipPickerProps<T>) => {
  const [expanded, setExpanded] = useState(false);

  // Find selected option label for collapsed display
  const selectedLabel = options.find(o => o.value === selectedValue)?.label;

  // Auto-collapse after selecting a different option
  const handleSelect = (value: T) => {
    if (value !== selectedValue) {
      onSelect(value);
      setExpanded(false);
    }
  };

  return (
    <View>
      {/* Collapsed header row */}
      <AppPressable
        style={styles.collapsedRow}
        onPress={() => setExpanded(prev => !prev)}
      >
        <Text role="label" style={commonStyles.bottomSheetSectionLabel}>
          {label}
        </Text>
        <View style={styles.collapsedRight}>
          {selectedLabel ? (
            <Text role="bodyStrong" tone="accent">
              {selectedLabel}
            </Text>
          ) : null}
          <ExpandChevron expanded={expanded} />
        </View>
      </AppPressable>
      {/* Expanded chip grid */}
      <Reveal open={expanded}>
        <View style={[commonStyles.chipGrid, styles.expandedContainer]}>
          {options.map(option => (
            <Chip
              key={option.value}
              label={option.label}
              selected={option.value === selectedValue}
              onPress={() => handleSelect(option.value)}
            />
          ))}
        </View>
      </Reveal>
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  collapsedRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: theme.spacing.sm,
  },
  collapsedRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
  },
  // Inside the Reveal, so the space slides with the chips.
  expandedContainer: {
    paddingTop: theme.spacing.sm,
  },
}));
