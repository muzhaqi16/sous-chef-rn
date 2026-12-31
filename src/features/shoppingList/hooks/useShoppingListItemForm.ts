import { useState } from 'react';
import {
  useForm,
  useWatch,
  type Resolver,
  type Path,
  type PathValue,
  type SubmitHandler,
} from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';

import type { EditedLine } from '#entities/shoppingList/domain/listLine';
import type {
  LineEdit,
  LineRequest,
} from '#entities/shoppingList/domain/lineAdd';
import { parseFractionalInput } from '#utils/fractionUtils';
import {
  normalizeNumericTextForApi,
  parseDecimalInput,
} from '#utils/parseDecimalInput';
import { formatNumberForInput } from '#utils/formatters/number';
import { formatQuantityForInput, unitLabel } from '#utils/formatQuantity';
import { parseStoredQuantityText } from '#domain/quantityText';
import { refByIdOrName } from '#utils/refInput';
import { reportValidationErrors } from '#utils/validation/common';
import { executeWithLoadingState } from '#utils/finallyHelpers';
import { lineUnitFields } from '#features/shoppingList/utils/lineUnit';
import {
  useHeldUnitResolver,
  useResolveUnit,
} from '#features/catalog/hooks/useResolveUnit';
import {
  shoppingItemSchema,
  SHOPPING_ITEM_DEFAULTS,
  DIRTY_TRACKED_FIELDS,
  type ShoppingItemFormData,
} from '#features/shoppingList/utils/shoppingItemFormConfig';

/**
 * The shopping-list item form, on react-hook-form. Shared by the `AddEditItem`
 * screen and the `AddToShoppingListSheet` details step, so neither can drift on
 * what is required, what the message says, or which fields count as dirty.
 * Validation renders ON the field, from one schema — never through an alert.
 */
