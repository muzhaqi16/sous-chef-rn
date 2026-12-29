'use no memo';
import React from 'react';
import {
  fireEvent,
  screen,
  userEvent,
  waitFor,
} from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { translateIn } from '#i18n';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { SearchStoresDocument } from '#operations/store/store.generated';
import { requirePlatform } from '#platform/install';
import { alertService } from '#services/alertService';
import { PurchaseAmountSheet } from '../PurchaseAmountSheet';

const t = translateIn('shoppingList');
const tCatalog = translateIn('catalog');

type PurchaseAmountSheetProps = React.ComponentProps<
  typeof PurchaseAmountSheet
>;
type PurchaseAmountSheetItem = NonNullable<PurchaseAmountSheetProps['item']>;

const makeItem = (
  overrides: Partial<PurchaseAmountSheetItem> = {},
): PurchaseAmountSheetItem => ({
  id: 'item-1',
  itemName: 'Milk',
  requestedQuantity: 2,
  unitName: 'cups',
  estimatedPrice: 4.99,
  ...overrides,
});

const buildProps = (
  overrides: Partial<PurchaseAmountSheetProps> = {},
): PurchaseAmountSheetProps => ({
  visible: true,
  item: makeItem(),
  currency: 'USD',
  store: null,
  homeId: null,
  onClose: jest.fn(),
  onConfirm: jest.fn(),
  loading: false,
  ...overrides,
});

/** The sheet for a person with prices on, unless `pricesOn` says otherwise. */
const render = (
  ui: React.ReactElement,
  pricesOn = true,
  server = new EdgeServer(),
) =>
  renderOnDevice(ui, {
    seed: [anAccount({ id: 'user-1', pricesOn })],
    link: server.link,
  });

/**
 * The component seeds its inputs only when `visible` transitions false -> true
 * (or the item id changes), so render hidden first, then make it visible.
 */
const renderWithInit = (
  props: PurchaseAmountSheetProps,
  pricesOn = true,
  server?: EdgeServer,
) => {
  const view = render(
    <PurchaseAmountSheet {...props} visible={false} />,
    pricesOn,
    server,
  );
  view.rerender(<PurchaseAmountSheet {...props} visible={true} />);
  return view;
};

const quantityInput = () => screen.getByTestId('purchase-quantity-input');
const priceInput = () => screen.getByTestId('purchase-price-input');

const confirm = () =>
  userEvent.setup().press(screen.getByLabelText(t('labels.save')));

