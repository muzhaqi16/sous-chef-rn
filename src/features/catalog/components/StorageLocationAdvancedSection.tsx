import React, { useState } from 'react';
import { View } from 'react-native';
import { useController, type Control } from 'react-hook-form';
import { useTranslation } from '#i18n';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { AppPressable } from '#components/atoms/AppPressable';
import { StyleSheet } from 'react-native-unistyles';
import { FormCheckbox } from '#components/molecules/FormCheckbox';
import { FieldRow } from '#components/atoms/FieldRow';
import { FormInput } from '#components/atoms/FormInput';
import { FormSelect } from '#components/molecules/FormSelect';

import { Text } from '#components/atoms/Text';
import { ExpandChevron } from '#components/atoms/ExpandChevron';
import {
  buildCapacityUnitOptions,
  type StorageLocationFields,
} from '#features/catalog/components/storageLocationFormConfig';
import { motion } from '#theme/motion';

interface StorageLocationAdvancedSectionProps {
  control: Control<StorageLocationFields>;
  isClimateControlled: boolean;
  capacityUnitText: string;
  isDefault: boolean;
  /** False for the current default, which only another location can take. */
  canChangeDefault: boolean;
  onToggleClimateControlled: () => void;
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
  control,
  isClimateControlled,
  capacityUnitText,
  isDefault,
  canChangeDefault,
  onToggleClimateControlled,
  onCapacityUnitChange,
  onToggleDefault,
}) => {
  const { t } = useTranslation('catalog');
  const [advancedExpanded, setAdvancedExpanded] = useState(false);
  const {
    field: { ref: capacityRef, ...capacityField },
    fieldState: capacityState,
  } = useController({ control, name: 'capacity' });
  // A refused capacity opens the section it is in, which stays open as the
  // field is corrected.
  if (capacityState.invalid && !advancedExpanded) setAdvancedExpanded(true);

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

          <FieldRow>
            <FormInput
              label={t('storageLocationForm.capacity')}
              ref={capacityRef}
              value={capacityField.value}
              onChangeText={capacityField.onChange}
              error={capacityState.error?.message}
              placeholder={t('storageLocationForm.capacityPlaceholder')}
              keyboardType="decimal-pad"
            />
            <FormSelect
              label={t('labels.unit')}
              value={capacityUnitText}
              onValueChange={onCapacityUnitChange}
              options={buildCapacityUnitOptions(t)}
              placeholder={t('storageLocationForm.unitPlaceholder')}
            />
          </FieldRow>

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
}));
