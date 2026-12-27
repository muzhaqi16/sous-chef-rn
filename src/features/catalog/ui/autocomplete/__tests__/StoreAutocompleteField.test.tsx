import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { aStore, aUsualStore } from '#/test-utils/builders/store';
import { useStore } from '#store';
import { SearchStoresDocument } from '#operations/store/store.generated';
import { CreateStoreDocument } from '#features/catalog/hooks/useCreateStore.generated';
import { catalogTestIDs } from '#features/catalog/testIDs';
import { StoreAutocompleteField } from '../StoreAutocompleteField';

interface Found {
  name: string;
  address?: string | null;
  storeNumber?: string | null;
}

/**
 * The API: the store search answers each term `found` names, and holds a
 * `held` one; a create makes the store it was sent, under the id it minted.
 */
const api = (
  found: Readonly<Record<string, readonly Found[]>>,
  held?: string,
) => {
  const server = new EdgeServer()
    .answersFrom(SearchStoresDocument, ({ search }) => {
      const stores = typeof search === 'string' ? found[search] ?? [] : [];
      return {
        storesConnection: {
          edges: stores.map(
            ({ name, address = null, storeNumber = null }, index) => ({
              node: { id: `store-${index}`, name, address, storeNumber },
            }),
          ),
          totalCount: stores.length,
        },
      };
    })
    .answersFrom(CreateStoreDocument, ({ input }) => ({
      createStore: {
        __typename: 'CreateStorePayload',
        outcome: 'CREATED',
        store: {
          id: String(Object(input).id),
          name: String(Object(input).name),
          address: null,
        },
      },
    }));
  return held
    ? server.holds(SearchStoresDocument, {
        when: ({ search }) => search === held,
      })
    : server;
};

const FIELD = 'store-field';

function renderField(
  variant: 'inline' | 'modal',
  server: EdgeServer,
  seed = [aStore({ id: 'label-1', name: 'Corner Grocer' })],
  { opensOnFocus = false, value = '' } = {},
) {
  const onChangeText = jest.fn();
  const onStoreSelected = jest.fn();
  renderOnDevice(
    <StoreAutocompleteField
      variant={variant}
      opensOnFocus={opensOnFocus}
      value={value}
      onChangeText={onChangeText}
      onStoreSelected={onStoreSelected}
      testID={FIELD}
    />,
    { seed, link: server.link },
  );
  return { onChangeText, onStoreSelected };
}

/** Types `term`, and waits for its search to be sent and answered. */
async function typeAndSearch(server: EdgeServer, term: string, nth = 1) {
  fireEvent.changeText(screen.getByTestId(FIELD), term);
  await server.requested(SearchStoresDocument, nth);
  await server.answered(SearchStoresDocument, nth);
}

/** Taps the offer of `name`, and waits for the store it makes. */
async function addOffered(server: EdgeServer, name: string) {
  fireEvent.press(screen.getByText(`Add ${name}`));
  await server.answered(CreateStoreDocument);
  await act(async () => undefined);
}

function expectAddedAndPicked(
  server: EdgeServer,
  name: string,
  { onChangeText, onStoreSelected }: ReturnType<typeof renderField>,
) {
  const [create] = server.requestsFor(CreateStoreDocument);
  const id = String(Object(create?.input).id);
  expect(server.requestsFor(CreateStoreDocument)).toEqual([
    { input: { id, name } },
  ]);
  expect(onStoreSelected).toHaveBeenLastCalledWith(id, name);
  expect(onChangeText).toHaveBeenLastCalledWith(name);
}

const pickerShown = () =>
  screen.queryByTestId(catalogTestIDs.autocompleteSearch(FIELD)) !== null;

afterEach(() => {
  useStore.setState({ isOnline: true, apiReachable: null });
});

