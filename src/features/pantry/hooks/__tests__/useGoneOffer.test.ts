import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import {
  aPantry,
  aPantryItem,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import type { MembershipRole } from '#entities/home/domain/home';
import { usePantryItem } from '#entities/pantryItem/pantryItemData';
import { RecordPantryStockCheckDocument } from '#features/pantry/hooks/useStockCheck.generated';
import { translateIn } from '#i18n';
import { toastService } from '#services/toastService';
import { useGoneOffer } from '../useGoneOffer';

const t = translateIn('pantry');
const tCatalog = translateIn('catalog');

const HOME = { id: 'home-1', name: 'Home' };
const MILK = { listId: 'list-1', itemId: 'milk', name: 'Milk' };

const milk = (
  id: string,
  fields: Partial<PantryItemSeed> = {},
): PantryItemSeed =>
  aPantryItem({
    id,
    name: MILK.name,
    item: { id: MILK.itemId },
    foodId: 'food-milk',
    ...fields,
  });

interface Household {
  /** What the home's pantry holds. */
  items: PantryItemSeed[];
  role?: MembershipRole;
  /** The home the list belongs to; the pantry's unless stated. */
  listHome?: typeof HOME | null;
  stockChecks?: boolean;
}

/** The offer for milk just put on the household's list. */
function milkListed({
  items,
  role,
  listHome = HOME,
  stockChecks = true,
}: Household) {
  const server = new EdgeServer().answers(RecordPantryStockCheckDocument, {
    recordPantryStockCheck: null,
  });
  const { result } = renderHookOnDevice(
    () => ({ offerFor: useGoneOffer(), stack: usePantryItem('stack-1') }),
    {
      seed: [
        anAccount({ id: 'user-1' }),
        aHome({ ...HOME, role, pantries: ['pantry-1'] }),
        aPantry({ id: 'pantry-1', homeId: HOME.id, selected: true, items }),
        aShoppingList({ id: 'list-1', ...(listHome && { home: listHome }) }),
      ],
      buildFlags: { pantryTrackingFoundation: stockChecks },
      link: server.link,
    },
  );
  return {
    server,
    offer: result.current.offerFor(MILK),
    held: () => result.current.stack?.heldQuantity,
  };
}

it.each<[string, PantryItemSeed[], string | undefined]>([
  ['and where it is now', [], tCatalog('stockChange.nowOutOfStock')],
  [
    'and not that it ran out while another brand is left',
    [aPantryItem({ id: 'stack-3', name: 'Oat milk', foodId: 'food-milk' })],
    undefined,
  ],
])(
  'says the pantry still lists the food, and answers Gone for all of it once taken, %s',
  async (_, others, detail) => {
    const { server, offer, held } = milkListed({
      items: [
        ...others,
        milk('stack-1', { version: 3 }),
        milk('stack-2', { version: 5, unit: { symbol: 'bag' } }),
      ],
    });

    expect(offer).toMatchObject({
      detail: t('goneOffer.stillHeld'),
      action: { label: t('pantryScreen.stockCheckGone') },
    });
    expect(server.requestsFor(RecordPantryStockCheckDocument)).toEqual([]);

    act(() => offer?.action?.onPress());
    await server.answered(RecordPantryStockCheckDocument);

    const [check] = server.requestsFor(RecordPantryStockCheckDocument);
    expect(check?.input).toMatchObject({
      pantryId: 'pantry-1',
      entries: expect.arrayContaining([
        { pantryItemId: 'stack-1', answer: 'USED_UP', version: 3 },
        { pantryItemId: 'stack-2', answer: 'USED_UP', version: 5 },
      ]),
    });
    expect(held()).toBe(0);
    expect(toastService.success).toHaveBeenCalledWith(
      t('goneOffer.done', { name: MILK.name }),
      { detail },
    );
  },
);

it.each<[string, Household]>([
  ['the pantry holds none of it', { items: [] }],
  ['its stack is used up', { items: [milk('stack-1', { quantity: 0 })] }],
  [
    'the person may not edit the pantry',
    { items: [milk('stack-1')], role: 'GUEST' },
  ],
  [
    'the list is another home’s',
    {
      items: [milk('stack-1')],
      listHome: { id: 'home-2', name: 'Lake house' },
    },
  ],
  ['the list is no home’s', { items: [milk('stack-1')], listHome: null }],
  ['stock checks are off', { items: [milk('stack-1')], stockChecks: false }],
])('offers nothing where %s', (_, household) => {
  expect(milkListed(household).offer).toBeUndefined();
});
