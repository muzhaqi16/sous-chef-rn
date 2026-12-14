import type { UnitType } from './measure';

/** A label's form for one, and for every other number. */
export interface LabelForms {
  readonly one: string;
  readonly other: string;
}

/** A unit as the reference data states it, in the reader's language. */
export interface Unit {
  readonly id: string;
  readonly name: string;
  readonly symbol: string;
  readonly localizedSymbolForms: LabelForms;
  readonly localizedNameForms: LabelForms;
  readonly type: UnitType;
  readonly isCommon: boolean;
  readonly sortOrder: number;
  readonly isDisplayedAsFraction: boolean;
  readonly commonFractions: readonly number[] | null;
  readonly conversionFactor: number;
  readonly baseUnitId: string | null;
  readonly hasStandardCountFactor: boolean;
}

/** A currency, retired ones included: a cost recorded in one still shows. */
export interface Currency {
  readonly id: string;
  readonly currencyCode: string;
  readonly name: string;
  readonly symbol: string;
  /** The precision the server stores its amounts in. */
  readonly decimalPlaces: number;
  /** False once nobody may choose it any more. */
  readonly isActive: boolean;
}

/** A store chain, as a store or a usual store names one. */
export interface StoreChain {
  readonly id: string;
  readonly name: string;
}

/** The limits the device shares with the server. */
export interface OfflineLimits {
  /** Days of history a held scope keeps. */
  readonly historyWindowDays: number;
  /** Days a queued write stays safe to replay. */
  readonly replayWindowDays: number;
}
