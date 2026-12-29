import React from 'react';
import { screen, userEvent } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { theReference } from '#/test-utils/builders/reference';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import type { UnitType } from '#domain/measure';
import type { ScannedItem } from '#features/barcode/domain/scannedItem';
import { barcodeTestIDs } from '#features/barcode/testIDs';
import { ProductDietaryAlertsDocument } from '#features/barcode/hooks/useProductDietaryAlerts.generated';
import { AddBrandToListDocument } from '#features/profile/hooks/useBrandLists.generated';
import { AddItemToShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import {
  DietaryAlertState,
  Intolerance,
  RestrictionSeverity,
} from '#graphql/generated/schemaTypes';
import { translateIn } from '#i18n';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { isRecord } from '#utils/isRecord';
import { SearchResults, type SearchResultsProps } from '../SearchResults';

const t = translateIn('barcode');

/** The counting units the device holds: a scan is counted in a piece. */
const COUNT: UnitType = 'COUNT';
const PIECE = { id: 'unit-pc', name: 'piece', symbol: 'pc', type: COUNT };
const CAN = { id: 'unit-can', name: 'can', symbol: 'can', type: COUNT };

const MILK: ScannedItem = {
  id: 'item-1',
  conceptIds: [],
  name: 'Organic Milk',
  upc: '123456',
  netWeight: 1,
  canEdit: false,
  canSuggest: true,
};

const PROPS: SearchResultsProps = {
  item: MILK,
  onScanAnother: jest.fn(),
  source: 'shoppingList',
  shoppingListId: 'list-1',
};

interface Visit {
  props?: Partial<SearchResultsProps>;
  server?: EdgeServer;
  seed?: Seed[];
}

/** The scan's card, over a device holding the list it adds to. */
function openResults({
  props = {},
  server = new EdgeServer(),
  seed = [aShoppingList({ id: 'list-1' }), theReference({ units: [PIECE] })],
}: Visit = {}) {
  const view = renderOnDevice(<SearchResults {...PROPS} {...props} />, {
    seed,
    link: server.link,
  });
  return { ...view, server };
}

const ADD = t('labels.addToShoppingList');

/** Presses the add, as the person does. */
const pressAdd = async () => {
  await userEvent.setup().press(screen.getByText(ADD));
};

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({ isOnline: true, apiReachable: true });
});

describe('a scan', () => {
  it('shows the product, and offers the add to the list it was made for', () => {
    openResults();

    expect(screen.getByText('Organic Milk')).toBeTruthy();
    expect(screen.getByText(ADD)).toBeTruthy();
  });

  // `scan/result` is deep-linkable, so a link can land here with nowhere to
  // add; what is scanned for a pantry is counted in its scan list.
  it.each([undefined, 'pantry'] as const)('offers no add from %s', source => {
    openResults({ props: { source, shoppingListId: undefined } });

    expect(screen.getByText('Organic Milk')).toBeTruthy();
    expect(screen.queryByText(ADD)).not.toBeOnTheScreen();
  });
});

describe('what the household avoids in it', () => {
  const avoided = (id: string, intolerance: Intolerance) => ({
    state: DietaryAlertState.Contains,
    membership: { id: 'member-home-1-u-sam' },
    restriction: {
      id,
      diet: null,
      intolerance,
      healthGoal: null,
      religiousDiet: null,
      item: null,
      severity: RestrictionSeverity.Allergy,
    },
  });

  it('is one mark on the product, whose pop-up says whom it concerns and what to take instead', async () => {
    const onOpenBarcode = jest.fn();
    const user = userEvent.setup();
    const { server } = openResults({
      props: { onOpenBarcode },
      server: new EdgeServer().answers(ProductDietaryAlertsDocument, {
        item: {
          id: MILK.id,
          dietaryAlerts: [
            avoided('r-peanut', Intolerance.Peanut),
            avoided('r-soy', Intolerance.Soy),
          ],
          dietaryAlternatives: [
            {
              id: 'oat-milk',
              name: 'Oat Milk',
              imageUrl: null,
              primaryUpc: '012345678905',
            },
          ],
        },
      }),
      seed: [
        anAccount({ id: 'user-1' }),
        aHome({ id: 'home-1', members: [{ userId: 'u-sam', name: 'Sam' }] }),
        aShoppingList({
          id: 'list-1',
          home: { id: 'home-1', name: 'Home' },
        }),
        theReference({ units: [PIECE] }),
      ],
    });
    await server.answered(ProductDietaryAlertsDocument);
    expect(screen.queryByText('Sam')).toBeNull();

    await user.press(
      screen.getByRole('button', {
        name: t('dietaryAlerts.andMore', {
          label: t('dietaryProfile.avoidSeverity.allergy'),
          count: 1,
        }),
      }),
    );
    expect(screen.getAllByText('Sam')).toHaveLength(2);

    await user.press(screen.getByText('Oat Milk'));
    expect(onOpenBarcode).toHaveBeenCalledWith('012345678905');
    expect(screen.queryByText('Sam')).toBeNull();
  });
});

