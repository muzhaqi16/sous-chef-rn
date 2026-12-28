import React, { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { useTranslation } from '#i18n';
import { Text } from '#components/atoms/Text';
import { Sheet } from '#components/templates/Sheet';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import type { UnitType } from '#domain/measure';
import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';
import {
  useHeldUnitResolver,
  useResolveUnit,
} from '#features/catalog/hooks/useResolveUnit';
import { PackageContentsFields } from '#features/catalog/ui/PackageContentsFields';
import { useSetPackageSize } from '#features/pantry/hooks/useSetPackageSize';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { useOpening } from '#hooks/ui/useOpening';
import { executeWithLoadingState } from '#utils/finallyHelpers';
import { parseDecimalInput } from '#utils/parseDecimalInput';
import { reportValidationErrors } from '#utils/validation/common';
import {
  packageSizeSchema,
  type PackageSizeFormValues,
} from '../components/packageSizeFormConfig';

type SizedStack = Pick<PantryItem, 'id' | 'name'>;

interface PackageSizeSheetProps {
  /** The stack to size; null while the sheet is closed. */
  stack: SizedStack | null;
  onClose: () => void;
  /** The size is on the stack this device holds, and sent or waiting to be. */
  onSaved?: () => void;
}

/** What one package of a stack holds, asked over the use or the cook that needs it. */
export const PackageSizeSheet: React.FC<PackageSizeSheetProps> = ({
  stack,
  onClose,
  onSaved,
}) => {
  const opening = useOpening(stack !== null, stack);
  return (
    <Sheet
      mode="form"
      headerFromContent
      visible={stack !== null}
      onDismiss={onClose}
      modalOptions={{ stackBehavior: 'push' }}
    >
      {opening?.payload ? (
        <PackageSizeForm
          key={opening.id}
          stack={opening.payload}
          onClose={onClose}
          onSaved={onSaved}
        />
      ) : null}
    </Sheet>
  );
};

const PackageSizeForm: React.FC<
  Omit<PackageSizeSheetProps, 'stack'> & { stack: SizedStack }
> = ({ stack, onClose, onSaved }) => {
  const { t } = useTranslation('pantry');
  const setPackageSize = useSetPackageSize();
  const { pickedOrHeld } = useHeldUnitResolver();
  const { unitToAdopt } = useResolveUnit();
  const {
    control,
    handleSubmit,
    getFieldState,
    getValues,
    setValue,
    setError,
    trigger,
    formState: { isDirty, isSubmitting },
  } = useForm<PackageSizeFormValues>({
    resolver: yupResolver(packageSizeSchema),
    defaultValues: { size: '', unit: '', unitId: null, unitType: null },
  });
  useSheetUnsavedInput(isDirty);

  const takeUnit = (id: string | null, type: UnitType | null) => {
    setValue('unitId', id, { shouldDirty: true });
    setValue('unitType', type);
  };
  const onUnitSelected = (
    unitId: string | null,
    unitName: string | null,
    unitType?: UnitType | null,
  ) => {
    // A unit typed and not picked is the one its text names.
    const named = pickedOrHeld(unitId, unitType, getValues('unit'));
    takeUnit(named.id, named.type);
    if (unitName) setValue('unit', unitName, { shouldDirty: true });
    // The unit's rule reads its type; `setValue` re-runs only what it writes.
    if (getFieldState('unit').invalid) void trigger('unit');
  };

  /** A unit only the API names is known as it saves, so its rule can read it. */
  const adoptTypedUnit = async () => {
    const typed = getValues();
    const unit = await unitToAdopt(typed.unit, typed.unitId);
    if (!unit) return;
    takeUnit(unit.id, unit.type);
    setValue('unit', unit.label);
  };

  const [isAdopting, setIsAdopting] = useState(false);
  const save = async ({ size, unitId }: PackageSizeFormValues) => {
    if (!unitId) {
      setError('unit', { message: t('packageSize.unitRequired') });
      return;
    }
    const quantity = parseDecimalInput(size);
    if (!(await setPackageSize(stack.id, { quantity, unitId }))) return;
    onSaved?.();
    onClose();
  };

  return (
    <>
      <SheetHeaderSlot>
        <SheetHeader
          title={t('holds.title')}
          onClose={onClose}
          confirm={{
            onPress: () => {
              void executeWithLoadingState(adoptTypedUnit, setIsAdopting).then(
                () => handleSubmit(save, reportValidationErrors)(),
              );
            },
            loading: isAdopting || isSubmitting,
            testID: pantryTestIDs.sizeSave,
          }}
        />
      </SheetHeaderSlot>
      <Text role="bodyStrong">{stack.name}</Text>
      <Controller
        control={control}
        name="size"
        render={({ field: size, fieldState: sizeState }) => (
          <Controller
            control={control}
            name="unit"
            render={({ field: unit, fieldState: unitState }) => (
              <PackageContentsFields
                variant="modal"
                sizeRef={size.ref}
                size={size.value}
                onSizeChange={size.onChange}
                sizeError={sizeState.error?.message}
                unit={unit.value}
                onUnitChange={unit.onChange}
                onUnitSelected={onUnitSelected}
                unitError={unitState.error?.message}
                unitPlaceholder={t('holds.unitPlaceholder')}
                sizeTestID={pantryTestIDs.sizeInput}
                unitTestID={pantryTestIDs.sizeUnit}
              />
            )}
          />
        )}
      />
    </>
  );
};
