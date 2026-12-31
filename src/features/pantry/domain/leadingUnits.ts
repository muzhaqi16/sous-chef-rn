/** How many units lead a picker; the rest wait behind More. */
const LEADING_UNITS = 3;

/**
 * The leading units, in the server's order. The package stays among them, so a
 * whole one is used without More, however far a last-used unit pushes it, and
 * so does a unit picked from More.
 */
export function leadingUnits<
  U extends { readonly unitId: string; readonly isTrackingUnit: boolean },
>(ranked: readonly U[], selectedUnitId: string | undefined): U[] {
  const isKept = (unit: U) =>
    unit.isTrackingUnit || unit.unitId === selectedUnitId;
  const shown = new Set(
    [...ranked.filter(isKept), ...ranked.filter(unit => !isKept(unit))].slice(
      0,
      LEADING_UNITS,
    ),
  );
  return ranked.filter(unit => shown.has(unit));
}
