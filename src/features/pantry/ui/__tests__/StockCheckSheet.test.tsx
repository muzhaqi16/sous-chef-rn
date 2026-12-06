import React from 'react';
import { fireEvent, screen, within } from '@testing-library/react-native';
import {
  inputOf,
  landListSeed,
  recordMock,
  renderWithApollo,
} from '#/test-utils/apolloMockProvider';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { drainTimers } from '#/test-utils/drainTimers';
import { kitTestIDs } from '#components/testIDs';
import {
  ErrorCode,
  ExpiryKind,
  StockCheckAnswer,
  StockConfidence,
  StockDoubtReason,
} from '#graphql/generated/schemaTypes';
import { t } from '#i18n';
import {
  RecordPantryStockCheckDocument,
  StockCheckOfStacksDocument,
  StockToConfirmDocument,
} from '../../hooks/useStockCheck.generated';
import { pantryTestIDs } from '../../testIDs';
import { StockCheckSheet } from '../StockCheckSheet';

jest.mock('#features/pantry/hooks/useCurrentPantry', () => ({
  useCurrentPantry: () => ({
    pantry: { id: 'P1', name: 'Kitchen' },
    currentHome: { id: 'H1' },
  }),
}));
jest.mock('#hooks/app/useToday', () => ({ useToday: () => '2026-11-15' }));

/** Undated unless `due`: a row whose date has come offers Still good. */
const stack = (
  id: string,
  version: number,
  due?: { expiresOn: string; stepDays: number; kind: ExpiryKind },
  reasons: StockDoubtReason[] = [],
) => ({
  id,
  version,
  itemName: id,
  unit: { id: 'unit-piece', symbol: 'pc' },
  packageSize: null,
  netWeightUnit: null,
  expiresOn: due?.expiresOn ?? null,
  stillGoodStepDays: due?.stepDays ?? null,
  stillGoodKind: due?.kind ?? null,
  stockConfidence: {
    level: StockConfidence.Low,
    reasons,
    lastConfirmedAt: '2026-11-01T09:00:00.000Z',
  },
});

holdListsInReplica();

/** What the server names of `stacks`; the check reads each from its row, held here. */
const asked = (
  ...stacks: (Pick<
    ReturnType<typeof stack>,
    'id' | 'version' | 'stockConfidence'
  > &
    Record<string, unknown>)[]
) => {
  landListSeed(
    stacks.map(({ stockConfidence, ...row }) => ({
      __typename: 'PantryItem',
      pantryId: 'P1',
      quantity: 2,
      ...row,
    })),
  );
  return stacks.map(({ id, version, stockConfidence }) => ({
    id,
    version,
    stockConfidence,
  }));
};

const toCheck = (...stacks: ReturnType<typeof stack>[]) =>
  recordMock(StockToConfirmDocument, {
    data: { pantry: { id: 'P1', stockToConfirm: asked(...stacks) } },
  });

const pick = (id: string, answer: StockCheckAnswer) =>
  fireEvent.press(
    screen.getByTestId(pantryTestIDs.stockCheckAnswer(id, answer)),
  );

const save = async () => {
  fireEvent.press(screen.getByTestId(pantryTestIDs.stockCheckSave));
  await drainTimers();
};

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it('records Threw out with the reason picked', async () => {
  const recorded = recordMock(RecordPantryStockCheckDocument, {
    data: { recordPantryStockCheck: null },
  });
  const onDismiss = jest.fn();
  renderWithApollo(<StockCheckSheet visible onDismiss={onDismiss} />, {
    operationMocks: [toCheck(stack('eggs', 4)).mock, recorded.mock],
  });
  await drainTimers();

  pick('eggs', StockCheckAnswer.UsedUp);
  pick('eggs', StockCheckAnswer.ThrewOut);
  // Prefilled as the waste sheet is, and changed in two taps.
  fireEvent.press(screen.getByText(t('labels.expired')));
  fireEvent.press(screen.getByText(t('labels.mold')));
  await save();

  expect(inputOf(recorded.fired[0]!)).toMatchObject({
    entries: [
      { pantryItemId: 'eggs', answer: 'THREW_OUT', wasteReason: 'MOLD' },
    ],
  });
  expect(onDismiss).toHaveBeenCalled();
});

