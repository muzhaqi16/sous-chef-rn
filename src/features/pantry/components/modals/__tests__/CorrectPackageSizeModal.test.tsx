import React from 'react';
import { fireEvent, screen, userEvent } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { theReference } from '#/test-utils/builders/reference';
import { saidRecorded } from '#/test-utils/stockMessages';
import { tapUndo } from '#/test-utils/undo';
import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
  type PantryItemBatchSeed,
  type UnitSeed,
} from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { Button } from '#components/molecules/Button';
import type { ReadingSystem } from '#domain/measure';
import {
  CorrectPantryItemPackageSizeDocument,
  UpdatePantryItemDocument,
} from '#features/pantry/graphql/pantry.generated';
import { usePantryItemDetailActions } from '#features/pantry/hooks/usePantryItemDetailActions';
import { alertService } from '#services/alertService';
import { SearchUnitsDocument } from '#operations/item/unit.generated';
import { useStore } from '#store';
import { translateIn } from '#i18n';
import { localizeNumericHint } from '#utils/formatters/number';
import { CorrectPackageSizeModal } from '../CorrectPackageSizeModal';

const t = translateIn('pantry');
const tCatalog = translateIn('catalog');

/** The stack's screen as far as a correction goes: its control, its sheet. */
function Correcting() {
  const actions = usePantryItemDetailActions({
    itemId: 'pi-1',
    item: null,
    selectedPantryId: 'p1',
    selectedShoppingListId: null,
    goBack: () => undefined,
    onAddToShoppingListNeedsList: () => undefined,
  });
  return (
    <>
      <Button
        title="Resize"
        onPress={() => actions.setCorrectingBatchId('b-1')}
      />
      <CorrectPackageSizeModal
        visible={!!actions.correctingBatchId}
        pantryItemId="pi-1"
        batchId={actions.correctingBatchId}
        onClose={() => actions.setCorrectingBatchId(null)}
        onConfirm={actions.handleCorrectPackageSize}
      />
    </>
  );
}

/** A unit the unit search finds, as the reference data holds it. */
const searched = (symbol: string, name: string, type: 'COUNT' | 'WEIGHT') => ({
  id: `unit-${symbol}`,
  name,
  symbol,
  type,
  localizedSymbolForms: { one: symbol, other: symbol },
  localizedNameForms: { one: name, other: `${name}s` },
});

/**
 * A case of Diet Coke Minis, 75 fl oz in its one batch or `unsized`, read in
 * imperial: the sheet opened on the batch. The unit search finds a pound and a
 * can.
 */
const OUNCE = { id: 'u-oz', name: 'ounce', symbol: 'oz', type: 'WEIGHT' };

const open = (
  server = new EdgeServer(),
  portionUnit: string | null = null,
  units: (typeof OUNCE)[] = [],
  unsized = false,
) => {
  const found = [
    searched('lb', 'pound', 'WEIGHT'),
    searched('can', 'can', 'COUNT'),
  ];
  server.answers(SearchUnitsDocument, {
    searchUnits: found.map(({ id }) => ({ id })),
  });
  renderOnDevice(<Correcting />, {
    seed: [
      anAccount({ readsIn: 'IMPERIAL' }),
      aPantry({
        id: 'p1',
        items: [
          aPantryItem({
            id: 'pi-1',
            name: 'Diet Coke Mini',
            unit: { symbol: 'case' },
            portionUnit,
            ...(unsized
              ? { batches: [aPantryItemBatch({ id: 'b-1' })] }
              : {
                  netWeightUnit: { symbol: 'fl oz', type: 'VOLUME' },
                  batches: [
                    aPantryItemBatch({
                      id: 'b-1',
                      netWeight: 75,
                      remainingNetWeight: 75,
                    }),
                  ],
                }),
          }),
        ],
      }),
      theReference({ units: [...found, ...units] }),
    ],
    link: server.link,
  });
  fireEvent.press(screen.getByText('Resize'));
  return server;
};

const TITLE = () => t('correctWeight.title');
const REASON = () => t('correctWeight.reasonPlaceholder');

const giveReason = (reason: string) =>
  fireEvent.changeText(screen.getByPlaceholderText(REASON()), reason);

const typeSize = (size: string) =>
  fireEvent.changeText(
    screen.getByPlaceholderText(localizeNumericHint(t('labels.eG145'))),
    size,
  );

const typeUnit = (text: string) =>
  fireEvent.changeText(
    screen.getByPlaceholderText(tCatalog('packageSize.unitPlaceholder')),
    text,
  );

/** Types `typed` for the size's unit and picks `name` from the search. */
const pickUnit = async (server: EdgeServer, typed: string, name: string) => {
  typeUnit(typed);
  // The search is sent from the render its debounce schedules.
  await server.requested(SearchUnitsDocument);
  await server.answered(SearchUnitsDocument);
  fireEvent.press(screen.getByText(name));
};

// Confirming adopts a typed unit, then checks the form: both asynchronously.
const confirm = () =>
  userEvent.setup().press(screen.getByLabelText(t('correctWeight.correct')));

