/**
 * The recipes feature's testIDs: the tab screen, saved and own recipe lists,
 * the recipe form and the detail screen's header actions. No imports: e2e reads
 * this by relative path, outside the aliases.
 */
export const recipesTestIDs = {
  recipesScreen: 'recipes-screen',
  searchInput: 'recipe-main-search-input',
  searchModeTab: (mode: string) => `recipe-search-mode-${mode}`,
  ingredientPicker: 'recipe-ingredient-picker',
  /** The search fields of the pantry-ingredient, tag and folder sheets. */
  ingredientSearchInput: 'recipe-ingredient-search-input',
  tagSearchInput: 'recipe-tag-search-input',
  folderSearchInput: 'recipe-folder-search-input',
  activeFiltersSummary: 'active-filters-summary',

  myRecipesScreen: 'my-recipes-screen',
  /** The prefix of each filter chip's id. */
  savedRecipesFilterTabPrefix: 'saved-recipes-filter-tab',
  savedMatchServings: 'saved-recipes-match-servings',
  savedMatchOwnServings: 'saved-recipes-match-own-servings',
  savedMatchRetry: 'saved-recipes-match-retry',
  savedMatchShowAll: 'saved-recipes-match-show-all',

  addManually: 'recipes-add-manually',
  addFromLink: 'recipes-add-from-link',
  addFromText: 'recipes-add-from-text',
  addFromPhotos: 'recipes-add-from-photos',
  captureRows: 'recipes-capture-rows',
  captureUrlInput: 'recipes-capture-url',
  captureTextInput: 'recipes-capture-text',
  captureSourceInput: 'recipes-capture-source',
  captureUseText: 'recipes-capture-use-text',
  captureSend: 'recipes-capture-send',
  captureScan: 'recipes-capture-scan',
  captureChoosePhotos: 'recipes-capture-choose-photos',
  captureReview: 'recipes-capture-review',
  captureReviewUnmatched: 'recipes-capture-review-unmatched',
  recipeFormScreen: 'recipe-form-screen',
  recipeFormPhoto: 'recipe-form-photo',
  pasteIngredientsButton: 'recipe-form-paste-ingredients',
  pasteIngredientsInput: 'recipe-form-paste-ingredients-input',
  pasteIngredientsAdd: 'recipe-form-paste-ingredients-add',
  ingredientQuantity: 'recipe-form-ingredient-quantity',
  /** The ingredient and step sheets' saves, beside the form's own. */
  ingredientEditorSave: 'recipe-form-ingredient-save',
  stepEditorSave: 'recipe-form-step-save',

  recipeDetail: 'recipe-detail',
  recipeDetailSkeleton: 'recipe-detail-skeleton',
  /** The recipe page's hero photo. */
  heroImage: 'recipe-hero-image',
  mealPlanButton: 'recipe-mealplan-button',
  /** The cook sheet, and the completion that stands in for it. */
  cookServings: 'recipe-cook-servings',
  cookConfirm: 'recipe-cook-confirm',
  cookRecordOnly: 'recipe-cook-record-only',
  /** Why the cook sheet shows no ingredients. */
  cookReviewUnavailable: 'recipe-cook-review-unavailable',
  cookLine: (ingredientId: string) => `cook-line-${ingredientId}`,
  cookLineAmount: (ingredientId: string) => `cook-line-amount-${ingredientId}`,
  cookLineLevel: (ingredientId: string) => `cook-line-level-${ingredientId}`,
  cookEnterSize: (ingredientId: string) => `cook-enter-size-${ingredientId}`,
  cookChooseItem: (ingredientId: string) => `cook-choose-item-${ingredientId}`,
  cookUseNextTime: (ingredientId: string) =>
    `cook-use-next-time-${ingredientId}`,
  /** The pantry's items to pick from, and the row for having none of it. */
  cookItemSearch: 'cook-item-search',
  cookItem: (stackId: string) => `cook-item-${stackId}`,
  cookItemNone: 'cook-item-none',
  editButton: 'recipe-edit-button',
  publishButton: 'recipe-publish-button',
  forkButton: 'recipe-fork-button',
  folderButton: 'recipe-folder-button',
  heartButton: 'recipe-heart-button',
  reportButton: 'recipe-report-button',
  suggestButton: 'recipe-suggest-button',
  reviewReportButton: (reviewId: string) => `review-report-${reviewId}`,
  /** The recipe page's note when the household's check could not run. */
  householdUnchecked: 'recipe-household-unchecked',
  /** Its note on an earlier answer. */
  householdStale: 'recipe-household-stale',
  /** Its note that the recipe breaks a restriction no ingredient shows. */
  householdConflict: 'recipe-household-conflict',
  /** An ingredient's tile on the recipe page, keyed by its place in the list. */
  ingredientTile: (index: number) => `recipe-ingredient-${index}`,
  /** An ingredient tile's photo, by the tile's id. */
  ingredientPhoto: (tileTestID: string) => `${tileTestID}-photo`,
  /** A flagged ingredient's sheet: who it affects, what can stand in, add. */
  ingredientSheet: 'recipe-ingredient-sheet',
  ingredientSheetAdd: 'recipe-ingredient-sheet-add',
  substituteOption: (substituteId: string) =>
    `recipe-substitute-${substituteId}`,
  /** A swap offered for a missing ingredient in the cook sheet. */
  cookSubstitute: (substituteId: string) => `cook-substitute-${substituteId}`,
  /** `DataAttributionNotices`: a notice's link and its licence link, by source. */
  dataAttributionSource: (source: string) =>
    `data-attribution-${source.toLowerCase()}`,
  dataAttributionLicense: (source: string) =>
    `data-attribution-${source.toLowerCase()}-license`,
};
