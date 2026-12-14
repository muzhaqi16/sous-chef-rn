import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import { t } from '#i18n';
import { useStore } from '#store';
import { SearchBrandsDocument } from '#operations/item/item.generated';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { drainTimers } from '#/test-utils/drainTimers';
import { AddBrandSheet } from '../AddBrandSheet';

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
  renderOnDevice(
    <AddBrandSheet
      visible
      listName="Avoid"
      heldBrandIds={new Set(['b-soda'])}
      onDismiss={onDismiss}
      onPick={onPick}
    />,
    { link: catalog().link },
  );
  return { onPick, onDismiss };
};

const search = async (term: string) => {
  fireEvent.changeText(
    screen.getByPlaceholderText(t('brandLists.searchBrands')),
    term,
  );
  await drainTimers();
};

const pickChipCo = async () => {
  fireEvent.press(
    screen.getByLabelText(t('labels.addNamed', { name: 'ChipCo' })),
  );
  await drainTimers();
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
    renderSheet();

    await search('kale');

    expect(
      screen.getByText(t('empty.noHeldMatchFor', { query: 'kale' })),
    ).toBeTruthy();
    expect(
      screen.queryByText(t('empty.noResultsFor', { query: 'kale' })),
    ).toBeNull();
  });

  it('lists brands only once the user searches, leaving out ones the list holds', async () => {
    renderSheet();
    expect(screen.queryByText('ChipCo')).toBeNull();

    await search('co');

    expect(screen.getByText('ChipCo')).toBeTruthy();
    expect(screen.queryByText('SodaCo')).toBeNull();
  });

  it('adds the brand picked with the note typed, then closes', async () => {
    const { onPick, onDismiss } = renderSheet();
    await search('chip');

    fireEvent.changeText(
      screen.getByPlaceholderText(t('brandLists.notePlaceholder')),
      ' too salty ',
    );
    await pickChipCo();

    expect(onDismiss).toHaveBeenCalled();
    expect(onPick).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'b-chips', name: 'ChipCo' }),
      'too salty',
    );
  });

  it('stays open when the add is refused', async () => {
    const { onPick, onDismiss } = renderSheet(
      jest.fn().mockResolvedValue(false),
    );
    await search('chip');

    await pickChipCo();

    expect(onPick).toHaveBeenCalled();
    expect(onDismiss).not.toHaveBeenCalled();
  });
});
