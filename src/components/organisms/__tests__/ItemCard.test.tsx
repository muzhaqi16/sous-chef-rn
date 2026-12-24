import React from 'react';
import { useSharedValue } from 'react-native-reanimated';
import { render, screen } from '@testing-library/react-native';
import { t } from '#i18n';
import { ItemCard } from '../ItemCard';

describe('ItemCard', () => {
  const defaultProps = {
    id: 'item-1',
    title: 'Milk',
    subtitle: '2 gallons',
    onPress: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders title and subtitle', () => {
    render(<ItemCard {...defaultProps} />);
    expect(screen.getByText('Milk')).toBeTruthy();
    expect(screen.getByText('2 gallons')).toBeTruthy();
  });

  it('renders with testID', () => {
    render(<ItemCard {...defaultProps} testID="pantry-item-0" />);
    expect(screen.getByTestId('pantry-item-0')).toBeTruthy();
  });

  it('renders badge when provided', () => {
    render(
      <ItemCard
        {...defaultProps}
        badge={{ text: 'Expiring', variant: 'warning' }}
      />,
    );
    expect(screen.getByText('Expiring')).toBeTruthy();
  });

  const row = () => screen.getByRole('button', { name: 'Milk, 2 gallons' });

  it.each([
    ['edit', 'labels.edit', 'create-outline'],
    ['delete', 'labels.delete', 'trash-outline'],
  ] as const)(
    'offers its %s swipe action to a screen reader',
    (key, labelKey, icon) => {
      render(
        <ItemCard
          {...defaultProps}
          rightActions={[{ key, icon, label: t(labelKey), onPress: jest.fn() }]}
          testID="item"
        />,
      );

      expect(row()).toHaveProp('accessibilityActions', [
        { name: key, label: t(labelKey) },
      ]);
      expect(row()).toHaveProp('accessibilityHint', t('a11y.swipeForActions'));
    },
  );

  it('offers no swipe actions when it is given none', () => {
    render(<ItemCard {...defaultProps} testID="item" />);

    expect(row()).not.toHaveProp('accessibilityActions');
    expect(row()).toHaveProp('accessibilityHint', t('labels.tapToViewDetails'));
  });

  it('spins up no reanimated values on the lightweight (no-action) path', () => {
    // Non-interactive rows (e.g. recipe discovery) must NOT spin up per-row
    // reanimated shared values: only a swipeable row needs them.
    render(<ItemCard {...defaultProps} testID="item" />);
    expect(useSharedValue).not.toHaveBeenCalled();
  });

  it('renders right element when provided', () => {
    const { Text } = require('react-native');
    render(<ItemCard {...defaultProps} rightElement={<Text>Right</Text>} />);
    expect(screen.getByText('Milk')).toBeTruthy();
  });
});
