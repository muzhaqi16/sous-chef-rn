import React from 'react';
import {
  act,
  fireEvent,
  screen,
  userEvent,
} from '@testing-library/react-native';
import {
  aPantry,
  aPantryItemBatch,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { theKitchenUnits } from '#/test-utils/builders/reference';
import { seedDevice } from '#/test-utils/builders/seed';
import { Button } from '#components/molecules/Button';
import { usePantryItemBatch } from '#entities/pantryItem/pantryItemData';
import {
  PantryModalsProvider,
  usePantryModals,
} from '#features/pantry/context/PantryModalsContext';
import {
  CreatePantryItemUsageDocument,
  UpdatePantryItemDocument,
} from '#features/pantry/graphql/pantry.generated';
import { usePantryItemDetailActions } from '#features/pantry/hooks/usePantryItemDetailActions';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { todayKey } from '#utils/dateUtils';
import { ConsumePantryItemModal } from '../ConsumePantryItemModal';

const t = translateIn('pantry');

/** Five pounds of flour, used by the pound. */
const FLOUR: PantryItemSeed = {
  id: 'flour',
  name: 'Flour',
  quantity: 5,
  unit: { symbol: 'lbs', type: 'WEIGHT' },
  useUnits: [{ symbol: 'lbs', type: 'WEIGHT' }],
};

/** A jar that says no size, a spoonful of which is about a sixteenth. */
const HONEY: PantryItemSeed = {
  id: 'honey',
  name: 'Honey',
  quantity: 1,
  unit: { symbol: 'jar' },
  useUnits: [{ symbol: 'jar', fractions: [1 / 4, 1 / 2, 3 / 4] }],
  estimatedUnits: [
    {
      symbol: 'tbsp',
      type: 'VOLUME',
      isDisplayedAsFraction: true,
      takes: 0.0625,
    },
  ],
};

const nothing = () => Promise.resolve();

/** A control on the pantry that opens the use sheet on `itemId`. */
function UseOpener({ itemId }: { itemId: string }) {
  const { handleConsumeItem } = usePantryModals();
  return <Button title="Open" onPress={() => handleConsumeItem(itemId)} />;
}

/** The pantry holding `stack`, its use sheet opened on it. */
function openUse(
  stack: PantryItemSeed = FLOUR,
  { stockTracking = true }: { stockTracking?: boolean } = {},
) {
  const server = new EdgeServer();
  renderOnDevice(
    <PantryModalsProvider
      pantryId="p1"
      removeItem={nothing}
      navigateTo={{ pantryItem: () => undefined }}
      createLocation={nothing}
      creatingLocation={false}
    >
      <UseOpener itemId={stack.id} />
    </PantryModalsProvider>,
    {
      seed: [theKitchenUnits(), aPantry({ id: 'p1', items: [stack] })],
      link: server.link,
      buildFlags: { pantryTrackingFoundation: stockTracking },
    },
  );
  fireEvent.press(screen.getByText('Open'));
  return server;
}

const amountField = () => screen.getByTestId(pantryTestIDs.consumeQuantity);
const typeAmount = (text: string) => fireEvent.changeText(amountField(), text);
// The form checks the amount as it confirms, asynchronously.
const confirm = () =>
  userEvent
    .setup()
    .press(screen.getByRole('button', { name: t('labels.confirm') }));

/** Taps Discard on what a close of a sheet holding input asks. */
const discard = () => {
  const buttons = jest.mocked(alertService.alert).mock.lastCall?.[2];
  act(() => {
    buttons?.find(({ text }) => text === t('labels.discard'))?.onPress?.();
  });
};

const MORE_THAN_HELD = (amount = '5') =>
  t('deduction.exceedsAvailableConsume', { amount, unit: 'lbs' });
const LEFT_WOULD_BE = (amount: string) =>
  t('deduction.exceedsAvailable', { amount, unit: 'lbs' });

/** `value` of the unit `symbol` names, as a use states it. */
const measured = (value: number, symbol = 'lbs') => ({
  measured: { value, unit: { id: `unit-${symbol}` } },
});

/** A use as the server receives it: a pound of the flour, unless said. */
const used = (over: Record<string, unknown> = {}) => ({
  input: {
    pantryItemId: 'flour',
    usageAmount: measured(1),
    purpose: 'GENERAL',
    today: todayKey(),
    ...over,
  },
});

beforeEach(() => {
  jest.clearAllMocks();
});

it('sends the use and closes as it is sent, before the server answers', async () => {
  const server = openUse();
  expect(screen.getByText(t('consumeItem.title'))).toBeOnTheScreen();

  await confirm();
  await server.receives(CreatePantryItemUsageDocument);

  expect(server.requestsFor(CreatePantryItemUsageDocument)).toEqual([used()]);
  expect(screen.queryByText(t('consumeItem.title'))).toBeNull();
});

it('uses all it holds, with the notes its optional details take', async () => {
  const server = openUse();
  expect(screen.queryByText(t('labels.notes'))).toBeNull();

  fireEvent.press(
    screen.getByRole('button', { name: t('consumeItem.optionalDetails') }),
  );
  expect(screen.getByText(t('labels.notes'))).toBeOnTheScreen();
  fireEvent.changeText(
    screen.getByPlaceholderText(t('consumeItem.notesPlaceholder')),
    'For dinner',
  );
  fireEvent.press(
    screen.getByRole('button', { name: t('consumeItem.useAll') }),
  );
  expect(amountField()).toHaveDisplayValue('5');
  await confirm();
  await server.receives(CreatePantryItemUsageDocument);

  expect(server.requestsFor(CreatePantryItemUsageDocument)).toEqual([
    used({ usageAmount: measured(5), notes: 'For dinner' }),
  ]);
});

it('shows its purpose and notes at once, with no Use all, with stock tracking off', async () => {
  const server = openUse(FLOUR, { stockTracking: false });

  expect(screen.getByText(t('consumeItem.purpose'))).toBeOnTheScreen();
  expect(screen.getByText(t('labels.notes'))).toBeOnTheScreen();
  expect(screen.queryByTestId(pantryTestIDs.consumeUseAll)).toBeNull();
  expect(
    screen.queryByRole('button', { name: t('consumeItem.optionalDetails') }),
  ).toBeNull();

  await confirm();
  await server.receives(CreatePantryItemUsageDocument);
  expect(server.requestsFor(CreatePantryItemUsageDocument)).toEqual([used()]);
});

it.each<[string, string, number, number]>([
  // USE-01: 12 eggs, last used two at a time.
  ['USE-01 two eggs', 'pc', 12, 2],
  // USE-03: six cans of a multipack, one at a time.
  ['USE-03 one can', 'can', 6, 1],
])(
  '%s, in the unit last used, with nothing typed',
  async (_case, symbol, count, increment) => {
    const server = openUse({
      id: 'stack',
      quantity: count,
      unit: { symbol },
      consumeUnit: symbol,
      useUnits: [{ symbol, increment }],
    });

    expect(amountField()).toHaveDisplayValue(String(increment));
    await confirm();
    await server.receives(CreatePantryItemUsageDocument);

    expect(server.requestsFor(CreatePantryItemUsageDocument)).toEqual([
      used({
        pantryItemId: 'stack',
        usageAmount: measured(increment, symbol),
      }),
    ]);
  },
);

// Sent, the use is off the stock the sheet reads while it closes.
it('holds the amount to the stock no more once the use is sent', async () => {
  renderOnDevice(
    <ConsumePantryItemModal
      visible
      pantryItemId="flour"
      onClose={() => undefined}
      onConfirm={() => {
        seedDevice(aPantry({ id: 'p1', items: [{ ...FLOUR, quantity: 0 }] }));
        return Promise.resolve('applied');
      }}
    />,
    { seed: [aPantry({ id: 'p1', items: [FLOUR] })] },
  );

  typeAmount('5');
  await confirm();

  expect(screen.queryByText(LEFT_WOULD_BE('0'))).toBeNull();
  expect(screen.queryByText(MORE_THAN_HELD('0'))).toBeNull();
});

describe('a spoonful of a jar that says no size', () => {
  const pickSpoon = () => fireEvent.press(screen.getByText('tbsp'));
  const spoonful = (value: number, takes: number) =>
    used({
      pantryItemId: 'honey',
      usageAmount: measured(value, 'tbsp'),
      estimatedQuantity: { value: takes, unit: { id: 'unit-jar' } },
    });

  it('takes what the sheet says it is about, and the next use opens on it', async () => {
    const server = openUse(HONEY);
    // The first use opens on the jar, which needs no estimate.
    expect(screen.queryByText(/about/)).toBeNull();

    pickSpoon();
    typeAmount('1');
    expect(screen.getByText('1 tbsp, about 1/16 jar')).toBeOnTheScreen();
    typeAmount('0.25');
    expect(screen.getByText('1/4 tbsp, a little')).toBeOnTheScreen();
    typeAmount('4');
    expect(screen.getByText('4 tbsp, about 1/4 jar')).toBeOnTheScreen();
    expect(
      screen.getByText(
        t('deduction.remainingAfter', { amount: '3/4', unit: 'jar' }),
      ),
    ).toBeOnTheScreen();
    await confirm();
    await server.receives(CreatePantryItemUsageDocument);
    expect(server.requestsFor(CreatePantryItemUsageDocument)).toEqual([
      spoonful(4, 0.25),
    ]);

    // Off the jar here before any answer, and past what is left of it.
    fireEvent.press(screen.getByText('Open'));
    typeAmount('13');
    expect(screen.queryByText(/^13 tbsp/)).toBeNull();
    await confirm();
    expect(
      screen.getByText(
        t('deduction.exceedsAvailableConsume', {
          amount: 'about 12',
          unit: 'tbsp',
        }),
      ),
    ).toBeOnTheScreen();
    fireEvent.press(
      screen.getByRole('button', { name: t('consumeItem.useAll') }),
    );
    expect(screen.getByText('12 tbsp, about 3/4 jar')).toBeOnTheScreen();
  });

  it('asks what the jar holds, which its own unit never needs', async () => {
    const server = openUse(HONEY);
    expect(screen.queryByTestId(pantryTestIDs.enterSize)).toBeNull();

    pickSpoon();
    fireEvent.press(screen.getByTestId(pantryTestIDs.enterSize));
    fireEvent.changeText(screen.getByTestId(pantryTestIDs.sizeInput), '300');
    fireEvent.changeText(screen.getByTestId(pantryTestIDs.sizeUnit), 'mL');
    await userEvent.setup().press(screen.getByTestId(pantryTestIDs.sizeSave));
    await server.receives(UpdatePantryItemDocument);

    // The size converts a spoonful here, before the server answers it.
    expect(screen.queryByTestId(pantryTestIDs.enterSize)).toBeNull();
    typeAmount('4');
    expect(screen.queryByText(/about/)).toBeNull();
  });
});

describe('an amount it cannot use', () => {
  // Three batches, so the stack's draw order has something to explain.
  const BATCHED: PantryItemSeed = {
    ...FLOUR,
    batches: ['b1', 'b2', 'b3'].map(id => aPantryItemBatch({ id })),
  };

  it('is said on the field, once, while it is more than is held, and nothing is sent', async () => {
    const server = openUse(BATCHED);
    expect(screen.getByText(t('consumeItem.fifoHint'))).toBeOnTheScreen();

    typeAmount('9');
    expect(screen.getByText(LEFT_WOULD_BE('5'))).toBeOnTheScreen();
    await confirm();

    expect(screen.getByText(MORE_THAN_HELD())).toBeOnTheScreen();
    expect(screen.queryByText(LEFT_WOULD_BE('5'))).toBeNull();
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(server.requestsFor(CreatePantryItemUsageDocument)).toEqual([]);

    const user = userEvent.setup();
    await user.clear(amountField());
    await user.type(amountField(), '7');
    expect(screen.getByText(MORE_THAN_HELD())).toBeOnTheScreen();
  });

  it('is gone when the sheet opens again, on its own amount', async () => {
    openUse();
    typeAmount('9');
    await confirm();
    expect(screen.getByText(MORE_THAN_HELD())).toBeOnTheScreen();

    fireEvent.press(screen.getByLabelText(t('labels.close')));
    discard();
    fireEvent.press(screen.getByText('Open'));

    expect(amountField()).toHaveDisplayValue('1');
    expect(screen.queryByText(MORE_THAN_HELD())).toBeNull();
  });

  // The stack's screen takes a use from the batch picked, never another.
  describe('from one batch', () => {
    /** The flour's screen as far as a use of one batch goes. */
    function BatchUse() {
      const actions = usePantryItemDetailActions({
        itemId: 'flour',
        item: null,
        selectedPantryId: 'p1',
        selectedShoppingListId: null,
        goBack: () => undefined,
        onAddToShoppingListNeedsList: () => undefined,
      });
      const batch = usePantryItemBatch(actions.usingBatchId);
      return (
        <>
          <Button
            title="Use b1"
            onPress={() => actions.setUsingBatchId('b1')}
          />
          <ConsumePantryItemModal
            compact
            visible={!!actions.usingBatchId}
            pantryItemId="flour"
            batch={batch}
            onClose={() => actions.setUsingBatchId(null)}
            onConfirm={actions.handleConfirmBatchUse}
          />
        </>
      );
    }

    /** The flour held in three batches, its first of 2 lbs used from. */
    const openOnBatch = () => {
      const server = new EdgeServer();
      const batches = [
        aPantryItemBatch({ id: 'b1', quantity: 2 }),
        aPantryItemBatch({ id: 'b2' }),
        aPantryItemBatch({ id: 'b3' }),
      ];
      renderOnDevice(<BatchUse />, {
        seed: [aPantry({ id: 'p1', items: [{ ...FLOUR, batches }] })],
        link: server.link,
      });
      fireEvent.press(screen.getByText('Use b1'));
      return server;
    };

    it('says what the batch holds is available, and nothing of the oldest going first', () => {
      openOnBatch();

      expect(
        screen.getByText(
          t('pantryAction.availableAmount', { amount: '2', unit: 'lbs' }),
        ),
      ).toBeOnTheScreen();
      expect(screen.queryByText(t('consumeItem.fifoHint'))).toBeNull();
    });

    it('holds the amount to what the batch holds', async () => {
      const server = openOnBatch();

      typeAmount('3');
      await confirm();

      expect(screen.getByText(MORE_THAN_HELD('2'))).toBeOnTheScreen();
      expect(server.requestsFor(CreatePantryItemUsageDocument)).toEqual([]);
    });

    it('uses all the batch holds as all of it, from that batch, and closes as it is sent', async () => {
      const server = openOnBatch();

      fireEvent.press(
        screen.getByRole('button', { name: t('consumeItem.useAll') }),
      );
      expect(amountField()).toHaveDisplayValue('2');
      await confirm();
      await server.receives(CreatePantryItemUsageDocument);

      expect(server.requestsFor(CreatePantryItemUsageDocument)).toEqual([
        used({
          usageAmount: { isWholeStack: true },
          targetBatchId: 'b1',
        }),
      ]);
      expect(screen.queryByText(t('consumeItem.title'))).toBeNull();
    });
  });
});
