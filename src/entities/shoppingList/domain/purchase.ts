/** What recording a line's purchase states. */
export interface PurchaseAmounts {
  readonly purchasedQuantity: number;
  /**
   * PER UNIT — the API multiplies it by `purchasedQuantity` to record
   * `Purchase.totalPrice`, and move-to-pantry derives its per-unit cost from it.
   */
  readonly purchasedPrice: number | null;
}

/**
 * The product a purchase bought, where the line names a concept above it: a
 * catalog item, or a barcode's product record, whose pack the price is for.
 */
export type BoughtProduct =
  | { readonly itemId: string }
  | { readonly variationId: string };
