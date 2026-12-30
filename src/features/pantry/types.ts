import type { AmountUnit } from '#domain/partLevels';
import type {
  ItemCondition,
  StorageState,
} from '#entities/pantryItem/domain/pantryItem';
import type {
  AdjustmentKind,
  UsagePurpose,
  WasteReason,
} from '#entities/pantryItem/domain/usage';
import type { Unit } from '#domain/reference';
import type { OpenPackage } from '#entities/pantryItem/domain/openPackage';
import type { PackageInside } from '#entities/pantryItem/domain/packages';
import type { OfferedAcquisitionMethod } from '#features/pantry/utils/itemEnumLabels';
import type { Amount, MeasureShape, UnitType } from '#domain/measure';
import type { UnitLabelSource } from '#utils/formatQuantity';
import type { Money } from '#domain/money';
import type { RestockContents } from '#domain/stockAmount';

/** A unit as `UnitPicker` renders it; the hooks that rank units produce this shape. */
export interface PickableUnit {
  unitId: string;
  /** The unit as the ranking returns it, to show. */
  unit: UnitLabelSource;
  unitType: UnitType;
  isTrackingUnit: boolean;
}

/** An amount of a stack in the unit `unitId`; null where the device cannot tell. */
export type ConvertHere = (amount: Amount, unitId: string) => number | null;

/** An amount and the unit it reads in: "11 pc", "2 doz". */
export interface ShownQuantity {
  quantity: number;
  unit: UnitLabelSource;
  /** The unit's own notation; null where a fraction wins. */
  isDisplayedAsFraction: boolean | null;
  /** Only an estimate says it, so it reads as "about". */
  isEstimated?: boolean;
}

export interface PantryActionSharedState {
  selectedUnitInfo: PickableUnit | null;
  setSelectedUnitInfo: (unit: PickableUnit) => void;
  /** Available quantity in the tracking unit, which is always the base. */
  trackingQuantity: number;
  trackingUnit: UnitLabelSource;
  trackingUnitId: string | undefined;
  /** A unit's notation as amounts of it are shown; null where unknown. */
  displayAsFractionOf: (unitId: string | undefined) => boolean | null;
  /** Selected unit, falling back to the tracking unit. */
  activeUnit: UnitLabelSource;
  activeUnitId: string | undefined;
  /** What the selected unit is; null until the device holds it. */
  activeUnitInfo: (AmountUnit & Pick<Unit, 'type'>) | null;
  /** A non-tracking unit is selected, so quantities need conversion. */
  isConvertedUnit: boolean;
  /**
   * Tracking units per selected unit when no conversion is needed: 1 for the
   * tracking unit, 12 for a dozen of it. Null for any other unit, and on a
   * dual-tracked stack, whose count moves by whole packages.
   */
  exactFactor: number | null;
  /** As `exactFactor`, on a dual-tracked stack too. */
  ownFactor: number | null;
  /** Whether every package of the stock holds as much as the next. */
  isOneSize: boolean;
  /**
   * What is left once `drawn` tracking units go, as the row will read it ("2
   * doz", "9 cans", "1 lb"); a restock draws a negative amount, in packages of
   * `each` where they are not the stack's own size.
   */
  leftAfter: (drawn: number, each?: PackageInside | null) => ShownQuantity;
  /** What is left as the row will read it once only `share` of the stock is. */
  leftAtShare: (share: number) => ShownQuantity;
  /** An amount in another unit, where the device can tell; else the server is asked. */
  convertHere: ConvertHere;
  /** The packages an amount in the net-weight unit makes; null with no size. */
  packagesOfNetWeight: (amount: number) => number | null;
  pantryItemId: string | undefined;
  /** Resolved from the ranked-units API, as is its step below. */
  defaultUnit: PickableUnit | null;
  /** The default unit's own step, whichever unit is picked. */
  defaultUnitIncrement: number | null;
  /** Null when the unit is the same or the conversion failed. */
  availableInSelectedUnit: number | null;
  availableLoading: boolean;
  conversionUnavailable?: boolean;
  /**
   * About what one of the selected unit takes of the stack, where only an
   * estimate says; null for a unit that converts.
   */
  estimate: Amount | null;
  /**
   * How much of the selected unit one is, of a food only counted whole: 1 for
   * an egg, 1/12 in dozens. Null where a part of one is an amount.
   */
  wholeOne: number | null;
  /** Asks what one package holds, where knowing it would replace the estimate. */
  onEnterSize: (() => void) | null;
  /** Dual-tracked items only. */
  remainingNetWeight: number | null;
  netWeightUnit: UnitLabelSource | undefined;
  netWeightUnitId: string | undefined;
  isDualTracked: boolean;
  portionUnitId: string | null;
  /** The one of the stack in use, or next to be; null where no single one is. */
  openPackage: OpenPackage | null;
  /** One of the stack holds something: a jar, a pack of 10, 1 pc of 900 g. */
  isPackaged: boolean;
}

