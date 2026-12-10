import React from 'react';
import { fireEvent, screen, userEvent } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { theReference } from '#/test-utils/builders/reference';
import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
} from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { Button } from '#components/molecules/Button';
import {
  CorrectPantryItemPackageSizeDocument,
  UpdatePantryItemDocument,
} from '#features/pantry/graphql/pantry.generated';
import { usePantryItemDetailActions } from '#features/pantry/hooks/usePantryItemDetailActions';
import { alertService } from '#services/alertService';
import { SearchUnitsDocument } from '#operations/item/unit.generated';
import { useStore } from '#store';
import { t } from '#i18n';
import { localizeNumericHint } from '#utils/formatters/number';
import { CorrectPackageSizeModal } from '../CorrectPackageSizeModal';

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
 * A case of Diet Coke Minis, 75 fl oz in its one batch, read in imperial: the
 * sheet opened on the batch. The unit search finds a pound and a can.
 */
const OUNCE = { id: 'u-oz', name: 'ounce', symbol: 'oz', type: 'WEIGHT' };

const open = (
  server = new EdgeServer(),
  portionUnit: string | null = null,
  units: (typeof OUNCE)[] = [],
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
            netWeightUnit: { symbol: 'fl oz', type: 'VOLUME' },
            portionUnit,
            batches: [
              aPantryItemBatch({
                id: 'b-1',
                netWeight: 75,
                remainingNetWeight: 75,
              }),
            ],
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
    screen.getByPlaceholderText(t('packageSize.unitPlaceholder')),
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
const resized = (netWeight: number, netWeightUnitId: string) => ({
  input: {
    batchId: 'b-1',
    correction: { packageSize: { netWeight, netWeightUnitId } },
    reason: 'Label misread',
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
            portionUnitId: 'unit-can',
            portionsPerTrackingUnit: 10,
          },
        }),
      }),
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
