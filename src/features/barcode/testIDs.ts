/**
 * The barcode feature's testIDs, shared by the app and the e2e specs. No
 * imports: Detox's Jest reads this by relative path, outside the aliases.
 */
export const barcodeTestIDs = {
  /** `ProductResultCard`'s edit action: the press target, and its label. */
  productEditAction: 'product-result-edit-action',
  /** What has been scanned for the pantry, under the camera, and its way on. */
  scanTray: 'scan-tray',
  scanDone: 'scan-done',
  /** Everything scanned, to check and save. */
  scanReviewScreen: 'scan-review-screen',
  scanReviewMenu: 'scan-review-menu',
  scanListPlace: 'scan-list-place',
  scanMore: 'scan-more',
  scanSave: 'scan-save',
  /** A scanned product's row, in either place, by its id. */
  scannedRow: (id: string) => `scanned-row-${id}`,
  scannedRowCount: (id: string) => `scanned-row-count-${id}`,
  scannedRowTakeOut: (id: string) => `scanned-row-take-out-${id}`,
  scannedRowAlerts: (id: string) => `scanned-row-alerts-${id}`,
  /** Who in the household those alerts concern. */
  scannedAlertsSheet: 'scanned-alerts-sheet',
  /** The sheet that row opens. */
  scannedProductName: 'scanned-product-name',
  scannedProductPlace: 'scanned-product-place',
  scannedProductSave: 'scanned-product-save',
  scannedProductAbout: 'scanned-product-about',
  scanAmountQuantity: 'scan-amount-quantity',
  scanAmountUnit: 'scan-amount-unit',
  scanAmountSize: 'scan-amount-size',
  scanAmountSizeUnit: 'scan-amount-size-unit',
  /** The expiry date a pantry add states. */
  scanExpiry: 'scan-expiry',
  /** The scan's add to its destination (a list, the cart). */
  scanAdd: 'scan-add',
  /** The scanned product's nutrition card. */
  productNutrition: 'product-nutrition',
  /** The household's dietary alerts on a scan, and its offline note. */
  householdAlerts: 'household-alerts',
  householdUnchecked: 'household-unchecked',
  /** The label caveat alone, on a checked product that matched nothing. */
  householdCaveat: 'household-caveat',
  /** A product of the same kind that raises no alert. */
  householdAlternative: (itemId: string) => `household-alternative-${itemId}`,
  /** Store mode's price lines on a scan, and its shelf price at each store. */
  storePrices: 'store-prices',
  storeShelfPrices: 'store-shelf-prices',
  /** Where a scanned product comes from and who owns its brand. */
  productOrigin: 'product-origin',
  /** The user's own lists a scanned brand is on, and the add action. */
  brandListings: 'brand-listings',
  addBrandToList: 'add-brand-to-list',
};
