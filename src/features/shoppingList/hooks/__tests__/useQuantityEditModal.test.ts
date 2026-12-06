import { ApolloLink } from '@apollo/client';
import { act } from '@testing-library/react-native';
import { Observable } from 'rxjs';
import type { ReadingSystem } from '#domain/measure';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import {
  aListLine,
  aShoppingList,
  type ShoppingListLineSeed,
} from '#/test-utils/builders/shoppingList';
import { getDeviceDecimalSeparator } from '#utils/deviceLocale';
import { t } from '#i18n';
import { alertService } from '#services/alertService';
import { Telemetry } from '#services/telemetry';
import { UpdateShoppingListItemDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { useQuantityEditModal } from '../useQuantityEditModal';

// The device's decimal separator is the device's.
jest.mock('#utils/deviceLocale', () => ({
  ...jest.requireActual('#utils/deviceLocale'),
  getDeviceDecimalSeparator: jest.fn(() => '.'),
}));

/** Two gallons of milk, as the server holds the line at version 3. */
const milk = (line: Omit<ShoppingListLineSeed, 'id'> = {}) =>
  aShoppingList({
    id: 'list-1',
    lines: [
      aListLine({
        id: 'line-1',
        name: 'Milk',
        quantity: 2,
        unit: 'gal',
        unitName: 'gallon',
        category: 'Dairy',
        version: 3,
        ...line,
      }),
    ],
  });

interface Sheet {
  seed?: readonly Seed[];
  link?: ApolloLink;
  open?: string | null;
}

/** The quantity sheet over the device's lines, opened on one. */
function openSheet({
  seed = [milk()],
  link = new EdgeServer().link,
  open = 'line-1',
}: Sheet = {}) {
  const { result } = renderHookOnDevice(() => useQuantityEditModal(), {
    seed,
    link,
  });
  if (open) {
    act(() => {
      result.current.openForItem(open);
    });
  }
  return result;
}

const sent = (server: EdgeServer) =>
  server.requestsFor(UpdateShoppingListItemDocument);

/** A save the server has received and not yet answered. */
async function saving(
  sheet: ReturnType<typeof openSheet>,
  server: EdgeServer,
  quantity: string,
  unitId: string | null,
) {
  act(() => {
    void sheet.current.save(quantity, unitId);
  });
  await server.receives(UpdateShoppingListItemDocument);
}

const saved = () =>
  new EdgeServer().answers(UpdateShoppingListItemDocument, {
    updateShoppingListItem: {
      __typename: 'UpdateShoppingListItemPayload',
      shoppingListItem: {
        id: 'line-1',
        version: 4,
        shoppingList: { id: 'list-1' },
        purchaseInfo: { isPurchased: false },
        unit: null,
        unitName: null,
        amount: null,
      },
      shoppingList: { id: 'list-1' },
    },
  });

const queued = () =>
  new EdgeServer().answers(UpdateShoppingListItemDocument, {
    updateShoppingListItem: null,
  });

/** A network the request fails on before it reaches the server. */
const unreachable = new ApolloLink(
  () =>
    new Observable(observer => {
      observer.error(new Error('network down'));
    }),
);

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getDeviceDecimalSeparator).mockReturnValue('.');
});

describe('the quantity sheet', () => {
  it('opens on the line as the device holds it, its unit the one offered', () => {
    const sheet = openSheet();

    expect(sheet.current.visible).toBe(true);
    expect(sheet.current.isLoading).toBe(false);
    expect(sheet.current.selectedItem).toEqual({
      id: 'line-1',
      itemName: 'Milk',
      quantity: 2,
      unitName: 'gal',
      unitId: 'unit-gal',
      category: 'Dairy',
      itemUnits: [
        {
          id: 'unit-gal',
          unit: expect.objectContaining({ symbol: 'gal' }),
          isDefault: true,
          isPreferred: true,
        },
      ],
    });
  });

  it('opens on nothing for a line the device does not hold', () => {
    const sheet = openSheet({ open: 'line-9' });

    expect(sheet.current.visible).toBe(false);
    expect(sheet.current.selectedItem).toBeNull();
  });

  it.each([
    ['no quantity, as none', { quantity: null }, { quantity: 0 }],
    ['no name, as an item', { name: '' }, { itemName: t('labels.item') }],
    [
      'no unit, by the name typed, offering none',
      { unit: undefined, unitName: 'kilogram' },
      { unitName: 'kilogram', unitId: null, itemUnits: [] },
    ],
  ])('opens a line with %s', (_, line, opened) => {
    const sheet = openSheet({ seed: [milk(line)] });

    expect(sheet.current.selectedItem).toMatchObject(opened);
  });

  it('closes', () => {
    const sheet = openSheet();

    act(() => {
      sheet.current.close();
    });

    expect(sheet.current.visible).toBe(false);
    expect(sheet.current.selectedItem).toBeNull();
  });
});

