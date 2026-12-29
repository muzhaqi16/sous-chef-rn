import { act } from '@testing-library/react-native';
import { theKitchenUnits, unitIdOf } from '#/test-utils/builders/reference';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import {
  ConversionAvailabilityDocument,
  QuantityConversionDocument,
} from '#operations/item/conversions.generated';
import type { ConvertHere } from '#features/pantry/types';
import { DEBOUNCE_MS, useConversionPreview } from '../useConversionPreview';

/** What tablespoons of the item come to in grams, its amount typed by `type`. */
function preview(convertHere: ConvertHere, server = new EdgeServer()) {
  let inputQuantity: number | null = null;
  const hook = renderHookOnDevice(
    () =>
      useConversionPreview({
        pantryItemId: 'pi1',
        inputQuantity,
        selectedUnitId: unitIdOf('tbsp'),
        selectedUnit: { symbol: 'tbsp' },
        trackingUnitId: unitIdOf('g'),
        convertHere,
      }),
    { link: server.link, seed: [theKitchenUnits()] },
  );
  const type = (quantity: number) => {
    inputQuantity = quantity;
    hook.rerender(undefined);
  };
  return { result: hook.result, type };
}

afterEach(() => {
  jest.useRealTimers();
});

describe('useConversionPreview', () => {
  it('converts what the device can without a line of its own', () => {
    const { result, type } = preview(({ quantity }) => quantity * 9);

    type(1.5);

    expect(result.current).toEqual({
      previewText: null,
      previewLoading: false,
      convertedValue: 13.5,
    });
  });

  it.each([
    ['says about what an estimate comes to', 0.5, '2 tbsp, about 30 g'],
    ['says nothing of an exact conversion', 1, null],
  ])(
    'asks the server once the input holds still, and %s',
    async (_, confidence, says) => {
      jest.useFakeTimers();
      const server = new EdgeServer()
        .answers(ConversionAvailabilityDocument, {
          conversionAvailability: { isAvailable: true, confidence },
        })
        .answersFrom(QuantityConversionDocument, vars => ({
          quantityConversion: { value: Number(vars.quantity.value) * 14.787 },
        }));
      const { result, type } = preview(() => null, server);

      type(1);
      type(2);
      expect(result.current.previewLoading).toBe(true);
      expect(result.current.convertedValue).toBeNull();
      expect(server.requestsFor(QuantityConversionDocument)).toEqual([]);

      await act(() => jest.advanceTimersByTimeAsync(DEBOUNCE_MS));
      await server.requested(QuantityConversionDocument);
      await server.answered(QuantityConversionDocument);
      expect(result.current).toEqual({
        previewText: says,
        previewLoading: false,
        convertedValue: 29.574,
      });
      expect(server.requestsFor(QuantityConversionDocument)).toEqual([
        expect.objectContaining({
          quantity: { value: 2, unit: { id: unitIdOf('tbsp') } },
          toUnit: { id: unitIdOf('g') },
        }),
      ]);
    },
  );
});
