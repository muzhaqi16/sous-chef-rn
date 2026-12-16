import { act } from '@testing-library/react-native';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { theReference } from '#/test-utils/builders/reference';
import { PIECE_REF } from '#entities/unit/domain/unit';
import { GetUnitBySymbolDocument } from '#operations/item/unit.generated';
import { EdgeServer } from '#/test-utils/builders/edgeServer';
import type { EditedLine } from '#entities/shoppingList/domain/listLine';
import { useShoppingListItemForm } from '../useShoppingListItemForm';
import { drainTimers } from '#/test-utils/drainTimers';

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
      const { result } = renderHookOnDevice(() => useShoppingListItemForm());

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
      const { result } = renderHookOnDevice(() =>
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
      const { result } = renderHookOnDevice(() => useShoppingListItemForm());

      act(() => {
        result.current.setFieldValue('itemName', 'Eggs');
      });

      expect(result.current.values.itemName).toBe('Eggs');
    });

    it('preserves other fields when updating one', () => {
      const { result } = renderHookOnDevice(() =>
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
    function editedLine(overrides: Partial<EditedLine> = {}): EditedLine {
      return {
        id: 'line-1',
        itemName: 'Butter',
        quantity: 2,
        quantityInput: '2',
        unitLabel: 'lb',
        notes: 'Unsalted',
        categoryName: 'Dairy',
        unitId: 'unit-1',
        estimatedPrice: { amount: 5.99, currencyCode: 'USD' },
        priority: 0,
        preferredStore: null,
        brand: null,
        netWeight: null,
        netWeightUnit: null,
        ...overrides,
      };
    }

    it('populates form state from the edited line', () => {
      const { result } = renderHookOnDevice(() => useShoppingListItemForm());

      act(() => {
        result.current.setFromItem(editedLine());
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
      const { result } = renderHookOnDevice(() => useShoppingListItemForm());

      act(() => {
        result.current.setFromItem(editedLine({ quantityInput: null }));
      });

      expect(result.current.values.quantityInput).toBe('2');
    });

    it('re-formats the float the API echoes back as quantityInput', () => {
      const { result } = renderHookOnDevice(() => useShoppingListItemForm());

      act(() => {
        result.current.setFromItem(
          editedLine({ quantity: 1.25, quantityInput: '1.25' }),
        );
      });

      expect(result.current.values.quantityInput).toBe('1 1/4');
    });

    it('seeds a quantity no fraction fits rounded to three decimals', () => {
      const { result } = renderHookOnDevice(() => useShoppingListItemForm());

      act(() => {
        result.current.setFromItem(
          editedLine({ quantity: 177.4412, quantityInput: null }),
        );
      });

      expect(result.current.values.quantityInput).toBe('177.441');
    });

    it('keeps text no parser can read as the user wrote it', () => {
      const { result } = renderHookOnDevice(() => useShoppingListItemForm());

      act(() => {
        result.current.setFromItem(
          editedLine({ quantity: null, quantityInput: 'a pinch' }),
        );
      });

      expect(result.current.values.quantityInput).toBe('a pinch');
    });

    it('defaults to "1" when both quantityInput and quantity are missing', () => {
      const { result } = renderHookOnDevice(() => useShoppingListItemForm());

      act(() => {
        result.current.setFromItem(
          editedLine({ quantityInput: null, quantity: null }),
        );
      });

      expect(result.current.values.quantityInput).toBe('1');
    });

    it('handles missing unit', () => {
      const { result } = renderHookOnDevice(() => useShoppingListItemForm());

      act(() => {
        result.current.setFromItem(editedLine({ unitId: null }));
      });

      expect(result.current.values.selectedUnitId).toBeNull();
    });

    it('populates brand and net weight from the item', () => {
      const { result } = renderHookOnDevice(() => useShoppingListItemForm());

      act(() => {
        result.current.setFromItem(
          editedLine({
            brand: { id: 'brand-1', name: 'Oatly' },
            netWeight: 500,
            netWeightUnit: {
              id: 'unit-g',
              name: 'gram',
              symbol: 'g',
            },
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
      const { result } = renderHookOnDevice(() => useShoppingListItemForm());

      act(() => {
        result.current.setFromItem(
          editedLine({
            estimatedPrice: null,
          }),
        );
      });

      expect(result.current.values.estimatedPrice).toBe('');
    });
  });

  describe('dirty tracking', () => {
    it('reports nothing dirty when no initial state saved', async () => {
      const { result } = renderHookOnDevice(() => useShoppingListItemForm());

      expect(result.current.hasDirtyFields).toBe(false);
      expect(await result.current.buildDirtyInput('USD')).toEqual({});
    });

    it('detects dirty fields after setFromItem + change', async () => {
      const { result } = renderHookOnDevice(() => useShoppingListItemForm());

      act(() => {
        result.current.setFromItem({
          id: 'line-1',
          itemName: 'Milk',
          quantity: 1,
          quantityInput: '1',
          unitLabel: '',
          notes: '',
          categoryName: '',
          unitId: null,
          estimatedPrice: null,
          priority: 0,
          preferredStore: null,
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
      expect(await result.current.buildDirtyInput('USD')).toEqual({
        itemName: 'Whole Milk',
      });
    });

    // `storeName` is the display label for `storeId` and no submit path sends
    // it. On react-hook-form's whole-form `isDirty` an edit to it alone fired
    // `updateShoppingListItem` with an empty input.
    it('does not count storeName, which no submit path sends', async () => {
      const { result } = renderHookOnDevice(() => useShoppingListItemForm());

      act(() => {
        result.current.setFieldValue('storeName', 'Corner Shop');
      });

      // Never marked dirty at all — excluded in `setFieldValue`, not
      // subtracted afterwards.
      expect(result.current.hasDirtyFields).toBe(false);
      expect(await result.current.buildDirtyInput('USD')).toEqual({});
    });

    it('counts storeId, which is sent', () => {
      const { result } = renderHookOnDevice(() => useShoppingListItemForm());

      act(() => {
        result.current.setFieldValue('storeId', 'store-1');
      });

      expect(result.current.hasDirtyFields).toBe(true);
    });
  });

  describe('buildUnitInput', () => {
    it('sends a unit the device holds by id, labelled as typed', async () => {
      const { result } = renderHookOnDevice(
        () => useShoppingListItemForm({ unit: 'gallons' }),
        {
          seed: [
            theReference({
              units: [{ id: 'unit-gal', name: 'gallon', symbol: 'gal' }],
            }),
          ],
        },
      );

      expect(await result.current.buildUnitInput()).toEqual({
        unit: { id: 'unit-gal' },
        unitLabel: 'gallons',
      });
    });

    // The API refuses a unit by a word no unit has; the line keeps the word.
    it('sends a word no unit has as a piece, labelled as typed', async () => {
      const { result } = renderHookOnDevice(
        () => useShoppingListItemForm({ unit: 'bunch' }),
        {
          link: new EdgeServer().answers(GetUnitBySymbolDocument, {
            unitBySymbol: null,
          }).link,
        },
      );

      expect(await result.current.buildUnitInput()).toEqual({
        unit: PIECE_REF,
        unitLabel: 'bunch',
      });
    });

    it('refers to a picked unit by id, labelled as typed', async () => {
      const { result } = renderHookOnDevice(() => useShoppingListItemForm());

      act(() => {
        result.current.setFieldValue('unit', 'gallon');
        result.current.setFieldValue('selectedUnitId', 'unit-123');
      });

      expect(await result.current.buildUnitInput()).toEqual({
        unit: { id: 'unit-123' },
        unitLabel: 'gallon',
      });
    });

    it('returns empty object when no unit data', async () => {
      const { result } = renderHookOnDevice(() => useShoppingListItemForm());

      expect(await result.current.buildUnitInput()).toEqual({});
    });
  });

  describe('buildDirtyInput', () => {
    it('returns empty object when nothing is dirty', async () => {
      const { result } = renderHookOnDevice(() => useShoppingListItemForm());

      act(() => {
        result.current.setFromItem({
          id: 'line-1',
          itemName: 'Milk',
          quantity: 1,
          quantityInput: '1',
          unitLabel: '',
          notes: '',
          categoryName: '',
          unitId: null,
          estimatedPrice: null,
          priority: 0,
          preferredStore: null,
          brand: null,
          netWeight: null,
          netWeightUnit: null,
        });
      });

      expect(await result.current.buildDirtyInput('USD')).toEqual({});
    });

    it('includes only changed fields', async () => {
      const { result } = renderHookOnDevice(() => useShoppingListItemForm());

      act(() => {
        result.current.setFromItem({
          id: 'line-1',
          itemName: 'Milk',
          quantity: 1,
          quantityInput: '1',
          unitLabel: '',
          notes: '',
          categoryName: 'Dairy',
          unitId: null,
          estimatedPrice: null,
          priority: 0,
          preferredStore: null,
          brand: null,
          netWeight: null,
          netWeightUnit: null,
        });
      });

      act(() => {
        result.current.setFieldValue('itemName', 'Whole Milk');
        result.current.setFieldValue('category', 'Beverages');
      });

      const dirty = await result.current.buildDirtyInput('USD');
      expect(dirty.itemName).toBe('Whole Milk');
      expect(dirty.categoryName).toBe('Beverages');
      expect(dirty).not.toHaveProperty('notes');
    });

    it('sends quantityInput as raw string under "quantity" key', async () => {
      const { result } = renderHookOnDevice(() => useShoppingListItemForm());

      act(() => {
        result.current.setFromItem({
          id: 'line-1',
          itemName: 'Milk',
          quantity: 1,
          quantityInput: '1',
          unitLabel: '',
          notes: '',
          categoryName: '',
          unitId: null,
          estimatedPrice: null,
          priority: 0,
          preferredStore: null,
          brand: null,
          netWeight: null,
          netWeightUnit: null,
        });
      });

      act(() => {
        result.current.setFieldValue('quantityInput', '1/2');
      });

      const dirty = await result.current.buildDirtyInput('USD');
      expect(dirty.quantity).toBe('1/2');
    });

    it('includes estimatedPrice as an amount in the list currency when dirty', async () => {
      const { result } = renderHookOnDevice(() => useShoppingListItemForm());

      act(() => {
        result.current.setFromItem({
          id: 'line-1',
          itemName: 'Milk',
          quantity: 1,
          quantityInput: '1',
          unitLabel: '',
          notes: '',
          categoryName: '',
          unitId: null,
          estimatedPrice: null,
          priority: 0,
          preferredStore: null,
          brand: null,
          netWeight: null,
          netWeightUnit: null,
        });
      });

      act(() => {
        result.current.setFieldValue('estimatedPrice', '4.99');
      });

      const dirty = await result.current.buildDirtyInput('USD');
      expect(dirty.pricing).toEqual({
        estimatedPrice: { amount: 4.99, currencyCode: 'USD' },
      });
    });
  });

  describe('buildDirtyInput — brand and net weight', () => {
    const seed = (overrides: Partial<EditedLine> = {}) => {
      const { result } = renderHookOnDevice(() => useShoppingListItemForm());
      act(() => {
        result.current.setFromItem({
          id: 'line-1',
          itemName: 'Milk',
          quantity: 1,
          quantityInput: '1',
          unitLabel: '',
          notes: '',
          categoryName: '',
          unitId: null,
          estimatedPrice: null,
          priority: 0,
          preferredStore: null,
          brand: { id: 'brand-1', name: 'Oatly' },
          netWeight: 500,
          netWeightUnit: {
            id: 'unit-g',
            name: 'gram',
            symbol: 'g',
          },
          ...overrides,
        });
      });
      return result;
    };

    it('sends a picked brand by id', async () => {
      const result = seed();
      act(() => {
        result.current.setFieldValue('brandId', 'brand-2');
        result.current.setFieldValue('brand', 'Chobani');
      });
      expect((await result.current.buildDirtyInput('USD')).brand).toEqual({
        id: 'brand-2',
      });
    });

    it('sends a typed brand by name so the server can find-or-create it', async () => {
      const result = seed();
      act(() => {
        // Free typing clears the picked id, as BrandAutocompleteField does.
        result.current.setFieldValue('brandId', null);
        result.current.setFieldValue('brand', 'Chobani');
      });
      expect((await result.current.buildDirtyInput('USD')).brand).toEqual({
        name: 'Chobani',
      });
    });

    it('removes the brand with an explicit null when cleared', async () => {
      const result = seed();
      act(() => {
        result.current.setFieldValue('brandId', null);
        result.current.setFieldValue('brand', '');
      });
      expect((await result.current.buildDirtyInput('USD')).brand).toBeNull();
    });

    it('clears the estimated price when the field is emptied', async () => {
      // `PricingEstimatesInput.estimatedPrice` is nullable: an emptied field is
      // a clear, and leaving `pricing` out would keep the old price on the server.
      const result = seed({
        estimatedPrice: { amount: 5.99, currencyCode: 'USD' },
      });
      act(() => {
        result.current.setFieldValue('estimatedPrice', '');
      });
      expect((await result.current.buildDirtyInput('USD')).pricing).toEqual({
        estimatedPrice: null,
      });
    });

    it('leaves the price out of the input when it is not touched', async () => {
      const result = seed({
        estimatedPrice: { amount: 5.99, currencyCode: 'USD' },
      });
      act(() => {
        result.current.setFieldValue('notes', 'organic');
      });
      expect(await result.current.buildDirtyInput('USD')).not.toHaveProperty(
        'pricing',
      );
    });

    it('leaves brand and net weight out when they did not change', async () => {
      const result = seed();
      act(() => {
        result.current.setFieldValue('notes', 'changed');
      });
      const dirty = await result.current.buildDirtyInput('USD');
      expect(dirty).not.toHaveProperty('brand');
      expect(dirty).not.toHaveProperty('netWeight');
    });

    it('sends the net weight with its unit when either changes', async () => {
      const result = seed();
      act(() => {
        result.current.setFieldValue('netWeight', '750');
      });
      expect((await result.current.buildDirtyInput('USD')).netWeight).toEqual({
        netWeight: 750,
        netWeightUnitId: 'unit-g',
      });
    });

    it('clears the net weight with an explicit null when emptied', async () => {
      const result = seed();
      act(() => {
        result.current.setFieldValue('netWeight', '');
      });
      expect((await result.current.buildDirtyInput('USD')).netWeight).toEqual({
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
      const { result } = renderHookOnDevice(() =>
        useShoppingListItemForm({ quantityInput: '3' }),
      );

      expect(result.current.parseQuantityInput()).toBe(3);
    });

    it('parses fractional input', () => {
      const { result } = renderHookOnDevice(() =>
        useShoppingListItemForm({ quantityInput: '1/2' }),
      );

      expect(result.current.parseQuantityInput()).toBe(0.5);
    });

    it('returns null for invalid input', () => {
      const { result } = renderHookOnDevice(() =>
        useShoppingListItemForm({ quantityInput: 'abc' }),
      );

      expect(result.current.parseQuantityInput()).toBeNull();
    });

    it('returns null for zero quantity', () => {
      const { result } = renderHookOnDevice(() =>
        useShoppingListItemForm({ quantityInput: '0' }),
      );

      expect(result.current.parseQuantityInput()).toBeNull();
    });

    it('returns null for negative quantity', () => {
      const { result } = renderHookOnDevice(() =>
        useShoppingListItemForm({ quantityInput: '-1' }),
      );

      expect(result.current.parseQuantityInput()).toBeNull();
    });
  });
});
