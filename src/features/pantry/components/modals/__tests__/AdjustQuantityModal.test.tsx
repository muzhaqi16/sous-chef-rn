import React from 'react';
import {
  act,
  fireEvent,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { AdjustQuantityModal } from '#features/pantry/components/modals/AdjustQuantityModal';
import { anAccount } from '#/test-utils/builders/account';
import {
  aPantry,
  aPantryItem,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { Button } from '#components/molecules/Button';
import { AdjustPantryItemQuantityDocument } from '#features/pantry/graphql/pantry.generated';
import { usePantryItemDetailActions } from '#features/pantry/hooks/usePantryItemDetailActions';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';

const t = translateIn('pantry');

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

/** The stack's screen as far as a recount goes: its control and its sheet. */
function Recount() {
  const actions = usePantryItemDetailActions({
    itemId: PANTRY_ITEM_ID,
    item: null,
    selectedPantryId: 'p1',
    selectedShoppingListId: null,
    goBack: () => undefined,
    onAddToShoppingListNeedsList: () => undefined,
  });
  return (
    <>
      <Button
        title="Recount"
        onPress={() => actions.setAdjustModalVisible(true)}
      />
      <AdjustQuantityModal
        visible={actions.adjustModalVisible}
        pantryItemId={PANTRY_ITEM_ID}
        onClose={() => actions.setAdjustModalVisible(false)}
        onConfirm={actions.handleConfirmAdjust}
      />
    </>
  );
}

let server = new EdgeServer();

/** The sheet opened on the stack the device holds, as `seed` has it. */
const openSheet = (seed = sugar()) => {
  server = new EdgeServer();
  renderOnDevice(<Recount />, { seed, link: server.link });
  fireEvent.press(screen.getByText('Recount'));
};

const TITLE = () => t('adjustQuantity.title');

const reasonField = () =>
  screen.getByPlaceholderText(t('adjustQuantity.reasonPlaceholder'));

/** Gives a reason and confirms, as the user does; the form validates first. */
async function adjust(reason = 'Recount') {
  const user = userEvent.setup();
  await user.type(reasonField(), reason);
  await user.press(screen.getByLabelText(t('adjustQuantity.adjust')));
}

/** Confirms, and waits for the recount the server receives. */
async function adjusted(reason?: string) {
  await adjust(reason);
  await server.receives(AdjustPantryItemQuantityDocument);
  return server
    .requestsFor(AdjustPantryItemQuantityDocument)
    .map(({ input }) => input);
}

/** A recount of the stack as the server receives it. */
const recount = (over: Record<string, unknown>) => ({
  id: PANTRY_ITEM_ID,
  reason: 'Recount',
  version: 1,
  ...over,
});

const inCups = (value: number) => ({ value, unit: { id: 'unit-cups' } });
const inGrams = (value: number) => ({ value, unit: { id: 'unit-g' } });

async function retype(current: string, next: string) {
  const user = userEvent.setup();
  const field = screen.getByDisplayValue(current);
  await user.clear(field);
  await user.type(field, next);
}

/** Closes the sheet, discarding what was typed when it asks. */
const close = () => {
  fireEvent.press(screen.getByLabelText(t('labels.close')));
  const buttons = jest.mocked(alertService.alert).mock.lastCall?.[2];
  act(() => {
    buttons?.find(({ text }) => text === t('labels.discard'))?.onPress?.();
  });
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('opening on a stack', () => {
  it('names it and what it holds now', () => {
    openSheet();

    expect(screen.getByText(TITLE())).toBeTruthy();
    expect(screen.getByText('Sugar')).toBeTruthy();
    expect(screen.getByText(/3 cups/)).toBeTruthy();
  });

  it('opens on nothing when there is no stack', () => {
    renderOnDevice(
      <AdjustQuantityModal
        visible
        pantryItemId={null}
        onClose={() => undefined}
        onConfirm={() => undefined}
      />,
      { seed: sugar() },
    );

    expect(screen.queryByText('Sugar')).toBeNull();
  });

  it.each([
    { unit: 'reads in fractions', isDisplayedAsFraction: true, seeded: '1/3' },
    {
      unit: 'opts out of fractions',
      isDisplayedAsFraction: false,
      seeded: '0.333',
    },
  ])(
    'seeds the count as a unit that $unit reads it',
    ({ isDisplayedAsFraction, seeded }) => {
      openSheet(
        sugar({
          quantity: 0.33333334,
          unit: { symbol: 'cups', type: 'VOLUME', isDisplayedAsFraction },
        }),
      );

      expect(screen.getByDisplayValue(seeded)).toBeTruthy();
    },
  );

  it('starts over each time it opens', async () => {
    openSheet();
    await retype('3', '7');

    close();
    fireEvent.press(screen.getByText('Recount'));

    expect(screen.getByDisplayValue('3')).toBeTruthy();
  });
});

describe('adjusting', () => {
  // The seed rounds to three places, and confirm submits the seed. Sent as
  // is, opening the sheet to record a reason would rewrite the stock.
  it('sends the stored count untouched when it was not changed, and closes', async () => {
    openSheet(sugar({ quantity: 2.7182818 }));

    expect(await adjusted('  Recount  ')).toEqual([
      recount({ quantity: inCups(2.7182818) }),
    ]);
    expect(screen.queryByText(TITLE())).toBeNull();
  });

  it('sends a changed count', async () => {
    openSheet(sugar({ quantity: 2.7182818 }));

    await retype('2.718', '5');

    expect(await adjusted()).toEqual([recount({ quantity: inCups(5) })]);
  });

  it('asks for a reason on its field before adjusting', async () => {
    openSheet();

    await userEvent
      .setup()
      .press(screen.getByLabelText(t('adjustQuantity.adjust')));

    expect(screen.getByText(t('adjustQuantity.reasonRequired'))).toBeTruthy();
    expect(server.requestsFor(AdjustPantryItemQuantityDocument)).toEqual([]);
  });

  it('closes on Cancel, adjusting nothing', () => {
    openSheet();

    fireEvent.press(screen.getByLabelText(t('labels.close')));

    expect(screen.queryByText(TITLE())).toBeNull();
    expect(server.requestsFor(AdjustPantryItemQuantityDocument)).toEqual([]);
  });
});

describe('in the user’s unit system', () => {
  it('opens on the count as the row reads it', () => {
    openSheet(honey());

    expect(screen.getByText('3 lb')).toBeTruthy();
    expect(screen.getByDisplayValue('3')).toBeTruthy();
  });

  // The server converts 2.5 lb onto the gram stack exactly.
  it('sends a recount of 2.5 lb with the pound', async () => {
    openSheet(honey());

    await retype('3', '2.5');

    expect(await adjusted()).toEqual([
      recount({ quantity: { value: 2.5, unit: { id: 'unit-lb' } } }),
    ]);
  });

  it('sends the stored grams, in grams, when the count is unchanged', async () => {
    openSheet(honey());

    expect(await adjusted()).toEqual([recount({ quantity: inGrams(1360.78) })]);
  });
});

describe('the weight left of an opened stack', () => {
  const opened: Omit<PantryItemSeed, 'id'> = {
    lastUsedAt: '2026-11-01T10:00:00Z',
    netWeight: 500,
    remainingNetWeight: 400,
    netWeightUnit: { symbol: 'g', type: 'WEIGHT' },
  };
  const weightField = () =>
    screen.queryByPlaceholderText(
      t('adjustQuantity.remainingWeightPlaceholder'),
    );

  it('is not asked of a stack nothing was used from', () => {
    openSheet(
      sugar({
        netWeight: 500,
        remainingNetWeight: 400,
        netWeightUnit: { symbol: 'g', type: 'WEIGHT' },
      }),
    );

    expect(weightField()).toBeNull();
  });

  it('is sent as typed, in the stack’s own unit', async () => {
    openSheet(sugar(opened));

    await userEvent.setup().type(weightField()!, '300');

    expect(await adjusted()).toEqual([
      recount({ quantity: inCups(3), remaining: inGrams(300) }),
    ]);
  });

  // A weight read in the unit the stack counts in would read as a count.
  it('reads as stored when the reading names the stack’s counting unit', () => {
    openSheet(
      honey({
        lastUsedAt: '2026-11-01T10:00:00Z',
        netWeight: 16,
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
    openSheet(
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

    expect(await adjusted()).toEqual([
      recount({
        quantity: inGrams(1360.78),
        remaining: { value: 10, unit: { id: 'unit-oz' } },
      }),
    ]);
  });
});