describe('PurchaseAmountSheet', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders the static title and the item name inside the sheet', () => {
    render(<PurchaseAmountSheet {...buildProps()} />);
    expect(screen.getByText('Mark purchased')).toBeTruthy();
    expect(screen.getByText('Milk')).toBeTruthy();
  });

  it('renders Quantity and Total paid section labels', () => {
    render(<PurchaseAmountSheet {...buildProps()} />);
    expect(screen.getByText('Quantity')).toBeTruthy();
    expect(screen.getByText('Total paid')).toBeTruthy();
  });

  // The price is recorded in the list's currency, whatever the locale.
  it("labels the total paid in the list's currency", () => {
    renderWithInit(buildProps({ currency: 'EUR' }));
    expect(screen.getByText('€')).toBeTruthy();
    expect(screen.queryByText('$')).toBeNull();

    fireEvent.changeText(screen.getByTestId('purchase-price-input'), '3');
    expect(screen.getByText(/€1\.50 per cups/)).toBeTruthy();
  });

  // Before the list is read its currency is unknown; another would be wrong.
  it('names no currency while the list has not been read', () => {
    renderWithInit(buildProps({ currency: null }));
    expect(screen.queryByText('$')).toBeNull();

    fireEvent.changeText(screen.getByTestId('purchase-price-input'), '3');
    expect(screen.getByText(/^1\.50 per cups/)).toBeTruthy();
  });

  it('pre-fills the quantity input from requestedQuantity', () => {
    renderWithInit(buildProps());
    expect(screen.getByTestId('purchase-quantity-input').props.value).toBe('2');
  });

  it('hints the estimated total (per-unit estimate × quantity) without entering it as paid', () => {
    renderWithInit(buildProps());
    const price = screen.getByTestId('purchase-price-input');
    expect(price.props.value).toBe('');
    // 4.99 per unit × 2 requested
    expect(price.props.placeholder).toBe('9.98');
  });

  it('shows how the total splits per unit when the quantity is not 1', () => {
    renderWithInit(buildProps());
    fireEvent.changeText(screen.getByTestId('purchase-price-input'), '9.98');
    // Named in the line's OWN unit — the field beside it already says "cups",
    // so a generic "per unit" reads as a different measure.
    expect(screen.getByText(/4\.99 per cups/)).toBeTruthy();

    fireEvent.changeText(screen.getByTestId('purchase-price-input'), '3');
    expect(screen.getByText(/1\.50 per cups/)).toBeTruthy();
  });

  it('says what the caller makes of the typed price per unit, once one is typed', () => {
    const describePrice = jest.fn((unitPrice: number) =>
      unitPrice > 4 ? 'More than your usual' : null,
    );
    renderWithInit(buildProps({ describePrice }));
    expect(screen.queryByTestId('purchase-price-note')).toBeNull();

    fireEvent.changeText(screen.getByTestId('purchase-price-input'), '9.98');
    expect(describePrice).toHaveBeenLastCalledWith(4.99);
    expect(screen.getByTestId('purchase-price-note')).toHaveTextContent(
      'More than your usual',
    );

    fireEvent.changeText(screen.getByTestId('purchase-price-input'), '3');
    expect(screen.queryByTestId('purchase-price-note')).toBeNull();
  });

  it('falls back to a generic unit when the line carries none', () => {
    renderWithInit(buildProps({ item: makeItem({ unitName: null }) }));
    fireEvent.changeText(screen.getByTestId('purchase-price-input'), '9.98');
    expect(screen.getByText(/4\.99 per unit/)).toBeTruthy();
  });

  it('hides the per-unit hint at quantity 1, where it would repeat the total', () => {
    renderWithInit(buildProps());
    fireEvent.changeText(screen.getByTestId('purchase-price-input'), '9.98');
    fireEvent.changeText(screen.getByTestId('purchase-quantity-input'), '1');
    expect(screen.queryByText(/per unit/)).toBeNull();
  });

  it('renders the unit suffix when unitName is present', () => {
    render(<PurchaseAmountSheet {...buildProps()} />);
    expect(screen.getByText('cups')).toBeTruthy();
  });

  it('hints a sample amount when there is no estimate', () => {
    renderWithInit(buildProps({ item: makeItem({ estimatedPrice: null }) }));
    const price = screen.getByTestId('purchase-price-input');
    expect(price.props.value).toBe('');
    expect(price.props.placeholder).toBe('0.00');
  });

  it('records an untouched price as unknown, never as the estimate', async () => {
    const onConfirm = jest.fn();
    renderWithInit(buildProps({ onConfirm }));
    await confirm();
    expect(onConfirm).toHaveBeenCalledWith(2, null, null);
  });

  it('hands the entered total to onConfirm as typed — no per-unit maths here', async () => {
    const onConfirm = jest.fn();
    renderWithInit(buildProps({ onConfirm }));
    fireEvent.changeText(screen.getByTestId('purchase-quantity-input'), '3');
    fireEvent.changeText(screen.getByTestId('purchase-price-input'), '7.50');
    await confirm();
    expect(onConfirm).toHaveBeenCalledWith(3, 7.5, null);
  });

  // Prices can be gathered before they are shown: the field, with no guess.
  it('takes a price with prices off, suggesting none', () => {
    const describePrice = jest.fn(() => 'More than your usual');
    renderWithInit(buildProps({ describePrice }), false);

    const price = screen.getByTestId('purchase-price-input');
    expect(price.props.value).toBe('');
    expect(price.props.placeholder).toBe('0.00');
    expect(screen.queryByText(/9\.98/)).toBeNull();

    fireEvent.changeText(price, '9.98');
    expect(screen.queryByTestId('purchase-price-note')).toBeNull();
  });

  // A list with "Ask for prices on this list" off: the amount bought alone.
  it('asks for the amount alone when it may not ask for a price', async () => {
    const onConfirm = jest.fn();
    renderWithInit(buildProps({ onConfirm, askPrice: false }));
    expect(screen.queryByTestId('purchase-price-input')).toBeNull();
    expect(screen.queryByText('Total paid')).toBeNull();
    fireEvent.changeText(screen.getByTestId('purchase-quantity-input'), '3');
    await confirm();
    expect(onConfirm).toHaveBeenCalledWith(3, null, null);
  });

  it('passes null price to onConfirm when the price input is cleared', async () => {
    const onConfirm = jest.fn();
    renderWithInit(buildProps({ onConfirm }));
    fireEvent.changeText(screen.getByTestId('purchase-price-input'), '9.98');
    fireEvent.changeText(screen.getByTestId('purchase-price-input'), '');
    await confirm();
    expect(onConfirm).toHaveBeenCalledWith(2, null, null);
  });

  it('confirms via the header checkmark action', async () => {
    const onConfirm = jest.fn();
    renderWithInit(buildProps({ onConfirm }));
    fireEvent.changeText(screen.getByTestId('purchase-price-input'), '9.98');
    await confirm();
    expect(onConfirm).toHaveBeenCalledWith(2, 9.98, null);
  });

  it('cancels via the header close button', () => {
    const onClose = jest.fn();
    render(<PurchaseAmountSheet {...buildProps({ onClose })} />);
    fireEvent.press(screen.getByLabelText(t('labels.close')));
    expect(onClose).toHaveBeenCalled();
  });

  // No coercion case here on purpose: an empty field is refused on the field,
  // not passed through as `onConfirm(0, 9.98)`. See "an unusable quantity is
  // refused, not substituted" below.

  it('re-seeds inputs when the item id changes', () => {
    const props = buildProps();
    const { rerender } = renderWithInit(props);
    expect(screen.getByTestId('purchase-quantity-input').props.value).toBe('2');
    rerender(
      <PurchaseAmountSheet
        {...props}
        item={makeItem({
          id: 'item-2',
          requestedQuantity: 5,
          estimatedPrice: 1.25,
        })}
      />,
    );
    expect(screen.getByTestId('purchase-quantity-input').props.value).toBe('5');
    // 1.25 per unit × 5 requested
    expect(screen.getByTestId('purchase-price-input').props.placeholder).toBe(
      '6.25',
    );
  });

  it('does not confirm via the header checkmark while loading', async () => {
    const onConfirm = jest.fn();
    render(
      <PurchaseAmountSheet {...buildProps({ loading: true, onConfirm })} />,
    );
    await confirm();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

describe('the store it is bought at', () => {
  const ALDI = { id: 's-aldi', name: 'ALDI' };
  const boughtAtAldi = tCatalog('storePicker.boughtAt', { store: 'ALDI' });
  const addStore = tCatalog('storePicker.addBoughtAt');
  const storeLine = () =>
    screen.queryByTestId(shoppingListTestIDs.purchaseStore);

  it('is shown filled in, and one picked instead goes with this item', async () => {
    const server = new EdgeServer().answers(SearchStoresDocument, {
      storesConnection: {
        edges: [{ node: { id: 's-ge', name: 'Giant Eagle' } }],
      },
    });
    const onConfirm = jest.fn();
    const onClose = jest.fn();
    renderWithInit(
      buildProps({ store: ALDI, onConfirm, onClose }),
      true,
      server,
    );
    expect(screen.getByText(boughtAtAldi)).toBeTruthy();

    fireEvent.press(screen.getByTestId(shoppingListTestIDs.purchaseStore));
    const field = screen.getByTestId(shoppingListTestIDs.purchaseStoreField);
    // A name typed alone is no store.
    fireEvent.changeText(field, 'Giant');
    await server.answered(SearchStoresDocument);
    await confirm();
    expect(onConfirm).toHaveBeenLastCalledWith(2, null, null);

    fireEvent.press(screen.getByText('Giant Eagle'));
    expect(
      screen.getByText(
        tCatalog('storePicker.boughtAt', { store: 'Giant Eagle' }),
      ),
    ).toBeTruthy();

    fireEvent.press(screen.getByLabelText(t('labels.close')));
    expect(onClose).not.toHaveBeenCalled();

    await confirm();
    expect(onConfirm).toHaveBeenLastCalledWith(2, null, {
      id: 's-ge',
      name: 'Giant Eagle',
    });
  });

  it.each([
    ['with prices off and none known, nothing', false, null, null],
    ['with prices off, the one known', false, ALDI, boughtAtAldi],
    [
      'with prices on and none known, the offer to add one',
      true,
      null,
      addStore,
    ],
  ])('shows, %s', async (_, pricesOn, store, shown) => {
    const onConfirm = jest.fn();
    renderWithInit(buildProps({ store, onConfirm }), pricesOn);

    if (shown) expect(storeLine()).toHaveTextContent(shown);
    else expect(storeLine()).toBeNull();

    await confirm();
    expect(onConfirm).toHaveBeenCalledWith(2, null, null);
  });
});

describe('an unusable quantity is refused, not substituted', () => {
  /**
   * `parsedQty ?? 0` sends an empty field through as a real quantity. Zero is
   * a legitimate number downstream, and `unitPriceFromTotal`'s zero-guard
   * returns the total UN-divided — so the server computes `purchasedPrice x 0`
   * and records the purchase at quantity 0 for nothing, silently discarding the
   * amount the shopper typed.
   */
  it('does not confirm when the quantity is cleared', async () => {
    const onConfirm = jest.fn();
    renderWithInit(buildProps({ onConfirm }));

    // The input has `selectTextOnFocus`, so tapping it selects the pre-filled
    // value and one backspace empties it. This is the realistic path in.
    fireEvent.changeText(screen.getByTestId('purchase-quantity-input'), '');
    await confirm();

    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('does not confirm when the quantity cannot be parsed', async () => {
    const onConfirm = jest.fn();
    renderWithInit(buildProps({ onConfirm }));

    fireEvent.changeText(screen.getByTestId('purchase-quantity-input'), 'abc');
    await confirm();

    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('does not confirm at quantity zero', async () => {
    const onConfirm = jest.fn();
    renderWithInit(buildProps({ onConfirm }));

    fireEvent.changeText(screen.getByTestId('purchase-quantity-input'), '0');
    await confirm();

    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('waits for the person to finish the field before it says so', async () => {
    renderWithInit(buildProps());

    fireEvent.changeText(quantityInput(), '');
    expect(screen.queryByTestId('purchase-quantity-error')).toBeNull();

    fireEvent(quantityInput(), 'blur', { nativeEvent: {} });
    expect(await screen.findByTestId('purchase-quantity-error')).toBeTruthy();
  });

  it('says so on the field, in its name and aloud, at every press', async () => {
    const announce = jest.spyOn(requirePlatform('screenReader'), 'announce');
    renderWithInit(buildProps());
    const message = 'Enter a quantity greater than zero';

    fireEvent.changeText(quantityInput(), '');
    await confirm();
    await confirm();

    expect(screen.getByTestId('purchase-quantity-error')).toHaveTextContent(
      message,
    );
    expect(quantityInput()).toHaveProp(
      'accessibilityLabel',
      `Quantity, Error: ${message}`,
    );
    expect(announce.mock.calls).toEqual([[message], [message]]);
    announce.mockRestore();
    // The field stays on screen and editable — a modal would cover the form and,
    // once dismissed, could not say which field it meant.
    expect(screen.getByTestId('purchase-quantity-input')).toBeTruthy();
  });

  it('clears the message and confirms once the quantity is usable again', async () => {
    const onConfirm = jest.fn();
    renderWithInit(buildProps({ onConfirm }));

    fireEvent.changeText(quantityInput(), '');
    await confirm();
    fireEvent.changeText(quantityInput(), '4');

    await waitFor(() =>
      expect(screen.queryByTestId('purchase-quantity-error')).toBeNull(),
    );
    await confirm();
    expect(onConfirm).toHaveBeenCalledWith(4, null, null);
  });
});

describe('a total paid that is no amount', () => {
  // It was dropped without a word: the purchase was recorded with no price.
  it.each(['-3', '4,99x'])(
    'refuses %p on the field and does not confirm',
    async typed => {
      const onConfirm = jest.fn();
      renderWithInit(buildProps({ onConfirm }));

      fireEvent.changeText(screen.getByTestId('purchase-price-input'), typed);
      await confirm();

      expect(screen.getByTestId('purchase-price-error')).toHaveTextContent(
        'Enter the amount paid, like 3.49, or leave it empty.',
      );
      expect(onConfirm).not.toHaveBeenCalled();
    },
  );

  it('clears the message and confirms once the total is usable', async () => {
    const onConfirm = jest.fn();
    renderWithInit(buildProps({ onConfirm }));

    fireEvent.changeText(priceInput(), '4,99x');
    await confirm();
    fireEvent.changeText(priceInput(), '3.49');

    await waitFor(() =>
      expect(screen.queryByTestId('purchase-price-error')).toBeNull(),
    );
    await confirm();
    expect(onConfirm).toHaveBeenCalledWith(2, 3.49, null);
  });
});

describe('leaving with an amount typed', () => {
  beforeEach(() => jest.clearAllMocks());

  const askedToDiscard = () =>
    expect(alertService.alert).toHaveBeenCalledWith(
      t('confirmations.discardChangesTitle'),
      t('confirmations.discardChanges'),
      expect.any(Array),
    );
  const close = () => fireEvent.press(screen.getByLabelText(t('labels.close')));

  it.each([
    ['quantity', quantityInput],
    ['total paid', priceInput],
  ])('asks before dropping a typed %s', (_, input) => {
    const onClose = jest.fn();
    renderWithInit(buildProps({ onClose }));

    fireEvent.changeText(input(), '7');
    close();

    askedToDiscard();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes without asking once the quantity is back as it was', () => {
    const onClose = jest.fn();
    renderWithInit(buildProps({ onClose }));

    fireEvent.changeText(quantityInput(), '7');
    fireEvent.changeText(quantityInput(), '2');
    close();

    expect(alertService.alert).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('asks nothing when its owner closes it after a save', async () => {
    const props = buildProps();
    const { rerender } = renderWithInit(props);

    fireEvent.changeText(priceInput(), '7');
    await confirm();
    rerender(<PurchaseAmountSheet {...props} visible={false} />);

    expect(alertService.alert).not.toHaveBeenCalled();
  });
});