/** One line of a stack's history: stock that came in, went out or was corrected. */
export interface UsageRecord {
  id: string;
  usedAt: string;
  quantityUsed: number;
  purpose: UsagePurpose;
  adjustmentKind: AdjustmentKind | null;
  usageUnit: UnitLabelSource | null;
  /** Who recorded it, where the home has more than one member. */
  who: string | null;
  /** What the person wrote on it; the server's fixed text is left out. */
  note: string | null;
  /** Why it was thrown out, where a reason was given. */
  wasteReason: WasteReason | null;
  /** On a purchase, what was paid, in its own currency; null when unknown. */
  totalCost: Money | null;
  /**
   * The amount as stated, read in both systems, where the stack moved by
   * another: a recount's, or a recipe's drawn on an estimate.
   */
  statedAmount: MeasureShape | null;
  /** The use is an estimate the person confirmed for `statedAmount`. */
  isEstimated: boolean;
}

export interface PackageSizeCorrectionInput {
  amount: number;
  unitId: string;
  /** A count states what the package is used by; anything else, its size. */
  unitType: UnitType | null;
  reason: string;
}

export type AddPantryItemFormData = {
  // Page 1 — Main
  itemName: string;
  brand: string;
  category: string;
  expirationDate: Date | null;
  /** Null is where the food is usually kept, which the server knows. */
  storageState: StorageState | null;
  // Page 2 — Details
  quantityInput: string;
  unit: string;
  unitId: string | null;
  unitType: UnitType | null;
  sizeInput: string;
  sizeUnitDisplay: string;
  sizeUnitId: string | null;
  sizeUnitType: UnitType | null;
  // Page 3 — Storage
  storageLocation: string;
  selectedStorageLocationId: string | null;
  storageNotes: string;
  condition: ItemCondition;
  tags: string;
  // Page 4 — Stock + Purchase
  minQuantity: string;
  restockQuantity: string;
  storeName: string;
  storeId: string | null;
  costPerUnit: string;
  acquisitionMethod: OfferedAcquisitionMethod;
};

/** How an amount was given: a preset is one the sheet filled in or offered. */
export type AmountGivenBy = 'level' | 'typed' | 'preset';

/** A use as the sheet states it. */
export interface StatedUse {
  /** In `usageUnitId`. */
  quantity: number;
  /** Everything there is, which the server takes as held. */
  all: boolean;
  purpose: UsagePurpose;
  notes: string;
  usageUnitId: string | undefined;
  /** What it takes of the stack, as shown, where only an estimate says. */
  estimate?: Amount | null;
}

/** A waste as the sheet states it. */
export interface StatedWaste {
  /** In `usageUnitId`. */
  quantity: number;
  /** Everything there is: a batch is thrown out whole. */
  all: boolean;
  wasteReason: WasteReason;
  isComposted: boolean;
  isRecycled: boolean;
  notes: string;
  usageUnitId: string | undefined;
  /** What it takes of the stack, as shown, where only an estimate says. */
  estimate?: Amount | null;
}

/** More of a stack, as the sheet states it. */
export interface StatedRestock {
  /** In `unitId`; packages where `contents` says what each holds. */
  quantity: number;
  unitId: string | undefined;
  contents: RestockContents | null;
  /** What it all cost; null where the person gave no price. */
  totalPaid: number | null;
  /** Where it was bought, which only a price states. */
  storeId: string | undefined;
  /** The day it expires; null leaves it to the server's estimate. */
  expiresOn: string | null;
  notes: string;
}

/** A batch a use or a waste is taken from alone: what it holds bounds it. */
export interface UsedBatch {
  /** In the stack's tracking unit. */
  quantity: number;
  /** What one of its packages holds, in the stack's net-weight unit. */
  netWeight: number | null;
  remainingNetWeight: number | null;
  /** How many pieces one of its packages holds; null where its stack says. */
  portionsPerTrackingUnit: number | null;
}
