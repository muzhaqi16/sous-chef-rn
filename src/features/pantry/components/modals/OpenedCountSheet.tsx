import React from 'react';
import { Controller, useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { useTranslation } from '#i18n';
import { AmountInput } from '#components/molecules/AmountInput';
import { Sheet } from '#components/templates/Sheet';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import type { Amount } from '#domain/measure';
import {
  narrowedTo,
  openedAmount,
  piecesToOpen,
} from '#entities/pantryItem/domain/packages';
import {
  usePantryItem,
  usePantryItemBatch,
} from '#entities/pantryItem/pantryItemData';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { useOpening } from '#hooks/ui/useOpening';
import { formatQuantityForInput, unitLabel } from '#utils/formatQuantity';
import { parseFractionalInput } from '#utils/fractionUtils';
import { reportValidationErrors } from '#utils/validation/common';
import {
  openedCountSchema,
  type OpenedCountFormValues,
} from './openedCountFormConfig';

interface OpenedCountSheetProps {
  pantryItemId: string;
  /** The batch some of was opened; null closes the sheet. */
  batchId: string | null;
  onClose: () => void;
  onConfirm: (batchId: string, opened: Amount) => Promise<unknown>;
}

/** Asks how many pieces of a batch were opened: the others stay sealed. */
export const OpenedCountSheet: React.FC<OpenedCountSheetProps> = ({
  pantryItemId,
  batchId,
  onClose,
  onConfirm,
}) => {
  const stack = usePantryItem(pantryItemId);
  const batch = usePantryItemBatch(batchId);
  const pieces = stack && batch ? piecesToOpen(stack, batch) : null;
  const asked =
    stack?.unit && batch && pieces !== null
      ? {
          batchId: batch.id,
          pieces,
          held: narrowedTo(stack, batch).heldQuantity,
          unit: stack.unit,
        }
      : undefined;
  // Kept while the sheet animates out: once opened the batch asks nothing.
  const opening = useOpening(!!asked, asked);

  return (
    <Sheet
      headerFromContent
      visible={!!asked}
      onDismiss={onClose}
      snapPoints={[]}
      enableDynamicSizing
    >
      {opening?.payload ? (
        <OpenedCountForm
          key={opening.id}
          asked={opening.payload}
          onClose={onClose}
          onConfirm={onConfirm}
        />
      ) : null}
    </Sheet>
  );
};

type OpenedCountFormProps = Pick<
  OpenedCountSheetProps,
  'onClose' | 'onConfirm'
> & {
  asked: {
    batchId: string;
    /** How many it holds, a part-used one among them. */
    pieces: number;
    held: number;
    unit: { id: string; name: string; symbol: string };
  };
};

/** One opening, on all of the batch's pieces. */
const OpenedCountForm: React.FC<OpenedCountFormProps> = ({
  asked: { batchId, pieces, held, unit },
  onClose,
  onConfirm,
}) => {
  const { t } = useTranslation('pantry');
  const {
    control,
    handleSubmit,
    formState: { isDirty },
  } = useForm<OpenedCountFormValues>({
    resolver: yupResolver(openedCountSchema(pieces)),
    defaultValues: { opened: formatQuantityForInput(pieces) },
  });
  useSheetUnsavedInput(isDirty);

  // It shows at once, so the sheet closes as the opening is sent.
  const confirm = handleSubmit(({ opened }) => {
    const count = parseFractionalInput(opened) ?? pieces;
    void onConfirm(batchId, {
      quantity: openedAmount(held, count),
      unitId: unit.id,
    });
    onClose();
  }, reportValidationErrors);

  return (
    <>
      <SheetHeaderSlot>
        <SheetHeader
          title={t('pantryItemDetail.openedToday')}
          onClose={onClose}
          confirm={{
            onPress: () => {
              void confirm();
            },
            testID: pantryTestIDs.openedCountSave,
          }}
        />
      </SheetHeaderSlot>
      <Controller
        control={control}
        name="opened"
        render={({ field, fieldState }) => (
          <AmountInput
            ref={field.ref}
            label={t('stockCount.howMany', {
              unit: unitLabel(unit, { form: 'name', quantity: 2 }),
            })}
            value={field.value}
            onChangeText={field.onChange}
            error={fieldState.error?.message}
            min={1}
            wholeOnly
            notation="decimal"
            testID={pantryTestIDs.openedCount}
          />
        )}
      />
    </>
  );
};
