import React from 'react';
import { fireEvent, screen, userEvent } from '@testing-library/react-native';
import { AdjustQuantityModal } from '#features/pantry/components/modals/AdjustQuantityModal';
import { anAccount } from '#/test-utils/builders/account';
import {
  aPantry,
  aPantryItem,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { t } from '#i18n';

type Props = React.ComponentProps<typeof AdjustQuantityModal>;

const PANTRY_ITEM_ID = 'pantry-1';

/** The stack the sheet opens on, held on the device. */
const held = (stack: Omit<PantryItemSeed, 'id'>) =>
  aPantry({ id: 'p1', items: [aPantryItem({ id: PANTRY_ITEM_ID, ...stack })] });

/** Three cups of sugar. */
const sugar = (stack: Omit<PantryItemSeed, 'id'> = {}): Seed[] => [
  held({
    name: 'Sugar',
    quantity: 3,
    unit: { symbol: 'cups', type: 'VOLUME' },
    ...stack,
  }),
];

// 1360.78 g of honey, which the stack reads as "3 lb" for an imperial reader.
const honey = (stack: Omit<PantryItemSeed, 'id'> = {}): Seed[] => [
  anAccount({ readsIn: 'IMPERIAL' }),
  held({
    name: 'Honey',
    quantity: 1360.78,
    unit: { symbol: 'g', type: 'WEIGHT' },
    amountLeft: {
      value: 1360.78,
      unit: 'g',
      type: 'WEIGHT',
      metric: { value: 1.36, unit: 'kg' },
      imperial: { value: 3, unit: 'lb' },
    },
    ...stack,
  }),
];

const onClose = jest.fn();
const onConfirm = jest.fn();

const sheet = (over: Partial<Props> = {}) => (
  <AdjustQuantityModal
    visible
    pantryItemId={PANTRY_ITEM_ID}
    onClose={onClose}
    onConfirm={onConfirm}
    {...over}
  />
);

const renderSheet = (seed = sugar(), over: Partial<Props> = {}) =>
  renderOnDevice(sheet(over), { seed });

const reasonField = () =>
  screen.getByPlaceholderText(t('adjustQuantity.reasonPlaceholder'));

/** Gives a reason and confirms, as the user does; the form validates first. */
async function adjust(reason = 'Recount') {
  const user = userEvent.setup();
  await user.type(reasonField(), reason);
  await user.press(screen.getByLabelText(t('adjustQuantity.adjust')));
}

async function retype(current: string, next: string) {
  const user = userEvent.setup();
  const field = screen.getByDisplayValue(current);
  await user.clear(field);
  await user.type(field, next);
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('opening on a stack', () => {
  it('names it and what it holds now', () => {
    renderSheet();

    expect(screen.getByText(t('adjustQuantity.title'))).toBeTruthy();
    expect(screen.getByText('Sugar')).toBeTruthy();
    expect(screen.getByText(/3 cups/)).toBeTruthy();
  });

  it('opens on nothing when there is no stack', () => {
    renderSheet(sugar(), { pantryItemId: null });

    expect(screen.queryByText('Sugar')).toBeNull();
  });

  it.each([
    { unit: 'reads in fractions', displayAsFraction: true, seeded: '1/3' },
    {
      unit: 'opts out of fractions',
      displayAsFraction: false,
      seeded: '0.333',
    },
  ])(
    'seeds the count as a unit that $unit reads it',
    ({ displayAsFraction, seeded }) => {
      renderSheet(
        sugar({
          quantity: 0.33333334,
          unit: { symbol: 'cups', type: 'VOLUME', displayAsFraction },
        }),
      );

      expect(screen.getByDisplayValue(seeded)).toBeTruthy();
    },
  );

  it('starts over each time it opens', async () => {
    const view = renderSheet();
    await retype('3', '7');

    view.rerender(sheet({ visible: false }));
    view.rerender(sheet());

    expect(screen.getByDisplayValue('3')).toBeTruthy();
  });
});

describe('adjusting', () => {
  // The seed rounds to three places, and confirm submits the seed. Sent as
  // is, opening the sheet to record a reason would rewrite the stock.
  it('sends the stored count untouched when it was not changed, and closes', async () => {
    renderSheet(sugar({ quantity: 2.7182818 }));

    await adjust('  Recount  ');

    expect(onConfirm).toHaveBeenCalledWith(2.7182818, 'Recount', undefined, {});
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('sends a changed count', async () => {
    renderSheet(sugar({ quantity: 2.7182818 }));

    await retype('2.718', '5');
    await adjust();

    expect(onConfirm.mock.calls[0]?.[0]).toBe(5);
  });

  it('asks for a reason on its field before adjusting', async () => {
    renderSheet();

    await userEvent
      .setup()
      .press(screen.getByLabelText(t('adjustQuantity.adjust')));

    expect(screen.getByText(t('adjustQuantity.reasonRequired'))).toBeTruthy();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('closes on Cancel, adjusting nothing', () => {
    renderSheet();

    fireEvent.press(screen.getByLabelText(t('labels.close')));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

describe('in the user’s unit system', () => {
  it('opens on the count as the row reads it', () => {
    renderSheet(honey());

    expect(screen.getByText('3 lb')).toBeTruthy();
    expect(screen.getByDisplayValue('3')).toBeTruthy();
  });

  // The server converts 2.5 lb onto the gram stack exactly.
  it('sends a recount of 2.5 lb with the pound', async () => {
    renderSheet(honey());

    await retype('3', '2.5');
    await adjust();

    expect(onConfirm.mock.calls[0]).toEqual([
      2.5,
      'Recount',
      undefined,
      { newQuantityUnitId: 'unit-lb' },
    ]);
  });

  it('sends the stored grams, and no unit, when the count is unchanged', async () => {
    renderSheet(honey());

    await adjust();

    expect(onConfirm.mock.calls[0]).toEqual([
      1360.78,
      'Recount',
      undefined,
      {},
    ]);
  });
});

describe('the weight left of an opened stack', () => {
  const opened: Omit<PantryItemSeed, 'id'> = {
    lastUsedAt: '2026-11-01T10:00:00Z',
    remainingNetWeight: 400,
    netWeightUnit: { symbol: 'g', type: 'WEIGHT' },
  };
  const weightField = () =>
    screen.queryByPlaceholderText(
      t('adjustQuantity.remainingWeightPlaceholder'),
    );

  it('is not asked of a stack nothing was used from', () => {
    renderSheet(
      sugar({
        remainingNetWeight: 400,
        netWeightUnit: { symbol: 'g', type: 'WEIGHT' },
      }),
    );

    expect(weightField()).toBeNull();
  });

  it('is sent as typed, in the stack’s own unit', async () => {
    renderSheet(sugar(opened));

    await userEvent.setup().type(weightField()!, '300');
    await adjust();

    expect(onConfirm.mock.calls[0]?.[2]).toBe(300);
    expect(onConfirm.mock.calls[0]?.[3]).toEqual({});
  });

  // A weight read in the unit the stack counts in would read as a count.
  it('reads as stored when the reading names the stack’s counting unit', () => {
    renderSheet(
      honey({
        lastUsedAt: '2026-11-01T10:00:00Z',
        remainingNetWeight: 32,
        netWeightUnit: { symbol: 'oz', type: 'WEIGHT' },
        unit: { symbol: 'lb', type: 'WEIGHT' },
        remaining: {
          value: 32,
          unit: 'oz',
          type: 'WEIGHT',
          metric: { value: 907.18, unit: 'g' },
          imperial: { value: 2, unit: 'lb' },
        },
      }),
    );

    expect(screen.getByText(/32 oz/)).toBeTruthy();
  });

  it('reads in the user’s system, and is sent in the unit it reads in', async () => {
    renderSheet(
      honey({
        ...opened,
        remaining: {
          value: 400,
          unit: 'g',
          type: 'WEIGHT',
          imperial: { value: 14.11, unit: 'oz' },
        },
      }),
    );
    expect(screen.getByText(/14\.11 oz/)).toBeTruthy();

    await userEvent.setup().type(weightField()!, '10');
    await adjust();

    expect(onConfirm.mock.calls[0]?.[3]).toEqual({
      remainingNetWeightUnitId: 'unit-oz',
    });
  });
});
