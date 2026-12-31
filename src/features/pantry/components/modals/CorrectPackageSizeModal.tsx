import React from 'react';
import { SheetHeader } from '#components/templates/SheetHeader';
import { View } from 'react-native';
import { Controller } from 'react-hook-form';
import { useTranslation } from '#i18n';
import { FormInput } from '#components/atoms/FormInput';
import { PackageContentsFields } from '#features/catalog/ui/PackageContentsFields';
import { useCorrectSizeForm } from '#features/pantry/hooks/useCorrectSizeForm';
import { commonStyles } from '#styles/commonStyles';
import { Text } from '#components/atoms/Text';
import {
  usePantryItem,
  usePantryItemBatch,
} from '#entities/pantryItem/pantryItemData';
import { Sheet } from '#components/templates/Sheet';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import { useOpening } from '#hooks/ui/useOpening';
import type { PackageSizeCorrectionInput } from '#features/pantry/types';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';

interface CorrectPackageSizeModalProps {
  visible: boolean;
  pantryItemId: string;
  batchId: string | null;
  onClose: () => void;
  /** Resolves null once it stands; a refusal's reason keeps the sheet open. */
  onConfirm: (input: PackageSizeCorrectionInput) => Promise<string | null>;
}

/**
 * Corrects what a package holds: ONE batch's size, or the count a stack is used
 * by. The stack's default size is edited elsewhere.
 */
export const CorrectPackageSizeModal: React.FC<
  CorrectPackageSizeModalProps
> = ({ visible, pantryItemId, batchId, onClose, onConfirm }) => {
  const heldItem = usePantryItem(pantryItemId);
  const heldBatch = usePantryItemBatch(batchId);
  // Shown once the stack and batch are read, so each opening seeds its form
  // once: a cache update to the batch while it is open keeps what was typed.
  const presented = visible && !!batchId && !!heldItem && !!heldBatch;
  const opening = useOpening(presented, batchId);

  return (
    <Sheet
      mode="form"
      visible={presented}
      onDismiss={onClose}
      headerFromContent
      contentContainerStyle={commonStyles.bottomSheetContent}
    >
      {opening?.payload ? (
        <CorrectPackageSizeForm
          key={opening.id}
          pantryItemId={pantryItemId}
          batchId={opening.payload}
          onClose={onClose}
          onConfirm={onConfirm}
        />
      ) : null}
    </Sheet>
  );
};

/** One opening's correction, seeded from the batch as it opened. */
const CorrectPackageSizeForm: React.FC<
  Omit<CorrectPackageSizeModalProps, 'visible' | 'batchId'> & {
    batchId: string;
  }
> = ({ pantryItemId, batchId, onClose, onConfirm }) => {
  const { t } = useTranslation('pantry');
  const { control, isDirty, held, definesCount, selectUnit, saving, save } =
    useCorrectSizeForm({ pantryItemId, batchId, onDone: onClose, onConfirm });
  useSheetUnsavedInput(isDirty);

  return (
    <>
      <SheetHeaderSlot>
        <SheetHeader
          title={t('correctWeight.title')}
          onClose={onClose}
          confirm={{
            onPress: () => {
              void save();
            },
            accessibilityLabel: t('correctWeight.correct'),
            loading: saving,
          }}
        />
      </SheetHeaderSlot>
      {!!held && (
        <>
          <View style={commonStyles.bottomSheetItemInfo}>
            <Text role="heading" style={commonStyles.bottomSheetItemName}>
              {held.name}
            </Text>
            {!!held.size && (
              <View style={commonStyles.bottomSheetItemRow}>
                <Text role="body" tone="secondary">
                  {t('correctWeight.netWeightPrefix')}
                  {held.size}
                </Text>
              </View>
            )}
            {!!held.remaining && (
              <View style={commonStyles.bottomSheetItemRow}>
                <Text role="body" tone="secondary">
                  {t('labels.remaining')}
                  {held.remaining}
                </Text>
              </View>
            )}
          </View>

          <Controller
            control={control}
            name="weightInput"
            render={({ field: size, fieldState: sizeState }) => (
              <Controller
                control={control}
                name="unitDisplay"
                render={({ field: unit, fieldState: unitState }) => (
                  <PackageContentsFields
                    variant="modal"
                    sizeRef={size.ref}
                    size={size.value}
                    onSizeChange={size.onChange}
                    sizeError={sizeState.error?.message}
                    unit={unit.value}
                    onUnitChange={unit.onChange}
                    onUnitSelected={selectUnit}
                    unitError={unitState.error?.message}
                  />
                )}
              />
            )}
          />

          {definesCount ? null : (
            <Controller
              control={control}
              name="reason"
              render={({ field, fieldState }) => (
                <FormInput
                  ref={field.ref}
                  label={t('labels.reason')}
                  required
                  value={field.value}
                  onChangeText={field.onChange}
                  error={fieldState.error?.message}
                  placeholder={t('correctWeight.reasonPlaceholder')}
                />
              )}
            />
          )}
        </>
      )}
    </>
  );
};
