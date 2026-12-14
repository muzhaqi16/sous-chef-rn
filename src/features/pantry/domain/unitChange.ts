import type { Seen } from '#domain/seen';
import type { Unit } from '#entities/unit/domain/unit';

/** How the server would move a stack: by a route, a recount, or by weight. */
export type UnitChangeMethod = 'CONVERSION' | 'RECOUNT' | 'WEIGHT';

/** Where the route is approximate: take the estimate, or the amount sent. */
export type UnitChangeResolution = 'CONVERT' | 'RECOUNT';

/** A unit as a preview names it. */
export type PreviewUnit = Pick<
  Unit,
  'id' | 'symbol' | 'isDisplayedAsFraction' | 'localizedSymbolForms'
>;

/** What moving a stack onto another unit would do, in the server's figures. */
export interface UnitChangePreview {
  /** Null where no route exists. */
  readonly method: UnitChangeMethod | null;
  readonly isExact: boolean | null;
  /** An empty stack takes no amount. */
  readonly willIgnoreQuantity: boolean;
  readonly fromUnit: PreviewUnit;
  readonly toUnit: PreviewUnit;
  readonly quantityBefore: number;
  readonly quantityAfter: number | null;
  /** What it holds in the new unit, its opened packages read as part. */
  readonly heldQuantityAfter: number | null;
  readonly batches: readonly {
    /** Null for a stack the server holds as one figure, with no batch row. */
    readonly batchId: string | null;
    readonly quantityBefore: number;
    readonly quantityAfter: number;
  }[];
  readonly minQuantityAfter: number | null;
  readonly restockQuantityAfter: number | null;
  readonly willDropNetWeight: boolean;
  readonly willDropPortions: boolean;
  readonly willDropThresholds: boolean;
  /** Another stack of the item already held in the new unit. */
  readonly conflictingPantryItemId: string | null;
  /** What the stack will read as: "1 doz" for 12 pc shown in dozens. */
  readonly displayAmountAfter: {
    readonly quantity: number;
    readonly localizedSymbol: string;
    readonly fraction: string | null;
  } | null;
  readonly refusal: {
    readonly code: string;
    readonly field: string;
    /** The route is approximate: the person picks the estimate or an amount. */
    readonly needsResolution: boolean;
  } | null;
}

export interface UnitChangeRequest {
  readonly unitId: string;
  readonly resolution?: UnitChangeResolution;
  /** What the stack holds in the new unit; read with RECOUNT or no route. */
  readonly quantity?: number;
  /** One new unit's size, when a measure becomes a count. */
  readonly packageSize?: {
    readonly netWeight: number;
    readonly netWeightUnitId: string;
  };
}

export type ChangeOutcome =
  | { status: 'changed' }
  | { status: 'conflict' }
  | { status: 'failed'; field: string | null; message: string };

export type PreviewOutcome =
  | {
      status: 'ready';
      preview: UnitChangePreview;
      /** The stack as this preview read it: a change confirmed from it locks on it. */
      seen: Seen;
    }
  | { status: 'offline' }
  | { status: 'failed' };

/**
 * What a preview asks of the person:
 * - `summary`: nothing — confirm the before and after;
 * - `estimate`: the route is approximate, so the estimate or an amount;
 * - `recount`: no route, so an amount in the new unit;
 * - `packageSize`: a measure becoming a count, so the size of one package;
 * - `refused`: the change cannot be made; the reason is shown.
 */
export type UnitChangeMode =
  | 'summary'
  | 'estimate'
  | 'recount'
  | 'packageSize'
  | 'refused';

export function unitChangeMode({
  conflictingPantryItemId,
  method,
  refusal,
}: Pick<
  UnitChangePreview,
  'conflictingPantryItemId' | 'method' | 'refusal'
>): UnitChangeMode {
  if (conflictingPantryItemId) return 'refused';
  if (refusal?.field === 'packageSize') return 'packageSize';
  if (refusal?.needsResolution) return 'estimate';
  if (method === null) {
    return !refusal || refusal.field === 'quantity' ? 'recount' : 'refused';
  }
  return refusal ? 'refused' : 'summary';
}