it("keeps a refused row's answer open and says why, the round saved", async () => {
  const recorded = recordMock(RecordPantryStockCheckDocument, {
    data: {
      recordPantryStockCheck: {
        __typename: 'RecordPantryStockCheckPayload',
        results: [
          { pantryItemId: 'eggs', success: true, failure: null },
          {
            pantryItemId: 'milk',
            success: false,
            failure: { code: ErrorCode.VersionConflict },
            pantryItem: null,
          },
        ],
      },
    },
  });
  const onDismiss = jest.fn();
  const onSaved = jest.fn();
  renderWithApollo(
    <StockCheckSheet visible onDismiss={onDismiss} onSaved={onSaved} />,
    {
      operationMocks: [
        toCheck(stack('eggs', 4), stack('milk', 7)).mock,
        recorded.mock,
      ],
    },
  );
  await drainTimers();

  pick('eggs', StockCheckAnswer.StillHave);
  pick('milk', StockCheckAnswer.UsedUp);
  await save();

  expect(screen.getByText(t('pantryScreen.stockCheckStale'))).toBeTruthy();
  expect(
    screen.getByTestId(
      pantryTestIDs.stockCheckAnswer('milk', StockCheckAnswer.UsedUp),
    ),
  ).toBeSelected();
  expect(onDismiss).not.toHaveBeenCalled();
  // Put away for the day: the refused row is answered again in this opening.
  expect(onSaved).toHaveBeenCalledTimes(1);
});

it('says why a counted row was refused on its amount, the field checked again', async () => {
  const recorded = recordMock(RecordPantryStockCheckDocument, {
    data: {
      recordPantryStockCheck: {
        __typename: 'RecordPantryStockCheckPayload',
        results: [
          {
            pantryItemId: 'eggs',
            success: false,
            failure: { code: ErrorCode.VersionConflict },
            pantryItem: null,
          },
        ],
      },
    },
  });
  renderWithApollo(<StockCheckSheet visible onDismiss={jest.fn()} />, {
    operationMocks: [toCheck(stack('eggs', 4)).mock, recorded.mock],
  });
  await drainTimers();

  pick('eggs', StockCheckAnswer.StillHave);
  pick('eggs', StockCheckAnswer.SomeLeft);
  fireEvent.changeText(
    screen.getByTestId(pantryTestIDs.stockCheckLeft('eggs')),
    '6',
  );
  await save();

  expect(
    screen.getByTestId(
      kitTestIDs.inputError(pantryTestIDs.stockCheckLeft('eggs')),
    ),
  ).toHaveTextContent(t('pantryScreen.stockCheckStale'));
  expect(screen.getByTestId(pantryTestIDs.stockCheckLeft('eggs'))).toHaveProp(
    'value',
    '6',
  );
});

// The server names the input it refused: what is left inside, not the count.
it('says why on the field the server names', async () => {
  const recorded = recordMock(RecordPantryStockCheckDocument, {
    data: {
      recordPantryStockCheck: {
        __typename: 'RecordPantryStockCheckPayload',
        results: [
          {
            pantryItemId: 'milk',
            success: false,
            failure: {
              code: ErrorCode.ValidationFailed,
              issues: [{ path: 'remainingNetWeight' }],
            },
            pantryItem: null,
          },
        ],
      },
    },
  });
  const carton = {
    ...stack('milk', 2),
    packageSize: { value: 64, unitId: 'unit-floz' },
    netWeightUnit: { id: 'unit-floz', symbol: 'fl oz' },
  };
  renderWithApollo(<StockCheckSheet visible onDismiss={jest.fn()} />, {
    operationMocks: [
      recordMock(StockToConfirmDocument, {
        data: { pantry: { id: 'P1', stockToConfirm: asked(carton) } },
      }).mock,
      recorded.mock,
    ],
  });
  await drainTimers();

  pick('milk', StockCheckAnswer.StillHave);
  pick('milk', StockCheckAnswer.SomeLeft);
  fireEvent.changeText(
    screen.getByTestId(pantryTestIDs.stockCheckLeft('milk')),
    '1',
  );
  fireEvent.changeText(screen.getByDisplayValue(''), '40');
  await save();

  expect(
    screen.queryByTestId(
      kitTestIDs.inputError(pantryTestIDs.stockCheckLeft('milk')),
    ),
  ).toBeNull();
  expect(screen.getByText(t('errors.codes.validationFailed'))).toBeVisible();
});

it('refuses an amount left it cannot read on the field, and sends nothing', async () => {
  const recorded = recordMock(RecordPantryStockCheckDocument, {
    data: { recordPantryStockCheck: null },
  });
  const onDismiss = jest.fn();
  renderWithApollo(<StockCheckSheet visible onDismiss={onDismiss} />, {
    operationMocks: [toCheck(stack('eggs', 4)).mock, recorded.mock],
  });
  await drainTimers();

  pick('eggs', StockCheckAnswer.StillHave);
  pick('eggs', StockCheckAnswer.SomeLeft);
  fireEvent.changeText(
    screen.getByTestId(pantryTestIDs.stockCheckLeft('eggs')),
    'a few',
  );
  await save();

  expect(screen.getByText(t('errors.invalidQuantity'))).toBeTruthy();
  expect(recorded.fired).toHaveLength(0);
  expect(onDismiss).not.toHaveBeenCalled();
});

