/**
 * The profile feature's testIDs: the profile menu, app settings and cooking
 * preferences. No imports: e2e reads this by relative path, outside the aliases.
 */
export const profileTestIDs = {
  profileScreen: 'profile-screen',
  profileScrollView: 'profile-scroll-view',
  moreButton: 'profile-more-button',
  verifyEmailBanner: 'verify-email-banner',
  logoutRow: 'profile-logout-row',
  /** Without an account: where the data is, the way to one, and the delete. */
  keptOnPhoneNote: 'profile-kept-on-phone-note',
  accountRow: 'profile-account-row',
  deletePhoneDataRow: 'profile-delete-phone-data-row',
  /** The person's photo in the profile's hero, once they have one. */
  heroPhoto: 'profile-hero-photo',

  settingsScreen: 'settings-screen',
  appearanceScreen: 'appearance-screen',
  /** Their options are `kitTestIDs.segmentedOption(id, value)`. */
  appearanceTheme: 'appearance-theme',
  appearanceFontScale: 'appearance-font-scale',
  dataSourcesScreen: 'data-sources-screen',
  dataSourceLink: (id: string) => `data-source-link-${id}`,
  settingsState: 'settings-state',
  settingsUnitSystemPicker: 'settings-unit-system-picker',
  settingsShowTutorialsSwitch: 'settings-show-tutorials-switch',
  settingsReplayTips: 'settings-replay-tips',
  settingsReceiptPhotosSwitch: 'settings-receipt-photos-switch',
  settingsHapticFeedbackSwitch: 'settings-haptic-feedback-switch',
  settingsNavigationLabelsSwitch: 'settings-navigation-labels-switch',
  settingsShowShoppingListImagesSwitch:
    'settings-show-shopping-list-images-switch',
  settingsStoreModeSwitch: 'settings-store-mode-switch',
  settingsBudgetAndPricesSwitch: 'settings-budget-and-prices-switch',
  /** One home's switch in the dietary profile's "Shared with" section. */
  dietarySharingSwitch: (homeId: string) => `dietary-sharing-switch-${homeId}`,
  avoidSheet: 'dietary-avoid-sheet',
  /** Why one thing is avoided, by its allergen value or food id. */
  avoidReason: (id: string) => `dietary-avoid-reason-${id}`,
  foodSearchInput: 'dietary-food-search-input',
  /** One food the picker's search found. */
  foodCandidate: (itemId: string) => `dietary-food-candidate-${itemId}`,
  settingsShareUsageDataSwitch: 'settings-share-usage-data-switch',
  /** The launch prompt on usage data, where an opt-in is needed. */
  usageConsentAllow: 'usage-consent-allow',
  usageConsentDontAllow: 'usage-consent-dont-allow',
  usageConsentPrivacyLink: 'usage-consent-privacy-link',
  /** The photo the crop screen loads before it can be cropped. */
  cropSourceImage: 'profile-crop-source-image',

  /** A reason in the report sheet, by its `ReportType` value. */
  reportReason: (type: string) => `report-reason-${type}`,
  reportDescriptionInput: 'report-description-input',
  reportSendButton: 'report-send-button',
  reportFailure: 'report-failure',
  /** A row on the My reports screen, by report id. */
  reportRow: (id: string) => `report-row-${id}`,

  /** A navigation row on the profile menu, by its settings-config key. */
  menuItem: (key: string) => `profile-menu-${key}`,

  /** The user's own brand lists, and one list's screen. */
  brandListsScreen: 'brand-lists-screen',
  changesNotSavedScreen: 'changes-not-saved-screen',
  changesNotSavedBanner: 'changes-not-saved-banner',
  changeNotSavedRow: (id: string) => `change-not-saved-${id}`,
  changeNotSavedRetry: (id: string) => `change-not-saved-retry-${id}`,
  changeNotSavedDiscard: (id: string) => `change-not-saved-discard-${id}`,
  brandListsNew: 'brand-lists-new',
  brandListRow: (listId: string) => `brand-list-row-${listId}`,
  brandListSwitch: (listId: string) => `brand-list-switch-${listId}`,
  brandListScreen: 'brand-list-screen',
  brandListAddBrand: 'brand-list-add-brand',
  brandListRename: 'brand-list-rename',
  brandListDelete: 'brand-list-delete',
  brandEntryRow: (entryId: string) => `brand-entry-row-${entryId}`,
  /** The sheet that adds a catalog brand to a list. */
  addBrandSheet: 'add-brand-sheet',
  addBrandSearchInput: 'add-brand-search-input',
  addBrandNoteInput: 'add-brand-note-input',
  addBrandCandidate: (brandId: string) => `add-brand-candidate-${brandId}`,
  /** The sheet that puts a scanned brand on one of the user's lists. */
  addToBrandListSheet: 'add-to-brand-list-sheet',
  brandListChoice: (listId: string) => `brand-list-choice-${listId}`,
};
