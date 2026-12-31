import type { Money } from '#domain/money';
import type {
  MeasurementProfile,
  PackageSize,
  StockAmount,
} from '#domain/stockAmount';
import type {
  AcquisitionMethod,
  ItemCondition,
  StorageState,
} from './pantryItem';

/** A thing named by its id, or by the name it is matched on. */
export type NamedRef =
  | { readonly id: string; readonly name?: never }
  | { readonly id?: never; readonly name: string };

/** An item a person typed rather than picked. */
export interface TypedItem {
  readonly id?: string | null;
  readonly name?: string | null;
  readonly brand?: string | null;
  readonly category?: NamedRef | null;
  /** The barcode on its package, which the item made for it takes. */
  readonly barcode?: string | null;
}

/** The item a new stack is of: picked, typed, or a product's variation. */
export type NewStackItem =
  | { readonly id: string; readonly inline?: never; readonly variation?: never }
  | {
      readonly id?: never;
      readonly inline: TypedItem;
      readonly variation?: never;
    }
  | {
      readonly id?: never;
      readonly inline?: never;
      readonly variation: string;
    };

/** An amount as stated, its unit the one picked or its typed text names. */
export type NewStackAmount =
  | StockAmount
  | {
      readonly measured: {
        readonly quantity: number | string;
        readonly unit?: { readonly id: string } | null;
      };
      readonly packages?: never;
    };

/** What a person states of a stack they add to a pantry. */
export interface NewPantryItem {
  readonly item: NewStackItem;
  readonly amount: NewStackAmount;
  readonly storage?: {
    readonly storageState?: StorageState | null;
    readonly condition?: ItemCondition | null;
    readonly location?: NamedRef | null;
    readonly storageNotes?: string | null;
  } | null;
  readonly purchase?: {
    readonly acquisitionMethod?: AcquisitionMethod | null;
    readonly storeId?: string | null;
    readonly costPerUnit?: Money | null;
  } | null;
  readonly expiresOn?: string | null;
  readonly tags?: readonly string[] | null;
  readonly thresholds?: {
    readonly minQuantity?: number | null;
    readonly restockQuantity?: number | null;
  } | null;
  readonly netWeight?: PackageSize | null;
  readonly measurementProfile?: MeasurementProfile | null;
}

/** What the new stack's row shows before the server answers, past what the add states. */
export interface NewPantryItemPreview {
  readonly itemId?: string | null;
  readonly unitId?: string | null;
  readonly expiresOn?: string | null;
  readonly storageLocationId?: string | null;
  /** A typed location's name. */
  readonly location?: string | null;
  readonly minQuantity?: number | null;
  readonly restockQuantity?: number | null;
  readonly condition?: ItemCondition | null;
  readonly acquisitionMethod?: AcquisitionMethod | null;
  readonly costPerUnit?: Money | null;
  /** The store it was bought at, by the name the person picked. */
  readonly store?: { readonly id: string; readonly name: string } | null;
  readonly storageNotes?: string | null;
  readonly tags?: readonly string[] | null;
}

/**
 * One of several stacks added at once. Its low levels and a location are left
 * out: an add of one stack follows up on them.
 */
export interface PantryAdd {
  /** The id its stack is added under, where it had one before. */
  readonly id?: string;
  readonly name: string;
  readonly stack: Omit<NewPantryItem, 'storage' | 'thresholds'> & {
    readonly storage?: Pick<
      NonNullable<NewPantryItem['storage']>,
      'condition' | 'storageState'
    >;
  };
  readonly local?: NewPantryItemPreview;
}
