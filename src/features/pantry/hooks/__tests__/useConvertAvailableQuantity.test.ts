import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { QuantityConversionDocument } from '#operations/item/conversions.generated';
import { useConvertAvailableQuantity } from '../useConvertAvailableQuantity';

const options = {
  pantryItemId: 'rice',
  selectedUnitId: 'oz',
  trackingUnitId: 'lb',
  availableInTrackingUnit: 2,
  heldHere: null,
  convertHere: () => null,
};

it('converts on the initial render and re-evaluates when stock changes', async () => {
  const server = new EdgeServer().answersFrom(
    QuantityConversionDocument,
    variables => ({
      quantityConversion: { value: Number(variables.quantity.value) * 16 },
    }),
  );
  let held = options;
  const { result, rerender } = renderHookOnDevice(
    () => useConvertAvailableQuantity(held),
    { link: server.link },
  );
  await server.answered(QuantityConversionDocument);
  expect(result.current.availableInSelectedUnit).toBe(32);
  held = { ...options, availableInTrackingUnit: 1 };
  rerender(undefined);
  await server.answered(QuantityConversionDocument, 2);
  expect(result.current.availableInSelectedUnit).toBe(16);
});
it('distinguishes a refused conversion from a missing network answer', async () => {
  const server = new EdgeServer().answers(QuantityConversionDocument, {
    quantityConversion: null,
  });
  const { result } = renderHookOnDevice(
    () => useConvertAvailableQuantity(options),
    { link: server.link },
  );
  await server.answered(QuantityConversionDocument);
  expect(result.current).toMatchObject({
    availableInSelectedUnit: null,
    conversionUnavailable: true,
  });
});
it('uses actual contents for the matching unit without converting package counts', () => {
  const { result } = renderHookOnDevice(() =>
    useConvertAvailableQuantity({
      ...options,
      selectedUnitId: 'fl-oz',
      trackingUnitId: 'carton',
      availableInTrackingUnit: 1,
      remainingNetWeight: 56,
      netWeightUnitId: 'fl-oz',
    }),
  );
  expect(result.current).toEqual({
    availableInSelectedUnit: 56,
    availableLoading: false,
    conversionUnavailable: false,
  });
});

it('asks nothing where the device converts the units itself', async () => {
  const server = new EdgeServer();
  const { result } = renderHookOnDevice(
    () =>
      useConvertAvailableQuantity({
        ...options,
        convertHere: ({ quantity }) => quantity * 16,
      }),
    { link: server.link },
  );
  expect(result.current).toEqual({
    availableInSelectedUnit: 32,
    availableLoading: false,
    conversionUnavailable: false,
  });
  expect(server.requestsFor(QuantityConversionDocument)).toEqual([]);
});

it('reads what the stock says it holds in the unit before converting by its size', () => {
  const { result } = renderHookOnDevice(() =>
    useConvertAvailableQuantity({
      ...options,
      heldHere: 30,
      convertHere: ({ quantity }) => quantity * 12,
    }),
  );
  expect(result.current.availableInSelectedUnit).toBe(30);
});
it('says the unit is no use without an account, when the device cannot convert it', () => {
  const server = new EdgeServer();
  const { result } = renderHookOnDevice(
    () => useConvertAvailableQuantity(options),
    { link: server.link, seed: [aDeviceProfile()] },
  );
  expect(result.current).toEqual({
    availableInSelectedUnit: null,
    availableLoading: false,
    conversionUnavailable: true,
  });
  expect(server.requestsFor(QuantityConversionDocument)).toEqual([]);
});
