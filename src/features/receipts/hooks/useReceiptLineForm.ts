import { useForm, useWatch } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { useTranslation } from '#i18n';
import type { UnitType } from '#domain/measure';
import { statesContents, takesContents } from '#domain/stockAmount';
import {
  useHeldUnitResolver,
  useResolveUnit,
} from '#features/catalog/hooks/useResolveUnit';
import {
  receiptLineDefaults,
  receiptLineSchema,
  toLineChoice,
  type ReceiptLineAmountSeed,
  type ReceiptLineFormContext,
  type ReceiptLineFormValues,
} from '#features/receipts/utils/receiptLineFormConfig';
import { reportValidationErrors } from '#utils/validation/common';
import type { ReceiptCandidate } from '../domain/receiptMatch';
import type { ReceiptLineChoice } from '../store/receiptDraftStore';
import type { ListMatchKey } from '../utils/linkReceiptLines';
import {
  isMadeFree,
  type ReceiptReviewLine,
} from '../utils/receiptReviewLines';
import { useEarlierPurchasePick } from './useEarlierPurchasePick';

export interface ReceiptLineFormOptions {
  line: ReceiptReviewLine;
  choice: ReceiptLineChoice | undefined;
  /** What its list line asked for, which a line whose amount is asked opens with. */
  asked?: ReceiptLineAmountSeed;
  /** The shopping list line the product and unit being picked would tick off. */
  listItemNameFor: (key: ListMatchKey) => string | undefined;
  /** A product picked before it is saved, so its list line is asked for. */
  onPickItem: (itemId: string) => void;
  onClose: () => void;
  onSave: (choice: ReceiptLineChoice) => void;
}

/** One opening's form: the product a receipt line is, its amount and price. */
export function useReceiptLineForm({
  line,
  choice,
  asked,
  listItemNameFor,
  onPickItem,
  onClose,
  onSave,
}: ReceiptLineFormOptions) {
  const { t } = useTranslation('receipts');
  const { resolveUnitId } = useResolveUnit();
  const { heldUnitFor, unitNamedBy } = useHeldUnitResolver();
  const unitTypeOf = (unitText: string) => heldUnitFor(unitText)?.type ?? null;
  const form = useForm<ReceiptLineFormValues, ReceiptLineFormContext>({
    resolver: yupResolver(receiptLineSchema),
    context: { free: isMadeFree(line.price, line.discount) },
    defaultValues: receiptLineDefaults(line, choice, unitTypeOf, asked),
  });
  const { control, handleSubmit, getValues, setValue, setError, trigger } =
    form;
  const { isDirty, isSubmitted } = form.formState;

  // `useWatch`, not `watch`: the compiler cannot memoize the latter's function.
  const itemId = useWatch({ control, name: 'itemId' });
  const unitId = useWatch({ control, name: 'unitId' });
  const unitText = useWatch({ control, name: 'unitValue' });
  const unitType = useWatch({ control, name: 'unitType' });
  const sizeInput = useWatch({ control, name: 'sizeInput' });
  const earlierId = useWatch({ control, name: 'existingPurchaseId' });
  const isAttached = earlierId !== null;
  const { options, note, picked, see } = useEarlierPurchasePick({
    itemId,
    pickedId: earlierId,
    saved: choice?.existingPurchase,
    isDirty,
  });

  // A purchase picked is one of the product the line named: another product
  // leaves the line a new purchase until one of its own is picked.
  const dropEarlierPick = () => {
    setValue('existingPurchaseId', null);
    see(null);
  };
  // The whole-packages and size-unit rules read the unit's kind.
  const recheckPackages = () => {
    if (isSubmitted) void trigger(['quantityInput', 'sizeUnitDisplay']);
  };
  const selectItem = (id: string) => {
    setValue('itemId', id);
    onPickItem(id);
  };

  // A typed unit is resolved on the device first: the check-in takes a unit's
  // id, never its name.
  const save = handleSubmit(async values => {
    const typedUnit = values.unitValue.trim();
    const resolvedUnitId = await resolveUnitId(values.unitId, typedUnit);
    if (typedUnit && !resolvedUnitId) {
      setError('unitValue', { message: t('errors.unknownUnit') });
      return;
    }
    const sized = statesContents(values);
    const typedSizeUnit = values.sizeUnitDisplay.trim();
    const sizeUnitId = sized
      ? await resolveUnitId(values.sizeUnitId, typedSizeUnit)
      : null;
    if (sized && !sizeUnitId) {
      setError('sizeUnitDisplay', { message: t('errors.unknownUnit') });
      return;
    }
    onSave(
      toLineChoice({ ...values, unitId: resolvedUnitId, sizeUnitId }, picked),
    );
    onClose();
  }, reportValidationErrors);

  const listItemName = listItemNameFor({ itemId, unitId, unitText });

  return {
    form,
    isDirty,
    itemId,
    /** The list line saving would tick off; a purchase made earlier ticks none. */
    ticksOff: isAttached ? undefined : listItemName,
    /** A bare count, or one in a counted unit, can say what each package holds. */
    countsPackages: takesContents(unitType),
    /** What each package holds is stated. */
    isSized: statesContents({ unitType, sizeInput }),
    /** The unit the amount is in, where the device holds it. */
    amountUnit: unitNamedBy(unitId, unitText) ?? null,
    /** The line is the receipt for an earlier purchase, not one of its own. */
    isAttached,
    earlier: { options, note, pickedId: earlierId },
    chooseEarlier: (id: string | null) => {
      if (see(id)) setValue('existingPurchaseId', id, { shouldDirty: true });
    },
    /** After the name's own write: typed, it names no product until one is picked. */
    nameTyped: () => {
      setValue('itemId', null);
      dropEarlierPick();
    },
    selectItem,
    selectCandidate: (candidate: ReceiptCandidate) => {
      if (candidate.itemId !== itemId) dropEarlierPick();
      setValue('itemName', candidate.itemName, {
        shouldValidate: isSubmitted,
        shouldDirty: true,
      });
      selectItem(candidate.itemId);
    },
    /** After the switch's own write: a purchase still names what was bought. */
    stockingChanged: (notStocked: boolean) => {
      if (!notStocked || getValues('itemName').trim()) return;
      setValue('itemName', line.printed, { shouldValidate: isSubmitted });
    },
    /** After the unit's own write: a keystroke drops the pick. */
    unitTyped: (text: string) => {
      setValue('unitId', null);
      setValue('unitType', unitTypeOf(text));
      recheckPackages();
    },
    selectUnit: (id: string | null, pickedType?: UnitType | null) => {
      setValue('unitId', id);
      setValue('unitType', pickedType ?? unitTypeOf(getValues('unitValue')));
      recheckPackages();
    },
    /** After the size unit's own write, as for the amount's. */
    sizeUnitTyped: () => {
      setValue('sizeUnitId', null);
      setValue('sizeUnitType', null);
    },
    selectSizeUnit: (id: string | null, pickedType?: UnitType | null) => {
      setValue('sizeUnitId', id);
      setValue('sizeUnitType', pickedType ?? null);
    },
    save: () => {
      void save();
    },
  };
}
