const ITEM = 'pantry-item';

/**
 * The pantry's testIDs, imported by the app and the e2e page objects alike. It
 * has no imports: Detox's Jest reads it by relative path, outside the aliases.
 */
export const pantryTestIDs = {
  /** Today's question on how close the pantry is to the kitchen. */
  pantryCheck: 'pantry-check',
  pantryCheckNotNow: 'pantry-check-not-now',
  pantryCheckAnswer: (accuracy: string) => `pantry-check-${accuracy}`,
  stockCheckEntry: 'pantry-stock-check-entry',
  /** The way back to packages scanned and not saved. */
  unsavedScansEntry: 'pantry-unsaved-scans-entry',
  stockCheckNotNow: 'pantry-stock-check-not-now',
  /** A batch row's use, taken from that batch alone. */
  batchMenu: (batchId: string) => `pantry-batch-menu-${batchId}`,
  batchUse: (batchId: string) => `pantry-batch-use-${batchId}`,
  stockCheckSave: 'pantry-stock-check-save',
  stockCheckRow: (pantryItemId: string) => `pantry-stock-check-${pantryItemId}`,
  /** A count's parts, on Fix the count and in a stock check's row alike. */
  countAmount: 'pantry-count-amount',
  countLeft: 'pantry-count-left',
  countAlreadyHere: 'pantry-count-already-here',
  countExtraDate: 'pantry-count-extra-date',
  countJustBought: 'pantry-count-just-bought',
  countPrice: 'pantry-count-price',
  countNote: 'pantry-count-note',
  countSave: 'pantry-count-save',
  /** How full a package is, Empty to Full, and a mark that sets it. */
  packageLevel: 'pantry-package-level',
  packageLevelMark: (level: number) => `pantry-package-level-${level}`,
  stockCheckAnswer: (pantryItemId: string, answer: string) =>
    `pantry-stock-check-${pantryItemId}-${answer}`,
  screen: 'pantry-screen',
  /** Confirm on the consume, waste and restock sheets. */
  actionConfirm: 'pantry-action-confirm',
  consumeQuantity: 'pantry-consume-quantity',
  wasteAmount: 'pantry-waste-amount',
  openedCount: 'pantry-opened-count',
  openedCountSave: 'pantry-opened-count-save',
  consumeUseAll: 'pantry-consume-use-all',
  consumeDetails: 'pantry-consume-details',
  /** Asks what one package holds, where a use rests on an estimate of it. */
  enterSize: 'pantry-enter-size',
  sizeInput: 'pantry-size-input',
  sizeUnit: 'pantry-size-unit',
  sizeSave: 'pantry-size-save',
  loading: 'pantry-loading',
  list: 'pantry-list',
  listSkeletonOverlay: 'pantry-list-skeleton-overlay',
  refreshControl: 'pantry-refresh-control',
  searchInput: 'pantry-search-input',
  selectPantryButton: 'pantry-select-pantry-button',
  emptyState: 'pantry-empty-state',
  sortButton: 'pantry-sort-button',
  sortModal: 'pantry-sort-modal',
  sortDirection: 'pantry-sort-direction',
  /** The prefix of the storage-location chips. */
  locationTabPrefix: 'pantry-location-tab',
  addAllLowStockButton: 'add-all-low-stock',

  itemDetail: 'pantry-item-detail',
  /** The amount left, beside the item's name on its detail. */
  detailAmount: 'pantry-item-detail-amount',
  itemRemoved: 'pantry-item-removed',
  itemHidden: 'pantry-item-hidden',
  itemDiscardButton: 'pantry-item-discard-button',
  itemStopTrackingDateButton: 'pantry-item-stop-tracking-date-button',
  itemStillGoodButton: 'pantry-item-still-good-button',
  itemFreezeButton: 'pantry-item-freeze-button',
  stockCheckFreeze: (pantryItemId: string) =>
    `pantry-stock-check-${pantryItemId}-freeze`,
  itemAddToListButton: 'pantry-item-add-to-list-button',
  /** The four jobs under the amount on the detail. */
  itemBoughtMoreButton: 'pantry-item-bought-more-button',
  itemUseButton: 'pantry-item-use-button',
  itemThrowOutButton: 'pantry-item-throw-out-button',
  itemCountButton: 'pantry-item-count-button',
  itemOpenedTodayButton: 'pantry-item-opened-today-button',
  itemCorrectSizeButton: 'pantry-item-correct-size-button',
  itemEditButton: 'pantry-item-edit-button',
  itemDeleteButton: 'pantry-item-delete-button',
  itemReportPhotoButton: 'pantry-item-report-photo-button',
  /** "Not this item?" on the detail, and the sheet it opens. */
  itemRelinkButton: 'pantry-item-relink-button',
  relinkSheet: 'pantry-relink-sheet',
  relinkSearchInput: 'pantry-relink-search-input',
  relinkCandidate: (itemId: string) => `pantry-relink-candidate-${itemId}`,

  /** `testIDPrefix` of the catalog's add-item sheet when the pantry hosts it. */
  addItemSheetPrefix: 'add-pantry-item',
  addDetailsModal: 'add-pantry-item-details-modal',
  addDetailsTitle: 'add-pantry-item-title',
  addDetailsNameInput: 'add-pantry-item-name-input',
  addDetailsQuantityInput: 'add-pantry-item-quantity-input',
  addDetailsUnitPicker: 'add-pantry-item-unit-picker',
  addDetailsSizeInput: 'add-pantry-item-size-input',
  addDetailsSizeUnitPicker: 'add-pantry-item-size-unit-picker',
  restockDifferentSize: 'restock-different-size',
  restockQuantity: 'restock-quantity',
  restockDate: 'restock-date',
  restockPrice: 'restock-price',
  /** Fills in what this amount costs at the price last paid. */
  restockLastPrice: 'restock-last-price',
  restockStore: 'restock-store',
  restockStoreField: 'restock-store-field',
  restockAddNote: 'restock-add-note',
  restockNote: 'restock-note',
  addDetailsSubmitButton: 'add-pantry-item-submit-button',
  addDetailsCancelButton: 'add-pantry-item-cancel-button',

  editItemModal: 'edit-pantry-item-modal',
  editItemSubmitButton: 'edit-pantry-item-submit-button',
  editItemQuantityInput: 'edit-pantry-item-quantity-input',
  editItemUnitPicker: 'edit-pantry-item-unit-picker',

  sortOption: (key: string) => `pantry-sort-option-${key}`,
  /** The add-details sheet's page indicator, by page index. */
  addDetailsPage: (index: number) => `add-pantry-item-page-${index}`,
  /** A row by its item id; it is also the row's swipe-action prefix. */
  item: (itemId: string) => `${ITEM}-${itemId}`,
  itemQuantity: (itemId: string) => `${ITEM}-${itemId}-quantity`,
  /** The analytics tab shown, which a pull refreshes. */
  analyticsTab: 'pantry-analytics-tab',
  /** A row's photo, and the status line under its name. */
  itemPhoto: (itemId: string) => `${ITEM}-${itemId}-photo`,
  itemStatus: (itemId: string) => `${ITEM}-${itemId}-status`,
  /** A swipe action on any row, for a test that cannot know the item id. */
  anyItemSwipeAction: (actionKey: string) =>
    new RegExp(`^${ITEM}-.+-${actionKey}$`),
};
