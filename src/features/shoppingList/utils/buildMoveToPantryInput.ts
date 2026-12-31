import type { TranslationKey } from '#i18n';
import { resolveIntakeDraft, type IntakeField } from '#domain/intakeDraft';
import { contentsOf } from '#domain/stockAmount';
import { piecesHeld } from '#entities/unit/domain/piecesHeld';
import type { UnitIndex } from '#entities/unit/unitData';
import type { UnitRef } from '#entities/shoppingList/domain/lineAdd';
import type { MoveToPantryInput } from '#features/shoppingList/domain/moveToPantry';
import { toDateKey } from '#domain/dateKey';
import { parseFractionalInput } from '#utils/fractionUtils';
import { parseDecimalInput } from '#utils/parseDecimalInput';
import { parseMoneyInput } from '#utils/validation/common';
import {
  statesPackagesAsSize,
  type MoveToPantryFormValues,
} from './moveToPantryFormConfig';

type AmountField = 'unitValue' | 'quantityInput' | 'packageSizeInput';

/** The move to send, or the field stating a fact the amount still lacks. */
export type MoveToPantryBuild =
  | { input: MoveToPantryInput }
  | { missing: { field: AmountField; key: TranslationKey<'shoppingList'> } };

/** The field stating a fact the amount still lacks, and what it says. */
function missingFactField(
  missing: IntakeField,
  statedTheOtherWay: boolean,
): { field: AmountField; key: TranslationKey<'shoppingList'> } {
  switch (missing) {
    case 'unit':
      return { field: 'unitValue', key: 'moveToPantry.selectUnitError' };
    case 'quantity':
      // Stated the other way round, the package count is in the size's field.
      return {
        field: statedTheOtherWay ? 'packageSizeInput' : 'quantityInput',
        key: 'errors.invalidQuantity',
      };
    case 'packageSize':
      return {
        field: statedTheOtherWay ? 'quantityInput' : 'packageSizeInput',
        key: 'errors.field.netWeight',
      };
  }
}

/**
 * The unit an amount naming none is sent in: the one picked, else the list
 * line's, as a move read one before units were required. The form refuses a
 * typed word no unit has.
 */
function landingUnit(
  { unitId }: MoveToPantryFormValues,
  lineUnitId: string | null,
): UnitRef | null {
  const id = unitId ?? lineUnitId;
  return id ? { id } : null;
}

/**
 * The move a form that passed its schema states. A stated size carries its
 * unit and goes with a whole count in a counted unit: that many packages of
 * the picked unit, which the server records, or what packs of that unit hold.
 * Without one, the amount as typed, in the unit picked, else the line's
 * (`lineUnitId`).
 */
export function buildMoveToPantryInput(
  values: MoveToPantryFormValues,
  askPrice: boolean,
  lineUnitId: string | null,
  units: UnitIndex,
): MoveToPantryBuild {
  const quantity = parseFractionalInput(values.quantityInput);
  if (quantity === null) {
    return {
      missing: { field: 'quantityInput', key: 'errors.invalidQuantity' },
    };
  }

  const { unitId, packageSizeInput, packageSizeUnitId } = values;
  const contents =
    packageSizeInput.trim() && packageSizeUnitId
      ? {
          amount: parseDecimalInput(packageSizeInput),
          unitId: packageSizeUnitId,
          unitType: values.packageSizeUnitType,
        }
      : null;
  const statedTheOtherWay =
    contents !== null && !!unitId && statesPackagesAsSize(values);
  const pack = contents && piecesHeld(contents, unitId ?? lineUnitId, units);
  const { packageSize, measurementProfile } = contentsOf(
    statedTheOtherWay || pack ? null : contents,
  );
  const { amount, unresolved } = statedTheOtherWay
    ? resolveIntakeDraft({
        purchased: {
          quantity: contents.amount,
          intent: 'packages',
          packageSize: { netWeight: quantity, netWeightUnitId: unitId },
          unitId: contents.unitId,
        },
      })
    : resolveIntakeDraft({
        purchased: {
          quantity: quantity * (pack?.quantity ?? 1),
          intent: contents === null || pack ? 'measured' : 'packages',
          packageSize,
          unitId,
        },
        // A unit typed and not resolved goes as the list line's.
        unitFromRoute: true,
      });
  if (!amount) {
    const [missing = 'quantity'] = unresolved;
    return { missing: missingFactField(missing, statedTheOtherWay) };
  }
  const landsIn = landingUnit(values, lineUnitId);
  if (!landsIn) {
    return { missing: missingFactField('unit', statedTheOtherWay) };
  }

  return {
    input: {
      pantryId: values.pantryId ?? '',
      amount,
      landsIn,
      measurementProfile,
      storageState: values.storageState ?? undefined,
      expiresOn: values.expirationDate
        ? toDateKey(values.expirationDate)
        : undefined,
      shouldRemoveFromList: values.shouldRemoveFromList,
      // The field asks for the TOTAL paid, as Mark Purchased does; the server
      // records it exactly and derives the unit price.
      totalCost: askPrice
        ? parseMoneyInput(values.actualPriceInput) ?? undefined
        : undefined,
      notes: values.notes || undefined,
    },
  };
}
