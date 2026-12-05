/**
 * The scopes the local replica holds, one generated module each, written by
 * `scripts/generate-row-tables.mjs`. A scope's tables come from its feed's
 * pull and snapshot documents (`operations`), one table per row type.
 * `lifted` copies a nested leaf into a column a query filters or sorts on;
 * `indexes` serve the scope's own reads. `name` reads in the generated
 * comments ("the list feed", "the list store").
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
        indexes: [['listId', 'isPurchased', 'sortOrder']],
      },
      {
        table: 'shopping_list_collaborator',
        typename: 'ShoppingListCollaborator',
        constant: 'SHOPPING_LIST_COLLABORATOR_TABLE',
        rowType: 'ShoppingListCollaboratorRow',
        lifted: [{ name: 'listId', path: ['shoppingList', 'id'] }],
        indexes: [['listId']],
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
      },
      {
        table: 'pantry_item_batch',
        typename: 'PantryItemBatch',
        constant: 'PANTRY_ITEM_BATCH_TABLE',
        rowType: 'PantryItemBatchRow',
        lifted: [],
        indexes: [['pantryItemId']],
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
        indexes: [['homeId'], ['startDate']],
      },
      {
        table: 'meal_plan_item',
        typename: 'MealPlanItem',
        constant: 'MEAL_PLAN_ITEM_TABLE',
        rowType: 'MealPlanItemRow',
        lifted: [],
        indexes: [['mealPlanId', 'date']],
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
    out: ['src', 'entities', 'user', 'accountRows.generated.ts'],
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
      },
      {
        table: 'dietary_restriction',
        typename: 'DietaryRestriction',
        constant: 'DIETARY_RESTRICTION_TABLE',
        rowType: 'DietaryRestrictionRow',
        lifted: [],
        indexes: [],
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
];
