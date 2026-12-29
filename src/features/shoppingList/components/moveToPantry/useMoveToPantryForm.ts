import { useEffect, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { useTranslation } from '#i18n';
import type { UnitType } from '#domain/measure';
import {
  useHeldUnitResolver,
  useResolveUnit,
} from '#features/catalog/hooks/useResolveUnit';
import type { PurchaseStore } from '#entities/shoppingList/domain/purchase';
import type { MoveToPantryInput } from '#features/shoppingList/domain/moveToPantry';
import {
  shownUnitPrice,
  totalFromUnitPrice,
} from '#entities/shoppingList/domain/purchasePrice';
import { parseFractionalInput } from '#utils/fractionUtils';
import { formatQuantityForInput, unitLabel } from '#utils/formatQuantity';
import { formatNumberForInput } from '#utils/formatters/number';
import { useCurrencyDecimals } from '#hooks/settings/useMoney';
import { isOwnKey } from '#domain/isOwnKey';
import { statesContents } from '#domain/stockAmount';
import { pieceUnitIn } from '#entities/unit/domain/pieceUnit';
import { useUnitIndex } from '#entities/unit/unitData';
import {
  parseMoneyInput,
  reportValidationErrors,
} from '#utils/validation/common';
import { buildMoveToPantryInput } from './buildMoveToPantryInput';
import {
  moveToPantryDefaults,
  moveToPantrySchema,
  type MoveToPantryFormValues,
} from './moveToPantryFormConfig';
import type { useMoveToPantryItem } from './useMoveToPantryItem';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';

type MoveItem = ReturnType<typeof useMoveToPantryItem>;

/** The line being moved, once its read has landed. */
export type LoadedMoveItem = MoveItem & {
  shoppingListItem: NonNullable<MoveItem['shoppingListItem']>;
};

interface UseMoveToPantryFormOptions {
  moveItem: LoadedMoveItem;
  selectedPantryId: string | null;
  askPrice: boolean;
  /** The list's, which the price is recorded in; null while it is not held. */
  currency: string | null;
  /** Resolves true once the move is applied or queued. */
  onConfirm: (input: MoveToPantryInput) => Promise<boolean>;
  onClose: () => void;
}

/**
 * One opening's form, seeded from the line and what was bought; amounts that
 * land after it opens are seeded then, never over something typed.
 */
export function useMoveToPantryForm({
  moveItem,
  selectedPantryId,
  askPrice,
  currency,
  onConfirm,
  onClose,
}: UseMoveToPantryFormOptions) {
  const { t } = useTranslation('shoppingList');
  const {
    shoppingListItem,
    purchasedQuantity,
    purchasedUnitPrice,
    purchasedUnit,
    purchaseUnitSettled,
  } = moveItem;

  const units = useUnitIndex();
  const decimalsOf = useCurrencyDecimals();
  /** What `quantity` at `unitPrice` came to, as its field reads it. */
  const totalText = (unitPrice: number | null, quantity: number) =>
    formatNumberForInput(
      totalFromUnitPrice(
        unitPrice,
        quantity,
        currency ? decimalsOf(currency) : undefined,
      ),
    );

  // What the amounts are seeded from: what was BOUGHT, falling back to what was
  // requested. Prefilling the request is how a line asked for as 1 piece and
  // bought as 5 reached the pantry as 1.
  const seedQuantity = purchasedQuantity ?? shoppingListItem.quantity;

  // ONE source decides both halves. Separate fallback chains let a line with
  // free-text `unitLabel` show "bag" while submitting the purchase's unit id.
  // With none of them it is pieces, as moving every bought line lands it; while
  // the purchase's unit is unknown it stays blank, which the confirm asks for.
  const piece = pieceUnitIn(units.values());
  const lineUnit =
    shoppingListItem.unit ??
    (shoppingListItem.unitLabel
      ? { symbol: shoppingListItem.unitLabel, id: null, type: null }
      : purchasedUnit ?? (purchaseUnitSettled ? piece : null));
  const resolvedUnit = {
    label: unitLabel(lineUnit),
    id: lineUnit?.id ?? null,
    type: lineUnit?.type ?? null,
  };

  const {
    control,
    handleSubmit,
    setValue,
    getValues,
    trigger,
    getFieldState,
    setError,
    formState: { errors, isDirty },
  } = useForm<MoveToPantryFormValues>({
    resolver: yupResolver(moveToPantrySchema),
    defaultValues: {
      ...moveToPantryDefaults('AMBIENT'),
      quantityInput: formatQuantityForInput(seedQuantity) || '1',
      unitValue: resolvedUnit.label,
      unitId: resolvedUnit.id,
      unitType: resolvedUnit.type,
      pantryId: selectedPantryId,
      actualPriceInput: totalText(purchasedUnitPrice, seedQuantity ?? 1),
    },
    mode: 'onTouched',
  });
  const boughtAt = shoppingListItem.purchaseInfo.store;
  const [pickedStore, setPickedStore] = useState<PurchaseStore | null>(null);
  const correctedStore =
    pickedStore && pickedStore.id !== boughtAt?.id ? pickedStore : null;
  useSheetUnsavedInput(isDirty || correctedStore !== null);

  // `useWatch` rather than `watch`: the latter returns a function the React
  // Compiler cannot memoize safely, which is a lint error here.
  const quantityInput = useWatch({ control, name: 'quantityInput' });
  const actualPriceInput = useWatch({ control, name: 'actualPriceInput' });
  const unitValue = useWatch({ control, name: 'unitValue' });
  const [unitId, unitType, packageSizeInput] = useWatch({
    control,
    name: ['unitId', 'unitType', 'packageSizeInput'],
  });
  const pantryId = useWatch({ control, name: 'pantryId' });
  const expirationDate = useWatch({ control, name: 'expirationDate' });

  // Interaction state, not fields: the per-unit price the total was seeded
  // from, and whether the shopper has typed over either amount, decide which
  // survives an edit (`changeQuantity`).
  const [seededUnitPrice, setSeededUnitPrice] = useState(purchasedUnitPrice);
  // The unit that price is per: the line's, else the purchase's.
  const [seededUnit, setSeededUnit] = useState<{
    id: string | null;
    label: string;
  } | null>({ id: resolvedUnit.id, label: resolvedUnit.label });
  const [amountsTouched, setAmountsTouched] = useState(false);
  const [priceTouched, setPriceTouched] = useState(false);
  const [unitTouched, setUnitTouched] = useState(false);

  // `setValue` notifies mounted `Controller` children synchronously, so the
  // seed is accumulated here and applied from an effect — writing it during
  // render updates components that are not rendering.
  const [pendingSeed, setPendingSeed] =
    useState<Partial<MoveToPantryFormValues> | null>(null);
  let seedThisPass: Partial<MoveToPantryFormValues> | null = null;

  // A cold start has no cached purchase, so the amounts can land a beat after
  // the sheet opens. Seed them then too — but never over something typed.
  // A line naming no unit takes the purchase's, or pieces, once that is known.
  const lineNamesUnit = !!shoppingListItem.unit || !!shoppingListItem.unitLabel;
  const lateUnitId = lineNamesUnit ? null : resolvedUnit.id;
  const seedKey = `${purchasedQuantity ?? ''}|${purchasedUnitPrice ?? ''}|${
    lateUnitId ?? ''
  }`;
  // The amounts the form opened on are already in its defaults.
  const [prevSeed, setPrevSeed] = useState(seedKey);
  if (seedKey !== prevSeed) {
    setPrevSeed(seedKey);
    if (lateUnitId !== null) {
      // What the price is per, whatever unit the shopper has typed since.
      setSeededUnit({ id: lateUnitId, label: resolvedUnit.label });
      if (!unitTouched) {
        seedThisPass = {
          unitValue: resolvedUnit.label,
          unitId: lateUnitId,
          unitType: resolvedUnit.type,
        };
      }
    }
    if (!amountsTouched && purchasedQuantity != null) {
      seedThisPass = {
        ...seedThisPass,
        quantityInput: formatQuantityForInput(purchasedQuantity) || '1',
        actualPriceInput: totalText(purchasedUnitPrice, purchasedQuantity),
      };
      setSeededUnitPrice(purchasedUnitPrice);
    }
  }

  if (seedThisPass) setPendingSeed(seedThisPass);

  useEffect(() => {
    if (!pendingSeed) return;
    for (const field of Object.keys(pendingSeed)) {
      if (isOwnKey(pendingSeed, field)) setValue(field, pendingSeed[field]);
    }
  }, [pendingSeed, setValue]);

  const paidInSeededUnit = (id: string | null, text: string) => {
    if (seededUnit === null) return false;
    if (id !== null) return id === seededUnit.id;
    return seededUnit.id === null && text.trim() === seededUnit.label;
  };

  // A quantity edit holds the PER-UNIT price and re-derives the total (3 of 5
  // at $0.59 records $1.77), but only in the unit it was paid in; in another,
  // the purchase cost what it cost. A total the shopper typed wins.
  const reprice = (quantity: string, id: string | null, unitText: string) => {
    if (priceTouched || seededUnitPrice == null) return;
    if (!paidInSeededUnit(id, unitText)) {
      setValue(
        'actualPriceInput',
        totalText(seededUnitPrice, seedQuantity ?? 1),
      );
      return;
    }
    const parsed = parseFractionalInput(quantity);
    const usable = parsed !== null && !isNaN(parsed) && parsed > 0;
    setValue(
      'actualPriceInput',
      usable ? totalText(seededUnitPrice, parsed) : '',
    );
  };

  // A unit typed and not picked goes as the unit it names, from the units the
  // device holds as it is typed (`cartoon` names carton), else from the API on
  // confirm. Its text then reads as that unit.
  const { pickedOrHeld, unitNamedBy } = useHeldUnitResolver();
  const { unitToAdopt } = useResolveUnit();
  const resolveTypedUnits = async () => {
    const values = getValues();
    const unit = await unitToAdopt(values.unitValue, values.unitId);
    if (unit) {
      setValue('unitId', unit.id);
      setValue('unitType', unit.type);
      setValue('unitValue', unit.label);
      reprice(values.quantityInput, unit.id, unit.label);
    }
    const size = await unitToAdopt(
      values.packageSizeUnitValue,
      values.packageSizeUnitId,
    );
    if (size) {
      setValue('packageSizeUnitId', size.id);
      setValue('packageSizeUnitType', size.type);
      setValue('packageSizeUnitValue', size.label);
    }
  };

  // Reaching here means the schema passed, so every field rule has already
  // reported itself ON its own field; what is still missing is reported on
  // its field too.
  const [isMoving, setIsMoving] = useState(false);
  const onValid = async (values: MoveToPantryFormValues) => {
    const built = buildMoveToPantryInput(
      values,
      askPrice,
      shoppingListItem.unit?.id ?? null,
      units,
    );
    if ('missing' in built) {
      setError(built.missing.field, { message: t(built.missing.key) });
      return;
    }
    setIsMoving(true);
    const moved = await onConfirm(
      correctedStore ? { ...built.input, correctedStore } : built.input,
    );
    setIsMoving(false);
    if (moved) onClose();
    // One that was taken is the line's own by now: only a refused one goes.
    else setPickedStore(null);
  };

  return {
    control,
    errors,
    quantityInput,
    unitValue,
    /** The unit the amount is in, where the device holds it. */
    amountUnit: unitNamedBy(unitId, unitValue) ?? null,
    /** What each package holds is stated. */
    isSized: statesContents({ unitType, sizeInput: packageSizeInput }),
    pantryId,
    expirationDate,
    actualPriceInput,
    /** The unit the fields were seeded with, so it never renders empty. */
    lineUnit,
    perUnitPrice: shownUnitPrice(
      parseMoneyInput(actualPriceInput),
      parseFractionalInput(quantityInput),
    ),
    /** Where the line was bought, or the store picked over it. */
    boughtAt: correctedStore ?? boughtAt,
    pickStore: setPickedStore,
    isMoving,
    submit: () => {
      void resolveTypedUnits().then(() =>
        handleSubmit(onValid, reportValidationErrors)(),
      );
    },
    changeQuantity: (value: string) => {
      setValue('quantityInput', value, { shouldDirty: true });
      // The size's count rule reads the quantity. Re-run only a refusal already
      // shown, so a fix clears it without a half-typed count raising a new one.
      if (getFieldState('packageSizeInput').invalid) {
        void trigger('packageSizeInput');
      }
      setAmountsTouched(true);
      reprice(value, getValues('unitId'), getValues('unitValue'));
    },
    changePrice: (value: string) => {
      // Re-run only a refusal already shown, so a fix clears it.
      setValue('actualPriceInput', value, {
        shouldValidate: getFieldState('actualPriceInput').invalid,
        shouldDirty: true,
      });
      setAmountsTouched(true);
      setPriceTouched(true);
    },
    changeUnitText: (value: string) => {
      setUnitTouched(true);
      setValue('unitValue', value, { shouldValidate: true, shouldDirty: true });
    },
    selectUnit: (picked: string | null, pickedType?: UnitType | null) => {
      setUnitTouched(true);
      const unit = pickedOrHeld(picked, pickedType, getValues('unitValue'));
      setValue('unitId', unit.id, { shouldDirty: true });
      setValue('unitType', unit.type);
      reprice(getValues('quantityInput'), unit.id, getValues('unitValue'));
      void trigger('packageSizeInput');
      // The rule reports on the TEXT while reading the id, and the field
      // clears the id after writing the text — so without this the emptied
      // field carries no message.
      void trigger('unitValue');
    },
    /** The size's unit rule reads the size, so a size edit re-runs it. */
    sizeChanged: () => {
      void trigger('packageSizeUnitValue');
    },
    selectSizeUnit: (picked: string | null, pickedType?: UnitType | null) => {
      const held = pickedOrHeld(
        picked,
        pickedType,
        getValues('packageSizeUnitValue'),
      );
      setValue('packageSizeUnitId', held.id, { shouldDirty: true });
      setValue('packageSizeUnitType', held.type);
      void trigger('packageSizeUnitValue');
      // The size's count rule reads the size's unit too.
      if (getFieldState('packageSizeInput').invalid) {
        void trigger('packageSizeInput');
      }
    },
    selectPantry: (id: string) =>
      setValue('pantryId', id, { shouldValidate: true, shouldDirty: true }),
    changeExpiry: (date: Date | null) =>
      setValue('expirationDate', date ?? undefined, { shouldDirty: true }),
  };
}
