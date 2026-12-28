import React from 'react';
import {
  act,
  fireEvent,
  screen,
  userEvent,
  within,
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
import { seedDevice } from '#/test-utils/builders/seed';
import { counted } from '#/test-utils/countedEvents';
import { Button } from '#components/molecules/Button';
import { EMPTY_LEVEL } from '#entities/pantryItem/domain/openPackage';
import { usePantryItemBatches } from '#entities/pantryItem/pantryItemData';
import { BatchWasteSheet } from '#features/pantry/components/BatchWasteSheet';
import {
  PantryModalsProvider,
  usePantryModals,
} from '#features/pantry/context/PantryModalsContext';
import {
  CreatePantryItemUsageDocument,
  WastePantryItemBatchDocument,
} from '#features/pantry/graphql/pantry.generated';
import { useBatchWaste } from '#features/pantry/hooks/useBatchWaste';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { todayKey } from '#utils/dateUtils';
import { localizeNumericHint } from '#utils/formatters/number';
import { RecordWastePantryItemModal } from '../RecordWastePantryItemModal';

const t = translateIn('pantry');

/** Five pounds of flour, used by the pound. */
const FLOUR: PantryItemSeed = {
  id: 'flour',
  name: 'Flour',
  quantity: 5,
  unit: { symbol: 'lbs', type: 'WEIGHT' },
  useUnits: [{ symbol: 'lbs', type: 'WEIGHT' }],
};

const nothing = () => Promise.resolve();

/** A control on the pantry that opens the waste sheet on the flour. */
function WasteOpener() {
  const { handleWasteItem } = usePantryModals();
  return <Button title="Open" onPress={() => handleWasteItem('flour')} />;
}

/** The batch history's waste sheet, and a control that opens it on `b1`. */
function BatchWaste() {
  const batches = usePantryItemBatches('flour');
  const { wastingBatchId, setWastingBatchId, confirmBatchWaste } =
    useBatchWaste();
  return (
    <>
      <Button title="Open" onPress={() => setWastingBatchId('b1')} />
      <BatchWasteSheet
        pantryItemId="flour"
        batches={batches}
        wastingBatchId={wastingBatchId}
        onClose={() => setWastingBatchId(null)}
        onConfirm={confirmBatchWaste}
      />
    </>
  );
}

/** `ui` over a pantry holding `stack`, its waste sheet opened. */
function open(ui: React.ReactElement, stack: PantryItemSeed) {
  const server = new EdgeServer();
  renderOnDevice(ui, {
    seed: [aPantry({ id: 'p1', items: [stack] })],
    link: server.link,
  });
  fireEvent.press(screen.getByText('Open'));
  return server;
}

const openWaste = (stack = FLOUR) =>
  open(
    <PantryModalsProvider
      pantryId="p1"
      removeItem={nothing}
      navigateTo={{ pantryItem: () => undefined }}
      createLocation={nothing}
      creatingLocation={false}
    >
      <WasteOpener />
    </PantryModalsProvider>,
    stack,
  );

/**
 * The flour's batch `b1`, holding two of its five pounds. The stack is at
 * version 3 and the batch at 1, its own.
 */
const openOnBatch = () =>
  open(<BatchWaste />, {
    ...FLOUR,
    version: 3,
    batches: [aPantryItemBatch({ id: 'b1', quantity: 2 })],
  });

/** The amount field's wrapper, by the label read; it holds the error. */
const amountField = () => {
  const [wrapper] = screen.getAllByLabelText(t('recordWaste.wasteAmount'));
  if (!wrapper) throw new Error('no waste amount field');
  return wrapper;
};
const amountInput = () =>
  within(amountField()).getByPlaceholderText(
    localizeNumericHint(t('labels.eG1114Or15')),
  );
const notesInput = () =>
  screen.getByPlaceholderText(t('recordWaste.notesPlaceholder'));

const typeAmount = (text: string) => fireEvent.changeText(amountInput(), text);
// The form checks as it confirms, and re-checks a field edited after a
// confirm, both asynchronously: each awaits the user's event.
const confirm = () =>
  userEvent
    .setup()
    .press(screen.getByRole('button', { name: t('labels.recordWaste') }));
const retypeAmount = async (text: string) => {
  const user = userEvent.setup();
  await user.clear(amountInput());
  await user.type(amountInput(), text);
};

/** Taps Discard on what a close of a sheet holding input asks. */
const discard = () => {
  const buttons = jest.mocked(alertService.alert).mock.lastCall?.[2];
  act(() => {
    buttons?.find(({ text }) => text === t('labels.discard'))?.onPress?.();
  });
};

const MORE_THAN_HELD = (amount = '5') =>
  t('deduction.exceedsAvailableWaste', { amount, unit: 'lbs' });

/** `value` pounds, as a waste states it. */
const inPounds = (value: number) => ({
  measured: { value, unit: { id: 'unit-lbs' } },
});

/** A waste as the server receives it: all the flour, expired, unless said. */
const wasted = (over: Record<string, unknown> = {}) => ({
  input: {
    pantryItemId: 'flour',
    usageAmount: inPounds(5),
    purpose: 'WASTE',
    wasteReason: 'EXPIRED',
    isComposted: false,
    isRecycled: false,
    today: todayKey(),
    ...over,
  },
});

beforeEach(() => {
  jest.clearAllMocks();
});

it('records all the stack holds when nothing is typed, and closes as it is sent', async () => {
  const server = openWaste();
  expect(screen.getByText('Record waste')).toBeOnTheScreen();

  expect(amountInput()).toHaveDisplayValue('5');
  await confirm();
  await server.receives(CreatePantryItemUsageDocument);

  expect(server.requestsFor(CreatePantryItemUsageDocument)).toEqual([wasted()]);
  expect(screen.queryByText('Record waste')).toBeNull();
});

it('opens on all that is left in a part-used bag, which its Empty mark sets again', async () => {
  const server = openWaste({
    ...FLOUR,
    quantity: 1,
    heldQuantity: 0.25,
    fullPackages: 0,
    unit: { symbol: 'bag' },
    useUnits: [{ symbol: 'bag' }],
    packageSize: { value: 5, unit: 'lbs', type: 'WEIGHT' },
    remaining: { value: 1.25, unit: 'lbs' },
  });
  expect(amountInput()).toHaveDisplayValue('0.25');

  typeAmount('0.1');
  fireEvent.press(
    screen.getByTestId(pantryTestIDs.packageLevelMark(EMPTY_LEVEL)),
  );
  expect(amountInput()).toHaveDisplayValue('1/4');
  await confirm();
  await server.receives(CreatePantryItemUsageDocument);

  expect(server.requestsFor(CreatePantryItemUsageDocument)).toEqual([
    wasted({
      usageAmount: { measured: { value: 0.25, unit: { id: 'unit-bag' } } },
    }),
  ]);
  expect(counted('package_amount_stated')).toEqual([
    { where: 'waste', by: 'level' },
  ]);
});

it('records the reason, what was kept from the bin, and the notes', async () => {
  const user = userEvent.setup();
  const server = openWaste();
  // Collapsed, the reason shows only the one chosen.
  expect(screen.getByText('Expired')).toBeOnTheScreen();
  expect(screen.getByText('Recycled (packaging)')).toBeOnTheScreen();

  typeAmount('2');
  await user.press(screen.getByText('Waste reason *'));
  await user.press(screen.getByText('Spoiled'));
  fireEvent.press(screen.getByText('Composted'));
  fireEvent.changeText(notesInput(), 'went mouldy');
  await confirm();
  await server.receives(CreatePantryItemUsageDocument);

  expect(server.requestsFor(CreatePantryItemUsageDocument)).toEqual([
    wasted({
      usageAmount: inPounds(2),
      wasteReason: 'SPOILED',
      isComposted: true,
      notes: 'went mouldy',
    }),
  ]);
});

it('records a measure only an estimate reaches with what it said that takes', async () => {
  const server = openWaste({
    ...FLOUR,
    estimatedUnits: [{ symbol: 'cup', type: 'VOLUME', takes: 0.264 }],
  });

  fireEvent.press(screen.getByText('cup'));
  typeAmount('2');
  expect(screen.getByText('2 cups, about 0.53 lbs')).toBeOnTheScreen();
  await confirm();
  await server.receives(CreatePantryItemUsageDocument);

  expect(server.requestsFor(CreatePantryItemUsageDocument)).toEqual([
    wasted({
      usageAmount: { measured: { value: 2, unit: { id: 'unit-cup' } } },
      estimatedQuantity: { value: 0.53, unit: { id: 'unit-lbs' } },
    }),
  ]);
});

// An amount the person can fix is shown where they fix it, never as an alert.
it('says on the amount field that it is more than is held, until it is not, and sends nothing', async () => {
  const server = openWaste();

  typeAmount('15');
  await confirm();

  expect(within(amountField()).getByText(MORE_THAN_HELD())).toBeTruthy();
  expect(alertService.alert).not.toHaveBeenCalled();
  expect(server.requestsFor(CreatePantryItemUsageDocument)).toEqual([]);
  expect(screen.getByText('Record waste')).toBeOnTheScreen();
  await retypeAmount('12');
  expect(within(amountField()).getByText(MORE_THAN_HELD())).toBeTruthy();
  await retypeAmount('5');
  expect(within(amountField()).queryByText(MORE_THAN_HELD())).toBeNull();
});

it('starts fresh each time it opens, with no error left from the last', async () => {
  const server = openWaste();
  fireEvent.press(screen.getByText('Composted'));
  fireEvent.changeText(notesInput(), 'half a bag');
  typeAmount('15');
  await confirm();
  expect(within(amountField()).getByText(MORE_THAN_HELD())).toBeTruthy();

  fireEvent.press(screen.getByLabelText(t('labels.close')));
  discard();
  fireEvent.press(screen.getByText('Open'));

  expect(amountInput()).toHaveDisplayValue('5');
  expect(within(amountField()).queryByText(MORE_THAN_HELD())).toBeNull();
  await confirm();
  await server.receives(CreatePantryItemUsageDocument);
  expect(server.requestsFor(CreatePantryItemUsageDocument)).toEqual([wasted()]);
});

// Sent, the waste is off the stock the sheet reads while it closes.
it('holds the amount to the stock no more once the waste is sent', async () => {
  renderOnDevice(
    <RecordWastePantryItemModal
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

  expect(screen.queryByText(MORE_THAN_HELD('0'))).toBeNull();
  expect(
    screen.queryByText(
      t('deduction.exceedsAvailable', { amount: '0', unit: 'lbs' }),
    ),
  ).toBeNull();
});

describe('from one batch', () => {
  it('throws the batch out whole when nothing is typed, and closes as it is sent', async () => {
    const server = openOnBatch();

    expect(amountInput()).toHaveDisplayValue('2');
    await confirm();
    await server.receives(WastePantryItemBatchDocument);

    expect(server.requestsFor(WastePantryItemBatchDocument)).toEqual([
      {
        input: {
          batchId: 'b1',
          wasteReason: 'EXPIRED',
          isComposted: false,
          isRecycled: false,
          version: 1,
        },
      },
    ]);
    expect(screen.queryByText('Record waste')).toBeNull();
  });

  it('holds the amount to what the batch holds', async () => {
    const server = openOnBatch();

    typeAmount('3');
    await confirm();

    expect(within(amountField()).getByText(MORE_THAN_HELD('2'))).toBeTruthy();
    expect([
      ...server.requestsFor(WastePantryItemBatchDocument),
      ...server.requestsFor(CreatePantryItemUsageDocument),
    ]).toEqual([]);
  });

  it('records part of the batch as a waste drawn from it', async () => {
    const server = openOnBatch();

    typeAmount('1');
    await confirm();
    await server.receives(CreatePantryItemUsageDocument);

    expect(server.requestsFor(CreatePantryItemUsageDocument)).toEqual([
      wasted({ usageAmount: inPounds(1), targetBatchId: 'b1' }),
    ]);
  });
});
