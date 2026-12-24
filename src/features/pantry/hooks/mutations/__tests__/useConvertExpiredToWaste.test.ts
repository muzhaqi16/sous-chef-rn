import { act } from '@testing-library/react-native';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { usePantryItem } from '#entities/pantryItem/pantryItemData';
import { ConvertExpiredPantryItemToWasteDocument } from '#features/pantry/graphql/pantry.generated';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { todayKey } from '#utils/dateUtils';
import { useConvertExpiredToWaste } from '../useConvertExpiredToWaste';

const t = translateIn('pantry');

const onSuccess = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
});

const AS_SEEDED = { quantity: 4, heldQuantity: 4, condition: 'GOOD' };

/** Four of the stack, in good condition, as the device shows it, and the write. */
const convertOver = (server: EdgeServer) =>
  renderHookOnDevice(
    () => ({
      stack: usePantryItem('item-1'),
      write: useConvertExpiredToWaste({ onSuccess }),
    }),
    {
      seed: [
        aPantry({
          id: 'pantry-1',
          items: [
            aPantryItem({ id: 'item-1', quantity: 4, condition: 'GOOD' }),
          ],
        }),
      ],
      link: server.link,
    },
  );

const queued = () =>
  new EdgeServer().answers(ConvertExpiredPantryItemToWasteDocument, {
    convertExpiredPantryItemToWaste: null,
  });

const convert = async (
  result: ReturnType<typeof convertOver>['result'],
  hasBatches: boolean,
) => {
  let stands: boolean | undefined;
  await act(async () => {
    stands = await result.current.write.convertExpiredPantryItemToWaste(
      'item-1',
      {
        hasBatches,
      },
    );
  });
  return stands;
};

/** The one request the convert sent, dated at the tap. */
const sentOnce = (server: EdgeServer) =>
  expect(server.requestsFor(ConvertExpiredPantryItemToWasteDocument)).toEqual([
    {
      batchesFirst: 100,
      input: {
        id: 'item-1',
        today: todayKey(),
      },
    },
  ]);

describe('useConvertExpiredToWaste', () => {
  it('shows a stack with no batches wasted whole, and keeps it while queued', async () => {
    const server = queued();
    const { result } = convertOver(server);

    expect(await convert(result, false)).toBe(true);

    expect(result.current.stack).toMatchObject({
      quantity: 0,
      heldQuantity: 0,
      condition: 'SPOILED',
    });
    sentOnce(server);
    expect(onSuccess).toHaveBeenCalledWith({ hasBatches: false });
  });

  // Which batches expired is the server's to say.
  it('leaves a stack held in batches as it was until the server answers', async () => {
    const server = queued();
    const { result } = convertOver(server);

    expect(await convert(result, true)).toBe(true);

    expect(result.current.stack).toMatchObject(AS_SEEDED);
    sentOnce(server);
    expect(onSuccess).toHaveBeenCalledWith({ hasBatches: true });
  });

  it('takes the stack the server recomputed once the convert applies', async () => {
    const server = new EdgeServer().answers(
      ConvertExpiredPantryItemToWasteDocument,
      {
        convertExpiredPantryItemToWaste: {
          __typename: 'ConvertExpiredPantryItemToWastePayload',
          pantryItem: {
            __typename: 'PantryItem',
            id: 'item-1',
            quantity: { value: 1 },
            heldQuantity: { value: 1, unitId: 'unit-pc' },
            condition: 'GOOD',
            activeBatchCount: 1,
          },
        },
      },
    );
    const { result } = convertOver(server);

    expect(await convert(result, true)).toBe(true);

    expect(result.current.stack).toMatchObject({
      quantity: 1,
      heldQuantity: 1,
      condition: 'GOOD',
    });
  });

  it.each([false, true])(
    'puts the stack back and says so in its own words on a refusal (batches: %s)',
    async hasBatches => {
      const server = new EdgeServer().answers(
        ConvertExpiredPantryItemToWasteDocument,
        {
          convertExpiredPantryItemToWaste: {
            __typename: 'NotFoundError',
            code: 'NOT_FOUND',
            message: 'Pantry item not found',
            resource: 'PantryItem',
            resourceId: 'item-1',
          },
        },
      );
      const { result } = convertOver(server);

      expect(await convert(result, hasBatches)).toBe(false);

      expect(result.current.stack).toMatchObject(AS_SEEDED);
      expect(onSuccess).not.toHaveBeenCalled();
      expect(alertService.alert).toHaveBeenCalledWith(
        t('errors.notFoundTitle'),
        expect.stringContaining('could not be found'),
      );
    },
  );
});