/** What the server received of either write a correction sends. */
const sent = (server: EdgeServer) => [
  ...server.requestsFor(CorrectPantryItemPackageSizeDocument),
  ...server.requestsFor(UpdatePantryItemDocument),
];

/** A correction of the batch's size as the server receives it. */
const resized = (value: number, unitId: string, reason = 'Label misread') => ({
  input: {
    batchId: 'b-1',
    correction: { packageSize: { value, unit: { id: unitId } } },
    reason,
    version: 1,
  },
});

beforeEach(() => {
  jest.clearAllMocks();
});

describe('CorrectPackageSizeModal', () => {
  it('sends a measure as the batch’s size, with its reason, and closes once it stands', async () => {
    const server = open(
      new EdgeServer().answers(CorrectPantryItemPackageSizeDocument, {
        correctPantryItemPackageSize: null,
      }),
    );

    await pickUnit(server, 'lb', 'pound');
    typeSize('5');
    giveReason('Label misread');
    await confirm();
    await server.receives(CorrectPantryItemPackageSizeDocument);

    expect(sent(server)).toEqual([resized(5, 'unit-lb')]);
    expect(screen.queryByText(TITLE())).toBeNull();
  });

  it('says the size a package has now, and Undo gives it the one it had', async () => {
    const server = open(
      new EdgeServer().answers(CorrectPantryItemPackageSizeDocument, {
        correctPantryItemPackageSize: null,
      }),
      null,
      [OUNCE],
    );
    const saysNow = (size: string) =>
      `${t('itemForm.saved', { name: 'Diet Coke Mini' })} | ${t(
        'correctWeight.sizeNow',
        { size },
      )}`;
    typeSize('80');
    giveReason('Label misread');
    await confirm();
    await server.answered(CorrectPantryItemPackageSizeDocument);
    expect(saidRecorded()).toEqual([saysNow('80 fl oz')]);

    await tapUndo();
    await server.answered(CorrectPantryItemPackageSizeDocument, 2);

    expect(sent(server).at(-1)).toEqual({
      input: expect.objectContaining({
        correction: {
          packageSize: { value: 75, unit: { id: expect.any(String) } },
        },
        reason: t('correctWeight.undoReason'),
      }),
    });
    expect(saidRecorded().at(-1)).toBe(saysNow('75 fl oz'));
  });

  it('defines what the stack is used by with a count, with no reason to give', async () => {
    const server = open();

    await pickUnit(server, 'can', 'can');
    typeSize('10');
    expect(screen.queryByPlaceholderText(REASON())).toBeNull();
    await confirm();
    await server.receives(UpdatePantryItemDocument);

    expect(sent(server)).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({
          id: 'pi-1',
          measurementProfile: {
            portionUnit: { id: 'unit-can' },
            portionsPerTrackingUnit: 10,
          },
        }),
      }),
    ]);
  });

  it('gives a stack with no size its first one, with no reason to give', async () => {
    const server = open(new EdgeServer(), null, [], true);
    expect(screen.queryByPlaceholderText(REASON())).toBeNull();

    await pickUnit(server, 'lb', 'pound');
    typeSize('5');
    expect(screen.queryByPlaceholderText(REASON())).toBeNull();
    await confirm();
    await server.receives(UpdatePantryItemDocument);

    expect(sent(server)).toEqual([
      {
        input: {
          id: 'pi-1',
          version: 1,
          packageSize: { value: 5, unit: { id: 'unit-lb' } },
        },
      },
    ]);
  });

  it('still asks why when correcting the count a stack already has', async () => {
    const server = open(new EdgeServer(), 'can');

    await pickUnit(server, 'can', 'can');
    typeSize('12');
    await confirm();

    expect(sent(server)).toEqual([]);
    expect(screen.getByText(t('correctWeight.reasonRequired'))).toBeTruthy();
  });

  describe('with a unit typed, not picked', () => {
    afterEach(() => {
      useStore.setState({ isOnline: true });
    });

    it('sends the unit the text names, never the size’s earlier one', async () => {
      const server = open(new EdgeServer(), null, [OUNCE]);

      typeUnit('oz');
      typeSize('3');
      giveReason('Label misread');
      await confirm();
      await server.receives(CorrectPantryItemPackageSizeDocument);

      expect(sent(server)).toEqual([resized(3, 'u-oz')]);
    });

    it('saves nothing for text naming no unit, and says so', async () => {
      useStore.setState({ isOnline: false });
      const server = open(new EdgeServer(), null, [OUNCE]);

      typeUnit('flurb');
      typeSize('3');
      giveReason('Label misread');
      await confirm();

      expect(sent(server)).toEqual([]);
      expect(screen.getByText(t('packageSize.unitRequired'))).toBeTruthy();
    });
  });

  it('shows a refusal on the field, with no alert, and stays open', async () => {
    const server = open(
      new EdgeServer().answers(CorrectPantryItemPackageSizeDocument, {
        correctPantryItemPackageSize: {
          __typename: 'ValidationError',
          code: 'VALIDATION_FAILED',
          message: 'raw server words',
          issues: [{ path: 'correction.packageSize' }],
        },
      }),
    );

    await pickUnit(server, 'lb', 'pound');
    typeSize('3');
    giveReason('Label misread');
    await confirm();
    await server.answered(CorrectPantryItemPackageSizeDocument);

    expect(screen.getByText(t('errors.field.packageSize'))).toBeTruthy();
    expect(screen.getByText(TITLE())).toBeTruthy();
    expect(alertService.alert).not.toHaveBeenCalled();
  });
});

