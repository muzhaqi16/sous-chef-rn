import type { Money } from '#domain/money';
import type { LineOrigin } from './listLine';

/** What a line added on the device shows until the server answers. */
export interface NewLineShown {
  readonly itemName: string;
  readonly quantity?: number | null;
  readonly quantityInput?: string | null;
  readonly unitName?: string | null;
  readonly category?: string | null;
  /** The item it names; omitted, the one the request's item names. */
  readonly itemId?: string | null;
  readonly unitId?: string | null;
  /** The place the add asks for; none puts it on top. */
  readonly sortOrder?: string | null;
}

/**
 * The item a new line names: a catalog item, one typed for it (matched by
 * name, else created under its minted id), or a scanned product's record.
 */
export type LineItemRef =
  | {
      readonly itemId: string;
      readonly inline?: never;
      readonly variation?: never;
    }
  | {
      readonly inline: {
        readonly id?: string | null;
        readonly name?: string | null;
      };
      readonly itemId?: never;
      readonly variation?: never;
    }
  | {
      readonly variation: string;
      readonly itemId?: never;
      readonly inline?: never;
    };

/** A brand picked by id, or typed. */
export type BrandRef =
  | { readonly id: string; readonly name?: never }
  | { readonly name: string; readonly id?: never };

/** A unit picked by id, or typed as its name or symbol. */
export type UnitRef =
  | { readonly id: string; readonly name?: never; readonly symbol?: never }
  | { readonly name: string; readonly id?: never; readonly symbol?: never }
  | { readonly symbol: string; readonly id?: never; readonly name?: never };

/** A line as an add asks the server for it. */
export interface LineRequest {
  readonly item: LineItemRef;
  /** A number, or text such as "1 1/2". */
  readonly quantity?: number | string | null;
  readonly unit?: UnitRef | null;
  /** The unit as typed, so the line keeps its label. */
  readonly unitLabel?: string | null;
  readonly brand?: BrandRef | null;
  /** Both or neither: the server refuses a weight without its unit. */
  readonly netWeight?: {
    readonly netWeight?: number | null;
    readonly netWeightUnitId?: string | null;
  } | null;
  readonly notes?: string | null;
  readonly category?: string | null;
  readonly priority?: number | null;
  readonly sortOrder?: string | null;
  readonly pricing?: { readonly estimatedPrice?: Money | null } | null;
  readonly storePrefs?: { readonly preferredStoreId?: string | null } | null;
  /** The flow, recipe and planned meal the line was added for. */
  readonly recipeContext?: {
    readonly addedContext?: LineOrigin | null;
    readonly mealPlanId?: string | null;
    readonly mealPlanItemId?: string | null;
    readonly recipeId?: string | null;
    readonly recipeIngredientId?: string | null;
  } | null;
}

/**
 * What an edit changes on a line: a field left out stays as it is, and null
 * clears it.
 */
export interface LineEdit extends Omit<LineRequest, 'item' | 'recipeContext'> {
  readonly itemName?: string | null;
}

/** What an edit's fields show where it sends only an id. */
export interface ShownLabels {
  readonly brand: string;
  readonly store: string;
  readonly netWeightUnit: string;
}

/** How one line of a batch add ended. */
export interface AddedLine {
  /** Its place in the batch sent. */
  readonly index: number;
  /** The line it landed on; null when the server refused it. */
  readonly rowId: string | null;
  /** It was folded into a line the list already had. */
  readonly merged: boolean;
}
