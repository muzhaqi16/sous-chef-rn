import { firstNonBlank } from '#domain/firstNonBlank';
import { alertService } from '#services/alertService';
import { errorService } from '#services/errorService';
import { toastService } from '#services/toastService';
import { translateIn } from '#i18n';
import { parseFractionalInput } from '#utils/fractionUtils';
import {
  formatQuantityWithUnit,
  isUnchangedQuantity,
  resolveQuantityNotation,
  unitLabel,
} from '#utils/formatQuantity';
import { formatNumberForInput } from '#utils/formatters/number';
import { parseDecimalInput } from '#utils/parseDecimalInput';
import {
  editedAmount,
  type EditedStack,
} from '#entities/pantryItem/domain/editedAmount';
import {
  isInFreezer,
  type PantryItem,
} from '#entities/pantryItem/domain/pantryItem';
import { storageNowOf } from '#entities/pantryItem/pantryItemData';
import {
  useUpdatePantryItem,
  useUpdatePantryItemQuantity,
} from '#features/pantry/offline/pantryData';
import { usePantryUnitChange } from '#features/pantry/offline/unitChangeData';
import {
  pantryItemChanges,
  type PantryItemFormDirty,
  type PantryItemFormValues,
} from './pantryItemFormConfig';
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
  >;

export interface UsePantryItemFormSubmitParams {
  itemId: string | undefined;
  currentPantryId: string | undefined | null;
  existingPantryItem: StackToEdit | null;
  /** The packages the form opened on, which a date set in it is for. */
  packagesSeen?: readonly string[] | null | undefined;
  dirtyFields: PantryItemFormDirty;
  resolveUnitId: (id: string | null, symbol: string) => Promise<string | null>;
  /** Reports a problem the user can fix on the field it concerns. */
  reportFieldError: (
    field: UnitChangeField | 'netWeightUnit',
    message: string,
  ) => void;
  /** Runs once every write was applied or queued; a refusal keeps the form open. */
  onSuccess?: () => void;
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

interface EditWrites {
  updatePantryItem: ReturnType<typeof useUpdatePantryItem>['updatePantryItem'];
  updateQuantity: ReturnType<
    typeof useUpdatePantryItemQuantity
  >['updateQuantity'];
  unitChange: ReturnType<typeof usePantryUnitChange>;
}

interface EditInput {
  params: UsePantryItemFormSubmitParams;
  typed: PantryItemFormValues;
  currentItem: StackToEdit;
  itemId: string;
  edited: ReturnType<typeof editedAmount>;
}

/**
 * The save past its guards, outside the hook: a value block inside the hook's
 * `try` bails the React Compiler for the whole hook.
 */
async function saveEdit(
  { updatePantryItem, updateQuantity, unitChange }: EditWrites,
  { params, typed, currentItem, itemId, edited }: EditInput,
) {
  const typedQuantity = parseFractionalInput(typed.quantityInput ?? '');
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

  // The dozen the stack is already shown in: the amount is stated in it,
  // and nothing about the unit changes (11 pc shown in dozens, set to 1 doz).
  const shownIn = currentItem.displayUnit;
  const statedInShown =
    !!unitId && unitId !== edited.unit.id && unitId === shownIn?.id;
  const unitChanged = !!unitId && unitId !== edited.unit.id && !statedInShown;

  if (unitChanged) {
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
        // What the field shows, never the stored value it rounds: a
        // stack set to "1" holds exactly 1.
        amount:
          typedQuantity !== null && typedQuantity > 0
            ? typedQuantity
            : edited.quantity,
        packageSize: packageSizeOf(values),
        shownBefore: formatQuantityWithUnit(edited.quantity, edited.unit, {
          notation: resolveQuantityNotation(edited.unit.isDisplayedAsFraction),
        }),
      },
    );
    if (!changed) return;
  } else if (params.dirtyFields.quantityInput && typedQuantity) {
    // The seed is rounded to three places; sent back unedited it would
    // rewrite the stock, so the stored value goes instead.
    const keepsStored =
      !statedInShown && isUnchangedQuantity(typedQuantity, edited.quantity);
    const stands = await updateQuantity(itemId, {
      quantity: keepsStored
        ? formatNumberForInput(edited.quantity)
        : values.quantityInput ?? typedQuantity.toString(),
      inShownUnit: statedInShown || edited.statedIn !== null,
    });
    if (!stands) return;
  }

  // After the amount: the edit locks at the version its answer left.
  const changes = pantryItemChanges(values, params.dirtyFields);
  const { packagesSeen } = params;
  if (!(await updatePantryItem(itemId, changes, { packagesSeen }))) return;
  if (takenOutToThaw(itemId, currentItem)) {
    toastService.info(t('freeze.thawed', { name: currentItem.name }), {
      detail: t('freeze.thawedTip'),
    });
  }
  params.onSuccess?.();
}

/**
 * The edit form's save: the unit typed and the net weight's unit resolved, the
 * unit change or the amount, then the other fields the person changed.
 */
export function usePantryItemFormSubmit(params: UsePantryItemFormSubmitParams) {
  const { updatePantryItem } = useUpdatePantryItem();
  const { updateQuantity } = useUpdatePantryItemQuantity();
  const unitChange = usePantryUnitChange();

  const handleSave = async (typed: PantryItemFormValues) => {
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
        { updatePantryItem, updateQuantity, unitChange },
        { params, typed, currentItem, itemId, edited },
      );
    } catch (error) {
      errorService.reportError(error, {
        operation: 'updatePantryItem',
      });
      alertService.alert(t('labels.error'), t('itemForm.updateFailed'));
    }
  };

  return { handleSave };
}