it("says the server's evidence once when every row shares it", async () => {
  const pastItsDate = stack('milk', 3, undefined, [
    StockDoubtReason.PastExpiry,
  ]);
  renderWithApollo(<StockCheckSheet visible onDismiss={jest.fn()} />, {
    operationMocks: [toCheck(stack('eggs', 4), pastItsDate).mock],
  });
  await drainTimers();

  const confirmed = new RegExp(
    t('pantryScreen.stockLastConfirmed', { when: '' }).trim(),
  );
  expect(screen.getAllByText(confirmed)).toHaveLength(1);
  const pastExpiry = t('pantryScreen.stockDoubtPastExpiry');
  const row = (id: string) =>
    within(screen.getByTestId(pantryTestIDs.stockCheckRow(id)));
  expect(row('milk').getByText(pastExpiry)).toBeTruthy();
  expect(row('eggs').queryByText(pastExpiry)).toBeNull();
});

it('offers Still good in place of Still have on a row whose date has come', async () => {
  const yogurt = stack('yogurt', 2, {
    expiresOn: '2026-11-14',
    stepDays: 4,
    kind: ExpiryKind.PerishableEstimate,
  });
  renderWithApollo(<StockCheckSheet visible onDismiss={jest.fn()} />, {
    operationMocks: [toCheck(yogurt, stack('rice', 1)).mock],
  });
  await drainTimers();

  const answer = (id: string, kind: StockCheckAnswer) =>
    screen.queryByTestId(pantryTestIDs.stockCheckAnswer(id, kind));
  expect(answer('yogurt', StockCheckAnswer.StillGood)).toBeTruthy();
  expect(answer('yogurt', StockCheckAnswer.StillHave)).toBeNull();
  expect(answer('rice', StockCheckAnswer.StillHave)).toBeTruthy();
  expect(answer('rice', StockCheckAnswer.StillGood)).toBeNull();
});

it('keeps Still good named while its save moves the date on', async () => {
  const recorded = recordMock(RecordPantryStockCheckDocument, { held: true });
  const yogurt = stack('yogurt', 2, {
    expiresOn: '2026-11-14',
    stepDays: 4,
    kind: ExpiryKind.PerishableEstimate,
  });
  renderWithApollo(<StockCheckSheet visible onDismiss={jest.fn()} />, {
    operationMocks: [toCheck(yogurt).mock, recorded.mock],
  });
  await drainTimers();

  pick('yogurt', StockCheckAnswer.StillGood);
  await save();

  // Sent and unanswered: the device holds the date moved on already.
  expect(recorded.fired).toHaveLength(1);
  const stillGood = screen.getByTestId(
    pantryTestIDs.stockCheckAnswer('yogurt', StockCheckAnswer.StillGood),
  );
  expect(stillGood).toBeSelected();
  expect(
    within(stillGood).getByText(t('pantryScreen.stockCheckStillGood')),
  ).toBeTruthy();
});

// Each check's stacks are cached under its own ids (`Query.pantryItemsByIds`).
it("shows none of a reminder's stacks in the next one's check", async () => {
  const named = (id: string, answered: boolean) =>
    recordMock(StockCheckOfStacksDocument, {
      ...(answered
        ? { data: { pantryItemsByIds: asked(stack(id, 2)) } }
        : { held: true }),
      match: vars => JSON.stringify(vars.ids) === JSON.stringify([id]),
    });
  const peas = named('peas', false);
  const sheet = (visible: boolean, id: string) => (
    <StockCheckSheet
      visible={visible}
      pantryItemIds={[id]}
      onDismiss={jest.fn()}
    />
  );
  const { rerender } = renderWithApollo(sheet(true, 'milk'), {
    operationMocks: [named('milk', true).mock, peas.mock],
  });
  await drainTimers();
  const milkRow = () =>
    screen.queryByTestId(pantryTestIDs.stockCheckRow('milk'));
  expect(milkRow()).toBeTruthy();

  rerender(sheet(false, 'milk'));
  await drainTimers();
  rerender(sheet(true, 'peas'));
  await drainTimers();
  expect(peas.fired).toHaveLength(1);
  expect(milkRow()).toBeNull();
});