describe('a list add', () => {
  const onTheList = () =>
    new EdgeServer().answers(AddItemToShoppingListDocument, {
      addItemsToShoppingList: {
        __typename: 'AddItemsToShoppingListPayload',
        results: [],
      },
    });

  it('offers that the food is gone when the pantry still holds some', async () => {
    const home = { id: 'home-1', name: 'Home' };
    const { server } = openResults({
      server: onTheList(),
      seed: [
        aHome({ ...home, pantries: ['pantry-1'] }),
        aPantry({
          id: 'pantry-1',
          homeId: home.id,
          selected: true,
          items: [aPantryItem({ id: 'stack-1', item: { id: MILK.id } })],
        }),
        aShoppingList({ id: 'list-1', home }),
        theReference({ units: [PIECE] }),
      ],
    });

    await pressAdd();
    await server.answered(AddItemToShoppingListDocument);

    expect(toastService.success).toHaveBeenCalledWith(
      t('addItemSheet.added', { name: MILK.name }),
      expect.objectContaining({
        action: expect.objectContaining({
          label: translateIn('pantry')('pantryScreen.stockCheckGone'),
        }),
      }),
    );
  });

  // The record carries the pack's brand and size to the line.
  it("names the record, and neither brand nor size of the scan's", async () => {
    const { server } = openResults({
      props: {
        item: {
          ...MILK,
          variationId: 'esm-1',
          brandId: 'brand-pack',
          brandName: 'Pack Brand',
          displayUnit: { id: 'unit-litre', name: 'litre', symbol: 'L' },
        },
      },
    });

    await pressAdd();
    await server.receives(AddItemToShoppingListDocument);

    const [sent] = server.requestsFor(AddItemToShoppingListDocument);
    const items = isRecord(sent?.input) ? sent.input.items : null;
    const [line] = Array.isArray(items) ? items : [];
    if (!isRecord(line)) throw new Error('no line was sent');
    expect(line.item).toEqual({ variationId: 'esm-1' });
    expect(line.brand).toBeUndefined();
    expect(line.netWeight).toBeUndefined();
  });

  // With no preferred unit the API counts the one: in the unit the item is
  // sold in, else a piece.
  it.each([
    [
      "names no amount for one with no preferred unit, the API's to count",
      MILK,
      undefined,
    ],
    [
      'names one of its preferred unit',
      { ...MILK, preferredUnit: CAN },
      { value: 1, unit: { id: CAN.id } },
    ],
  ])('adds it: %s', async (_name, item, quantity) => {
    const { server } = openResults({
      props: { item },
      server: onTheList(),
      seed: [
        aShoppingList({ id: 'list-1' }),
        theReference({ units: [PIECE, CAN] }),
      ],
    });

    await pressAdd();
    await server.receives(AddItemToShoppingListDocument);

    const [sent] = server.requestsFor(AddItemToShoppingListDocument);
    const items = isRecord(sent?.input) ? sent.input.items : null;
    const [line] = Array.isArray(items) ? items : [];
    if (!isRecord(line)) throw new Error('no line was sent');
    expect(line.quantity).toEqual(quantity);
  });

  it('moves on once added', async () => {
    const onScanAnother = jest.fn();
    const { server } = openResults({
      props: { onScanAnother },
      server: onTheList(),
    });

    await pressAdd();
    await server.answered(AddItemToShoppingListDocument);

    expect(onScanAnother).toHaveBeenCalledTimes(1);
  });
});

describe('the scanned brand', () => {
  it("is put on one of the person's lists", async () => {
    const { server } = openResults({
      props: {
        item: { ...MILK, brandId: 'brand-pack', brandName: 'Pack Brand' },
      },
      server: new EdgeServer().holds(AddBrandToListDocument),
      seed: [
        anAccount({ brandLists: [{ id: 'list-avoid', name: 'Avoid' }] }),
        theReference({ units: [PIECE] }),
      ],
    });
    const user = userEvent.setup();

    await user.press(screen.getByTestId(barcodeTestIDs.addBrandToList));
    await user.press(screen.getByText('Avoid'));
    await server.receives(AddBrandToListDocument);

    const [sent] = server.requestsFor(AddBrandToListDocument);
    expect(sent?.input).toMatchObject({
      brandListId: 'list-avoid',
      brandId: 'brand-pack',
    });
  });
});
