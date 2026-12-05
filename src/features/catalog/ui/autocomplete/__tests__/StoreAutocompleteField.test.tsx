import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import { CreateOutcome } from '#graphql/generated/schemaTypes';
import {
  inputOf,
  recordMock,
  renderWithApollo,
  type MockDataFor,
  type RecordedMock,
} from '#/test-utils/apolloMockProvider';
import { drainTimers } from '#/test-utils/drainTimers';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { landStores, storeRow } from '#/test-utils/fixtures/storeFixtures';
import { SearchStoresDocument } from '#operations/store/store.generated';
import { useStore } from '#store';
import { CreateStoreDocument } from '#features/catalog/hooks/useCreateStore.generated';
import { useStandardBottomSheet } from '#hooks/ui/useStandardBottomSheet';
import { StoreAutocompleteField } from '../StoreAutocompleteField';

jest.mock('#services/errorService');
// Spied, not replaced: the picker's `visible` is what the person sees, and the
// gorhom mock renders the sheet's content whether it is presented or not.
jest.mock('#hooks/ui/useStandardBottomSheet', () => {
  const actual = jest.requireActual<
    typeof import('#hooks/ui/useStandardBottomSheet')
  >('#hooks/ui/useStandardBottomSheet');
  return {
    ...actual,
    useStandardBottomSheet: jest.fn(actual.useStandardBottomSheet),
  };
});

const pickerVisible = () =>
  jest.mocked(useStandardBottomSheet).mock.calls.at(-1)?.[0].visible;

const found = (
  ...names: string[]
): MockDataFor<typeof SearchStoresDocument> => ({
  stores: {
    edges: names.map((name, index) => ({
      node: { id: `store-${index}`, name, address: null },
    })),
    totalCount: names.length,
  },
});

/** Answers the store search for `term` only; a `held` one, never. */
const searchFor = (
  term: string,
  stores: MockDataFor<typeof SearchStoresDocument>,
  { held = false }: { held?: boolean } = {},
): RecordedMock =>
  recordMock(SearchStoresDocument, {
    data: stores,
    held,
    match: vars => vars.search === term,
  });

const created = recordMock(CreateStoreDocument, {
  dataFor: (vars): MockDataFor<typeof CreateStoreDocument> => ({
    createStore: {
      __typename: 'CreateStorePayload',
      outcome: CreateOutcome.Created,
      store: {
        id: String(inputOf(vars).id),
        name: String(inputOf(vars).name),
        address: null,
      },
    },
  }),
});

function renderField(variant: 'inline' | 'modal', ...searches: RecordedMock[]) {
  const onChangeText = jest.fn();
  const onStoreSelected = jest.fn();
  renderWithApollo(
    <StoreAutocompleteField
      variant={variant}
      value=""
      onChangeText={onChangeText}
      onStoreSelected={onStoreSelected}
      testID="store-field"
    />,
    { operationMocks: [...searches.map(s => s.mock), created.mock] },
  );
  return { onChangeText, onStoreSelected };
}

async function expectAddedAndPicked(
  name: string,
  { onChangeText, onStoreSelected }: ReturnType<typeof renderField>,
) {
  await drainTimers();
  expect(created.fired).toHaveLength(1);
  const [create] = created.fired;
  const id = String(inputOf(create ?? {}).id);
  expect(create).toEqual({ input: { id, name } });
  await drainTimers();
  expect(onStoreSelected).toHaveBeenLastCalledWith(id, name);
  expect(onChangeText).toHaveBeenLastCalledWith(name);
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
  dropReplicaForSeeds();
});

beforeEach(() => {
  created.fired.length = 0;
  useStore.setState({ isOnline: true });
  openReplicaForSeeds();
});

