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
];
