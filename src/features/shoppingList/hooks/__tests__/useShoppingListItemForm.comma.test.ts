/**
 * The form on a comma-decimal device, against the real parsers — the sibling
 * suite stubs `parseFractionalInput` with a period-only reader.
 */
import { act } from '@testing-library/react-native';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { getDeviceDecimalSeparator } from '#utils/deviceLocale';
import type { EditedLine } from '#entities/shoppingList/domain/listLine';
import { useShoppingListItemForm } from '../useShoppingListItemForm';

jest.mock('#utils/deviceLocale', () => ({
  ...jest.requireActual('#utils/deviceLocale'),
  getDeviceDecimalSeparator: jest.fn(() => ','),
}));

function storedItem(overrides: Partial<EditedLine> = {}): EditedLine {
  return {
    id: 'line-1',
    itemName: 'Flour',
    quantity: 1,
    quantityInput: '1',
    unitLabel: 'kg',
    notes: '',
    categoryName: '',
    unitId: null,
    estimatedPrice: null,
    priority: 0,
    preferredStore: null,
    brand: null,
    netWeight: null,
    netWeightUnit: null,
    ...overrides,
  };
}

describe('useShoppingListItemForm on a comma-decimal device', () => {
  beforeEach(() => {
    jest.mocked(getDeviceDecimalSeparator).mockReturnValue(',');
  });

  it('seeds stored API text as the same quantity', () => {
    const { result } = renderHookOnDevice(() => useShoppingListItemForm());

    act(() => {
      result.current.setFromItem(
        storedItem({ quantity: 1.15, quantityInput: '1.150' }),
      );
    });

    expect(result.current.values.quantityInput).toBe('1,15');
  });

  it('seeds a stored cooking fraction as that fraction', () => {
    const { result } = renderHookOnDevice(() => useShoppingListItemForm());

    act(() => {
      result.current.setFromItem(
        storedItem({ quantity: 1.25, quantityInput: '1.250' }),
      );
    });

    expect(result.current.values.quantityInput).toBe('1 1/4');
  });

  it('sends an edited quantity as API text', async () => {
    const { result } = renderHookOnDevice(() => useShoppingListItemForm());

    act(() => {
      result.current.setFromItem(storedItem());
    });
    act(() => {
      result.current.setFieldValue('quantityInput', '2,2');
    });

    expect((await result.current.buildDirtyInput('USD')).quantity).toBe('2.2');
  });
});
