import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { aListLine, aShoppingList } from '#/test-utils/builders/shoppingList';
import { ListStatus } from '#graphql/generated/schemaTypes';
import { useShoppingListTemplates } from '../useShoppingListTemplates';

/** Two templates, one saved under a name of its own, beside a list in use. */
const seed = [
  aShoppingList({
    id: 'tpl-1',
    name: 'Weekly Groceries',
    status: ListStatus.Template,
    templateName: 'Weekly Staples',
    lines: [aListLine({ id: 'line-1' }), aListLine({ id: 'line-2' })],
  }),
  aShoppingList({
    id: 'tpl-2',
    name: 'Party List',
    status: ListStatus.Template,
    lines: [aListLine({ id: 'line-3' })],
  }),
  aShoppingList({ id: 'list-1', name: 'This week' }),
];

describe('useShoppingListTemplates', () => {
  it('lists each template by its saved name, else the list name, with its count', () => {
    const { result } = renderHookOnDevice(() => useShoppingListTemplates(), {
      seed,
    });

    expect(result.current.templates).toEqual([
      { id: 'tpl-1', displayName: 'Weekly Staples', totalItems: 2 },
      { id: 'tpl-2', displayName: 'Party List', totalItems: 1 },
    ]);
  });

  it('lists nothing when skipped', () => {
    const { result } = renderHookOnDevice(
      () => useShoppingListTemplates({ skip: true }),
      { seed },
    );

    expect(result.current.templates).toEqual([]);
  });
});
