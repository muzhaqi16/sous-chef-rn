import { act } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { QuantityConversionDocument } from '#operations/item/conversions.generated';
import { DEBOUNCE_MS, useConversionPreview } from '../useConversionPreview';

// 1 1/4 cup of this item weighs 177.4412 g.
const GRAMS_PER_CUP = 177.4412 / 1.25;
type Options = Parameters<typeof useConversionPreview>[0];

/** The preview over `options`, its amount typed by `type`. */
function preview(
  options: Omit<Options, 'inputQuantity'>,
  server = new EdgeServer(),
) {
  let inputQuantity: number | null = null;
  const hook = renderHookOnDevice(
    () => useConversionPreview({ ...options, inputQuantity }),
    { link: server.link },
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
  it('formats both sides of a locally converted preview', async () => {
    const { result, type } = preview({
      pantryItemId: 'pi1',
      selectedUnitId: 'cup',
      selectedUnit: { symbol: 'cup' },
      trackingUnitId: 'g',
      trackingUnit: { symbol: 'g' },
      convertHere: ({ quantity }) => quantity * GRAMS_PER_CUP,
    });

    type(1.25);

    expect(result.current.previewText).toBe('1 1/4 cups ≈ 177.441 g');
  });

  it("writes each side in its own unit's notation", () => {
    const { result, type } = preview({
      pantryItemId: 'pi1',
      selectedUnitId: 'g',
      selectedUnit: { symbol: 'g' },
      selectedDisplayAsFraction: false,
      trackingUnitId: 'kg',
      trackingUnit: { symbol: 'kg' },
      trackingDisplayAsFraction: false,
      convertHere: ({ quantity }) => quantity / 1000,
    });

    type(250);

    expect(result.current.previewText).toBe('250 g ≈ 0.25 kg');
  });

  it('asks the server once the input holds still, for the latest amount only', async () => {
    jest.useFakeTimers();
    const server = new EdgeServer().answersFrom(
      QuantityConversionDocument,
      vars => ({
        quantityConversion: { value: Number(vars.quantity.value) * 14.787 },
      }),
    );
    const { result, type } = preview(
      {
        pantryItemId: 'pi1',
        selectedUnitId: 'tbsp',
        selectedUnit: { symbol: 'tbsp' },
        selectedDisplayAsFraction: false,
        trackingUnitId: 'ml',
        trackingUnit: { symbol: 'mL' },
        trackingDisplayAsFraction: false,
        convertHere: () => null,
      },
      server,
    );

    type(1);
    type(2);
    expect(result.current.previewLoading).toBe(true);
    expect(result.current.convertedValue).toBeNull();
    expect(server.requestsFor(QuantityConversionDocument)).toEqual([]);

    await act(() => jest.advanceTimersByTimeAsync(DEBOUNCE_MS));
    await server.requested(QuantityConversionDocument);
    await server.answered(QuantityConversionDocument);
    expect(result.current.previewText).toBe('2 tbsp ≈ 29.574 mL');
    expect(result.current.previewLoading).toBe(false);
    expect(server.requestsFor(QuantityConversionDocument)).toEqual([
      expect.objectContaining({
        quantity: { value: 2, unit: { id: 'tbsp' } },
        toUnit: { id: 'ml' },
      }),
    ]);
  });
});
