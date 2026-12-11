import type { MeasurementProfile, StockAmount } from '#domain/stockAmount';
import type { StorageState } from '#entities/pantryItem/domain/pantryItem';

/** A bought line put away in a pantry, as the move sheet states it. */
export interface MoveToPantryInput {
  readonly pantryId: string;
  /** What was bought, as stated: the server does any package arithmetic. */
  readonly amount: StockAmount;
  /** What one package holds as a count: 10 cans to the case. */
  readonly measurementProfile?: MeasurementProfile;
  readonly storageState?: StorageState;
  /** YYYY-MM-DD. */
  readonly expiresOn?: string;
  readonly removeFromList: boolean;
  /** The total paid; the server records it exactly and derives the unit price. */
  readonly totalCost?: number;
  readonly notes?: string;
}