const onConfirm = jest.fn().mockResolvedValue(null);

interface Opening {
  name: string;
  netWeightUnit: UnitSeed;
  batch: Omit<PantryItemBatchSeed, 'id'>;
  readsIn?: ReadingSystem;
  batchId?: string | null;
}

/** The sheet opened on batch 2 of a jar stack, its batch stored as given. */
const openOn = ({
  name,
  netWeightUnit,
  batch,
  readsIn = 'METRIC',
  batchId = 'b-2',
}: Opening) =>
  renderOnDevice(
    <CorrectPackageSizeModal
      visible
      pantryItemId="pi-1"
      batchId={batchId}
      onClose={jest.fn()}
      onConfirm={onConfirm}
    />,
    {
      seed: [
        anAccount({ readsIn }),
        aPantry({
          id: 'p1',
          items: [
            aPantryItem({
              id: 'pi-1',
              name,
              unit: { symbol: 'jar' },
              netWeightUnit,
              batches: [
                aPantryItemBatch({ ...batch, id: 'b-2', batchNumber: 2 }),
              ],
            }),
          ],
        }),
      ],
    },
  );

// A 32 oz jar of sauce, half used, with no size of its own on record.
const sauceJar: Opening = {
  name: 'Pasta sauce',
  netWeightUnit: { symbol: 'oz', type: 'WEIGHT' },
  batch: { netWeight: 32, remainingNetWeight: 16 },
};

// A 3 lb honey jar, stored in the stack's grams, half used.
const honeyJar = (readsIn: ReadingSystem): Opening => ({
  name: 'Honey',
  netWeightUnit: { symbol: 'g', type: 'WEIGHT' },
  readsIn,
  batch: {
    netWeight: 1360.78,
    remainingNetWeight: 680.39,
    packageSize: {
      value: 1360.78,
      unit: 'g',
      type: 'WEIGHT',
      metric: { value: 1.36, unit: 'kg' },
      imperial: { value: 3, unit: 'lb' },
    },
    remaining: {
      value: 680.39,
      unit: 'g',
      type: 'WEIGHT',
      metric: { value: 680, unit: 'g' },
      imperial: { value: 1.5, unit: 'lb' },
    },
  },
});

describe('CorrectPackageSizeModal as it opens', () => {
  beforeEach(() => {
    onConfirm.mockClear();
  });

  it("names the item and the batch's own size, and asks for the size and a reason", () => {
    openOn(sauceJar);

    expect(screen.getByText(t('correctWeight.title'))).toBeOnTheScreen();
    expect(screen.getByText('Pasta sauce')).toBeOnTheScreen();
    expect(screen.getByText('Package size: 32 oz')).toBeOnTheScreen();
    expect(screen.getByText('Remaining: 16 oz')).toBeOnTheScreen();
    expect(
      screen.getByText(tCatalog('packageSize.eachHolds')),
    ).toBeOnTheScreen();
    expect(
      screen.getByPlaceholderText(t('correctWeight.reasonPlaceholder')),
    ).toBeOnTheScreen();
  });

  it('shows nothing without a batch', () => {
    openOn({ ...sauceJar, batchId: null });

    expect(screen.queryByText('Pasta sauce')).toBeNull();
  });

  // The size shows as it reads; the field opens as stored, so a correction
  // that leaves the size as it opened leaves it as it was.
  describe('the size it opens on', () => {
    it.each([
      ['IMPERIAL', 'Package size: 3 lb', 'Remaining: 1.5 lb'],
      ['METRIC', 'Package size: 1.36 kg', 'Remaining: 680 g'],
    ] as const)(
      'is the stored grams for a %s reader',
      (readsIn, size, remaining) => {
        openOn(honeyJar(readsIn));

        expect(screen.getByText(size)).toBeOnTheScreen();
        expect(screen.getByText(remaining)).toBeOnTheScreen();
        expect(screen.getByDisplayValue('1360.78')).toBeOnTheScreen();
        expect(screen.getByDisplayValue('g')).toBeOnTheScreen();
      },
    );

    it('saves what is typed, in the unit the field holds', async () => {
      openOn(honeyJar('IMPERIAL'));

      fireEvent.changeText(screen.getByDisplayValue('1360.78'), '1133.98');
      fireEvent.changeText(
        screen.getByPlaceholderText(t('correctWeight.reasonPlaceholder')),
        'Misread label',
      );
      await userEvent
        .setup()
        .press(screen.getByLabelText(t('correctWeight.correct')));

      expect(onConfirm).toHaveBeenCalledWith({
        amount: 1133.98,
        unitId: 'unit-g',
        unitType: 'WEIGHT',
        reason: 'Misread label',
      });
    });
  });
});
