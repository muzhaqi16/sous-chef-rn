/** What a queued shopping write restates as it is sent. */
import {
  restatingUnits,
  withCurrentUnits,
  type ReplayPreparer,
  type UnitRef,
} from '#apollo/offlineQueue/replayPreparation';
import { lineUnitIdOf } from '#entities/shoppingList/lineQuantity';
import { SHOPPING_LIST_ITEM_TABLE } from '#entities/shoppingList/listRows.generated';
import { PIECE_REF } from '#entities/unit/domain/unit';
import { heldRow } from '#replica/useRow';
import { isRecord } from '#utils/isRecord';

/** The piece `lineUnitOf` states for a line naming no unit. */
const isThePiece = (ref: UnitRef) =>
  ref.id === undefined && ref.symbol === PIECE_REF.symbol;

/**
 * An update made while its line named no unit (`inLineUnit`) states its
 * amounts in pieces. It queues behind the line's add, so by its replay the
 * line names the unit the server picked, which the pieces become.
 */
export const inTheLineUnit: ReplayPreparer = (mutation, context) => {
  const input: unknown = mutation.variables.input;
  const unitId =
    mutation.pendingWrite?.inputs.inLineUnit === true &&
    isRecord(input) &&
    typeof input.id === 'string'
      ? lineUnitIdOf(
          heldRow(SHOPPING_LIST_ITEM_TABLE, input.id)?.quantity ?? null,
        )
      : null;
  if (unitId === null) return withCurrentUnits(mutation, context);
  const restated = restatingUnits(input, ref =>
    isThePiece(ref) ? { id: unitId } : ref,
  );
  return withCurrentUnits(
    { ...mutation, variables: { ...mutation.variables, input: restated } },
    context,
  );
};
