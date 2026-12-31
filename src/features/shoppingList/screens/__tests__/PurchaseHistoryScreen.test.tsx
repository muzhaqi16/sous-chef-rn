'use no memo';
import { act, screen } from '@testing-library/react-native';
import { translateIn } from '#i18n';
import { useStore } from '#store';
import { UNKNOWN_AMOUNT } from '#utils/formatters/number';
import { anAccount } from '#/test-utils/builders/account';
import { theReference } from '#/test-utils/builders/reference';
import {
  EdgeServer,
  renderScreenOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Money } from '#domain/money';
import type { ItemPurchase } from '#entities/shoppingList/domain/purchase';
import { GetItemPurchaseHistoryDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { shoppingListDetailScreens } from '../registration';

const t = translateIn('shoppingList');

const usd = (amount: number) => ({ amount, currencyCode: 'USD' });
const eur = (amount: number) => ({ amount, currencyCode: 'EUR' });
/** `money` as the API states it, its amount a decimal string. */
const stated = (money: Money) => ({ ...money, amount: String(money.amount) });

// Distinct ids matter: two purchasers sharing one id are the SAME normalized
// User, so a display name or email on either would be read for both.
const purchaser = (
  displayName: string | null,
  email: string | null = null,
  id = 'u1',
) => ({ id, email, displayName, profile: null });

/** Two kilograms of Milk for $5.00, recorded by Sam. */
const purchase = {
  id: 'p1',
  purchasedAt: '2026-01-15T10:00:00Z',
  quantity: 2,
  unitPrice: usd(2.5),
  totalPrice: usd(5),
  unitLabel: 'kg',
  storeName: null,
  purchasedBy: purchaser('Sam'),
} satisfies ItemPurchase;

/** The history screen of the line Milk. */
const renderHistory = (options: Parameters<typeof renderScreenOnDevice>[2]) =>
  renderScreenOnDevice(
    shoppingListDetailScreens.PurchaseHistory,
    { name: 'PurchaseHistory', params: { itemId: '1', itemName: 'Milk' } },
    options,
  );

/** The screen over a server whose history of the line is `purchases`. */
function openHistory(
  purchases: ItemPurchase[],
  { hasNextPage = false, pricesOn = true } = {},
) {
  const server = new EdgeServer().answers(GetItemPurchaseHistoryDocument, {
    shoppingListItem: {
      id: '1',
      purchasesConnection: {
        edges: purchases.map(
          ({
            purchasedAt,
            quantity,
            unitLabel: unitSymbol,
            unitPrice,
            totalPrice,
            ...node
          }) => ({
            node: {
              ...node,
              purchasedAt,
              quantity: { value: quantity },
              unitPrice: unitPrice && { money: stated(unitPrice) },
              totalPrice: totalPrice && stated(totalPrice),
              unitLabel: unitSymbol,
            },
          }),
        ),
        pageInfo: {
          hasNextPage,
          endCursor: hasNextPage ? 'cursor-1' : null,
        },
        totalCount: purchases.length,
      },
    },
  });
  renderHistory({
    seed: [
      anAccount({ id: 'user-1', pricesOn }),
      theReference({
        currencies: [{ id: 'usd', currencyCode: 'USD', decimalPlaces: 2 }],
      }),
    ],
    link: server.link,
  });
  return server;
}

/** As `openHistory`, once the history has rendered. */
async function showHistory(
  purchases: ItemPurchase[],
  options?: Parameters<typeof openHistory>[1],
) {
  const server = openHistory(purchases, options);
  await server.answered(GetItemPurchaseHistoryDocument);
  return server;
}

/** The summary line for `label`, with its figure, as one string. */
const summaryLine = (
  label: 'purchaseHistory.totalSpent' | 'purchaseHistory.averagePrice',
  figure: string,
) => `${t(label)} ${figure}`;

afterEach(() => {
  useStore.setState({ isOnline: true, apiReachable: true });
});

describe('PurchaseHistoryScreen', () => {
  it('says why the list stops when another page exists but the network is withheld', async () => {
    await showHistory([purchase], { hasNextPage: true });

    act(() => {
      useStore.setState({ isOnline: false, apiReachable: false });
    });

    expect(screen.getByText('2 kg')).toBeTruthy();
    expect(screen.getByText(t('errors.offlineNoMorePages'))).toBeTruthy();
  });

  it('names the item in its header before the history arrives', () => {
    openHistory([purchase]);

    expect(screen.getByText('Milk')).toBeTruthy();
  });

  it('lists each purchase', async () => {
    await showHistory([purchase]);

    expect(screen.getByText('2 kg')).toBeTruthy();
  });

  // UTC midnight with no time of day; local time reads it as the day before
  // west of UTC.
  it("dates a receipt's purchase by its printed day alone", async () => {
    await showHistory([{ ...purchase, purchasedAt: '2026-10-17T00:00:00Z' }]);

    expect(screen.getByText('Oct 17, 2026')).toBeTruthy();
  });

  it('shows what each purchase cost, and the spend', async () => {
    await showHistory([purchase]);

    // The row's total and the header's total and average, one priced purchase.
    expect(screen.getAllByText('$5.00').length).toBeGreaterThan(0);
  });

  it('lists when and how much, with no price or spend, with prices turned off', async () => {
    await showHistory([purchase], { pricesOn: false });

    expect(screen.getByText('2 kg')).toBeTruthy();
    expect(screen.queryByText('$5.00')).toBeNull();
    expect(screen.queryByText('$2.50 per kg')).toBeNull();
    expect(screen.queryByText('Total spent:', { exact: false })).toBeNull();
  });

  it('splits the total into a per-unit line', async () => {
    await showHistory([purchase]);

    // 2 kg for $5.00 total; the API stores the $2.50 per unit.
    expect(screen.getByText('$2.50 per kg')).toBeTruthy();
  });

  it('reads a fractional quantity as a cooking fraction', async () => {
    await showHistory([
      { ...purchase, id: 'p4', quantity: 1.25 },
      { ...purchase, id: 'p5', quantity: 177.4412 },
    ]);

    expect(screen.getByText('1 1/4 kg')).toBeTruthy();
    expect(screen.getByText('177.441 kg')).toBeTruthy();
  });

  it('omits the per-unit line when one unit was bought', async () => {
    await showHistory([
      {
        ...purchase,
        id: 'p3',
        quantity: 1,
        unitPrice: usd(5),
        totalPrice: usd(5),
      },
    ]);

    expect(screen.getByText('1 kg')).toBeTruthy();
    expect(screen.queryByText('$5.00 per kg')).toBeNull();
  });

  // NULL, not zero: the API withholds a price nobody observed, and zero is a
  // price somebody entered. Only the first has nothing to show.
  it('omits the price of a purchase with none recorded', async () => {
    await showHistory([
      {
        ...purchase,
        id: 'p2',
        quantity: 1,
        unitPrice: null,
        totalPrice: null,
      },
    ]);

    expect(screen.getByText('1 kg')).toBeTruthy();
    expect(screen.queryByText('Price:')).toBeNull();
  });

  // A comped or free line. Suppressing it would disagree with the totals,
  // which count it.
  it('shows a price recorded as zero', async () => {
    await showHistory([
      {
        ...purchase,
        id: 'p3',
        quantity: 1,
        unitPrice: usd(0),
        totalPrice: usd(0),
      },
    ]);

    expect(screen.getByText('1 kg')).toBeTruthy();
    // The row AND the spend summary: the aggregate counts a recorded zero, so
    // the row that produced it must not go blank.
    expect(screen.getAllByText('$0.00').length).toBeGreaterThan(1);
  });

  it('shows the spend as unknown, never zero, when no purchase carries a price', async () => {
    await showHistory([{ ...purchase, unitPrice: null, totalPrice: null }]);

    expect(
      screen.getByText(
        summaryLine('purchaseHistory.totalSpent', UNKNOWN_AMOUNT),
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        summaryLine('purchaseHistory.averagePrice', UNKNOWN_AMOUNT),
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/0\.00/)).toBeNull();
  });

  it('shows the spend as unknown while purchases remain on another page', async () => {
    await showHistory([purchase], { hasNextPage: true });

    expect(screen.getByText('2 kg')).toBeTruthy();
    expect(
      screen.getByText(
        summaryLine('purchaseHistory.totalSpent', UNKNOWN_AMOUNT),
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        summaryLine('purchaseHistory.averagePrice', UNKNOWN_AMOUNT),
      ),
    ).toBeTruthy();
  });

  it('shows the spend in each currency apart, never added together', async () => {
    await showHistory([
      purchase,
      { ...purchase, id: 'p6', unitPrice: usd(1.5), totalPrice: usd(3) },
      { ...purchase, id: 'p7', unitPrice: eur(2), totalPrice: eur(4) },
    ]);

    expect(
      screen.getByText(
        summaryLine('purchaseHistory.totalSpent', '$8.00 · €4.00'),
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        summaryLine('purchaseHistory.averagePrice', '$4.00 · €4.00'),
      ),
    ).toBeTruthy();
    // Neither the sum of all three nor their mean.
    expect(screen.queryByText(/12\.00/)).toBeNull();
  });

  it('gives the average to the cent, however little was paid', async () => {
    await showHistory([
      { ...purchase, unitPrice: usd(0.04), totalPrice: usd(0.04) },
      { ...purchase, id: 'p6', unitPrice: usd(0.04), totalPrice: usd(0.04) },
      { ...purchase, id: 'p7', unitPrice: usd(0.05), totalPrice: usd(0.05) },
    ]);

    expect(
      screen.getByText(summaryLine('purchaseHistory.averagePrice', '$0.04')),
    ).toBeTruthy();
  });

  it('names the store of each purchase that has one', async () => {
    await showHistory([
      { ...purchase, storeName: 'ALDI' },
      { ...purchase, id: 'p8', storeName: 'Giant Eagle' },
      { ...purchase, id: 'p9' },
    ]);

    expect(screen.getByText('ALDI')).toBeTruthy();
    expect(screen.getByText('Giant Eagle')).toBeTruthy();
    expect(screen.getAllByText(t('purchaseHistory.storeLabel'))).toHaveLength(
      2,
    );
  });

  it('names who recorded the purchase', async () => {
    await showHistory([purchase]);

    expect(screen.getByText('Sam')).toBeTruthy();
  });

  it('reads "Someone" for a purchase whose buyer\'s account is gone', async () => {
    await showHistory([{ ...purchase, purchasedBy: null }]);

    expect(screen.getByText('Someone')).toBeTruthy();
  });

  it('falls back through email to "Someone" when there is no display name', async () => {
    await showHistory([
      {
        ...purchase,
        id: 'p3',
        purchasedBy: purchaser(null, 'sam@example.com', 'u2'),
      },
      // `email` is null for every purchaser but the caller themself: the API
      // gates the address to self-or-admin.
      { ...purchase, id: 'p4', purchasedBy: purchaser(null, null, 'u3') },
    ]);

    expect(screen.getByText('sam@example.com')).toBeTruthy();
    expect(screen.getByText('Someone')).toBeTruthy();
  });

  it('says there is no history when there are no purchases', async () => {
    await showHistory([]);

    expect(screen.getByText('No purchase history')).toBeTruthy();
  });

  it('shows an error, not an empty history, when the read fails', async () => {
    const server = new EdgeServer().fails(GetItemPurchaseHistoryDocument, [
      {
        message:
          'Cannot return null for non-nullable field Purchase.purchasedAt.',
      },
    ]);
    renderHistory({
      seed: [anAccount({ id: 'user-1', pricesOn: true })],
      link: server.link,
    });
    await server.answered(GetItemPurchaseHistoryDocument);

    expect(screen.getByText("Couldn't load this")).toBeTruthy();
    // "Mark this item as purchased to start tracking history" is advice to buy
    // something the person may already have bought: wrong precisely when the
    // app doesn't know what the history holds.
    expect(screen.queryByText('No purchase history')).toBeNull();
  });
});
