import type { ExpiryKind } from '#domain/expiry';
import type { ImageSet } from '#domain/image';
import type { Amount, Measure } from '#domain/measure';
import type { Money } from '#domain/money';
import type { StorageType } from '#entities/storageLocation/domain/storageLocation';
import type { CountedUnit, Unit } from '#entities/unit/domain/unit';

/** Where a batch stands: still in use, used up, or thrown out. */
export type BatchStatus = 'ACTIVE' | 'DEPLETED' | 'WASTED';

/** How a stack is kept; NONE is no particular temperature. */
export type StorageState = 'AMBIENT' | 'FROZEN' | 'NONE' | 'REFRIGERATED';

export const STORAGE_STATES: readonly StorageState[] = [
  'AMBIENT',
  'FROZEN',
  'NONE',
  'REFRIGERATED',
];

/** How a stack is holding up. */
export type ItemCondition = 'EXPIRED' | 'FAIR' | 'GOOD' | 'SPOILED';

/** How a stack came into the pantry. */
export type AcquisitionMethod =
  | 'BARCODE_SCAN'
  | 'GIFTED'
  | 'HOMEGROWN'
  | 'OTHER'
  | 'PURCHASED'
  | 'SHOPPING_LIST';

/** The unit a stack is held in, with the fractions it is shown in. */
export interface StackUnit extends Unit {
  readonly commonFractions: readonly number[] | null;
  /** A container (jar, bag), not a piece, a portion or a measure. */
  readonly isContainer: boolean;
}

/** The unit a package's size is stated in. */
export interface SizeUnit extends Unit {
  /** The step an amount in it is rounded to. */
  readonly step: number;
}

/** A unit the server offers for using or restocking a stack, by its rank. */
export interface RankedUnit {
  readonly unit: CountedUnit;
  readonly rank: number;
  /** The step an amount in it moves by. */
  readonly defaultIncrement: number | null;
  readonly isWholeContainer: boolean;
}

/** A kitchen measure only an estimate relates to a stack. */
export interface EstimatedUnit {
  readonly unit: CountedUnit;
  /** About how much of the stack one takes, in its own unit or its size's. */
  readonly takes: Amount;
}

/** The units a stack is used in and restocked in, as the server ranks them. */
export interface StackUnits {
  readonly use: readonly RankedUnit[];
  /** What a use takes beside those, each an estimate, smallest first. */
  readonly estimated: readonly EstimatedUnit[];
  readonly restock: readonly RankedUnit[];
}

/** A stack in a pantry: one food, held in its own unit. */
export interface PantryItem {
  readonly id: string;
  readonly pantryId: string;
  /** The catalog item it is a stack of. */
  readonly itemId: string;
  /** The food it is, whatever its brand; its own item until the server says. */
  readonly foodId: string;
  /** The foods it is a kind of: whole milk is milk. None until the server says. */
  readonly broaderFoodIds: readonly string[];
  /**
   * The foods it counts towards in a recipe: its own, the broader ones, and what
   * a cook makes from any of them (lemon juice from lemons). None until the
   * server says.
   */
  readonly coveredFoodIds: readonly string[];
  readonly name: string;
  readonly quantity: number;
  /** The unit it is held in, by id: named before the device holds the unit. */
  readonly unitId: string;
  /** That unit; null until the device holds the reference data naming it. */
  readonly unit: StackUnit | null;
  /** A count multiple the stack reads in where it comes out whole (1 doz). */
  readonly displayUnit: CountedUnit | null;
  readonly netWeightUnit: SizeUnit | null;
  readonly portionUnitId: string | null;
  readonly amountLeft: Measure;
  /** The amount as the stack shows it, in its display unit when it has one. */
  readonly displayAmount: Amount;
  readonly remaining: Measure | null;
  readonly remainingNetWeight: number | null;
  readonly lastUsedAt: string | null;
  readonly image: ImageSet;
  /** What the stack holds now, in its own unit; 0 once it is used up. */
  readonly heldQuantity: number;
  /** At or under the minimum set for it; never with none set. */
  readonly isLowStock: boolean;
  readonly expiresOn: string | null;
  readonly expiryKind: ExpiryKind | null;
  /** The date a move to the freezer sets; null where freezing does not help. */
  readonly ifFrozenExpiresOn: string | null;
  readonly ifFrozenExpiryKind: ExpiryKind | null;
  /** A package was already past its date when frozen: the freezer kept nothing. */
  readonly wasPastDateWhenFrozen: boolean;
  /** How far a "still good" answer moves its date, in days, and as what. */
  readonly stillGoodStepDays: number | null;
  readonly stillGoodKind: ExpiryKind | null;
  /** The location it is kept in, when it has one, its name and its kind. */
  readonly storageLocationId: string | null;
  readonly storageLocationName: string | null;
  readonly storageLocationType: StorageType | null;
  /** The unopened packages among what it holds. */
  readonly fullPackages: number;
  readonly activeBatchCount: number;
  /** What one package holds, in its net weight unit. */
  readonly netWeight: number | null;
  /** The unit its last use was stated in. */
  readonly consumeUnitId: string | null;
  readonly portionUnit: Unit | null;
  readonly portionsPerTrackingUnit: number | null;
  /** The unit it is never split below: an egg's piece. Null where a part of one is an amount. */
  readonly wholeOnlyUnitId: string | null;
  readonly remainingPortions: number | null;
  readonly brandName: string | null;
  readonly storageState: StorageState;
  /** How its item is normally kept, or that item's concept. */
  readonly itemStorageState: StorageState;
  /** How many days its item keeps unopened; null where neither it nor its concept says. */
  readonly shelfLifeDays: number | null;
  readonly condition: ItemCondition;
  readonly storageNotes: string | null;
  readonly tags: readonly string[];
  /** At or below it, the stack reads as low. */
  readonly minQuantity: number | null;
  /** What a restock of it brings it up to. */
  readonly restockQuantity: number | null;
  /** When it was added. */
  readonly createdAt: string;
}

