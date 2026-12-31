import { expiryLabel, readExpiry } from '#domain/expiry';
import { firstNonBlank } from '#domain/firstNonBlank';
import { alertService } from '#services/alertService';
import { errorService } from '#services/errorService';
import { toastService } from '#services/toastService';
import { translateIn } from '#i18n';
import { todayKey } from '#utils/dateUtils';
import { parseFractionalInput } from '#utils/fractionUtils';
import {
  formatQuantityForInput,
  formatQuantityWithUnit,
  resolveQuantityNotation,
  unitLabel,
} from '#utils/formatQuantity';
import { parseDecimalInput } from '#utils/parseDecimalInput';
import {
  editedAmount,
  stockLevels,
  type EditedStack,
} from '#entities/pantryItem/domain/editedAmount';
import {
  isInFreezer,
  isKeptFrozen,
  type PantryItem,
} from '#entities/pantryItem/domain/pantryItem';
import {
  pantryItemsNow,
  storageNowOf,
} from '#entities/pantryItem/pantryItemData';
import { useUpdatePantryItem } from '#features/pantry/offline/pantryData';
import { usePantryUnitChange } from '#features/pantry/offline/unitChangeData';
import {
  pantryItemChanges,
  stockLevelChanges,
  type PantryItemFormDirty,
  type PantryItemFormValues,
} from '#features/pantry/utils/pantryItemFormConfig';
import { runUnitChange, type UnitChangeField } from './unitChangeFlow';

const t = translateIn('pantry');

type StackToEdit = EditedStack &
  Pick<
    PantryItem,
    | 'name'
    | 'storageState'
    | 'storageLocationType'
    | 'itemStorageState'
    | 'heldQuantity'
    | 'minQuantity'
    | 'restockQuantity'
  >;

/** A field a save can be refused over. */
export type RefusedField = UnitChangeField | 'netWeightUnit';

export interface UsePantryItemFormSubmitParams {
  itemId: string | undefined;
  currentPantryId: string | undefined | null;
  existingPantryItem: StackToEdit | null;
  /** The packages the form opened on, which a date set in it is for. */
  packagesSeen?: readonly string[] | null | undefined;
  dirtyFields: PantryItemFormDirty;
  resolveUnitId: (id: string | null, symbol: string) => Promise<string | null>;
  /** Reports a problem the user can fix on the field it concerns. */
  reportFieldError: (field: RefusedField, message: string) => void;
}

/** The form's net weight and its resolved unit, when both are given. */
function packageSizeOf(values: PantryItemFormValues) {
  const netWeight = parseDecimalInput(values.netWeight ?? '');
  const netWeightUnitId = values.netWeightUnitId;
  if (isNaN(netWeight) || netWeight <= 0 || !netWeightUnitId) return undefined;
  return { netWeight, netWeightUnitId };
}

/** Whether the save just made took food out of the freezer. */
const takenOutToThaw = (itemId: string, before: StackToEdit): boolean => {
  const now = storageNowOf(itemId);
  return (
    before.heldQuantity > 0 &&
    isInFreezer(before) &&
    now !== null &&
    !isInFreezer(now)
  );
};

/** Says what was saved: a corrected date can take the food off the list it was opened from. */
function tellSaved(itemId: string, { isDated }: { isDated: boolean }) {
  const [stack] = pantryItemsNow([itemId]);
  if (!stack) return;
  const { name, expiresOn, expiryKind } = stack;
  const expiry = isDated
    ? readExpiry(expiresOn, expiryKind, todayKey(), isKeptFrozen(stack))
    : null;
  toastService.success(
    t('itemForm.saved', { name }),
    expiry ? { detail: expiryLabel(expiry, t) } : undefined,
  );
}

interface EditWrites {
  updatePantryItem: ReturnType<typeof useUpdatePantryItem>['updatePantryItem'];
  unitChange: ReturnType<typeof usePantryUnitChange>;
  amountIn: (unitId: string) => string;
}

interface EditInput {
  params: UsePantryItemFormSubmitParams;
  typed: PantryItemFormValues;
  currentItem: StackToEdit;
  itemId: string;
  edited: ReturnType<typeof editedAmount>;
  onSaved: () => void;
}

/**
 * The save past its guards, outside the hook: a value block inside the hook's
 * `try` bails the React Compiler for the whole hook.
 */
