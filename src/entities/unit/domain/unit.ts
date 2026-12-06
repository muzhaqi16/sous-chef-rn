import type { UnitType } from '#domain/measure';

/** A unit an amount is held or shown in, with what its label reads. */
export interface Unit {
  id: string;
  name: string;
  symbol: string;
  type: UnitType;
  displayAsFraction: boolean;
  localizedSymbolForms: { one: string; other: string };
}

/** A unit a count can be shown in: a dozen is twelve of its base piece. */
export interface CountedUnit extends Unit {
  baseUnitId: string | null;
  conversionFactor: number;
  hasStandardCountFactor: boolean;
  commonFractions: readonly number[] | null;
}
