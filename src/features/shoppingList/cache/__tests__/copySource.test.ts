import { landListSeed } from '#/test-utils/apolloMockProvider';
import {
  holdListsInReplica,
  landLines,
  landLists,
  listLine,
  ownShoppingList,
} from '#/test-utils/fixtures/shoppingListFixtures';
import { readCopyableList } from '../copySource';

const ID = 'template-1';

const copiedIds = (source: ReturnType<typeof readCopyableList>) =>
  source.coverage === 'complete'
    ? source.list.lines.map(copied => copied.id)
    : [];

holdListsInReplica();

describe('the list a copy starts from', () => {
  it('holds none of a list the device never read', () => {
    expect(readCopyableList(ID)).toEqual({ coverage: 'none' });
  });

  it('holds back a list the feed has not read in full', () => {
    landListSeed(ownShoppingList(ID, 'Weekly'));
    landLines(ID, [listLine('a', 'Apples')]);

    expect(readCopyableList(ID)).toEqual({ coverage: 'partial' });
  });

  it('returns every line of a list the feed read in full, to buy first', () => {
    landLists([ownShoppingList(ID, 'Weekly')]);
    landLines(ID, [
      listLine('a', 'Apples', { bought: true }),
      listLine('b', 'Bread'),
      listLine('c', 'Cheese'),
    ]);

    const source = readCopyableList(ID);
    expect(source).toMatchObject({
      coverage: 'complete',
      list: { id: ID, name: 'Weekly' },
    });
    expect(copiedIds(source)).toEqual(['b', 'c', 'a']);
  });
});
