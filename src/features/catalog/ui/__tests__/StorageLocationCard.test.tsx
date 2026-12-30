'use no memo';
import React from 'react';
import { render, screen } from '@testing-library/react-native';
import type { StorageLocation } from '#entities/storageLocation/domain/storageLocation';
import { StorageLocationCard } from '#features/catalog/ui/StorageLocationCard';
import { translateIn } from '#i18n';

const t = translateIn('catalog');

const FRIDGE: StorageLocation = {
  id: 'loc-fridge',
  homeId: 'h1',
  name: 'Kitchen Fridge',
  type: 'REFRIGERATOR',
  isDefault: false,
  storageState: null,
  description: null,
  color: null,
  capacity: null,
  capacityUnitText: null,
  isClimateControlled: false,
  sortOrder: 0,
  parentLocation: null,
  parentName: null,
  itemCount: 12,
  runOutCount: 0,
};

const renderCard = (location: Partial<StorageLocation> = {}) =>
  render(
    <StorageLocationCard
      location={{ ...FRIDGE, ...location }}
      onEdit={jest.fn()}
      onDelete={jest.fn()}
      onSetDefault={jest.fn()}
    />,
  );

describe('StorageLocationCard', () => {
  const told: [string, Partial<StorageLocation>, string][] = [
    ['its type and items', {}, 'Refrigerator • 12 items'],
    ['a single item', { itemCount: 1 }, 'Refrigerator • 1 item'],
    [
      'its temperature and capacity',
      { storageState: 'FROZEN', capacity: 40, capacityUnitText: 'litres' },
      'Refrigerator • Frozen • 12 items / 40 litres',
    ],
    [
      'the location it is in',
      { parentLocation: { id: 'loc-kitchen' }, parentName: 'Kitchen' },
      'Inside Kitchen',
    ],
  ];

  it.each(told)('says %s', (_, location, details) => {
    renderCard(location);

    expect(screen.getByText('Kitchen Fridge')).toBeVisible();
    expect(screen.getByText(details)).toBeVisible();
  });

  it.each([
    ['is marked as the default', true],
    ['offers to become the default', false],
  ])('%s', (_, isDefault) => {
    renderCard({ isDefault });

    expect(screen.queryAllByText(t('labels.defaultBadge'))).toHaveLength(
      isDefault ? 1 : 0,
    );
    expect(screen.queryAllByLabelText(t('labels.setDefault'))).toHaveLength(
      isDefault ? 0 : 1,
    );
  });
});
