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
    out: [
      'src',
      'features',
      'shoppingList',
      'offline',
      'listRows.generated.ts',
    ],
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
];
