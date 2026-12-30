import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import { translateIn } from '#i18n';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { useStore } from '#store';
import { PantryEmptyState } from '../PantryEmptyState';
import type { PantryEmptyStateProps } from '../pantryDisplay/types';

const t = translateIn('pantry');

const renderEmpty = (state: Partial<PantryEmptyStateProps>) =>
  renderOnDevice(
    <PantryEmptyState
      showSkeletons={false}
      searchQuery=""
      itemCount={0}
      locationFilter="all"
      tabs={[]}
      overallItemCount={0}
      foodsOutCount={0}
      onCreatePantry={jest.fn()}
      {...state}
    />,
  );

describe('PantryEmptyState offline', () => {
  beforeEach(() => {
    useStore.setState({ isOnline: false, apiReachable: null });
  });

  afterEach(() => {
    useStore.setState({ isOnline: true, apiReachable: null });
  });

  // The device holds every stack of the pantry, so a miss offline is an answer.
  it('says no results for a search nothing held matches', () => {
    renderOnDevice(
      <PantryEmptyState
        showSkeletons={false}
        searchQuery="kale"
        itemCount={0}
        locationFilter="all"
        tabs={[]}
        overallItemCount={3}
        foodsOutCount={0}
      />,
    );

    expect(
      screen.getByText(t('empty.noResultsFor', { query: 'kale' })),
    ).toBeTruthy();
  });
});

describe('PantryEmptyState', () => {
  it('invites creating a pantry when the home has none', () => {
    renderEmpty({ noPantries: true, pantriesHidden: false });

    expect(screen.getByText(t('pantryScreen.noPantriesTitle'))).toBeTruthy();
    expect(screen.getByText(t('pantryScreen.noPantriesAction'))).toBeTruthy();
  });

  // The API lists no pantry to a member whose pantry view is off: the home
  // has them, so offering to create one would mislead.
  it('says the pantries are hidden rather than offering to create one', () => {
    renderEmpty({ noPantries: true, pantriesHidden: true });

    expect(
      screen.getByText(t('pantryScreen.pantriesHiddenTitle')),
    ).toBeTruthy();
    expect(screen.queryByText(t('pantryScreen.noPantriesAction'))).toBeNull();
  });

  it('says how many foods have run out of a pantry with none left, and leads to them', () => {
    const onShowOutOfStock = jest.fn();
    renderEmpty({ foodsOutCount: 12, onShowOutOfStock });

    expect(screen.getByText(t('pantryScreen.allOutTitle'))).toBeTruthy();
    expect(
      screen.getByText(t('pantryScreen.allOutDescription', { count: 12 })),
    ).toBeTruthy();
    expect(screen.queryByText(t('empty.noPantryItems'))).toBeNull();

    fireEvent.press(screen.getByText(t('pantryScreen.showOutOfStock')));
    expect(onShowOutOfStock).toHaveBeenCalled();
  });

  it('invites the first item to a pantry that never had any', () => {
    renderEmpty({});

    expect(screen.getByText(t('empty.noPantryItems'))).toBeTruthy();
    expect(screen.queryByText(t('pantryScreen.allOutTitle'))).toBeNull();
  });
});
