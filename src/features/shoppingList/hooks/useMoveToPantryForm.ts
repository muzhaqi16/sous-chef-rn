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
import { buildMoveToPantryInput } from '#features/shoppingList/utils/buildMoveToPantryInput';
import {
  moveToPantryDefaults,
  moveToPantrySchema,
  type MoveToPantryFormValues,
} from '#features/shoppingList/utils/moveToPantryFormConfig';
import type { useMoveToPantryItem } from './useMoveToPantryItem';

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
  /** The list keeps the line it moves, whatever the form holds. */
  staysOnList: boolean;
  /** Resolves true once the move is applied or queued. */
  onConfirm: (input: MoveToPantryInput) => Promise<boolean>;
  onClose: () => void;
}

/** One opening's form, seeded from the line and what was bought on it. */
export function useMoveToPantryForm({
  moveItem,
  selectedPantryId,
  askPrice,
  currency,
  staysOnList,
  onConfirm,
  onClose,
}: UseMoveToPantryFormOptions) {
  const { t } = useTranslation('shoppingList');
  const { shoppingListItem, purchasedQuantity, purchasedUnitPrice } = moveItem;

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

  // ONE source decides both halves, so the word shown is the unit sent. With
  // neither it is pieces, as moving every bought line lands it.
  const lineUnit =
    shoppingListItem.unit ??
    (shoppingListItem.unitLabel
      ? { symbol: shoppingListItem.unitLabel, id: null, type: null }
      : pieceUnitIn(units.values()));
  const resolvedUnit = {
    label: unitLabel(lineUnit),
    id: lineUnit?.id ?? null,
    type: lineUnit?.type ?? null,
  };
  const unitSeed = {
    unitValue: resolvedUnit.label,
    unitId: resolvedUnit.id,
    unitType: resolvedUnit.type,
  };
  const seed = {
    ...unitSeed,
    quantityInput: formatQuantityForInput(seedQuantity) || '1',
    actualPriceInput: totalText(purchasedUnitPrice, seedQuantity ?? 1),
  };

  const {
    control,
    handleSubmit,
    setValue,
    getValues,
    trigger,
    setError,
    formState: { errors, isDirty, isSubmitted },
  } = useForm<MoveToPantryFormValues>({
    resolver: yupResolver(moveToPantrySchema),
    defaultValues: {
      ...moveToPantryDefaults(),
      ...seed,
      pantryId: selectedPantryId,
    },
  });
  const boughtAt = shoppingListItem.purchaseInfo.store;
  const [pickedStore, setPickedStore] = useState<PurchaseStore | null>(null);
  const correctedStore =
    pickedStore && pickedStore.id !== boughtAt?.id ? pickedStore : null;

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
  // from, the unit it is per, and what the shopper has typed over decide which
  // survives an edit (`quantityTyped`).
  const [seededUnitPrice, setSeededUnitPrice] = useState(purchasedUnitPrice);
  const [seededUnit, setSeededUnit] = useState(resolvedUnit);
  const [amountTouched, setAmountTouched] = useState(false);
  const [priceTouched, setPriceTouched] = useState(false);

  // `setValue` notifies mounted `Controller` children synchronously, so the
  // seed is accumulated here and applied from an effect — writing it during
  // render updates components that are not rendering.
  const [pendingSeed, setPendingSeed] =
    useState<Partial<MoveToPantryFormValues> | null>(null);

  // Another member can correct what was bought while the sheet is open, and the
  // units can land after it opens. It is seeded again whole, never over
  // something typed: with an amount typed, only a unit still blank is filled.
  const seedKey = `${seedQuantity ?? ''}|${purchasedUnitPrice ?? ''}|${
    resolvedUnit.id ?? ''
  }`;
  // The amounts the form opened on are already in its defaults.
  const [prevSeed, setPrevSeed] = useState(seedKey);
  if (seedKey !== prevSeed) {
    setPrevSeed(seedKey);
    if (!amountTouched) {
      setSeededUnitPrice(purchasedUnitPrice);
      setSeededUnit(resolvedUnit);
      setPendingSeed(seed);
    } else if (!unitId && !unitValue.trim()) {
      setSeededUnit(resolvedUnit);
      setPendingSeed(unitSeed);
    }
  }

  useEffect(() => {
    if (!pendingSeed) return;
    for (const field of Object.keys(pendingSeed)) {
      if (isOwnKey(pendingSeed, field)) setValue(field, pendingSeed[field]);
    }
  }, [pendingSeed, setValue]);

  const paidInSeededUnit = (id: string | null, text: string) => {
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
    const input = {
      ...built.input,
      shouldRemoveFromList: !staysOnList && built.input.shouldRemoveFromList,
    };
    const moved = await onConfirm(
      correctedStore ? { ...input, correctedStore } : input,
    );
    setIsMoving(false);
    if (moved) onClose();
    // One that was taken is the line's own by now: only a refused one goes.
    else setPickedStore(null);
  };

  return {
    control,
    /** Closing would drop something typed or picked. */
    isDirty: isDirty || correctedStore !== null,
    pantryError: errors.pantryId?.message,
    unitValue,
    /** The unit the amount is in, where the device holds it. */
    amountUnit: unitNamedBy(unitId, unitValue) ?? null,
    /** What each package holds is stated. */
    isSized: statesContents({ unitType, sizeInput: packageSizeInput }),
    pantryId,
    expirationDate,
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
    /** After the quantity's own write: its total follows it. */
    quantityTyped: (value: string) => {
      setAmountTouched(true);
      reprice(value, getValues('unitId'), getValues('unitValue'));
    },
    priceTyped: () => {
      setAmountTouched(true);
      setPriceTouched(true);
    },
    /** The unit picked, else the one typed; a keystroke drops the pick. */
    selectUnit: (picked: string | null, pickedType?: UnitType | null) => {
      setAmountTouched(true);
      const unit = pickedOrHeld(picked, pickedType, getValues('unitValue'));
      setValue('unitId', unit.id, { shouldDirty: true });
      setValue('unitType', unit.type);
      reprice(getValues('quantityInput'), unit.id, getValues('unitValue'));
      // Both rules read the unit's id or kind and report on other fields.
      if (isSubmitted) void trigger(['unitValue', 'packageSizeInput']);
    },
    selectSizeUnit: (picked: string | null, pickedType?: UnitType | null) => {
      const held = pickedOrHeld(
        picked,
        pickedType,
        getValues('packageSizeUnitValue'),
      );
      setValue('packageSizeUnitId', held.id, { shouldDirty: true });
      setValue('packageSizeUnitType', held.type);
      if (isSubmitted) {
        void trigger(['packageSizeUnitValue', 'packageSizeInput']);
      }
    },
    selectPantry: (id: string) =>
      setValue('pantryId', id, {
        shouldDirty: true,
        shouldValidate: isSubmitted,
      }),
    changeExpiry: (date: Date | null) =>
      setValue('expirationDate', date ?? undefined, { shouldDirty: true }),
  };
}
