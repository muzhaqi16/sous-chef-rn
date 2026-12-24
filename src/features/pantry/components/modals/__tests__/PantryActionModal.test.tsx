import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  aPantry,
  type PantryItemSeed,
  type RankedUnitSeed,
} from '#/test-utils/builders/pantry';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import type { ReadingSystem } from '#domain/measure';
import { Text } from '#components/atoms/Text';
import { PantryOperation } from '#features/pantry/hooks/useOperationUnits';
import type { PantryActionSharedState } from '#features/pantry/types';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { unitLabel } from '#utils/formatQuantity';
import { PantryActionHeader, PantryActionModal } from '../PantryActionModal';

const t = translateIn('pantry');

type Props = React.ComponentProps<typeof PantryActionModal>;
type Stack = Omit<PantryItemSeed, 'id'>;

/** Five pounds of flour. */
const FLOUR: Stack = {
  name: 'Flour',
  quantity: 5,
  unit: { symbol: 'lbs', type: 'WEIGHT' },
};

/** What the action's form last received. */
let lastShared: PantryActionSharedState | undefined;
const shared = () => {
  if (!lastShared) throw new Error('the action form never rendered');
  return lastShared;
};
/** What the form's confirm does. */
let confirmAction: () => Promise<unknown> = () => Promise.resolve();

/** An action's form: its bar, and its fields once the stack is read. */
const renderForm: Props['renderForm'] = (state, pantryItem) => {
  lastShared = state;
  return (
    <>
      <PantryActionHeader
        title="Use some"
        confirmLabel="Use"
        onClose={() => undefined}
        onConfirm={pantryItem ? () => confirmAction() : null}
      />
      {pantryItem ? <Text>Action Fields</Text> : null}
    </>
  );
};

const modal = (over: Partial<Props> = {}) => (
  <PantryActionModal
    visible
    pantryItemId="stack"
    onClose={() => undefined}
    operation={PantryOperation.Consume}
    renderForm={renderForm}
    {...over}
  />
);

/** The modal over `stack`, which the device holds unless it is null. */
const openOn = (
  stack: Stack | null,
  {
    props = {},
    readsIn,
  }: { props?: Partial<Props>; readsIn?: ReadingSystem } = {},
) =>
  renderOnDevice(modal(props), {
    seed: [
      anAccount({ readsIn }),
      aPantry({ id: 'p1', items: stack ? [{ ...stack, id: 'stack' }] : [] }),
    ],
  });

beforeEach(() => {
  jest.clearAllMocks();
  lastShared = undefined;
  confirmAction = () => Promise.resolve();
});

describe('opening on a stack', () => {
  it('names it, says what is left in the reader’s system, and offers what it holds', () => {
    openOn(
      {
        ...FLOUR,
        remainingNetWeight: 67.5,
        amountLeft: {
          value: 2268,
          unit: 'g',
          type: 'WEIGHT',
          metric: { value: 2.27, unit: 'kg' },
          imperial: { value: 5, unit: 'lb' },
        },
      },
      { readsIn: 'IMPERIAL' },
    );

    expect(screen.getByText('Use some')).toBeOnTheScreen();
    expect(screen.getByText('Flour')).toBeOnTheScreen();
    expect(screen.getByText('Action Fields')).toBeOnTheScreen();
    expect(screen.getByText('5 lb')).toBeOnTheScreen();
    expect(screen.queryByText(/remaining/)).toBeNull();
    expect(shared()).toMatchObject({
      trackingQuantity: 5,
      trackingUnitId: 'unit-lbs',
    });
    expect(unitLabel(shared().activeUnit)).toBe('lbs');
  });

  // Sent as the unit a use is measured in, an empty id would name nothing.
  it('names no unit for a stack added here, whose unit is not named yet', () => {
    openOn({ ...FLOUR, madeHere: true });

    expect(shared().trackingUnitId).toBeUndefined();
    expect(shared().activeUnitId).toBeUndefined();
  });

  it('shows nothing with no stack to act on', () => {
    openOn(FLOUR, { props: { pantryItemId: null } });

    expect(screen.queryByText('Use some')).toBeNull();
    expect(screen.queryByText('Flour')).toBeNull();
  });

  it('offers to close or read it in again when the device does not hold it, and nothing to confirm', () => {
    openOn(null);

    expect(screen.getByText('Use some')).toBeOnTheScreen();
    expect(screen.getByLabelText(t('labels.close'))).toBeOnTheScreen();
    expect(screen.getByText(t('dataState.errorTitle'))).toBeOnTheScreen();
    expect(screen.getByText(t('labels.tryAgain'))).toBeOnTheScreen();
    expect(screen.queryByLabelText('Use')).toBeNull();
    expect(screen.queryByText('Action Fields')).toBeNull();
  });
});

it('says a confirm that threw failed, and takes another press', async () => {
  confirmAction = () => Promise.reject(new Error('no local write'));
  const alerted = () =>
    new Promise<void>(resolve => {
      jest.mocked(alertService.alert).mockImplementationOnce(() => resolve());
    });
  openOn(FLOUR);

  let said = alerted();
  fireEvent.press(screen.getByLabelText('Use'));
  await act(() => said);
  said = alerted();
  fireEvent.press(screen.getByLabelText('Use'));
  await act(() => said);

  expect(alertService.alert).toHaveBeenNthCalledWith(
    2,
    t('labels.error'),
    t('errors.codes.genericRetry'),
  );
});

