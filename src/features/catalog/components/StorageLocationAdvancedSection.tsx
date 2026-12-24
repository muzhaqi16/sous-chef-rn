import React, { useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { AppPressable } from '#components/atoms/AppPressable';
import { StyleSheet } from 'react-native-unistyles';
import { FormCheckbox } from '#components/molecules/FormCheckbox';
import { FormInput } from '#components/atoms/FormInput';
import { FormSelect } from '#components/molecules/FormSelect';

import { Text } from '#components/atoms/Text';
import { ExpandChevron } from '#components/atoms/ExpandChevron';
import { buildCapacityUnitOptions } from '#features/catalog/components/storageLocationFormConfig';
import { motion } from '#theme/motion';

interface StorageLocationAdvancedSectionProps {
  isClimateControlled: boolean;
  capacity: string;
  /** Why the capacity typed was refused, said on its field. */
  capacityError?: string;
  capacityUnitText: string;
  isDefault: boolean;
  /** False for the current default, which only another location can take. */
  canChangeDefault: boolean;
  onToggleClimateControlled: () => void;
  onCapacityChange: (capacity: string) => void;
  onCapacityUnitChange: (capacityUnitText: string) => void;
  onToggleDefault: () => void;
}

/**
 * Collapsible "Advanced settings" block for {@link StorageLocationForm}:
 * climate-control flag, capacity + unit, and the default toggle. Owns its own
 * expand/collapse state and chevron animation.
 */
export const StorageLocationAdvancedSection: React.FC<
  StorageLocationAdvancedSectionProps
> = ({
  isClimateControlled,
  capacity,
  capacityError,
  capacityUnitText,
  isDefault,
  canChangeDefault,
  onToggleClimateControlled,
  onCapacityChange,
  onCapacityUnitChange,
  onToggleDefault,
}) => {
  const { t } = useTranslation('catalog');
  const [advancedExpanded, setAdvancedExpanded] = useState(false);

  // The header's own padding spaces it from what it reveals.
  return (
    <View>
      <AppPressable
        style={styles.advancedHeader}
        onPress={() => setAdvancedExpanded(shown => !shown)}
      >
        <Text role="label" tone="secondary">
          {t('storageLocationForm.advancedSettings')}
        </Text>
        <ExpandChevron expanded={advancedExpanded} />
      </AppPressable>
      {advancedExpanded ? (
        <Animated.View
          entering={FadeIn.duration(motion.timing.STANDARD)}
          exiting={FadeOut.duration(motion.timing.FAST)}
          style={styles.advancedFields}
        >
          <FormCheckbox
            label={t('storageLocationForm.climateControlled')}
            checked={isClimateControlled}
            onPress={onToggleClimateControlled}
          />

          <View style={styles.capacityRow}>
            <FormInput
              label={t('storageLocationForm.capacity')}
              value={capacity}
              onChangeText={onCapacityChange}
              error={capacityError}
              placeholder={t('storageLocationForm.capacityPlaceholder')}
              keyboardType="decimal-pad"
              containerStyle={styles.capacityInput}
            />
            <FormSelect
              label={t('labels.unit')}
              value={capacityUnitText}
              onValueChange={onCapacityUnitChange}
              options={buildCapacityUnitOptions(t)}
              placeholder={t('storageLocationForm.unitPlaceholder')}
              containerStyle={styles.capacityUnitText}
            />
          </View>

          {canChangeDefault ? (
            <FormCheckbox
              label={t('storageLocationForm.setAsDefault')}
              checked={isDefault}
              onPress={onToggleDefault}
            />
          ) : null}
        </Animated.View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  advancedHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: theme.spacing.md,
    borderTopWidth: theme.borderWidth.hairline,
    borderTopColor: theme.colors.border,
  },
  advancedFields: {
    gap: theme.layout.stackGap,
  },
  capacityRow: {
    flexDirection: 'row',
    gap: theme.spacing.sm,
    alignItems: 'flex-end',
  },
  capacityInput: {
    flex: 1,
  },
  capacityUnitText: {
    flex: 1,
  },
}));
