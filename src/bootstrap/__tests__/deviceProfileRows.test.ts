import { act, renderHook } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { deviceClient, relaunch } from '#/test-utils/builders/deviceClient';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { aPantry } from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { useAccount } from '#entities/account/accountData';
import { useCategories } from '#entities/category/categoryData';
import { usePantryItemsIn } from '#entities/pantryItem/pantryItemData';
import { useUnits } from '#entities/unit/unitData';
import { addPantryItemDefaults } from '#features/pantry/components/modals/AddToPantrySheet/addPantryItemFormConfig';
import { usePantryItemSubmission } from '#features/pantry/hooks/usePantryItemSubmission';
import {
  prepareDeviceProfileRows,
  prepareRowsOnceOpen,
} from '../deviceProfileRows';

const PANTRY_ID = 'pantry-1';

it('adds 500 g of flour in its category, with nothing read from a server', async () => {
  const server = new EdgeServer();
  const { result } = renderHookOnDevice(
    () => ({
      gram: useUnits()?.find(({ symbol }) => symbol === 'g'),
      categories: useCategories(),
      stacks: usePantryItemsIn(PANTRY_ID),
      submission: usePantryItemSubmission({
        pantryId: PANTRY_ID,
        onSuccess: jest.fn(),
      }),
    }),
    {
      seed: [
        aDeviceProfile(),
        { land: prepareDeviceProfileRows },
        aPantry({ id: PANTRY_ID }),
      ],
      link: server.link,
      realLinks: true,
    },
  );
  const [category] = result.current.categories ?? [];

  await act(() =>
    result.current.submission.handleConfirm({
      ...addPantryItemDefaults('Flour'),
      quantityInput: '500',
      unit: 'g',
      unitId: result.current.gram?.id ?? null,
      category: category?.name ?? '',
    }),
  );

  expect(result.current.stacks).toEqual([
    expect.objectContaining({
      name: 'Flour',
      quantity: 500,
      unit: expect.objectContaining({ symbol: 'g' }),
    }),
  ]);
});

describe('the person’s own settings', () => {
  const resolved = Intl.DateTimeFormat.prototype.resolvedOptions;

  afterEach(() => jest.restoreAllMocks());

  it.each([
    { reported: 'Europe/Rome', kept: 'Europe/Rome' },
    { reported: '', kept: 'UTC' },
  ])(
    'start in $kept on a phone whose zone reads "$reported"',
    ({ reported, kept }) => {
      jest
        .spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions')
        .mockImplementation(function (this: Intl.DateTimeFormat) {
          return { ...resolved.call(this), timeZone: reported };
        });
      deviceClient({
        seed: [aDeviceProfile(), { land: prepareDeviceProfileRows }],
      });

      expect(
        renderHook(useAccount).result.current.account?.settings?.timezone,
      ).toBe(kept);
    },
  );
});

describe('the units the app ships', () => {
  it('are there from the next launch on when an update first brings them', async () => {
    deviceClient({ seed: [aDeviceProfile()] });
    expect(renderHook(useUnits).result.current).toEqual([]);

    await relaunch();
    prepareRowsOnceOpen()();

    expect(renderHook(useUnits).result.current).not.toEqual([]);
  });

  it('are there as someone starts without an account', () => {
    const stop = prepareRowsOnceOpen();
    deviceClient({ seed: [aDeviceProfile()] });
    stop();

    expect(renderHook(useUnits).result.current).not.toEqual([]);
  });

  it('are not written for a person with an account, whose feed brings them', () => {
    deviceClient({
      seed: [anAccount({ id: 'user-1' }), { land: prepareDeviceProfileRows }],
    });

    expect(renderHook(useUnits).result.current).toBeNull();
  });
});
