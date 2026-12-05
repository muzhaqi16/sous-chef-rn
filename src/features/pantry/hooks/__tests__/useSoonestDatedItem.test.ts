import { ExpiryKind } from '#graphql/generated/schemaTypes';
import {
  landListSeed,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { stackRow } from '#/test-utils/fixtures/pantryFixtures';
import { useSoonestDatedItem } from '../useSoonestDatedItem';

jest.mock('#hooks/app/useToday', () => ({ useToday: () => '2026-11-10' }));

/** A stack of `name` held in pantry-1, dated `expiresOn` by the cook. */
const dated = (id: string, name: string, expiresOn: string | null) => ({
  ...stackRow('pantry-1', { id }),
  item: { __typename: 'Item', id: `item-${id}`, version: 1, name },
  expiresOn,
  expiryKind: expiresOn ? ExpiryKind.Label : null,
});

holdListsInReplica();

describe('useSoonestDatedItem', () => {
  it('names the food that expires first', () => {
    landListSeed([
      dated('s-rice', 'Rice', '2026-11-20'),
      dated('s-milk', 'Milk', '2026-11-12'),
    ]);
    const { result } = renderHookWithApollo(() =>
      useSoonestDatedItem('pantry-1'),
    );

    expect(result.current).toBe('Milk');
  });

  it('names nothing when nothing is dated', () => {
    landListSeed([dated('s-rice', 'Rice', null)]);
    const { result } = renderHookWithApollo(() =>
      useSoonestDatedItem('pantry-1'),
    );

    expect(result.current).toBeNull();
  });

  it('names nothing without a pantry, or while skipped', () => {
    landListSeed([dated('s-milk', 'Milk', '2026-11-12')]);
    const none = renderHookWithApollo(() => useSoonestDatedItem(undefined));
    const skipped = renderHookWithApollo(() =>
      useSoonestDatedItem('pantry-1', { skip: true }),
    );

    expect(none.result.current).toBeNull();
    expect(skipped.result.current).toBeNull();
  });
});