describe('StoreAutocompleteField', () => {
  it.each([
    ['online', true],
    ['offline', false],
  ])(
    '%s, opens on the usual stores first, with nothing typed',
    (_when, isOnline) => {
      useStore.setState({ isOnline, apiReachable: null });
      const server = api({});
      const field = renderField(
        'modal',
        server,
        [
          anAccount({ id: 'user-1' }),
          aHome({ id: 'home-1' }),
          aStore({ id: 'label-1', name: 'Corner Grocer' }),
          aUsualStore({ store: { id: 'usual-1', name: 'Giant Eagle' } }),
          // Kept as any of its stores, which the field can't take as one store.
          aUsualStore({ chain: { id: 'chain-1', name: 'ALDI' } }),
        ],
        { opensOnFocus: true, value: 'ALDI' },
      );

      fireEvent(screen.getByTestId(FIELD), 'focus');

      expect(
        screen.getByTestId(catalogTestIDs.autocompleteSearch(FIELD)),
      ).toHaveDisplayValue('');
      expect(
        screen
          .getAllByText(/^(Giant Eagle|Corner Grocer|ALDI)$/)
          .map(row => row.props.children),
      ).toEqual(['Giant Eagle', 'Corner Grocer']);
      expect(server.requestsFor(SearchStoresDocument)).toEqual([]);

      fireEvent.press(screen.getByText('Giant Eagle'));

      expect(field.onStoreSelected).toHaveBeenLastCalledWith(
        'usual-1',
        'Giant Eagle',
      );
      expect(pickerShown()).toBe(false);
    },
  );

  it('offers a name no store has, adds it as the pick and closes', async () => {
    // A blank term lists the held stores, so a list left open shows this one.
    const server = api({ 'East End': [] });
    const field = renderField('inline', server);

    await typeAndSearch(server, 'East End');
    await addOffered(server, 'East End');

    expectAddedAndPicked(server, 'East End', field);
    expect(screen.queryByText('Corner Grocer')).toBeNull();
  });

  // The inline list shows 6 rows; the offer sits outside that cut.
  it('offers the name past a full list of similar stores', async () => {
    const server = api({
      'Fresh Market': [
        'East',
        'West',
        'North',
        'South',
        'Plaza',
        'Downtown',
        'Uptown',
        'Express',
      ].map(branch => ({ name: `Fresh Market ${branch}` })),
    });
    const field = renderField('inline', server);

    await typeAndSearch(server, 'Fresh Market');
    expect(screen.getByText('Fresh Market East')).toBeTruthy();
    expect(screen.queryByText('Fresh Market Express')).toBeNull();
    await addOffered(server, 'Fresh Market');

    expectAddedAndPicked(server, 'Fresh Market', field);
  });

  it('offers no new store when one of that name is listed', async () => {
    const server = api({ 'east end': [{ name: 'East End' }] });
    renderField('inline', server);

    await typeAndSearch(server, 'east end');

    expect(screen.getByText('East End')).toBeTruthy();
    expect(screen.queryByText(/^Add /)).toBeNull();
  });

  // A store with no address is its own label beside a branch of that name.
  it('offers the name when only a branch of that name is listed', async () => {
    const server = api({
      Kroger: [{ name: 'Kroger', address: '7516 Meade St' }],
    });
    const field = renderField('inline', server);

    await typeAndSearch(server, 'Kroger');
    await addOffered(server, 'Kroger');

    expectAddedAndPicked(server, 'Kroger', field);
  });

  it('tells branches apart by address, else by store number', async () => {
    const server = api({
      'Giant Eagle': [
        { name: 'Giant Eagle', address: '7516 Meade St', storeNumber: '12' },
        { name: 'Giant Eagle', storeNumber: '1234' },
      ],
    });
    renderField('inline', server);

    await typeAndSearch(server, 'Giant Eagle');

    expect(screen.getByText('7516 Meade St')).toBeTruthy();
    expect(screen.getByText('Store #1234')).toBeTruthy();
  });

  it('asks for more letters only until two are typed', async () => {
    const server = api({ 'Corner Shop': [] });
    renderField('modal', server);

    await typeAndSearch(server, 'Corner Shop');

    expect(screen.getByText('Add Corner Shop')).toBeTruthy();
    expect(
      screen.queryByText('Type at least 2 characters to search'),
    ).toBeNull();
  });

  it('offers nothing while the search for the typed name runs', async () => {
    const server = api({ Ea: [{ name: 'Eastgate' }] }, 'East End');
    renderField('inline', server);

    await typeAndSearch(server, 'Ea');
    expect(screen.getByText('Eastgate')).toBeTruthy();
    fireEvent.changeText(screen.getByTestId(FIELD), 'East End');
    await server.requested(SearchStoresDocument, 2);
    await server.receives(SearchStoresDocument, 2);

    // The held rows stay while the new search runs, with no offer under them.
    expect(screen.getByText('Eastgate')).toBeTruthy();
    expect(screen.queryByText(/^Add /)).toBeNull();
  });

  // Its label is the household's row at once, so the next search finds it.
  it('offline, offers a typed name, and lists it as held once added', async () => {
    useStore.setState({ isOnline: false, apiReachable: null });
    // The create waits in the queue, unsent.
    const server = new EdgeServer().answers(CreateStoreDocument, {
      createStore: null,
    });
    const { onStoreSelected } = renderField('inline', server, [
      anAccount({ id: 'user-1' }),
      aHome({ id: 'home-1' }),
    ]);
    const picked = new Promise<void>(resolve => {
      onStoreSelected.mockImplementation((_id: unknown, name: unknown) => {
        if (name === 'East End') resolve();
      });
    });
    const field = screen.getByTestId(FIELD);

    fireEvent.changeText(field, 'East End');
    fireEvent.press(screen.getByText('Add East End'));
    await act(() => picked);
    fireEvent.changeText(field, 'East');

    expect(screen.getByText('East End')).toBeTruthy();
    expect(server.requestsFor(SearchStoresDocument)).toEqual([]);
  });

  it('opens the picker on the offer alone, and closes it on the add', async () => {
    const server = api({ 'East End': [] });
    const field = renderField('modal', server, []);

    expect(pickerShown()).toBe(false);
    await typeAndSearch(server, 'East End');
    expect(pickerShown()).toBe(true);
    await addOffered(server, 'East End');

    expectAddedAndPicked(server, 'East End', field);
    expect(pickerShown()).toBe(false);
  });
});
