import type { UnitType } from '#domain/measure';

/** A unit an amount is held or shown in, with what its label reads. */
export interface Unit {
  readonly id: string;
  readonly name: string;
  readonly symbol: string;
  readonly type: UnitType;
  readonly isDisplayedAsFraction: boolean;
  readonly localizedSymbolForms: {
    readonly one: string;
    readonly other: string;
  };
}

/**
 * The count the API lands an amount in where a write names no unit. By name,
 * as the API resolves its own: "piece" and "pc" can be separate rows.
 */
export const PIECE_REF: { readonly name: string } = { name: 'piece' };

/** A unit a count can be shown in: a dozen is twelve of its base piece. */
export interface CountedUnit extends Unit {
  readonly baseUnitId: string | null;
  readonly conversionFactor: number;
  readonly hasStandardCountFactor: boolean;
  readonly commonFractions: readonly number[] | null;
}
