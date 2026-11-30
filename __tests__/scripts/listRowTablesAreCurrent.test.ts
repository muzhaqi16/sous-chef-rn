import { spawnSync } from 'child_process';
import path from 'path';
import {
  LIST_ROW_TABLES,
  SHOPPING_LIST_ITEM_TABLE,
} from '#features/shoppingList/offline/listRows.generated';

/**
 * The row store's tables are derived from what the list feed's documents
 * select, so a field the documents gain is a column only once codegen runs.
 */

const ROOT = path.join(__dirname, '..', '..');

it('matches what the list feed documents select', () => {
  const run = spawnSync(
    process.execPath,
    [path.join(ROOT, 'scripts', 'generate-row-tables.mjs'), '--check'],
    { cwd: ROOT, encoding: 'utf8' },
  );

  expect(`${run.stdout}${run.stderr}`).toContain('up to date');
  expect(run.status).toBe(0);
});

it('holds a line as the columns its readers and the list read', () => {
  const columns = new Map(
    SHOPPING_LIST_ITEM_TABLE.columns.map(column => [column.name, column.kind]),
  );

  expect(columns.get('id')).toBe('text');
  expect(columns.get('version')).toBe('integer');
  expect(columns.get('itemName')).toBe('text');
  expect(columns.get('purchaseInfo')).toBe('json');
  expect(columns.get('storeDepartment')).toBe('text');
  expect(SHOPPING_LIST_ITEM_TABLE.lifted.map(column => column.name)).toEqual([
    'listId',
    'isPurchased',
  ]);
});

it('holds the list, its lines and its collaborators', () => {
  expect(LIST_ROW_TABLES.map(table => table.typename)).toEqual([
    'ShoppingList',
    'ShoppingListItem',
    'ShoppingListCollaborator',
  ]);
});
