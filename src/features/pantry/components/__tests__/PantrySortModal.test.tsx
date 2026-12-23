import React from 'react';
import { render, screen, userEvent } from '@testing-library/react-native';
import { translateIn } from '#i18n';
import {
  PantrySortDirection,
  PantrySortOption,
} from '#features/pantry/domain/pantrySort';
import { PantrySortModal } from '../PantrySortModal';

const t = translateIn('pantry');

const onSelect = jest.fn();
const onSelectDirection = jest.fn();

const renderSort = (
  sortOption: PantrySortOption,
  sortDirection: PantrySortDirection,
) =>
  render(
    <PantrySortModal
      visible
      sortOption={sortOption}
      sortDirection={sortDirection}
      onSelect={onSelect}
      onSelectDirection={onSelectDirection}
      onClose={jest.fn()}
    />,
  );

const radio = (name: string) => screen.getByRole('radio', { name });

describe('PantrySortModal', () => {
  beforeEach(() => jest.clearAllMocks());

  it('lists each way to sort the pantry, the current one checked', async () => {
    renderSort(PantrySortOption.RECENT, PantrySortDirection.DESC);

    expect(screen.getByText(t('pantrySort.title'))).toBeVisible();
    for (const label of [
      t('pantrySort.sortName'),
      t('pantrySort.sortExpiryDate'),
      t('labels.quantity'),
    ]) {
      expect(radio(label)).not.toBeChecked();
    }
    expect(radio(t('pantrySort.sortRecentlyAdded'))).toBeChecked();

    await userEvent.setup().press(radio(t('labels.quantity')));
    expect(onSelect).toHaveBeenCalledWith(PantrySortOption.QUANTITY);
  });

  it('names each direction for the field, and offers the other one', async () => {
    renderSort(PantrySortOption.NAME, PantrySortDirection.ASC);

    expect(radio(t('pantrySort.nameAsc'))).toBeChecked();
    expect(radio(t('pantrySort.nameDesc'))).not.toBeChecked();

    await userEvent.setup().press(radio(t('pantrySort.nameDesc')));
    expect(onSelectDirection).toHaveBeenCalledWith(PantrySortDirection.DESC);
    expect(onSelect).not.toHaveBeenCalled();
  });
});
