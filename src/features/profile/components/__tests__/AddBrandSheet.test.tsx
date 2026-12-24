import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { translateIn } from '#i18n';
import { useStore } from '#store';
import { SearchBrandsDocument } from '#operations/item/item.generated';
import { AUTOCOMPLETE_QUIET_MS } from '#features/catalog/hooks/useAutocompleteSearch';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { AddBrandSheet, BRAND_FIELD_QUIET_MS } from '../AddBrandSheet';

const t = translateIn('profile');

/** A catalog whose every brand search finds ChipCo and SodaCo. */
const catalog = () =>
  new EdgeServer().answers(SearchBrandsDocument, {
    brandsConnection: {
      edges: [
        { node: { __typename: 'Brand', id: 'b-chips', name: 'ChipCo' } },
        { node: { __typename: 'Brand', id: 'b-soda', name: 'SodaCo' } },
      ],
    },
  });

/** The sheet for a list that already holds SodaCo. */
const renderSheet = (onPick = jest.fn().mockResolvedValue(true)) => {
  const onDismiss = jest.fn();
  const server = catalog();
  renderOnDevice(
    <AddBrandSheet
      visible
      listName="Avoid"
      heldBrandIds={new Set(['b-soda'])}
      onDismiss={onDismiss}
      onPick={onPick}
    />,
    { link: server.link },
  );
  return { onPick, onDismiss, server };
};

const type = (term: string) => {
  fireEvent.changeText(
    screen.getByPlaceholderText(t('brandLists.searchBrands')),
    term,
  );
};

/**
 * Types a term, steps the field's pause and then the search's own, and waits
 * for the search to answer.
 */
const search = async (server: EdgeServer, term: string) => {
  type(term);
  await act(() => jest.advanceTimersByTimeAsync(BRAND_FIELD_QUIET_MS));
  await act(() => jest.advanceTimersByTimeAsync(AUTOCOMPLETE_QUIET_MS));
  await server.requested(SearchBrandsDocument);
  await server.answered(SearchBrandsDocument);
};

/** Picks ChipCo, and waits for the add the sheet hands it to settle. */
const pickChipCo = async (onPick: jest.Mock) => {
  fireEvent.press(
    screen.getByLabelText(t('labels.addNamed', { name: 'ChipCo' })),
  );
  await act(async () => {
    await onPick.mock.results.at(-1)?.value;
  });
};

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
  useStore.setState({ isOnline: true, apiReachable: null });
});

describe('AddBrandSheet', () => {
  it('says a wider search needs a connection when nothing held matches offline', async () => {
    useStore.setState({ isOnline: false, apiReachable: null });
    const { server } = renderSheet();

    type('kale');
    // Offline nothing is sent: the bar reports the term after its pause.
    await act(() => jest.advanceTimersByTimeAsync(BRAND_FIELD_QUIET_MS));

    expect(
      screen.getByText(t('empty.noHeldMatchFor', { query: 'kale' })),
    ).toBeTruthy();
    expect(
      screen.queryByText(t('empty.noResultsFor', { query: 'kale' })),
    ).toBeNull();
    expect(server.received).toEqual([]);
  });

  it('lists brands only once the user searches, leaving out ones the list holds', async () => {
    const { server } = renderSheet();
    expect(screen.queryByText('ChipCo')).toBeNull();

    await search(server, 'co');

    expect(screen.getByText('ChipCo')).toBeTruthy();
    expect(screen.queryByText('SodaCo')).toBeNull();
  });

  it('adds the brand picked with the note typed, then closes', async () => {
    const { onPick, onDismiss, server } = renderSheet();
    await search(server, 'chip');

    fireEvent.changeText(
      screen.getByPlaceholderText(t('brandLists.notePlaceholder')),
      ' too salty ',
    );
    await pickChipCo(onPick);

    expect(onDismiss).toHaveBeenCalled();
    expect(onPick).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'b-chips', name: 'ChipCo' }),
      'too salty',
    );
  });

  it('stays open when the add is refused', async () => {
    const { onPick, onDismiss, server } = renderSheet(
      jest.fn().mockResolvedValue(false),
    );
    await search(server, 'chip');

    await pickChipCo(onPick);

    expect(onPick).toHaveBeenCalled();
    expect(onDismiss).not.toHaveBeenCalled();
  });
});