describe('StoreAutocompleteField', () => {
  it('offers a name no store has, adds it as the pick and closes', async () => {
    // A blank term lists the held stores, so a list left open shows this one.
    landStores({
      stores: [storeRow({ id: 'label-1', name: 'Corner Grocer' })],
    });
    const field = renderField('inline', searchFor('East End', found()));

    fireEvent.changeText(screen.getByTestId('store-field'), 'East End');
    await drainTimers();
    fireEvent.press(screen.getByText('Add East End'));

    await expectAddedAndPicked('East End', field);
    expect(screen.queryByText('Corner Grocer')).toBeNull();
  });

  // The inline list shows 6 rows; the offer sits outside that cut.
  it('offers the name past a full list of similar stores', async () => {
    const field = renderField(
      'inline',
      searchFor(
        'Fresh Market',
        found(
          'Fresh Market East',
          'Fresh Market West',
          'Fresh Market North',
          'Fresh Market South',
          'Fresh Market Plaza',
          'Fresh Market Downtown',
          'Fresh Market Uptown',
          'Fresh Market Express',
        ),
      ),
    );

    fireEvent.changeText(screen.getByTestId('store-field'), 'Fresh Market');
    await drainTimers();
    expect(screen.getByText('Fresh Market East')).toBeTruthy();
    expect(screen.queryByText('Fresh Market Express')).toBeNull();
    fireEvent.press(screen.getByText('Add Fresh Market'));

    await expectAddedAndPicked('Fresh Market', field);
  });

  it('offers no new store when one of that name is listed', async () => {
    renderField('inline', searchFor('east end', found('East End')));

    fireEvent.changeText(screen.getByTestId('store-field'), 'east end');

    await drainTimers();
    expect(screen.getByText('East End')).toBeTruthy();
    expect(screen.queryByText(/^Add /)).toBeNull();
  });

  // A store with no address is its own label beside a branch of that name.
  it('offers the name when only a branch of that name is listed', async () => {
    const branch: MockDataFor<typeof SearchStoresDocument> = {
      stores: {
        edges: [
          { node: { id: 'store-0', name: 'Kroger', address: '7516 Meade St' } },
        ],
        totalCount: 1,
      },
    };
    const field = renderField('inline', searchFor('Kroger', branch));

    fireEvent.changeText(screen.getByTestId('store-field'), 'Kroger');
    await drainTimers();
    fireEvent.press(screen.getByText('Add Kroger'));

    await expectAddedAndPicked('Kroger', field);
  });

  it('tells branches apart by address, else by store number', async () => {
    const branches: MockDataFor<typeof SearchStoresDocument> = {
      stores: {
        edges: [
          {
            node: {
              id: 'store-0',
              name: 'Giant Eagle',
              address: '7516 Meade St',
              storeNumber: '12',
            },
          },
          {
            node: {
              id: 'store-1',
              name: 'Giant Eagle',
              address: null,
              storeNumber: '1234',
            },
          },
        ],
        totalCount: 2,
      },
    };
    renderField('inline', searchFor('Giant Eagle', branches));

    fireEvent.changeText(screen.getByTestId('store-field'), 'Giant Eagle');

    await drainTimers();
    expect(screen.getByText('7516 Meade St')).toBeTruthy();
    expect(screen.getByText('Store #1234')).toBeTruthy();
  });

  it('asks for more letters only until two are typed', async () => {
    renderField('modal', searchFor('Corner Shop', found()));

    fireEvent.changeText(screen.getByTestId('store-field'), 'Corner Shop');

    await drainTimers();
    expect(screen.getByText('Add Corner Shop')).toBeTruthy();
    expect(
      screen.queryByText('Type at least 2 characters to search'),
    ).toBeNull();
  });

  it('offers nothing while the search for the typed name runs', async () => {
    const running = searchFor('East End', found(), { held: true });
    renderField('inline', searchFor('Ea', found('Eastgate')), running);
    const input = screen.getByTestId('store-field');

    fireEvent.changeText(input, 'Ea');
    await drainTimers();
    expect(screen.getByText('Eastgate')).toBeTruthy();
    fireEvent.changeText(input, 'East End');
    await drainTimers();
    expect(running.fired).toHaveLength(1);

    // The held rows stay while the new search runs, with no offer under them.
    expect(screen.getByText('Eastgate')).toBeTruthy();
    expect(screen.queryByText(/^Add /)).toBeNull();
  });

  it('opens the picker on the offer alone, and closes it on the add', async () => {
    const field = renderField('modal', searchFor('East End', found()));

    fireEvent.changeText(screen.getByTestId('store-field'), 'East End');
    await drainTimers();
    const offer = screen.getByText('Add East End');
    expect(pickerVisible()).toBe(true);
    fireEvent.press(offer);

    await expectAddedAndPicked('East End', field);
    expect(pickerVisible()).toBe(false);
  });
});
