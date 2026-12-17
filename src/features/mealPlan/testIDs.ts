/**
 * The meal plan's testIDs, shared by the app and the e2e page objects. No
 * imports: Detox's Jest reads this by relative path, outside the aliases.
 */
export const mealPlanTestIDs = {
  screen: 'meal-plan-screen',
  /** The search fields of the template browser and the add-meal sheet. */
  templateBrowserSearchInput: 'template-browser-search-input',
  addMealSearchInput: 'add-meal-search-input',
  recipePreviewAddButton: 'recipe-preview-add-button',
  itemCompleteToggle: (itemId: string) => `meal-plan-item-complete-${itemId}`,
  /** The day's meals, the list a pull refreshes. */
  dayMealList: 'meal-plan-day-meal-list',
  /** A meal row's place while it loads. */
  itemCardSkeleton: 'meal-plan-item-card-skeleton',
  /** The week strip, and one of its days by its `YYYY-MM-DD` key. */
  weekStrip: 'week-strip',
  weekStripDay: (dateKey: string) => `week-strip-day-${dateKey}`,
  /** The days scrolling, as they do at an enlarged text size. */
  weekStripDays: 'week-strip-days',

  createScreen: 'create-meal-plan-screen',
  createNameInput: 'meal-plan-name-input',
  createDescriptionInput: 'meal-plan-description-input',
  createBudgetInput: 'meal-plan-budget-input',

  templateBuilderScreen: 'meal-template-builder-screen',
  templateNameInput: 'template-name-input',
  templateItemNameInput: 'item-name-input',
  templateSubmitItemButton: 'submit-item-button',
  templateRemoveItem: (itemKey: string) => `remove-item-${itemKey}`,
  templateItemRow: (itemKey: string) => `template-item-${itemKey}`,
  templateChooseRecipeButton: 'template-choose-recipe-button',
  templateItemRecipe: 'template-item-recipe',
  templateClearRecipeButton: 'template-clear-recipe-button',

  templatePreviewConfirmButton: 'template-preview-confirm-button',
  templatePreviewEditButton: 'template-preview-edit-button',
  templatePreviewDuplicateButton: 'template-preview-duplicate-button',
  templatePreviewDeleteButton: 'template-preview-delete-button',
  templateDuplicateNameInput: 'template-duplicate-name-input',
  templateDuplicateConfirmButton: 'template-duplicate-confirm-button',
};
