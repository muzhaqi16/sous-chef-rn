/**
 * The scopes the local replica holds, one generated module each, written by
 * `scripts/generate-row-tables.mjs`. A scope's tables come from its feed's
 * pull and snapshot documents (`operations`), one table per row type.
 * `lifted` copies a nested leaf into a column a query filters or sorts on;
 * `indexes` serve the scope's own reads. `name` reads in the generated
 * comments ("the list feed", "the list store").
 *
 * A table holds every row of its type the person sees, unless `reach` names
 * the `roots`: the fields whose every answer is held, a root on a partly held
 * type counting only where that type's row is held. `derived` names the
 * per-viewer fields its rows answer, which no cached document selects.
 * `serverMade` marks a type only the server creates, which gets no create
 * defaults; `feedMade` one only its own feed makes rows of, so another
 * answer naming it moves a held row and never makes a short one. `records` names the fields resting at null or empty where a
 * create names a record, which its defaults give a neutral one; one deeper, by
 * its path, gives what an update adds there to the copies kept before it. `raises`
 * marks a type whose version any change of a row raises by one, and names the
 * columns naming the rows whose versions rise with it. A type with a field the
 * server only computes (a list's counts, a recipe's rating) has none.
 */
export const REPLICA_SCOPES = [
  {
    name: 'list',
    // An entity's: the list's writes, the move to the pantry and receipts write it.
    out: ['src', 'entities', 'shoppingList', 'listRows.generated.ts'],
    operations: ['ListFeedChanges', 'ListFeedSnapshot'],
    tablesConstant: 'LIST_ROW_TABLES',
    tables: [
      {
        table: 'shopping_list',
        typename: 'ShoppingList',
        constant: 'SHOPPING_LIST_TABLE',
        rowType: 'ShoppingListRow',
        lifted: [],
        indexes: [],
        records: ['home', 'ownerships'],
      },
      {
        table: 'shopping_list_item',
        typename: 'ShoppingListItem',
        constant: 'SHOPPING_LIST_ITEM_TABLE',
        rowType: 'ShoppingListItemRow',
        lifted: [
          { name: 'listId', path: ['shoppingList', 'id'] },
          { name: 'isPurchased', path: ['purchaseInfo', 'isPurchased'] },
        ],
        indexes: [['listId', 'isPurchased', 'positionKey']],
        records: ['item', 'quantity', 'item.shownNutrition.typicalOf'],
      },
      {
        table: 'shopping_list_collaborator',
        typename: 'ShoppingListCollaborator',
        constant: 'SHOPPING_LIST_COLLABORATOR_TABLE',
        rowType: 'ShoppingListCollaboratorRow',
        lifted: [{ name: 'listId', path: ['shoppingList', 'id'] }],
        indexes: [['listId']],
        // An invite is online-only.
        serverMade: true,
      },
    ],
  },
  {
    name: 'home',
    // An entity's: catalog writes its storage locations, home the rest.
    out: ['src', 'entities', 'home', 'homeRows.generated.ts'],
    operations: ['HomeReplicaChanges', 'HomeReplicaSnapshot'],
    tablesConstant: 'HOME_ROW_TABLES',
    tables: [
      {
        table: 'home',
        typename: 'Home',
        constant: 'HOME_TABLE',
        rowType: 'HomeRow',
        lifted: [],
        indexes: [],
        records: ['dietaryNeeds.restrictions.item'],
      },
      {
        table: 'home_membership',
        typename: 'Membership',
        constant: 'HOME_MEMBERSHIP_TABLE',
        rowType: 'HomeMembershipRow',
        lifted: [],
        indexes: [['homeId']],
      },
      {
        table: 'storage_location',
        typename: 'StorageLocation',
        constant: 'STORAGE_LOCATION_TABLE',
        rowType: 'StorageLocationRow',
        lifted: [],
        indexes: [['homeId']],
        records: ['parentLocation', 'capacity'],
      },
    ],
  },
  {
    name: 'pantry',
    // An entity's: pantry, the list's move-to-pantry and receipts write it.
    out: ['src', 'entities', 'pantryItem', 'pantryRows.generated.ts'],
    operations: ['PantryReplicaChanges', 'PantryReplicaSnapshot'],
    tablesConstant: 'PANTRY_ROW_TABLES',
    tables: [
      {
        table: 'pantry',
        typename: 'Pantry',
        constant: 'PANTRY_TABLE',
        rowType: 'PantryRow',
        lifted: [],
        indexes: [['homeId']],
      },
      {
        table: 'pantry_item',
        typename: 'PantryItem',
        constant: 'PANTRY_ITEM_TABLE',
        rowType: 'PantryItemRow',
        lifted: [
          { name: 'storageLocationId', path: ['storageLocation', 'id'] },
        ],
        indexes: [['pantryId', 'storageLocationId']],
        raises: [],
        records: [
          'brand',
          'packageSize',
          'portionUnit',
          'storageLocation',
          'item.shownNutrition.typicalOf',
        ],
      },
      {
        table: 'pantry_item_batch',
        typename: 'PantryItemBatch',
        constant: 'PANTRY_ITEM_BATCH_TABLE',
        rowType: 'PantryItemBatchRow',
        lifted: [],
        indexes: [['pantryItemId']],
        raises: ['pantryItemId'],
      },
    ],
  },
  {
    name: 'meal plan',
    // An entity's: the plans' writes and a cook's meal patch write it.
    out: ['src', 'entities', 'mealPlan', 'mealPlanRows.generated.ts'],
    operations: ['MealPlanFeedChanges', 'MealPlanFeedSnapshot'],
    tablesConstant: 'MEAL_PLAN_ROW_TABLES',
    tables: [
      {
        table: 'meal_plan',
        typename: 'MealPlan',
        constant: 'MEAL_PLAN_TABLE',
        rowType: 'MealPlanRow',
        lifted: [],
        indexes: [['homeId'], ['startsOn']],
      },
      {
        table: 'meal_plan_item',
        typename: 'MealPlanItem',
        constant: 'MEAL_PLAN_ITEM_TABLE',
        rowType: 'MealPlanItemRow',
        lifted: [],
        indexes: [['mealPlanId', 'plannedOn']],
      },
    ],
  },
  {
    name: 'meal template',
    out: ['src', 'entities', 'mealPlan', 'mealTemplateRows.generated.ts'],
    operations: ['MealTemplateFeedChanges', 'MealTemplateFeedSnapshot'],
    tablesConstant: 'MEAL_TEMPLATE_ROW_TABLES',
    tables: [
      {
        table: 'meal_template',
        typename: 'MealTemplate',
        constant: 'MEAL_TEMPLATE_TABLE',
        rowType: 'MealTemplateRow',
        lifted: [],
        indexes: [['homeId']],
      },
      {
        table: 'meal_template_item',
        typename: 'MealTemplateItem',
        constant: 'MEAL_TEMPLATE_ITEM_TABLE',
        rowType: 'MealTemplateItemRow',
        lifted: [],
        indexes: [['templateId', 'dayOffset']],
      },
    ],
  },
  {
    name: 'account',
    // An entity's: settings, sign-in, profile, notifications and home write it.
    out: ['src', 'entities', 'account', 'accountRows.generated.ts'],
    operations: ['UserFeedChanges', 'UserFeedSnapshot'],
    tablesConstant: 'ACCOUNT_ROW_TABLES',
    tables: [
      {
        table: 'account',
        typename: 'User',
        constant: 'ACCOUNT_TABLE',
        rowType: 'AccountRow',
        lifted: [],
        indexes: [],
        // The viewer's own; an author, a member or a reviewer is no row.
        reach: { roots: ['Query.me'] },
        // A person with no account starts from these; the server makes the rest.
        records: ['settings', 'profile', 'dietaryProfile'],
      },
      {
        table: 'dietary_restriction',
        typename: 'DietaryRestriction',
        constant: 'DIETARY_RESTRICTION_TABLE',
        rowType: 'DietaryRestrictionRow',
        lifted: [],
        indexes: [],
        records: ['item'],
      },
      {
        table: 'brand_list',
        typename: 'BrandList',
        constant: 'BRAND_LIST_TABLE',
        rowType: 'BrandListRow',
        lifted: [],
        indexes: [],
      },
      {
        table: 'brand_list_entry',
        typename: 'BrandListEntry',
        constant: 'BRAND_LIST_ENTRY_TABLE',
        rowType: 'BrandListEntryRow',
        lifted: [],
        indexes: [['brandListId']],
      },
      {
        table: 'notification',
        typename: 'Notification',
        constant: 'NOTIFICATION_TABLE',
        rowType: 'NotificationRow',
        lifted: [],
        // The list's order, and the badge's count.
        indexes: [['sentAt'], ['status']],
        serverMade: true,
      },
    ],
  },
  {
    name: 'account',
    // An entity's: recipes writes saves, votes and dismissals, the account feed
    // lands them.
    out: ['src', 'entities', 'recipe', 'savedRecipeRows.generated.ts'],
    operations: ['UserFeedChanges', 'UserFeedSnapshot'],
    tablesConstant: 'SAVED_RECIPE_ROW_TABLES',
    tables: [
      {
        table: 'saved_recipe',
        typename: 'SavedRecipe',
        constant: 'SAVED_RECIPE_TABLE',
        rowType: 'SavedRecipeRow',
        lifted: [],
        // A recipe's save, and a folder's recipes.
        indexes: [['recipeId'], ['folder']],
      },
      {
        table: 'review_helpful',
        typename: 'ReviewHelpful',
        constant: 'REVIEW_HELPFUL_TABLE',
        rowType: 'ReviewHelpfulRow',
        lifted: [],
        indexes: [['reviewId']],
      },
      {
        table: 'dismissed_recipe',
        typename: 'DismissedRecipe',
        constant: 'DISMISSED_RECIPE_TABLE',
        rowType: 'DismissedRecipeRow',
        lifted: [],
        indexes: [['recipeId']],
      },
    ],
  },
  {
    name: 'account',
    // An entity's: catalog writes dismissals, the account feed lands them and
    // both add sheets read them.
    out: [
      'src',
      'entities',
      'dismissedSuggestion',
      'dismissalRows.generated.ts',
    ],
    operations: ['UserFeedChanges', 'UserFeedSnapshot'],
    tablesConstant: 'DISMISSAL_ROW_TABLES',
    tables: [
      {
        table: 'dismissed_suggestion',
        typename: 'DismissedSuggestion',
        constant: 'DISMISSED_SUGGESTION_TABLE',
        rowType: 'DismissedSuggestionRow',
        lifted: [],
        indexes: [['surface', 'itemId']],
      },
    ],
  },
  {
    name: 'account',
    // An entity's: profile writes dislikes, the account feed lands them and the
    // week planner reads them.
    out: ['src', 'entities', 'dislikedFood', 'dislikedFoodRows.generated.ts'],
    operations: ['UserFeedChanges', 'UserFeedSnapshot'],
    tablesConstant: 'DISLIKED_FOOD_ROW_TABLES',
    tables: [
      {
        table: 'disliked_food',
        typename: 'DislikedFood',
        constant: 'DISLIKED_FOOD_TABLE',
        rowType: 'DislikedFoodRow',
        lifted: [],
        indexes: [],
      },
    ],
  },
  {
    name: 'account and home',
    // An entity's: catalog and receipts write them, the account feed lands the
    // person's and each home's feed its own.
    out: ['src', 'entities', 'store', 'storeRows.generated.ts'],
    operations: [
      'UserFeedChanges',
      'UserFeedSnapshot',
      'HomeReplicaChanges',
      'HomeReplicaSnapshot',
    ],
    tablesConstant: 'STORE_ROW_TABLES',
    tables: [
      {
        table: 'store',
        typename: 'Store',
        constant: 'STORE_TABLE',
        rowType: 'StoreRow',
        lifted: [],
        indexes: [['ownerHomeId'], ['ownerUserId']],
        // The labels a home or the person owns; a located store is no one's,
        // so search, places and a usual store's copy are online reads.
        reach: { roots: [] },
      },
      {
        table: 'usual_store',
        typename: 'UsualStore',
        constant: 'USUAL_STORE_TABLE',
        rowType: 'UsualStoreRow',
        lifted: [],
        indexes: [['ownerHomeId'], ['ownerUserId']],
      },
    ],
  },
  {
    name: 'recipe',
    // An entity's: recipes writes it, and meal plans read the recipes they plan.
    out: ['src', 'entities', 'recipe', 'recipeRows.generated.ts'],
    operations: ['RecipeFeedChanges', 'RecipeFeedSnapshot'],
    tablesConstant: 'RECIPE_ROW_TABLES',
    tables: [
      {
        table: 'recipe',
        typename: 'Recipe',
        constant: 'RECIPE_TABLE',
        rowType: 'RecipeRow',
        // Null once the author's account is gone.
        lifted: [{ name: 'createdById', path: ['createdBy', 'id'] }],
        indexes: [['createdById']],
        // What the person wrote, saved or plans; search and discovery are read online.
        reach: {
          roots: [
            'User.recipesConnection',
            'SavedRecipe.recipe',
            'MealPlanItem.recipe',
            'MealTemplateItem.recipe',
            'CreateRecipePayload.recipe',
            'ForkRecipePayload.recipe',
            'UpdateRecipePayload.recipe',
            'AddRecipeToFavoritesPayload.recipe',
            'UpdateFavoriteRecipePayload.recipe',
          ],
        },
        derived: ['isSaved', 'savedDetails'],
      },
      {
        table: 'recipe_ingredient',
        typename: 'RecipeIngredient',
        constant: 'RECIPE_INGREDIENT_TABLE',
        rowType: 'RecipeIngredientRow',
        lifted: [],
        indexes: [['recipeId', 'sortOrder']],
        reach: { roots: ['Recipe.ingredientsConnection'] },
        records: ['item'],
      },
      {
        table: 'recipe_review',
        typename: 'RecipeReview',
        constant: 'RECIPE_REVIEW_TABLE',
        rowType: 'RecipeReviewRow',
        lifted: [],
        indexes: [['recipeId']],
        reach: { roots: ['Recipe.reviewsConnection'] },
        derived: ['viewerHasVotedHelpful'],
      },
    ],
  },
  {
    name: 'reference',
    // An entity's, read by every feature: no feature writes the REFERENCE
    // scope, which catalog registers and the feed alone fills. Each of its
    // types is its own entity.
    // The scope's root: the queue's replay window and the history kept.
    out: ['src', 'entities', 'offlineLimits', 'offlineLimitsRows.generated.ts'],
    operations: ['ReferenceFeedChanges', 'ReferenceFeedSnapshot'],
    tablesConstant: 'OFFLINE_LIMITS_ROW_TABLES',
    tables: [
      {
        table: 'offline_limits',
        typename: 'OfflineLimits',
        constant: 'OFFLINE_LIMITS_TABLE',
        rowType: 'OfflineLimitsRow',
        lifted: [],
        indexes: [],
        serverMade: true,
        feedMade: true,
      },
    ],
  },
  {
    name: 'reference',
    // Every feature reads a unit a row names by id.
    out: ['src', 'entities', 'unit', 'unitRows.generated.ts'],
    operations: ['ReferenceFeedChanges', 'ReferenceFeedSnapshot'],
    tablesConstant: 'UNIT_ROW_TABLES',
    tables: [
      {
        table: 'unit',
        typename: 'Unit',
        constant: 'UNIT_TABLE',
        rowType: 'UnitRow',
        lifted: [],
        indexes: [['type']],
        serverMade: true,
        feedMade: true,
      },
    ],
  },
  {
    name: 'reference',
    // Money and the currency setting read them.
    out: ['src', 'entities', 'currency', 'currencyRows.generated.ts'],
    operations: ['ReferenceFeedChanges', 'ReferenceFeedSnapshot'],
    tablesConstant: 'CURRENCY_ROW_TABLES',
    tables: [
      {
        table: 'currency',
        typename: 'Currency',
        constant: 'CURRENCY_TABLE',
        rowType: 'CurrencyRow',
        lifted: [],
        indexes: [],
        serverMade: true,
        feedMade: true,
      },
    ],
  },
  {
    name: 'reference',
    // Pickers, the pantry and searches read a category a row names by id.
    out: ['src', 'entities', 'category', 'categoryRows.generated.ts'],
    operations: ['ReferenceFeedChanges', 'ReferenceFeedSnapshot'],
    tablesConstant: 'CATEGORY_ROW_TABLES',
    tables: [
      {
        table: 'category',
        typename: 'Category',
        constant: 'CATEGORY_TABLE',
        rowType: 'CategoryRow',
        lifted: [],
        indexes: [['categoryType']],
        serverMade: true,
        feedMade: true,
      },
    ],
  },
  {
    name: 'reference',
    // Stores, savings and receipts read a chain a row names by id.
    out: ['src', 'entities', 'storeChain', 'storeChainRows.generated.ts'],
    operations: ['ReferenceFeedChanges', 'ReferenceFeedSnapshot'],
    tablesConstant: 'STORE_CHAIN_ROW_TABLES',
    tables: [
      {
        table: 'store_chain',
        typename: 'StoreChain',
        constant: 'STORE_CHAIN_TABLE',
        rowType: 'StoreChainRow',
        lifted: [],
        indexes: [],
        serverMade: true,
        feedMade: true,
      },
    ],
  },
];
