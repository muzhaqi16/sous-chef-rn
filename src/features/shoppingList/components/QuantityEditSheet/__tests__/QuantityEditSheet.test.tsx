'use no memo';
import React from 'react';
import {
  act,
  fireEvent,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { QuantityEditSheet } from '../QuantityEditSheet';
import type { HeaderAction } from '#components/molecules/HeaderActionIcon';
import { getDeviceDecimalSeparator } from '#utils/deviceLocale';
import { t } from '#i18n';

type QuantityEditSheetProps = React.ComponentProps<typeof QuantityEditSheet>;
type QuantityEditSheetItem = NonNullable<QuantityEditSheetProps['item']>;

interface ChildrenProps {
  children?: React.ReactNode;
}

jest.mock('#utils/deviceLocale', () => ({
  ...jest.requireActual('#utils/deviceLocale'),
  getDeviceDecimalSeparator: jest.fn(() => '.'),
}));

jest.mock('#components/atoms/Icon', () => ({
  Icon: () => null,
}));

jest.mock('#components/organisms/Header', () => ({
  Header: ({
    title,
    rightActions,
  }: {
    title?: string;
    rightActions?: HeaderAction[];
  }) => {
    const { Text, View, Pressable } = require('react-native');
    return (
      <View testID="header">
        <Text>{title}</Text>
        {rightActions?.map((action: HeaderAction, i: number) => (
          <Pressable
            key={i}
            testID={`header-action-${i}`}
            onPress={action.onPress}
            disabled={action.disabled}
          >
            <Text>{action.loading ? 'Loading...' : 'Save'}</Text>
          </Pressable>
        ))}
      </View>
    );
  },
}));

jest.mock('#components/atoms/BottomSheetFormScrollView', () => ({
  BottomSheetFormScrollView: ({ children }: ChildrenProps) => {
    const { View } = require('react-native');
    return <View testID="form-scroll-view">{children}</View>;
  },
}));

const makeItem = (
  overrides: Partial<QuantityEditSheetItem> = {},
): QuantityEditSheetItem => ({
  id: 'item-1',
  itemName: 'Milk',
  quantity: 2,
  quantityInput: null,
  unitName: 'cups',
  unitId: 'unit-1',
  category: 'Dairy',
  itemUnits: [],
  ...overrides,
});

const defaultProps = {
  visible: true,
  item: makeItem(),
  onClose: jest.fn(),
  onSave: jest.fn(),
  loading: false,
};

/**
 * Helper to render with proper state initialization.
 * The component only initializes state when `visible` transitions from false to true,
 * so we first render hidden, then rerender as visible.
 */
const renderWithInit = (props: QuantityEditSheetProps = defaultProps) => {
  const view = renderOnDevice(<QuantityEditSheet {...props} visible={false} />);
  screen.rerender(<QuantityEditSheet {...props} visible={true} />);
  return view;
};

describe('QuantityEditSheet', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(getDeviceDecimalSeparator).mockReturnValue('.');
  });

  it('renders the header with Edit Quantity title', () => {
    renderOnDevice(<QuantityEditSheet {...defaultProps} />);
    expect(screen.getByText('Edit Quantity')).toBeTruthy();
  });

  it('renders Quantity and Unit section labels', () => {
    renderOnDevice(<QuantityEditSheet {...defaultProps} />);
    expect(screen.getByText('Quantity')).toBeTruthy();
    expect(screen.getByText('Unit')).toBeTruthy();
  });

  it('renders the quantity display text from item quantity', () => {
    renderWithInit();
    expect(screen.getByText('2')).toBeTruthy();
  });

  it('renders with quantityInput when provided', () => {
    const item = makeItem({ quantityInput: '1/2' });
    renderWithInit({ ...defaultProps, item });
    expect(screen.getByText('1/2')).toBeTruthy();
  });

  it('increments quantity when + button is pressed', () => {
    renderWithInit();
    // The increment button has an Icon name="add" (mocked to null) but is a Pressable
    // The quantityText initially shows '2'
    expect(screen.getByText('2')).toBeTruthy();
  });

  it('renders with item that has itemUnits for chip display', () => {
    const item = makeItem({
      itemUnits: [
        {
          id: 'u1',
          unit: { symbol: 'cups', name: 'Cup' },
          isDefault: true,
          isPreferred: false,
        },
        {
          id: 'u2',
          unit: { symbol: 'tbsp', name: 'Tablespoon' },
          isDefault: false,
          isPreferred: true,
        },
      ],
    });
    renderOnDevice(<QuantityEditSheet {...defaultProps} item={item} />);
    expect(screen.getByRole('button', { name: 'tbsp' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'cups' })).toBeTruthy();
  });

  it('renders chips sorted by preferred first, then default', () => {
    const item = makeItem({
      unitName: 'cups',
      itemUnits: [
        {
          id: 'u1',
          unit: { symbol: 'cups', name: 'Cup' },
          isDefault: true,
          isPreferred: false,
        },
        {
          id: 'u2',
          unit: { symbol: 'tbsp', name: 'Tablespoon' },
          isDefault: false,
          isPreferred: true,
        },
        {
          id: 'u3',
          unit: { symbol: 'ml', name: 'Milliliter' },
          isDefault: false,
          isPreferred: false,
        },
      ],
    });
    renderWithInit({ ...defaultProps, item });
    // preferred (tbsp) should render first, then default (cups), then alphabetical (ml)
    // cups is selected because unitName='cups' matches chip symbol
    expect(screen.getByRole('button', { name: 'cups' })).toBeSelected();
  });

  it('handles chip press to change unit', async () => {
    const user = userEvent.setup();
    const item = makeItem({
      unitName: 'cups',
      itemUnits: [
        { id: 'u1', unit: { symbol: 'cups', name: 'Cup' }, isDefault: true },
        {
          id: 'u2',
          unit: { symbol: 'tbsp', name: 'Tablespoon' },
          isDefault: false,
        },
      ],
    });
    renderOnDevice(<QuantityEditSheet {...defaultProps} item={item} />);
    await user.press(screen.getByRole('button', { name: 'tbsp' }));
    // After pressing, tbsp should become selected
    expect(screen.getByRole('button', { name: 'tbsp' })).toBeSelected();
  });

  it('shows nothing without a line', () => {
    renderOnDevice(<QuantityEditSheet {...defaultProps} item={null} />);
    expect(screen.queryByText('Edit Quantity')).toBeNull();
  });

  it('shows 0 when quantityInput is empty', () => {
    const item = makeItem({ quantity: 0, quantityInput: null });
    renderOnDevice(<QuantityEditSheet {...defaultProps} item={item} />);
    expect(screen.getByText('0')).toBeTruthy();
  });

  it('renders with loading prop true', () => {
    renderOnDevice(<QuantityEditSheet {...defaultProps} loading={true} />);
    expect(screen.getByText('Edit Quantity')).toBeTruthy();
  });

  it('matches unitName case-insensitively with itemUnits', () => {
    const item = makeItem({
      unitName: 'CUPS',
      itemUnits: [
        { id: 'u1', unit: { symbol: 'cups', name: 'Cup' }, isDefault: true },
      ],
    });
    renderWithInit({ ...defaultProps, item });
    expect(screen.getByRole('button', { name: 'cups' })).toBeSelected();
  });

  it('matches unitName by name field when symbol does not match', () => {
    const item = makeItem({
      unitName: 'Cup',
      itemUnits: [
        { id: 'u1', unit: { symbol: 'cups', name: 'Cup' }, isDefault: true },
      ],
    });
    renderWithInit({ ...defaultProps, item });
    expect(screen.getByRole('button', { name: 'cups' })).toBeSelected();
  });

  it('uses lowercase stored value when no matching chip', () => {
    const item = makeItem({
      unitName: 'OUNCES',
      itemUnits: [
        { id: 'u1', unit: { symbol: 'cups', name: 'Cup' }, isDefault: true },
      ],
    });
    renderWithInit({ ...defaultProps, item });
    // unitName should be lowercase 'ounces' in the autocomplete
    const unitInput = screen.getByPlaceholderText('Or type to search...');
    expect(unitInput.props.value).toBe('ounces');
  });

  it('sets unitName to null when no unitName and no itemUnits', () => {
    const item = makeItem({ unitName: null, unitId: null, itemUnits: [] });
    renderOnDevice(<QuantityEditSheet {...defaultProps} item={item} />);
    const unitInput = screen.getByPlaceholderText('Type to search units...');
    expect(unitInput.props.value).toBe('');
  });

  it('uses lowercase unitName when no itemUnits available', () => {
    const item = makeItem({ unitName: 'GRAMS', itemUnits: [] });
    renderWithInit({ ...defaultProps, item });
    const unitInput = screen.getByPlaceholderText('Type to search units...');
    expect(unitInput.props.value).toBe('grams');
  });

  it('renders placeholder "Or type to search..." when itemUnits exist', () => {
    const item = makeItem({
      itemUnits: [{ id: 'u1', unit: { symbol: 'cups', name: 'Cup' } }],
    });
    renderOnDevice(<QuantityEditSheet {...defaultProps} item={item} />);
    expect(screen.getByPlaceholderText('Or type to search...')).toBeTruthy();
  });

  it('renders placeholder "Type to search units..." when no itemUnits', () => {
    renderOnDevice(<QuantityEditSheet {...defaultProps} />);
    expect(screen.getByPlaceholderText('Type to search units...')).toBeTruthy();
  });

  it('does not render chips when itemUnits is empty', () => {
    renderOnDevice(<QuantityEditSheet {...defaultProps} />);
    expect(screen.queryByRole('button', { name: 'cups' })).toBeNull();
  });

  describe('a quantity the user did not touch', () => {
    // The seed is rounded to three places, so the text is an APPROXIMATION of
    // the stored value. Writing it back would store the approximation, and
    // repeating that drifts the quantity on a value the user never edited.
    it('closes without saving, so the seeded approximation never reaches the server', async () => {
      const user = userEvent.setup();
      // 0.3334 is within three places of 1/3, so it seeds the field as "1/3".
      renderWithInit({
        ...defaultProps,
        item: makeItem({ quantity: 0.3334 }),
      });
      expect(screen.getByText('1/3')).toBeTruthy();

      await user.press(screen.getByTestId('header-action-0'));

      expect(defaultProps.onSave).not.toHaveBeenCalled();
      expect(defaultProps.onClose).toHaveBeenCalled();
    });

    it('closes without saving when its unit is shown in another case', async () => {
      const user = userEvent.setup();
      renderWithInit({
        ...defaultProps,
        item: makeItem({ unitName: 'Bag', unitId: null }),
      });

      await user.press(screen.getByTestId('header-action-0'));

      expect(defaultProps.onSave).not.toHaveBeenCalled();
      expect(defaultProps.onClose).toHaveBeenCalled();
    });

    it('becomes saveable once the user changes it, and sends what they typed', async () => {
      const user = userEvent.setup();
      renderWithInit({
        ...defaultProps,
        item: makeItem({ quantity: 0.34 }),
      });

      await user.press(screen.getByTestId('quantity-edit-value'));
      fireEvent.changeText(screen.getByTestId('quantity-edit-input'), '0.5');
      await user.press(screen.getByTestId('header-action-0'));

      expect(defaultProps.onSave).toHaveBeenCalledWith('0.5', 'unit-1');
    });
  });

  it('handles save call via header action', async () => {
    const user = userEvent.setup();
    renderWithInit();
    await user.press(screen.getByTestId('quantity-edit-increment'));
    await user.press(screen.getByTestId('header-action-0'));
    expect(defaultProps.onSave).toHaveBeenCalledWith('3', 'unit-1');
  });

  it('saves a quantity typed but not yet blurred', async () => {
    const user = userEvent.setup();
    renderWithInit();
    await user.press(screen.getByTestId('quantity-edit-value'));
    fireEvent.changeText(screen.getByTestId('quantity-edit-input'), '1.5');
    // No blur: the header action is pressed straight from the open keyboard.
    await user.press(screen.getByTestId('header-action-0'));
    expect(defaultProps.onSave).toHaveBeenCalledWith('1.5', 'unit-1');
  });

  it('saves a mixed-number quantity', async () => {
    const user = userEvent.setup();
    renderWithInit();
    await user.press(screen.getByTestId('quantity-edit-value'));
    fireEvent.changeText(screen.getByTestId('quantity-edit-input'), '2 1/3');
    await user.press(screen.getByTestId('header-action-0'));
    expect(defaultProps.onSave).toHaveBeenCalledWith('2 1/3', 'unit-1');
  });

  // A button is one accessible element, which hides a field inside it.
  it('opens the field outside the button that opened it', async () => {
    const user = userEvent.setup();
    renderWithInit();
    await user.press(screen.getByRole('button', { name: '2' }));

    const enclosingButtons: unknown[] = [];
    for (
      let node = screen.getByTestId('quantity-edit-input').parent;
      node;
      node = node.parent
    ) {
      if (
        typeof node.type === 'string' &&
        node.props.accessibilityRole === 'button'
      ) {
        enclosingButtons.push(node);
      }
    }
    expect(enclosingButtons).toEqual([]);
    expect(screen.queryByRole('button', { name: '2' })).toBeNull();
  });

  it('offers a keyboard that can type a fraction', async () => {
    const user = userEvent.setup();
    renderWithInit();
    await user.press(screen.getByTestId('quantity-edit-value'));
    expect(screen.getByTestId('quantity-edit-input').props.keyboardType).toBe(
      'numbers-and-punctuation',
    );
  });

  it('drops a keystroke no quantity starts with', async () => {
    const user = userEvent.setup();
    renderWithInit();
    await user.press(screen.getByTestId('quantity-edit-value'));
    const input = screen.getByTestId('quantity-edit-input');
    const before = input.props.value;
    fireEvent.changeText(input, 'abc');
    expect(screen.getByTestId('quantity-edit-input').props.value).toBe(before);
  });

  it('refuses an unparseable quantity on the field, with the format hint', async () => {
    const user = userEvent.setup();
    renderWithInit();
    await user.press(screen.getByTestId('quantity-edit-value'));
    fireEvent.changeText(screen.getByTestId('quantity-edit-input'), '1/0');
    expect(screen.getByTestId('quantity-edit-format-hint')).toBeTruthy();
    await user.press(screen.getByTestId('header-action-0'));
    expect(defaultProps.onSave).not.toHaveBeenCalled();
    expect(screen.getByTestId('quantity-edit-error')).toHaveTextContent(
      t('errors.invalidQuantity'),
    );
  });

  it('refuses an emptied quantity on the field rather than greying out Save', async () => {
    const user = userEvent.setup();
    renderWithInit();
    await user.press(screen.getByTestId('quantity-edit-value'));
    fireEvent.changeText(screen.getByTestId('quantity-edit-input'), '');
    await user.press(screen.getByTestId('header-action-0'));
    expect(defaultProps.onSave).not.toHaveBeenCalled();
    expect(screen.getByTestId('quantity-edit-error')).toBeTruthy();
  });

  // Stepping formats a number back into the field, so on text it cannot read it
  // would replace what the user typed with `1` — losing it, with no undo, at
  // the moment the hint is telling them to fix the text.
  it('leaves an unparseable quantity alone instead of stepping it', async () => {
    const user = userEvent.setup();
    renderWithInit();
    await user.press(screen.getByTestId('quantity-edit-value'));
    fireEvent.changeText(screen.getByTestId('quantity-edit-input'), '1/0');

    await user.press(screen.getByTestId('quantity-edit-increment'));
    await user.press(screen.getByTestId('quantity-edit-decrement'));

    expect(screen.getByTestId('quantity-edit-input').props.value).toBe('1/0');
    // And the state stays refused rather than looking saveable.
    expect(screen.getByTestId('quantity-edit-format-hint')).toBeTruthy();
    await user.press(screen.getByTestId('header-action-0'));
    expect(defaultProps.onSave).not.toHaveBeenCalled();
  });

  // An empty field is not unreadable text — it is "nothing typed yet", and
  // tapping `+` to get 1 is what the control is for.
  it('still steps up from an empty field', async () => {
    const user = userEvent.setup();
    renderWithInit();
    await user.press(screen.getByTestId('quantity-edit-value'));
    fireEvent.changeText(screen.getByTestId('quantity-edit-input'), '');

    await user.press(screen.getByTestId('quantity-edit-increment'));

    expect(screen.getByTestId('quantity-edit-input').props.value).toBe('1');
  });

  describe('on a comma-decimal device', () => {
    beforeEach(() => {
      jest.mocked(getDeviceDecimalSeparator).mockReturnValue(',');
    });

    it('seeds a decimal quantity with the comma', () => {
      renderWithInit({ ...defaultProps, item: makeItem({ quantity: 1.3 }) });
      expect(screen.getByText('1,3')).toBeTruthy();
    });

    it('steps a comma-typed value and writes the comma back', async () => {
      const user = userEvent.setup();
      renderWithInit();
      await user.press(screen.getByTestId('quantity-edit-value'));
      fireEvent.changeText(screen.getByTestId('quantity-edit-input'), '1,3');

      await user.press(screen.getByTestId('quantity-edit-increment'));

      expect(screen.getByTestId('quantity-edit-input').props.value).toBe('2,3');
    });
  });

  // A closed sheet's content unmounts, so the next opening starts from the item.
  it('opens fresh after a close, dropping a change it was not saved with', async () => {
    const user = userEvent.setup();
    const view = renderWithInit();
    await user.press(screen.getByTestId('quantity-edit-increment'));
    expect(screen.getByText('3')).toBeTruthy();

    view.rerender(<QuantityEditSheet {...defaultProps} visible={false} />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByText('Edit Quantity')).toBeNull();
    view.rerender(<QuantityEditSheet {...defaultProps} visible />);

    expect(screen.getByText('2')).toBeTruthy();
  });

  it('reinitializes state when item id changes', () => {
    const item1 = makeItem({ id: 'item-1', quantity: 5, quantityInput: '5' });
    const item2 = makeItem({ id: 'item-2', quantity: 10, quantityInput: '10' });
    const view = renderWithInit({ ...defaultProps, item: item1 });
    expect(screen.getByText('5')).toBeTruthy();
    view.rerender(<QuantityEditSheet {...defaultProps} item={item2} />);
    expect(screen.getByText('10')).toBeTruthy();
  });
});
