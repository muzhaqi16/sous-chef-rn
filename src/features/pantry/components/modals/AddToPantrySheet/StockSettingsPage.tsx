import React from 'react';
import { Controller, type Control } from 'react-hook-form';
import { View } from 'react-native';
import { useTranslation } from '#i18n';

import { StyleSheet } from 'react-native-unistyles';
import { detailsPageBaseStyles } from './detailsPageStyles';
import { BottomSheetFormScrollView } from '#components/atoms/BottomSheetFormScrollView';
import { DropdownStack } from '#components/atoms/DropdownStack';
import { FormInput } from '#components/atoms/FormInput';
import { StoreAutocompleteField } from '#features/catalog/ui/autocomplete/StoreAutocompleteField';
import { SegmentedControl } from '#components/molecules/SegmentedControl';
import { Text } from '#components/atoms/Text';
import {
  ACQUISITION_METHOD_OPTIONS,
  acquisitionMethodLabelKey,
  type OfferedAcquisitionMethod,
} from '#features/pantry/utils/itemEnumLabels';
import { labelInUnit, type ShownUnit } from '#utils/formatQuantity';
import { localizeNumericHint } from '#utils/formatters/number';
import { SectionHeader } from '#components/atoms/SectionHeader';
import type { AddPantryItemFormData } from '#features/pantry/types';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';
import { useUsesWithoutAccount } from '#store/useAppStore';

export interface StockSettingsPageProps {
  /** The levels and the cost hand their `ref` over, so a failed submit focuses the first in error. */
  control: Control<AddPantryItemFormData>;
  /** Writes the alert level, which the stock-up level is held to. */
  onAlertLevelChange: (typed: string) => void;
  /** The unit both levels are in: the one the amount is counted in. */
  levelUnit: ShownUnit | null;
  storeName: string;
  setStoreName: (value: string) => void;
  handleStoreSelected: (
    storeId: string | null,
    storeName: string | null,
  ) => void;
  acquisitionMethod: OfferedAcquisitionMethod;
  setAcquisitionMethod: (value: OfferedAcquisitionMethod) => void;
  insets: { bottom: number };
}

export const StockSettingsPage: React.FC<StockSettingsPageProps> = ({
  control,
  onAlertLevelChange,
  levelUnit,
  storeName,
  setStoreName,
  handleStoreSelected,
  acquisitionMethod,
  setAcquisitionMethod,
  insets,
}) => {
  const { t } = useTranslation('pantry');
  const withoutAccount = useUsesWithoutAccount();
  const asksCost = useBudgetAndPricesEnabled();
  const formatMethodLabel = (value: OfferedAcquisitionMethod) =>
    t(acquisitionMethodLabelKey(value));
  return (
    <BottomSheetFormScrollView
      key="stock"
      style={styles.page}
      contentContainerStyle={[
        styles.pageContent,
        { paddingBottom: insets.bottom + 20 },
      ]}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <SectionHeader>{t('addToPantry.lowStockSettings')}</SectionHeader>
          {/* The server sends the notification it promises. */}
          {withoutAccount ? null : (
            <Text role="caption" tone="secondary">
              {t('addToPantry.lowStockHint')}
            </Text>
          )}
        </View>

        <Controller
          control={control}
          name="minQuantity"
          render={({ field, fieldState }) => (
            <FormInput
              ref={field.ref}
              label={labelInUnit(t('labels.alertDownTo'), levelUnit)}
              error={fieldState.error?.message}
              value={field.value}
              onChangeText={onAlertLevelChange}
              placeholder={t('labels.eG2')}
              keyboardType="decimal-pad"
            />
          )}
        />

        <Controller
          control={control}
          name="restockQuantity"
          render={({ field, fieldState }) => (
            <FormInput
              ref={field.ref}
              label={labelInUnit(t('labels.restockTo'), levelUnit)}
              error={fieldState.error?.message}
              value={field.value}
              onChangeText={field.onChange}
              placeholder={t('labels.eG6')}
              keyboardType="decimal-pad"
            />
          )}
        />

        <Text role="caption" tone="secondary" style={styles.helpText}>
          {t('addToPantry.emptyHint')}
        </Text>
      </View>

      {/* Purchase Info */}
      <View style={styles.section}>
        <Text role="heading" accessibilityRole="header">
          {t('addToPantry.purchaseInfo')}
        </Text>

        <DropdownStack>
          <StoreAutocompleteField
            variant="inline"
            label={t('labels.store')}
            value={storeName}
            onChangeText={setStoreName}
            placeholder={t('addToPantry.storePlaceholder')}
            onStoreSelected={handleStoreSelected}
            helperText={t('labels.storeSelectHint')}
          />

          {asksCost ? (
            <Controller
              control={control}
              name="costPerUnit"
              render={({ field, fieldState }) => (
                <FormInput
                  ref={field.ref}
                  label={t('addToPantry.cost')}
                  error={fieldState.error?.message}
                  value={field.value}
                  onChangeText={field.onChange}
                  placeholder={localizeNumericHint(
                    t('addToPantry.costPlaceholder'),
                  )}
                  keyboardType="decimal-pad"
                />
              )}
            />
          ) : null}

          <SegmentedControl
            label={t('addToPantry.acquisitionMethod')}
            options={ACQUISITION_METHOD_OPTIONS}
            value={acquisitionMethod}
            onChange={setAcquisitionMethod}
            formatLabel={formatMethodLabel}
          />
        </DropdownStack>
      </View>
    </BottomSheetFormScrollView>
  );
};

const styles = StyleSheet.create(theme => {
  const base = detailsPageBaseStyles(theme);
  return {
    ...base,
    // Two titled sections, each a stack of its own.
    pageContent: {
      ...base.pageContent,
      gap: theme.layout.sectionGap,
    },
    section: {
      gap: theme.layout.stackGap,
    },
    sectionHeader: {
      gap: theme.spacing.xs,
    },
    helpText: {
      fontStyle: 'italic',
    },
  };
});