describe('saving a quantity', () => {
  it.each([
    [
      'in the unit picked',
      '5',
      'unit-gal',
      { quantity: '5', unit: { id: 'unit-gal' } },
    ],
    // An omitted unit is left as it is; a null one would clear it.
    [
      'leaving the unit alone when none is picked',
      '5',
      null,
      { quantity: '5' },
    ],
    [
      'with a comma decimal made a point',
      '1,5',
      'unit-gal',
      { quantity: '1.5', unit: { id: 'unit-gal' } },
    ],
    [
      'with a mixed number as typed',
      '2 1/3',
      'unit-gal',
      { quantity: '2 1/3', unit: { id: 'unit-gal' } },
    ],
  ])('sends it %s, at the line’s version', async (_, typed, unitId, input) => {
    const server = new EdgeServer();
    await saving(openSheet({ link: server.link }), server, typed, unitId);

    expect(sent(server)).toEqual([
      {
        input: {
          idempotencyKey: expect.any(String),
          id: 'line-1',
          version: 3,
          ...input,
        },
      },
    ]);
  });

  it.each([
    ['saved', saved],
    ['queued', queued],
  ])('closes once %s, saying nothing, and records it', async (_, answer) => {
    const sheet = openSheet({ link: answer().link });

    await act(async () => {
      await sheet.current.save('5', null);
    });

    expect(sheet.current.visible).toBe(false);
    expect(sheet.current.selectedItem).toBeNull();
    expect(sheet.current.isLoading).toBe(false);
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(Telemetry.trackEvent).toHaveBeenCalledWith(
      'shopping_item_quantity_updated',
      { item_id: 'line-1', quantity: '5' },
    );
  });

  // A comma device turns `1,125` into `1.125`, and a second pass would read
  // that point as grouping: the line would hold a thousand-fold.
  it('shows what was typed at once, and says it is saving while it waits', async () => {
    jest.mocked(getDeviceDecimalSeparator).mockReturnValue(',');
    const server = new EdgeServer();
    const sheet = openSheet({ link: server.link });
    await saving(sheet, server, '1,125', 'unit-gal');

    expect(sheet.current.selectedItem?.quantity).toBeCloseTo(1.125, 3);
    expect(sheet.current.isLoading).toBe(true);
  });

  it('stays open on a refusal, saying why in its own words, and puts the quantity back', async () => {
    const server = new EdgeServer().answers(UpdateShoppingListItemDocument, {
      updateShoppingListItem: {
        __typename: 'ValidationError',
        code: 'VALIDATION_FAILED',
        message: 'Invalid fraction format',
        issues: [{ path: 'quantity' }],
      },
    });
    const sheet = openSheet({ link: server.link });

    await act(async () => {
      await sheet.current.save('5', null);
    });

    expect(sheet.current.visible).toBe(true);
    expect(alertService.alert).toHaveBeenCalledTimes(1);
    expect(alertService.alert).toHaveBeenCalledWith(
      t('labels.error'),
      t('errors.field.quantity'),
    );
    expect(sheet.current.selectedItem?.quantity).toBe(2);
  });

  it('stays open when it cannot be sent, saying so once', async () => {
    const sheet = openSheet({ link: unreachable });

    await act(async () => {
      await sheet.current.save('5', null);
    });

    expect(sheet.current.visible).toBe(true);
    expect(alertService.alert).toHaveBeenCalledTimes(1);
    expect(alertService.alert).toHaveBeenCalledWith(
      t('labels.error'),
      t('errors.adjustQuantityFailed'),
    );
  });

  it('sends nothing with no line open', async () => {
    const server = new EdgeServer();
    const sheet = openSheet({ link: server.link, open: null });

    await act(async () => {
      await sheet.current.save('5', null);
    });

    expect(sent(server)).toEqual([]);
  });
});

// The sheet opens on what the row shows, and saves what is typed in that unit.
describe('a line the reader sees in another unit', () => {
  /** A 2 lb line, which a metric reader sees as 0.91 kg. */
  const twoPounds = (readsIn: ReadingSystem, server = new EdgeServer()) =>
    openSheet({
      link: server.link,
      seed: [
        anAccount({ readsIn }),
        milk({
          name: 'Beef',
          unit: 'lb',
          unitName: 'lb',
          amount: {
            value: 2,
            unit: 'lb',
            type: 'WEIGHT',
            metric: { value: 0.91, unit: 'kg' },
          },
        }),
      ],
    });

  it('opens on the reading a metric reader sees', () => {
    const sheet = twoPounds('METRIC');

    expect(sheet.current.selectedItem).toMatchObject({
      quantity: 0.91,
      unitName: 'kg',
      unitId: 'unit-kg',
      itemUnits: [
        expect.objectContaining({
          id: 'unit-kg',
          unit: expect.objectContaining({ symbol: 'kg' }),
        }),
      ],
    });
  });

  // Written ahead, 1 would read "1 lb" until the server answers.
  it.each<[string, ReadingSystem, string, string, number]>([
    [
      'in another unit only once the server answers',
      'METRIC',
      '1',
      'unit-kg',
      0.91,
    ],
    ['in its own unit at once', 'IMPERIAL', '3', 'unit-lb', 3],
  ])('shows a figure %s', async (_, readsIn, typed, unitId, shown) => {
    const server = new EdgeServer();
    const sheet = twoPounds(readsIn, server);
    await saving(sheet, server, typed, unitId);

    expect(sheet.current.selectedItem?.quantity).toBe(shown);
  });
});
