import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { t } from '#i18n';
import {
  PantrySortDirection,
  PantrySortOption,
} from '#features/pantry/domain/pantrySort';
import { PantrySortModal } from '../PantrySortModal';

describe('PantrySortModal', () => {
  it('lists each way to sort the pantry', () => {
    render(
      <PantrySortModal
        visible
        sortOption={PantrySortOption.RECENT}
        sortDirection={PantrySortDirection.DESC}
        onSelect={jest.fn()}
        onClose={jest.fn()}
      />,
    );

    expect(screen.getByText(t('pantrySort.title'))).toBeVisible();
    for (const label of [
      t('pantrySort.sortName'),
      t('pantrySort.sortExpiryDate'),
      t('labels.quantity'),
      t('pantrySort.sortRecentlyAdded'),
    ]) {
      expect(screen.getByText(label)).toBeVisible();
    }
  });
});