describe('the unit it measures in', () => {
  const POUNDS: RankedUnitSeed = { symbol: 'lbs', type: 'WEIGHT', rank: 0 };
  const OUNCES: RankedUnitSeed = {
    symbol: 'oz',
    type: 'WEIGHT',
    rank: 1,
    increment: 4,
  };

  it('is the one ranked first, until another is picked with its own step; each opening starts there again', () => {
    const view = openOn({ ...FLOUR, useUnits: [OUNCES, POUNDS] });
    expect(shared()).toMatchObject({
      activeUnitId: 'unit-lbs',
      isConvertedUnit: false,
    });

    fireEvent.press(screen.getByRole('button', { name: 'oz' }));
    expect(shared()).toMatchObject({
      activeUnitId: 'unit-oz',
      defaultIncrement: 4,
      isConvertedUnit: true,
    });

    view.rerender(modal({ visible: false }));
    view.rerender(modal());
    expect(shared().activeUnitId).toBe('unit-lbs');
  });

  it('stays the one it opened on when the server ranks the units', () => {
    openOn(FLOUR);
    expect(shared().activeUnitId).toBe('unit-lbs');

    act(() => {
      seedDevice(
        aPantry({
          id: 'p1',
          items: [
            {
              ...FLOUR,
              id: 'stack',
              useUnits: [{ symbol: 'cup', type: 'VOLUME' }],
            },
          ],
        }),
      );
    });

    expect(shared().activeUnitId).toBe('unit-lbs');
  });
});

describe('previewing what is left', () => {
  const CASE_OF_CANS: Stack = {
    unit: { symbol: 'case' },
    portionUnit: 'cans',
    portionsPerTrackingUnit: 10,
  };
  const PACK_OF_CANS: Stack = {
    unit: { symbol: 'pack' },
    portionUnit: 'cans',
    portionsPerTrackingUnit: 10,
    remainingPortions: 10,
    netWeight: 2000,
    remainingNetWeight: 2000,
    netWeightUnit: { symbol: 'mL', type: 'VOLUME' },
  };

  it.each<[string, Stack, number, { quantity: number; symbol: string }]>([
    [
      'a part-used case comes to, by the can',
      {
        ...CASE_OF_CANS,
        quantity: 1.6,
        fullPackages: 1,
        remainingPortions: 16,
      },
      -1,
      { quantity: 26, symbol: 'cans' },
    ],
    [
      'two opened cases hold, by the can and never as a whole case',
      {
        ...CASE_OF_CANS,
        quantity: 2,
        heldQuantity: 1.5,
        fullPackages: 0,
        remainingPortions: 15,
      },
      0.5,
      { quantity: 10, symbol: 'cans' },
    ],
    [
      'a can drawn from a pack that states its volume leaves, by the can',
      PACK_OF_CANS,
      0.1,
      { quantity: 9, symbol: 'cans' },
    ],
    [
      'a bag drawn by weight leaves, in the weight',
      {
        unit: { symbol: 'bag' },
        netWeight: 5,
        remainingNetWeight: 5,
        netWeightUnit: { symbol: 'lb', type: 'WEIGHT' },
      },
      0.8,
      { quantity: 1, symbol: 'lb' },
    ],
  ])('reads what %s', (_case, stack, drawn, { quantity, symbol }) => {
    openOn(stack);

    expect(shared().leftAfter(drawn)).toMatchObject({
      quantity,
      unit: { symbol },
    });
  });

  it('reads an amount of what a package holds as packages of it', () => {
    openOn(PACK_OF_CANS);

    expect(shared().packagesOfNetWeight(200)).toBe(0.1);
  });
});

describe('a stack of pieces shown in dozens', () => {
  const EGGS: Stack = {
    name: 'Eggs',
    quantity: 36,
    unit: { symbol: 'pc' },
    displayUnit: {
      symbol: 'doz',
      of: 'pc',
      factor: 12,
      fractions: [1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4],
    },
    displayAmount: { value: 3, unit: 'doz' },
  };

  it('previews a held amount as the stack shows it, with no conversion in pieces', () => {
    openOn(EGGS);

    expect(shared().leftAfter(12)).toEqual({
      quantity: 2,
      unit: expect.objectContaining({ symbol: 'doz' }),
      isDisplayedAsFraction: null,
    });
    expect(shared().leftAfter(25)).toEqual({
      quantity: 11,
      unit: expect.objectContaining({ symbol: 'pc' }),
      isDisplayedAsFraction: false,
    });
    expect(shared().exactFactor).toBe(1);
  });

  it.each<[string, Stack, number | null]>([
    ['needs no conversion in dozens, which count 12 pieces each', EGGS, 12],
    [
      'converts on a stack also weighed, whose count moves by whole packages',
      {
        ...EGGS,
        netWeight: 50,
        netWeightUnit: { symbol: 'g', type: 'WEIGHT' },
      },
      null,
    ],
  ])('%s', (_case, stack, factor) => {
    openOn({ ...stack, useUnits: [{ symbol: 'doz', of: 'pc', factor: 12 }] });

    expect(shared().activeUnitId).toBe('unit-doz');
    expect(shared().exactFactor).toBe(factor);
  });
});
