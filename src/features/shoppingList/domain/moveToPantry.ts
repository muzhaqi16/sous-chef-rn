import type { MeasurementProfile, StockAmount } from '#domain/stockAmount';
import type { StorageState } from '#entities/pantryItem/domain/pantryItem';
import type { UnitRef } from '#entities/shoppingList/domain/lineAdd';
import type { PurchaseStore } from '#entities/shoppingList/domain/purchase';

/** A bought line put away in a pantry, as the move sheet states it. */
export interface MoveToPantryInput {
  readonly pantryId: string;
  /** What was bought, as stated: the server does any package arithmetic. */
  readonly amount: StockAmount;
  /** The unit an amount naming none is in: the one picked, the line's, else the one typed. */
  readonly landsIn: UnitRef;
  /** What one package holds as a count: 10 cans to the case. */
  readonly measurementProfile?: MeasurementProfile;
  readonly storageState?: StorageState;
  /** YYYY-MM-DD. */
  readonly expiresOn?: string;
  readonly shouldRemoveFromList: boolean;
  /** The total paid; the server records it exactly and derives the unit price. */
  readonly totalCost?: number;
  readonly notes?: string;
  /** Where it was bought after all, corrected before it moves. */
  readonly correctedStore?: PurchaseStore;
}