async function saveEdit(
  { updatePantryItem, unitChange, amountIn }: EditWrites,
  { params, typed, currentItem, itemId, edited, onSaved }: EditInput,
) {
  const typedUnit = (typed.unit || '').trim();
  const netWeightUnitText = (typed.netWeightUnit ?? '').trim();

  // Against the label the field was seeded with.
  const unitTyped = !!typedUnit && typedUnit !== unitLabel(edited.unit);
  const unitId =
    firstNonBlank(typed.unitId) ??
    (unitTyped ? await params.resolveUnitId(null, typedUnit) : null);
  if (unitTyped && !unitId) {
    params.reportFieldError('unit', t('errors.unknownUnit'));
    return;
  }

  let netWeightUnitId = typed.netWeightUnitId;
  if (netWeightUnitText) {
    const resolvedNetWeightUnitId =
      firstNonBlank(typed.netWeightUnitId) ??
      (await params.resolveUnitId(null, netWeightUnitText));
    if (!resolvedNetWeightUnitId) {
      params.reportFieldError('netWeightUnit', t('errors.unknownUnit'));
      return;
    }
    netWeightUnitId = resolvedNetWeightUnitId;
  }
  const values = { ...typed, netWeightUnitId };

  // Left as worked out for them, the stock is converted: the field rounds it.
  const said = typed.quantityInput ?? '';
  const amount =
    unitId && said !== amountIn(unitId) ? parseFractionalInput(said) : null;
  // 11 pc of a stack shown in dozens reads in pieces: only a count in the
  // dozen changes it.
  const alreadyShownIn =
    unitId === currentItem.displayUnit?.id && amount === null;

  // Before the unit: a level is in the unit it was asked in, which the change
  // converts with the stock.
  const levels = stockLevelChanges(
    values,
    params.dirtyFields,
    stockLevels(currentItem).unit.id,
  );
  const movesUnit = !!unitId && unitId !== edited.unit.id && !alreadyShownIn;
  if (movesUnit) {
    if (!(await updatePantryItem(itemId, levels))) return;
    // The net weight is one package when a measure becomes a count.
    const changed = await runUnitChange(
      {
        preview: request => unitChange.preview(itemId, request),
        change: (request, seen, preview) =>
          unitChange.change(itemId, request, seen, preview),
        reportFieldError: params.reportFieldError,
      },
      {
        unitId,
        ...(amount !== null && { amount }),
        packageSize: packageSizeOf(values),
        shownBefore: formatQuantityWithUnit(edited.quantity, edited.unit, {
          notation: resolveQuantityNotation(edited.unit.isDisplayedAsFraction),
        }),
      },
    );
    if (!changed) return;
  }

  // After the unit: the edit locks at the version its answer left.
  const changes = {
    ...pantryItemChanges(values, params.dirtyFields),
    ...(!movesUnit && levels),
  };
  const { packagesSeen } = params;
  if (!(await updatePantryItem(itemId, changes, { packagesSeen }))) return;
  if (takenOutToThaw(itemId, currentItem)) {
    toastService.info(t('freeze.thawed', { name: currentItem.name }), {
      detail: t('freeze.thawedTip'),
    });
  } else if (movesUnit || Object.keys(changes).length > 0) {
    tellSaved(itemId, { isDated: changes.expiresOn !== undefined });
  }
  onSaved();
}

/**
 * The edit form's save: the unit typed and the net weight's unit resolved, the
 * unit change, then the other fields the person changed.
 */
export function usePantryItemFormSubmit(params: UsePantryItemFormSubmitParams) {
  const { updatePantryItem } = useUpdatePantryItem();
  const unitChange = usePantryUnitChange();

  /** What there is in `unitId`, as its field shows it; blank where unknown. */
  const amountIn = (unitId: string) =>
    params.itemId
      ? formatQuantityForInput(unitChange.heldIn(params.itemId, unitId))
      : '';

  /** `onSaved` runs once every write was applied or queued, never on a refusal. */
  const handleSave = async (
    typed: PantryItemFormValues,
    onSaved: () => void,
  ) => {
    if (!params.currentPantryId) {
      alertService.alert(t('labels.error'), t('itemForm.noPantrySelected'));
      return;
    }
    const currentItem = params.existingPantryItem;
    if (!currentItem || !params.itemId) {
      alertService.alert(t('labels.error'), t('errors.itemNotFound'));
      return;
    }
    const itemId = params.itemId;
    // What the form shows: "1 doz" for 12 pc shown in dozens.
    const edited = editedAmount(currentItem);

    try {
      await saveEdit(
        { updatePantryItem, unitChange, amountIn },
        { params, typed, currentItem, itemId, edited, onSaved },
      );
    } catch (error) {
      errorService.reportError(error, {
        operation: 'updatePantryItem',
      });
      alertService.alert(t('labels.error'), t('itemForm.updateFailed'));
    }
  };

  return { handleSave, amountIn };
}
