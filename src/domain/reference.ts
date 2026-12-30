import type { UnitType } from './measure';

/** A unit as the reference data states it, in English; `unitLabel` words it. */
export interface Unit {
  readonly id: string;
  readonly name: string;
  readonly symbol: string;
  readonly type: UnitType;
  readonly isCommon: boolean;
  readonly isMetric: boolean;
  readonly sortOrder: number;
  readonly isDisplayedAsFraction: boolean;
  readonly commonFractions: readonly number[] | null;
  readonly conversionFactor: number;
  readonly baseUnitId: string | null;
  readonly hasStandardCountFactor: boolean;
  /** A container (jar, bag), not a piece, a portion or a measure. */
  readonly isContainer: boolean;
  /** The step an amount in it is rounded to (1 for g, 0.5 for fl oz). */
  readonly step: number;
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