export function useShoppingListItemForm(
  initialState?: Partial<ShoppingItemFormData>,
) {
  // A stored quantity no reader takes ("a pinch"), checked only once changed.
  const [quantitySeed, setQuantitySeed] = useState<string | null>(null);
  const {
    control,
    handleSubmit,
    reset,
    getValues,
    setValue,
    setFocus,
    trigger,
    formState: { errors, dirtyFields, isDirty, isSubmitted },
  } = useForm<ShoppingItemFormData>({
    resolver: yupResolver(shoppingItemSchema) as Resolver<ShoppingItemFormData>,
    defaultValues: { ...SHOPPING_ITEM_DEFAULTS, ...initialState },
    context: { quantitySeed },
  });

  // Subscribed rather than read, because several derived values below feed
  // JSX (a disabled Save, the net-weight hint) and must re-render on change.
  const values = useWatch({ control }) as ShoppingItemFormData;

  /**
   * Replace the form with an existing item AND make it the dirty baseline:
   * `dirtyFields` is computed against the values passed here, so opening an item
   * and saving without touching it sends nothing.
   */
  const setFromItem = (item: EditedLine) => {
    // Text no parser reads ("a pinch") stays as the person wrote it; an amount
    // is written from its number, which the API's own text may round.
    const typed = item.quantityInput?.trim();
    const typedValue = typed ? parseStoredQuantityText(typed) : null;
    setQuantitySeed(typed && typedValue == null ? typed : null);
    const netWeightUnitLabel = unitLabel(item.netWeightUnit);
    reset({
      itemName: item.itemName ?? '',
      quantityInput:
        (typed && typedValue == null
          ? typed
          : formatQuantityForInput(item.quantity ?? typedValue)) || '1',
      unit: item.unitLabel ?? '',
      notes: item.notes ?? '',
      category: item.categoryName ?? '',
      selectedUnitId: item.unitId,
      estimatedPrice: formatNumberForInput(item.estimatedPrice?.amount),
      priority: item.priority,
      storeId: item.preferredStore?.id ?? null,
      storeName: item.preferredStore?.name ?? '',
      brand: item.brand?.name ?? '',
      brandId: item.brand?.id ?? null,
      netWeight: formatNumberForInput(item.netWeight),
      netWeightUnit: netWeightUnitLabel,
      netWeightUnitId: item.netWeightUnit?.id ?? null,
    });
  };

  /**
   * Set a field the user did not type into — the id behind an autocomplete pick,
   * or a value derived from another field. `shouldDirty` so it counts for edit
   * mode.
   */
  const setFieldValue = <K extends Path<ShoppingItemFormData>>(
    field: K,
    value: PathValue<ShoppingItemFormData, K>,
  ) => {
    // Excluded at the SOURCE, not subtracted from `isDirty` after: react-hook-form
    // mutates `dirtyFields` in place, so anything derived from it memoizes on an
    // identity that never changes. `isDirty` is a subscribed primitive.
    const tracked = DIRTY_TRACKED_FIELDS.includes(field);
    setValue(field, value, {
      shouldDirty: tracked,
      shouldValidate: isSubmitted,
    });
  };

  /** Parsed net weight, or undefined when the field is empty or not a number. */
  const parseNetWeightInput = (): number | undefined => {
    const raw = getValues('netWeight');
    if (!raw.trim()) return undefined;
    const value = parseDecimalInput(raw);
    return Number.isFinite(value) ? value : undefined;
  };

  // A typed unit is sent by id once the device or the API names it, since the
  // API refuses a word no unit has.
  const { resolveUnitId, unitToAdopt } = useResolveUnit();
  const { pickedOrHeld, unitNamedBy } = useHeldUnitResolver();
  const unitFieldsOf = async (selectedUnitId: string | null, text: string) =>
    lineUnitFields(await resolveUnitId(selectedUnitId, text), text);

  const buildUnitInput = async (): Promise<
    Pick<LineRequest, 'unit' | 'unitLabel'>
  > => {
    const { unit, selectedUnitId } = getValues();
    return (await unitFieldsOf(selectedUnitId, unit)) ?? {};
  };

  /** The weight's unit as its field changes: the one picked, else the one typed. */
  const selectNetWeightUnit = (picked: string | null) => {
    const unit = pickedOrHeld(picked, null, getValues('netWeightUnit'));
    setFieldValue('netWeightUnitId', unit.id);
    // The all-or-nothing rules read the id and report on the pair's fields.
    if (isSubmitted) void trigger(['netWeightUnit', 'netWeight']);
  };

  const [isAdopting, setIsAdopting] = useState(false);
  const adoptTypedWeightUnit = async () => {
    const { netWeightUnit, netWeightUnitId } = getValues();
    const unit = await unitToAdopt(netWeightUnit, netWeightUnitId);
    if (!unit) return;
    setValue('netWeightUnitId', unit.id);
    setValue('netWeightUnit', unit.label);
  };
  /** Save: a weight unit typed and not picked goes as the unit it names. */
  const submit = (onValid: SubmitHandler<ShoppingItemFormData>) => {
    void executeWithLoadingState(adoptTypedWeightUnit, setIsAdopting).then(() =>
      handleSubmit(onValid, reportValidationErrors)(),
    );
  };

  // Only dirty fields, for edit mode. `dirtyFields` OMITS clean fields, so every
  // read below is a truthiness check, never `=== false`. An estimate is in
  // `currencyCode`, the list's.
  const buildDirtyInput = async (currencyCode: string): Promise<LineEdit> => {
    const v = getValues();
    const netWeight = parseNetWeightInput();

    return {
      ...(dirtyFields.itemName && { itemName: v.itemName }),
      // FlexibleQuantity reads "1/3", "1 1/4", "0.5" — a period decimal only.
      ...(dirtyFields.quantityInput && {
        quantity: normalizeNumericTextForApi(v.quantityInput),
      }),
      // An emptied unit clears the line's unit, and its label with it.
      ...(dirtyFields.unit || dirtyFields.selectedUnitId
        ? (await unitFieldsOf(v.selectedUnitId, v.unit)) ?? { unit: null }
        : {}),
      ...(dirtyFields.notes && { notes: v.notes }),
      ...(dirtyFields.category && { categoryName: v.category }),
      // An emptied price is a clear: `PricingEstimatesInput.estimatedPrice` takes null.
      ...(dirtyFields.estimatedPrice && {
        pricing: {
          estimatedPrice: v.estimatedPrice
            ? { amount: parseDecimalInput(v.estimatedPrice), currencyCode }
            : null,
        },
      }),
      ...(dirtyFields.priority && { priority: v.priority }),
      ...(dirtyFields.storeId && {
        storePrefs: { preferredStoreId: v.storeId },
      }),
      // The server find-or-creates a brand name it does not know; `brand: null`
      // is the only way to remove one (omitting it leaves the brand alone).
      ...(dirtyFields.brand || dirtyFields.brandId
        ? { brand: refByIdOrName(v.brandId, v.brand) ?? null }
        : {}),
      // `netWeight: null` clears the value and its unit together on the server;
      // a unit is only ever sent beside a value, because a unit with no value
      // is rejected. A value with no unit keeps the row's existing unit.
      ...(dirtyFields.netWeight ||
      dirtyFields.netWeightUnit ||
      dirtyFields.netWeightUnitId
        ? {
            netWeight:
              netWeight === undefined
                ? { netWeight: null }
                : {
                    netWeight,
                    ...(v.netWeightUnitId && {
                      netWeightUnitId: v.netWeightUnitId,
                    }),
                  },
          }
        : {}),
    };
  };

  const parseQuantityInput = () => {
    const result = parseFractionalInput(getValues('quantityInput'));
    if (result === null || result <= 0) {
      return null;
    }
    return result;
  };

  return {
    // Typed fields render through `Controller control={control}`.
    control,
    submit,
    /** A typed unit is being looked up, before the form is checked. */
    isAdopting,
    /** Focuses a field rendered through `Controller`, by name, as the return key does. */
    setFocus,
    errors,
    /** Current values, subscribed — for logic and display, not for field wiring. */
    values,
    /** The unit the amount is in, where the device holds it. */
    amountUnit: unitNamedBy(values.selectedUnitId, values.unit) ?? null,
    /** True when any SUBMITTED field changed — see `setFieldValue`. */
    hasDirtyFields: isDirty,
    setFieldValue,
    selectNetWeightUnit,
    setFromItem,
    parseQuantityInput,
    parseNetWeightInput,
    buildUnitInput,
    buildDirtyInput,
  };
}
