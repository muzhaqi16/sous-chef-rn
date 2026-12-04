import { act } from '@testing-library/react-native';
import {
  landListSeed,
  recordMock,
  renderHookWithApollo,
  type MockDataFor,
} from '#/test-utils/apolloMockProvider';
import { heldStack } from '#/test-utils/fixtures/pantryFixtures';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { alertService } from '#services/alertService';
import { UnitType } from '#graphql/generated/schemaTypes';
import { UpdatePantryItemQuantityDocument } from '#features/pantry/graphql/pantry.generated';
import { useUpdatePantryItemQuantity } from '../useUpdatePantryItemQuantity';
import { asAbbreviation } from '#/test-utils/fixtures/unitLabels';

jest.mock('#services/errorService');

holdListsInReplica();

const UNIT = asAbbreviation({
  __typename: 'Unit',
  id: 'unit-1',
  name: 'piece',
  symbol: 'pc',
  type: UnitType.Count,
  displayAsFraction: false,
});

it('writes and sends nothing for a quantity no parser can read', async () => {
  landListSeed([
    {
      __typename: 'PantryItem',
      id: 'pi-1',
      pantryId: 'pantry-1',
      version: 2,
      quantity: 3,
      unit: UNIT,
    },
  ]);
  const { result } = renderHookWithApollo(
    () => useUpdatePantryItemQuantity({}),
    { operationMocks: [] },
  );

  await act(async () => {
    await result.current.updateQuantity({
      itemId: 'pi-1',
      quantityInput: 'abc',
      quantityValue: Number.NaN,
    });
  });

  expect(heldStack('pi-1')?.quantity).toBe(3);
  // Nothing was sent, so nothing can come back refused.
  await act(async () => {
    await Promise.resolve();
  });
  expect(alertService.alert).not.toHaveBeenCalled();
});

it('sets an amount stated in dozens as the pieces it stands for', async () => {
  landListSeed([
    {
      __typename: 'PantryItem',
      id: 'pi-1',
      pantryId: 'pantry-1',
      version: 2,
      quantity: 12,
      heldQuantity: 12,
      displayAmount: {
        __typename: 'DisplayAmount',
        quantity: 1,
        localizedSymbol: 'doz',
        fraction: null,
        unit: asAbbreviation({
          __typename: 'Unit',
          id: 'u-doz',
          symbol: 'doz',
        }),
      },
      unit: UNIT,
    },
  ]);
  const sent = recordMock(UpdatePantryItemQuantityDocument, {
    dataFor: (): MockDataFor<typeof UpdatePantryItemQuantityDocument> => ({
      updatePantryItemQuantity: {
        __typename: 'UpdatePantryItemQuantityPayload',
        pantryItem: { __typename: 'PantryItem', id: 'pi-1', version: 3 },
      },
    }),
  });
  const { result } = renderHookWithApollo(
    () => useUpdatePantryItemQuantity({}),
    { operationMocks: [sent.mock] },
  );

  const readStock = () => heldStack('pi-1');

  let settled: Promise<boolean> | undefined;
  act(() => {
    settled = result.current.updateQuantity({
      itemId: 'pi-1',
      quantityInput: '2',
      quantityValue: 2,
      statedIn: {
        ...asAbbreviation({ __typename: 'Unit', id: 'u-doz', symbol: 'doz' }),
        displayAsFraction: true,
        conversionFactor: 12,
      },
    });
  });

  // Written before the server answers: 24 pc, shown as the 2 doz typed.
  expect(readStock()).toMatchObject({
    heldQuantity: 24,
    displayAmount: { quantity: 2, unit: { id: 'u-doz', symbol: 'doz' } },
  });
  await act(async () => {
    await settled;
  });
  expect(sent.fired[0]).toMatchObject({
    input: { quantity: '2', unitId: 'u-doz' },
  });
});