/** A stack whose unit the device holds: what an amount on it is worked in. */
export type StackWithUnit<S extends PantryItem = PantryItem> = S & {
  readonly unit: StackUnit;
};

const holdsItsUnit = <S extends PantryItem>(
  stack: S,
): stack is StackWithUnit<S> => stack.unit !== null;

/** `stack` once the device holds its unit; null before then. */
export const withItsUnit = <S extends PantryItem>(
  stack: S | null,
): StackWithUnit<S> | null => (stack && holdsItsUnit(stack) ? stack : null);

/**
 * Whether the stack's unit is named: one added by name while offline waits for
 * the server to say it, and no amount can be stated before then.
 */
export const hasNamedUnit = ({ unitId }: Pick<PantryItem, 'unitId'>): boolean =>
  unitId !== '';

/**
 * A brand or location picked by its id, else typed: the server finds or
 * creates it by its name.
 */
export interface PickedName {
  readonly id: string | null;
  readonly name: string;
}

/**
 * What an edit changes on a stack, in the app's values: a field left out is
 * left as it is, and a null clears it.
 */
export interface PantryItemChanges {
  readonly name?: string;
  readonly brand?: PickedName | null;
  readonly storageState?: StorageState;
  readonly condition?: ItemCondition;
  readonly location?: PickedName | null;
  readonly storageNotes?: string;
  readonly expiresOn?: string | null;
  readonly tags?: readonly string[];
  readonly minQuantity?: number | null;
  readonly restockQuantity?: number | null;
  /** The unit both levels are in; the stack's own where none is given. */
  readonly levelUnitId?: string;
  /** What one package holds, in `netWeightUnitId` when that is given. */
  readonly netWeight?: number | null;
  readonly netWeightUnitId?: string | null;
}

/** What says how cold a stack is kept. */
export type StackStorage = Pick<
  PantryItem,
  'storageState' | 'storageLocationType' | 'itemStorageState'
>;

/**
 * Whether a stack is in the freezer, as the API dates it: its own cold state
 * says, else a cold place it is in, else how its item is kept. Ambient says
 * nothing, as every stack starts there.
 */
export const isInFreezer = ({
  storageState,
  storageLocationType,
  itemStorageState,
}: StackStorage): boolean => {
  if (storageState === 'FROZEN' || storageState === 'REFRIGERATED') {
    return storageState === 'FROZEN';
  }
  return storageLocationType === 'FREEZER' ||
    storageLocationType === 'REFRIGERATOR'
    ? storageLocationType === 'FREEZER'
    : itemStorageState === 'FROZEN';
};

/**
 * Whether the freezer is what keeps a stack's food: its date is then when its
 * quality drops. Food frozen past its date is read as if it were not.
 */
export const isKeptFrozen = (
  stack: StackStorage & Pick<PantryItem, 'wasPastDateWhenFrozen'>,
): boolean => isInFreezer(stack) && !stack.wasPastDateWhenFrozen;

/** Stock of a stack that came at one time, used and dated on its own. */
export interface PantryItemBatch {
  readonly id: string;
  readonly pantryItemId: string;
  readonly batchNumber: number;
  readonly quantity: number;
  readonly status: BatchStatus;
  /** A package of it is open: opened by hand, or left part-used. */
  readonly isOpened: boolean;
  /** The day it was opened; null while closed, or while nobody said when. */
  readonly openedAt: string | null;
  readonly expiresOn: string | null;
  readonly expiryKind: ExpiryKind | null;
  /** It was already past its date when it was frozen. */
  readonly wasPastDateWhenFrozen: boolean;
  readonly isExpiryManual: boolean;
  readonly netWeight: number | null;
  /** The unit its own package size is in; null until the device holds it. */
  readonly netWeightUnit: Unit | null;
  readonly packageSize: Measure | null;
  readonly remaining: Measure | null;
  readonly remainingNetWeight: number | null;
  /** How many pieces one of its packages holds; null where its stack says. */
  readonly portionsPerTrackingUnit: number | null;
  readonly store: { readonly id: string; readonly name: string } | null;
  /** What was paid for `per` of the unit it was bought in. */
  readonly unitPrice: { readonly money: Money; readonly per: Amount } | null;
  /** What was paid for all its purchase brought; batches an opening split share it. */
  readonly totalPrice: Money | null;
  /** What is left of it is worth. */
  readonly totalCost: Money | null;
  /** The day of its purchase (a receipt's printed one); null when none is recorded. */
  readonly purchasedOn: string | null;
  readonly createdAt: string;
  readonly depletedAt: string | null;
  readonly notes: string | null;
}
