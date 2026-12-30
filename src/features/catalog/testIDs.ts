/**
 * The catalog's testIDs. The add-item sheet and its pickers are hosted by other
 * features under a caller prefix (`add-pantry-item`, `add-shopping-item`), so
 * those ids are builders taking it. No imports: e2e reads this by relative path.
 */
export const catalogTestIDs = {
  addItemFormSubtitle: 'add-item-form-subtitle',
  addItemFormSubmit: 'add-item-form-submit',
  addItemFormClose: 'add-item-form-close',
  barcodeInfoFormat: 'barcode-info-format',
  /** The review path's required note, `fields.tsx`'s `editReason`. */
  addItemFormEditNoteInput: 'add-item-form-edit-note-input',
  reportItemReasonInput: 'report-item-reason-input',
  reportItemCancelButton: 'report-item-cancel-button',
  reportItemSubmitButton: 'report-item-submit-button',
  dropdownSpacer: 'dropdown-spacer',
  dropdownList: 'dropdown-list',
  /** `ItemPhotoViewer`'s "report wrong photo" on a public item's photo. */
  photoViewerReportButton: 'photo-viewer-report-button',
  /** `ItemPhotoViewer`'s "use this photo" for a household's entries. */
  photoViewerUseButton: 'photo-viewer-use-button',
  /** A detail screen's "change photo", and `EntryPhotoSheet`'s choices. */
  entryPhotoChangeButton: 'entry-photo-change-button',
  entryPhotoSheet: 'entry-photo-sheet',
  entryPhotoTake: 'entry-photo-take',
  entryPhotoChoose: 'entry-photo-choose',
  entryPhotoPickItemPhoto: 'entry-photo-pick-item-photo',
  entryPhotoUseCatalog: 'entry-photo-use-catalog',
  /** `ItemPhotoCarousel`'s pages, which a swipe pages through. */
  photoCarouselPages: 'photo-carousel-pages',
  /** `PhotoCredit`: a licensed photo's credit and licence links. */
  photoCreditButton: 'photo-credit-button',
  photoCreditSource: 'photo-credit-source',
  photoCreditLicense: 'photo-credit-license',
  /** `StoreShelfPriceList`: one store's row, and the control showing the rest. */
  storeShelfPrice: (storeId: string) => `store-shelf-price-${storeId}`,
  storeShelfPricesShowMore: 'store-shelf-prices-show-more',
  /** The same for another product of the item's kind, under "Similar products". */
  storeShelfSimilarPrice: (storeId: string) =>
    `store-shelf-similar-price-${storeId}`,
  storeShelfSimilarShowMore: 'store-shelf-similar-show-more',
  /** `UsualStoresScreen`; a row (its swipe actions take it as prefix) and its pin, by row key. */
  usualStoresScreen: 'usual-stores-screen',
  usualStoreRow: (key: string) => `usual-store-${key}`,
  usualStorePin: (key: string) => `usual-store-pin-${key}`,
  usualStoresAdd: 'usual-stores-add',
  /** `StorePickerScreen`, its two fields and one row, by row key. */
  storePickerScreen: 'store-picker-screen',
  storePickerSearch: 'store-picker-search',
  storePickerZip: 'store-picker-zip',
  storePickerNearMe: 'store-picker-near-me',
  storePickerNearMeContinue: 'store-picker-near-me-continue',
  storePickerRow: (key: string) => `store-picker-${key}`,
  storePickerUnlisted: 'store-picker-unlisted',
  storePickerDone: 'store-picker-done',
  /** `StorageLocationsScreen`'s scroll, which a pull refreshes. */
  storageLocationsScroll: 'storage-locations-scroll',

  /** `AddItemSheet`, under its host's `testIDPrefix`. */
  addItemSheetModal: (prefix: string) => `${prefix}-modal`,
  addItemSheetSearchInput: (prefix: string) => `${prefix}-search-input`,
  addManuallyButton: (prefix: string) => `${prefix}-add-manually-button`,
  /** A search result's +, by its place in the results. */
  quickAddResult: (prefix: string, index: number) =>
    `${prefix}-quick-add-${index}`,

  /** `BottomSheetAutocompleteInput`, under the field's id. */
  suggestion: (fieldID: string, index: number) =>
    `${fieldID}-suggestion-${index}`,
  autocompleteSearch: (fieldID: string) => `${fieldID}-search`,
};
