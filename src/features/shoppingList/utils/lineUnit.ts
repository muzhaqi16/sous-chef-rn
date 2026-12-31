import { firstNonBlank } from '#domain/firstNonBlank';
import { PIECE_REF } from '#entities/unit/domain/unit';
import type { UnitRef } from '#entities/shoppingList/domain/lineAdd';

/**
 * A shopping line's unit: the unit picked or its text names, by id; else a
 * piece, since the API refuses a word no unit has. The typed text rides as
 * `unitLabel` either way, so the line reads as typed. Undefined when the line
 * names no unit.
 */
export function lineUnitFields(
  unitId: string | null | undefined,
  unitText: string | null | undefined,
): { unit: UnitRef; unitLabel?: string } | undefined {
  const unitLabel = firstNonBlank(unitText)?.trim();
  const unit = unitId ? { id: unitId } : unitLabel && PIECE_REF;
  if (!unit) return undefined;
  return unitLabel ? { unit, unitLabel } : { unit };
}

/** A line's own word as its unit, which goes before its item's: "3 cans" of pieces. */
export function ownWordUnit(
  unitLabel: string | null | undefined,
): { symbol: string } | null {
  const word = firstNonBlank(unitLabel);
  return word ? { symbol: word } : null;
}
