import { act, screen } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { seedDevice } from '#/test-utils/builders/seed';
import { renderScreenOnDevice } from '#/test-utils/builders/renderOnDevice';
import {
  aListLine,
  aShoppingList,
  type ShoppingListSeed,
} from '#/test-utils/builders/shoppingList';
import { formatCurrency } from '#utils/formatters/number';
import { translateIn } from '#i18n';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { useStore } from '#store';
import { shoppingListDetailScreens } from '../registration';

const t = translateIn('shoppingList');

const usd = (amount: number) => ({ amount, currencyCode: 'USD' });

/**
 * Groceries, owned by user-1: a $60 budget, $18.40 spent, one line priced at
 * $4 to go and one unpriced, bought at Giant Eagle. The person signed in has
 * Budget & prices on, so "Could you save?" shows.
 */
const renderScreen = ({
  signedIn = 'user-1',
  tracksPrices = true,
  more = {},
}: {
  signedIn?: string;
  tracksPrices?: boolean;
  more?: Partial<ShoppingListSeed>;
} = {}) =>
  renderScreenOnDevice(
    shoppingListDetailScreens.ListBudget,
    { name: 'ListBudget', params: { listId: 'list-1' } },
    {
      seed: [
        anAccount({ id: signedIn, pricesOn: true }),
        aShoppingList({
          id: 'list-1',
          name: 'Groceries',
          owner: { id: 'user-1', name: 'Owner' },
          collaborators: signedIn === 'user-1' ? [] : [{ personId: signedIn }],
          budget: usd(60),
          totalCost: usd(18.4),
          currency: 'USD',
          tracksPrices,
          store: { id: 'store-1', name: 'Giant Eagle' },
          lines: [
            aListLine({ id: 'priced', name: 'Milk', estimate: usd(4) }),
            aListLine({ id: 'unpriced', name: 'Bread' }),
          ],
          ...more,
        }),
      ],
    },
  );

describe('ListBudget', () => {
  beforeEach(() => {
    useStore.setState({ isOnline: false, apiReachable: false });
  });

  afterEach(() => {
    useStore.setState({ isOnline: true, apiReachable: true });
  });

  // Read from the device: the figures show with no connection.
  it("shows the list's money as text, offline", () => {
    renderScreen();

    expect(
      screen.getByTestId(shoppingListTestIDs.costToGo).props.children,
    ).toBe(`≈ ${formatCurrency(4, 'USD', undefined)}`);
    expect(screen.getByText('Priced 1 of 2 items')).toBeTruthy();
    expect(
      screen.getByText(formatCurrency(18.4, 'USD', undefined)),
    ).toBeTruthy();
    // 60 budget − 18.40 spent − 4.00 to go.
    expect(
      screen.getByTestId(shoppingListTestIDs.budgetRemaining).props.children,
    ).toBe(
      `${formatCurrency(37.6, 'USD', undefined)} left of ${formatCurrency(
        60,
        'USD',
        undefined,
      )}`,
    );
  });

  it('adds up the bought lines while the list states no total', () => {
    renderScreen({
      more: {
        totalCost: undefined,
        lines: [
          aListLine({
            id: 'bought',
            purchase: { quantity: 2, price: usd(3.2) },
          }),
        ],
      },
    });

    expect(
      screen.getByText(formatCurrency(6.4, 'USD', undefined)),
    ).toBeTruthy();
  });

  it('answers first: the cost, then what other stores would save, then the settings', () => {
    renderScreen();

    const order = screen
      .getAllByTestId(/^list-(budget|savings)/)
      .map(node => node.props.testID as string);
    const at = (testID: string) => order.indexOf(testID);
    expect(at(shoppingListTestIDs.costSummary)).toBeGreaterThan(-1);
    expect(at(shoppingListTestIDs.costSummary)).toBeLessThan(
      at(shoppingListTestIDs.listSavings),
    );
    expect(at(shoppingListTestIDs.listSavings)).toBeLessThan(
      at(shoppingListTestIDs.listPriceSettings),
    );
  });

  it('compares no stores without an account, the list’s own money staying', () => {
    renderScreen();
    act(() => seedDevice(aDeviceProfile({ id: 'user-1' })));

    expect(screen.queryByTestId(shoppingListTestIDs.listSavings)).toBeNull();
    expect(screen.getByTestId(shoppingListTestIDs.costToGo)).toBeTruthy();
  });

  it('offers the owner the budget, store and tracking controls', () => {
    renderScreen();

    expect(screen.getByTestId(shoppingListTestIDs.budgetInput)).toBeTruthy();
    expect(
      screen.getByTestId(shoppingListTestIDs.listBudgetStore),
    ).toBeTruthy();
    expect(
      screen.getByTestId(shoppingListTestIDs.priceTrackingSwitch),
    ).toBeTruthy();
  });

  it("shows the list's own price tracking", () => {
    renderScreen({ tracksPrices: false });

    expect(
      screen.getByRole('switch', {
        name: t('shoppingListScreens.priceTrackingLabel'),
      }),
    ).not.toBeChecked();
  });

  it('shows a member who cannot edit the list every value, with no control', () => {
    renderScreen({ signedIn: 'user-2' });

    expect(screen.getByText('Giant Eagle')).toBeTruthy();
    expect(screen.queryByTestId(shoppingListTestIDs.budgetInput)).toBeNull();
    expect(
      screen.queryByTestId(shoppingListTestIDs.listBudgetStore),
    ).toBeNull();
    expect(
      screen.queryByTestId(shoppingListTestIDs.priceTrackingSwitch),
    ).toBeNull();
  });
});
