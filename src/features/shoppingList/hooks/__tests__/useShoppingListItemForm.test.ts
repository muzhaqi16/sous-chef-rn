import { renderHook, act } from '@testing-library/react-native';
import { useShoppingListItemForm } from '../useShoppingListItemForm';
import type { UseShoppingListItemForm_ItemFragment } from '../useShoppingListItemForm.generated';
import { asAbbreviation } from '#/test-utils/fixtures/unitLabels';
import { drainTimers } from '#/test-utils/drainTimers';
import { money } from '#/test-utils/fixtures/money';

// Mock parseFractionalInput
jest.mock('#utils/fractionUtils', () => ({
  parseFractionalInput: jest.fn((input: string) => {
    const trimmed = input.trim();
    if (!trimmed) return null;
    if (trimmed === '1/2') return 0.5;
    if (trimmed === '1 1/4') return 1.25;
    const result = parseFloat(trimmed);
    return isNaN(result) ? null : result;
  }),
}));

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useShoppingListItemForm', () => {
  describe('initial state', () => {
    it('returns default form state', () => {
      const { result } = renderHook(() => useShoppingListItemForm());

      expect(result.current.values).toEqual({
        itemName: '',
        quantityInput: '1',
        unit: '',
        selectedUnitId: null,
        notes: '',
        category: '',
        estimatedPrice: '',
        priority: 0,
        storeId: null,
        storeName: '',
        brand: '',
        brandId: null,
        netWeight: '',
        netWeightUnit: '',
        netWeightUnitId: null,
      });
    });

    it('accepts initial state overrides', () => {
      const { result } = renderHook(() =>
        useShoppingListItemForm({
          itemName: 'Milk',
          quantityInput: '2',
        }),
      );

      expect(result.current.values.itemName).toBe('Milk');
      expect(result.current.values.quantityInput).toBe('2');
      expect(result.current.values.unit).toBe(''); // not overridden
    });
  });

  describe('updateField', () => {
    it('updates a single field', () => {
      const { result } = renderHook(() => useShoppingListItemForm());

      act(() => {
        result.current.setFieldValue('itemName', 'Eggs');
      });

      expect(result.current.values.itemName).toBe('Eggs');
    });

    it('preserves other fields when updating one', () => {
      const { result } = renderHook(() =>
        useShoppingListItemForm({ itemName: 'Milk', quantityInput: '2' }),
      );

      act(() => {
        result.current.setFieldValue('category', 'Dairy');
      });

      expect(result.current.values.itemName).toBe('Milk');
      expect(result.current.values.quantityInput).toBe('2');
      expect(result.current.values.category).toBe('Dairy');
    });
  });

  describe('setFromItem', () => {
    function createFragment(
      overrides: Partial<UseShoppingListItemForm_ItemFragment> = {},
    ): UseShoppingListItemForm_ItemFragment {
      return {
        __typename: 'ShoppingListItem',
        id: 'sli-1',
        version: 1,
        itemName: 'Butter',
        quantity: 2,
        quantityInput: '2',
        unitName: 'lb',
        notes: 'Unsalted',
        category: 'Dairy',
        unit: { __typename: 'Unit', id: 'unit-1' },
        priceEstimate: { __typename: 'PriceEstimate', estimated: money(5.99) },
        priority: 0,
        storeInfo: {
          __typename: 'ShoppingListItemStoreInfo',
          preferredStore: null,
        },
        brand: null,
        netWeight: null,
        netWeightUnit: null,
        ...overrides,
      };
    }

    it('populates form state from ShoppingListItemFragment', () => {
      const { result } = renderHook(() => useShoppingListItemForm());

      act(() => {
        result.current.setFromItem(createFragment());
      });

      expect(result.current.values.itemName).toBe('Butter');
      expect(result.current.values.quantityInput).toBe('2');
      expect(result.current.values.unit).toBe('lb');
      expect(result.current.values.notes).toBe('Unsalted');
      expect(result.current.values.category).toBe('Dairy');
      expect(result.current.values.selectedUnitId).toBe('unit-1');
      expect(result.current.values.estimatedPrice).toBe('5.99');
    });

    it('falls back to quantity string when quantityInput is missing', () => {
      const { result } = renderHook(() => useShoppingListItemForm());

      act(() => {
        result.current.setFromItem(createFragment({ quantityInput: null }));
      });

      expect(result.current.values.quantityInput).toBe('2');
    });

    it('re-formats the float the API echoes back as quantityInput', () => {
      const { result } = renderHook(() => useShoppingListItemForm());

      act(() => {
        result.current.setFromItem(
          createFragment({ quantity: 1.25, quantityInput: '1.25' }),
        );
      });

      expect(result.current.values.quantityInput).toBe('1 1/4');
    });

    it('seeds a quantity no fraction fits rounded to three decimals', () => {
      const { result } = renderHook(() => useShoppingListItemForm());

      act(() => {
        result.current.setFromItem(
          createFragment({ quantity: 177.4412, quantityInput: null }),
        );
      });

      expect(result.current.values.quantityInput).toBe('177.441');
    });

    it('keeps text no parser can read as the user wrote it', () => {
      const { result } = renderHook(() => useShoppingListItemForm());

      act(() => {
        result.current.setFromItem(
          createFragment({ quantity: null, quantityInput: 'a pinch' }),
        );
      });

      expect(result.current.values.quantityInput).toBe('a pinch');
    });

    it('defaults to "1" when both quantityInput and quantity are missing', () => {
      const { result } = renderHook(() => useShoppingListItemForm());

      act(() => {
        result.current.setFromItem(
          createFragment({ quantityInput: null, quantity: null }),
        );
      });

      expect(result.current.values.quantityInput).toBe('1');
    });

    it('handles missing unit', () => {
      const { result } = renderHook(() => useShoppingListItemForm());

      act(() => {
        result.current.setFromItem(createFragment({ unit: null }));
      });

      expect(result.current.values.selectedUnitId).toBeNull();
    });

    it('populates brand and net weight from the item', () => {
      const { result } = renderHook(() => useShoppingListItemForm());

      act(() => {
        result.current.setFromItem(
          createFragment({
            brand: {
              __typename: 'Brand',
              version: 1,
              id: 'brand-1',
              name: 'Oatly',
            },
            netWeight: 500,
            netWeightUnit: asAbbreviation({
              __typename: 'Unit',
              id: 'unit-g',
              name: 'gram',
              symbol: 'g',
            }),
          }),
        );
      });

      expect(result.current.values).toEqual(
        expect.objectContaining({
          brand: 'Oatly',
          brandId: 'brand-1',
          netWeight: '500',
          netWeightUnit: 'g',
          netWeightUnitId: 'unit-g',
        }),
      );
    });

    it('handles missing priceEstimate', () => {
      const { result } = renderHook(() => useShoppingListItemForm());

      act(() => {
        result.current.setFromItem(
          createFragment({
            priceEstimate: { __typename: 'PriceEstimate', estimated: null },
          }),
        );
      });

      expect(result.current.values.estimatedPrice).toBe('');
    });
  });

  describe('dirty tracking', () => {
    it('reports nothing dirty when no initial state saved', () => {
      const { result } = renderHook(() => useShoppingListItemForm());

      expect(result.current.hasDirtyFields).toBe(false);
      expect(result.current.buildDirtyInput('USD')).toEqual({});
    });

    it('detects dirty fields after setFromItem + change', () => {
      const { result } = renderHook(() => useShoppingListItemForm());

      act(() => {
        result.current.setFromItem({
          __typename: 'ShoppingListItem',
          id: 'sli-1',
          version: 1,
          itemName: 'Milk',
          quantity: 1,
          quantityInput: '1',
          unitName: '',
          notes: '',
          category: '',
          unit: null,
          priceEstimate: { __typename: 'PriceEstimate', estimated: null },
          priority: 0,
          storeInfo: {
            __typename: 'ShoppingListItemStoreInfo',
            preferredStore: null,
          },
          brand: null,
          netWeight: null,
          netWeightUnit: null,
        });
      });

      // No changes yet
      expect(result.current.hasDirtyFields).toBe(false);

      // Make a change
      act(() => {
        result.current.setFieldValue('itemName', 'Whole Milk');
      });

      expect(result.current.hasDirtyFields).toBe(true);
      expect(result.current.buildDirtyInput('USD')).toEqual({
        itemName: 'Whole Milk',
      });
    });

    // `storeName` is the display label for `storeId` and no submit path sends
    // it. On react-hook-form's whole-form `isDirty` an edit to it alone fired
    // `updateShoppingListItem` with an empty input.
    it('does not count storeName, which no submit path sends', () => {
      const { result } = renderHook(() => useShoppingListItemForm());

      act(() => {
        result.current.setFieldValue('storeName', 'Corner Shop');
      });

      // Never marked dirty at all — excluded in `setFieldValue`, not
      // subtracted afterwards.
      expect(result.current.hasDirtyFields).toBe(false);
      expect(result.current.buildDirtyInput('USD')).toEqual({});
    });

    it('counts storeId, which is sent', () => {
      const { result } = renderHook(() => useShoppingListItemForm());

      act(() => {
        result.current.setFieldValue('storeId', 'store-1');
      });

      expect(result.current.hasDirtyFields).toBe(true);
    });
  });

  describe('buildUnitInput', () => {
    it('returns nested unit object from form state', () => {
      const { result } = renderHook(() =>
        useShoppingListItemForm({ unit: 'gallon' }),
      );

      expect(result.current.buildUnitInput()).toEqual({
        unit: { name: 'gallon' },
        unitLabel: 'gallon',
      });
    });

    it('refers to a picked unit by id, labelled as typed', () => {
      const { result } = renderHook(() => useShoppingListItemForm());

      act(() => {
        result.current.setFieldValue('unit', 'gallon');
        result.current.setFieldValue('selectedUnitId', 'unit-123');
      });

      expect(result.current.buildUnitInput()).toEqual({
        unit: { id: 'unit-123' },
        unitLabel: 'gallon',
      });
    });

    it('returns empty object when no unit data', () => {
      const { result } = renderHook(() => useShoppingListItemForm());

      expect(result.current.buildUnitInput()).toEqual({});
    });
  });

  describe('buildDirtyInput', () => {
    it('returns empty object when nothing is dirty', () => {
      const { result } = renderHook(() => useShoppingListItemForm());

      act(() => {
        result.current.setFromItem({
          __typename: 'ShoppingListItem',
          id: 'sli-1',
          version: 1,
          itemName: 'Milk',
          quantity: 1,
          quantityInput: '1',
          unitName: '',
          notes: '',
          category: '',
          unit: null,
          priceEstimate: { __typename: 'PriceEstimate', estimated: null },
          priority: 0,
          storeInfo: {
            __typename: 'ShoppingListItemStoreInfo',
            preferredStore: null,
          },
          brand: null,
          netWeight: null,
          netWeightUnit: null,
        });
      });

      expect(result.current.buildDirtyInput('USD')).toEqual({});
    });

    it('includes only changed fields', () => {
      const { result } = renderHook(() => useShoppingListItemForm());

      act(() => {
        result.current.setFromItem({
          __typename: 'ShoppingListItem',
          id: 'sli-1',
          version: 1,
          itemName: 'Milk',
          quantity: 1,
          quantityInput: '1',
          unitName: '',
          notes: '',
          category: 'Dairy',
          unit: null,
          priceEstimate: { __typename: 'PriceEstimate', estimated: null },
          priority: 0,
          storeInfo: {
            __typename: 'ShoppingListItemStoreInfo',
            preferredStore: null,
          },
          brand: null,
          netWeight: null,
          netWeightUnit: null,
        });
      });

      act(() => {
        result.current.setFieldValue('itemName', 'Whole Milk');
        result.current.setFieldValue('category', 'Beverages');
      });

      const dirty = result.current.buildDirtyInput('USD');
      expect(dirty.itemName).toBe('Whole Milk');
      expect(dirty.category).toBe('Beverages');
      expect(dirty).not.toHaveProperty('notes');
    });

    it('sends quantityInput as raw string under "quantity" key', () => {
      const { result } = renderHook(() => useShoppingListItemForm());

      act(() => {
        result.current.setFromItem({
          __typename: 'ShoppingListItem',
          id: 'sli-1',
          version: 1,
          itemName: 'Milk',
          quantity: 1,
          quantityInput: '1',
          unitName: '',
          notes: '',
          category: '',
          unit: null,
          priceEstimate: { __typename: 'PriceEstimate', estimated: null },
          priority: 0,
          storeInfo: {
            __typename: 'ShoppingListItemStoreInfo',
            preferredStore: null,
          },
          brand: null,
          netWeight: null,
          netWeightUnit: null,
        });
      });

      act(() => {
        result.current.setFieldValue('quantityInput', '1/2');
      });

      const dirty = result.current.buildDirtyInput('USD');
      expect(dirty.quantity).toBe('1/2');
    });

    it('includes estimatedPrice as an amount in the list currency when dirty', () => {
      const { result } = renderHook(() => useShoppingListItemForm());

      act(() => {
        result.current.setFromItem({
          __typename: 'ShoppingListItem',
          id: 'sli-1',
          version: 1,
          itemName: 'Milk',
          quantity: 1,
          quantityInput: '1',
          unitName: '',
          notes: '',
          category: '',
          unit: null,
          priceEstimate: { __typename: 'PriceEstimate', estimated: null },
          priority: 0,
          storeInfo: {
            __typename: 'ShoppingListItemStoreInfo',
            preferredStore: null,
          },
          brand: null,
          netWeight: null,
          netWeightUnit: null,
        });
      });

      act(() => {
        result.current.setFieldValue('estimatedPrice', '4.99');
      });

      const dirty = result.current.buildDirtyInput('USD');
      expect(dirty.pricing).toEqual({
        estimatedPrice: { amount: 4.99, currencyCode: 'USD' },
      });
    });
  });

  describe('buildDirtyInput — brand and net weight', () => {
    const seed = (
      overrides: Partial<UseShoppingListItemForm_ItemFragment> = {},
    ) => {
      const { result } = renderHook(() => useShoppingListItemForm());
      act(() => {
        result.current.setFromItem({
          __typename: 'ShoppingListItem',
          id: 'sli-1',
          version: 1,
          itemName: 'Milk',
          quantity: 1,
          quantityInput: '1',
          unitName: '',
          notes: '',
          category: '',
          unit: null,
          priceEstimate: { __typename: 'PriceEstimate', estimated: null },
          priority: 0,
          storeInfo: {
            __typename: 'ShoppingListItemStoreInfo',
            preferredStore: null,
          },
          brand: {
            __typename: 'Brand',
            version: 1,
            id: 'brand-1',
            name: 'Oatly',
          },
          netWeight: 500,
          netWeightUnit: asAbbreviation({
            __typename: 'Unit',
            id: 'unit-g',
            name: 'gram',
            symbol: 'g',
          }),
          ...overrides,
        });
      });
      return result;
    };

    it('sends a picked brand by id', () => {
      const result = seed();
      act(() => {
        result.current.setFieldValue('brandId', 'brand-2');
        result.current.setFieldValue('brand', 'Chobani');
      });
      expect(result.current.buildDirtyInput('USD').brand).toEqual({
        id: 'brand-2',
      });
    });

    it('sends a typed brand by name so the server can find-or-create it', () => {
      const result = seed();
      act(() => {
        // Free typing clears the picked id, as BrandAutocompleteField does.
        result.current.setFieldValue('brandId', null);
        result.current.setFieldValue('brand', 'Chobani');
      });
      expect(result.current.buildDirtyInput('USD').brand).toEqual({
        name: 'Chobani',
      });
    });

    it('removes the brand with an explicit null when cleared', () => {
      const result = seed();
      act(() => {
        result.current.setFieldValue('brandId', null);
        result.current.setFieldValue('brand', '');
      });
      expect(result.current.buildDirtyInput('USD').brand).toBeNull();
    });

    it('clears the estimated price when the field is emptied', () => {
      // `PricingEstimatesInput.estimatedPrice` is nullable: an emptied field is
      // a clear, and leaving `pricing` out would keep the old price on the server.
      const result = seed({
        priceEstimate: { __typename: 'PriceEstimate', estimated: money(5.99) },
      });
      act(() => {
        result.current.setFieldValue('estimatedPrice', '');
      });
      expect(result.current.buildDirtyInput('USD').pricing).toEqual({
        estimatedPrice: null,
      });
    });

    it('leaves the price out of the input when it is not touched', () => {
      const result = seed({
        priceEstimate: { __typename: 'PriceEstimate', estimated: money(5.99) },
      });
      act(() => {
        result.current.setFieldValue('notes', 'organic');
      });
      expect(result.current.buildDirtyInput('USD')).not.toHaveProperty(
        'pricing',
      );
    });

    it('leaves brand and net weight out when they did not change', () => {
      const result = seed();
      act(() => {
        result.current.setFieldValue('notes', 'changed');
      });
      const dirty = result.current.buildDirtyInput('USD');
      expect(dirty).not.toHaveProperty('brand');
      expect(dirty).not.toHaveProperty('netWeight');
    });

    it('sends the net weight with its unit when either changes', () => {
      const result = seed();
      act(() => {
        result.current.setFieldValue('netWeight', '750');
      });
      expect(result.current.buildDirtyInput('USD').netWeight).toEqual({
        netWeight: 750,
        netWeightUnitId: 'unit-g',
      });
    });

    it('clears the net weight with an explicit null when emptied', () => {
      const result = seed();
      act(() => {
        result.current.setFieldValue('netWeight', '');
      });
      expect(result.current.buildDirtyInput('USD').netWeight).toEqual({
        netWeight: null,
      });
    });

    it('reports a net weight typed with no unit on the UNIT field', async () => {
      // All-or-nothing: the API rejects a weight with no unit. The rule lives
      // in the yup schema, so it surfaces as a field error rather than an
      // alert the screen has to raise.
      const result = seed({ netWeight: null, netWeightUnit: null });
      act(() => {
        result.current.setFieldValue('netWeight', '250');
      });

      await drainTimers();
      expect(result.current.errors.netWeightUnit?.message).toBe(
        'Please select a unit for the net weight.',
      );
      expect(result.current.parseNetWeightInput()).toBe(250);
    });

    it('clears that message once a unit is picked', async () => {
      const result = seed({ netWeight: null, netWeightUnit: null });
      act(() => {
        result.current.setFieldValue('netWeight', '250');
      });
      await drainTimers();
      expect(result.current.errors.netWeightUnit).toBeDefined();

      act(() => {
        result.current.setFieldValue('netWeightUnitId', 'unit-g');
      });

      await drainTimers();
      expect(result.current.errors.netWeightUnit).toBeUndefined();
    });
  });

  describe('parseQuantityInput', () => {
    it('parses integer input', () => {
      const { result } = renderHook(() =>
        useShoppingListItemForm({ quantityInput: '3' }),
      );

      expect(result.current.parseQuantityInput()).toBe(3);
    });

    it('parses fractional input', () => {
      const { result } = renderHook(() =>
        useShoppingListItemForm({ quantityInput: '1/2' }),
      );

      expect(result.current.parseQuantityInput()).toBe(0.5);
    });

    it('returns null for invalid input', () => {
      const { result } = renderHook(() =>
        useShoppingListItemForm({ quantityInput: 'abc' }),
      );

      expect(result.current.parseQuantityInput()).toBeNull();
    });

    it('returns null for zero quantity', () => {
      const { result } = renderHook(() =>
        useShoppingListItemForm({ quantityInput: '0' }),
      );

      expect(result.current.parseQuantityInput()).toBeNull();
    });

    it('returns null for negative quantity', () => {
      const { result } = renderHook(() =>
        useShoppingListItemForm({ quantityInput: '-1' }),
      );

      expect(result.current.parseQuantityInput()).toBeNull();
    });
  });
});
