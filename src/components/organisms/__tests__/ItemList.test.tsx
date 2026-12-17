import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { t } from '#i18n';
import { ItemList } from '../ItemList';

describe('ItemList', () => {
  const items = [
    { id: '1', title: 'Milk', subtitle: '2 gallons' },
    { id: '2', title: 'Eggs', subtitle: '12 count' },
    { id: '3', title: 'Bread', subtitle: '1 loaf' },
  ];

  const defaultProps = {
    items,
    onItemPress: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders list items', () => {
    render(<ItemList {...defaultProps} />);
    expect(screen.getByText('Milk')).toBeTruthy();
    expect(screen.getByText('Eggs')).toBeTruthy();
    expect(screen.getByText('Bread')).toBeTruthy();
  });

  it('renders empty state when items is empty and emptyState provided', () => {
    render(
      <ItemList
        items={[]}
        onItemPress={jest.fn()}
        emptyState={{
          icon: 'cube-outline',
          title: 'No items',
          description: 'Add some items to get started',
        }}
      />,
    );
    expect(screen.getByText('No items')).toBeTruthy();
    expect(screen.getByText('Add some items to get started')).toBeTruthy();
  });

  it('heads a section above the row that starts it, and only there', () => {
    render(
      <ItemList
        items={[
          { ...items[0]!, sectionTitle: 'To add' },
          items[1]!,
          { ...items[2]!, sectionTitle: 'Not added' },
        ]}
        onItemPress={jest.fn()}
      />,
    );
    expect(screen.getAllByText(/^(To add|Not added)$/)).toHaveLength(2);
    expect(screen.getByText('Not added')).toBeTruthy();
  });

  it('renders items with testID prefix', () => {
    render(<ItemList {...defaultProps} testIDPrefix="pantry" />);
    expect(screen.getByTestId('pantry-0')).toBeTruthy();
    expect(screen.getByTestId('pantry-1')).toBeTruthy();
    expect(screen.getByTestId('pantry-2')).toBeTruthy();
  });

  it('renders ListHeaderComponent as element', () => {
    const { Text } = require('react-native');
    render(
      <ItemList
        {...defaultProps}
        ListHeaderComponent={<Text>Header Content</Text>}
      />,
    );
    expect(screen.getByText('Header Content')).toBeTruthy();
  });

  it('renders ListHeaderComponent with empty state', () => {
    const { Text } = require('react-native');
    render(
      <ItemList
        items={[]}
        onItemPress={jest.fn()}
        ListHeaderComponent={<Text>Search Bar</Text>}
        emptyState={{
          icon: 'cube-outline',
          title: 'Empty',
        }}
      />,
    );
    expect(screen.getByText('Search Bar')).toBeTruthy();
    expect(screen.getByText('Empty')).toBeTruthy();
  });

  it('does not render empty state when items exist', () => {
    render(
      <ItemList
        {...defaultProps}
        emptyState={{
          icon: 'cube-outline',
          title: 'No items',
        }}
      />,
    );
    expect(screen.queryByText('No items')).toBeNull();
    expect(screen.getByText('Milk')).toBeTruthy();
  });

  // The scrollable swaps when the list empties, so a drag in flight on the old
  // one never delivers its end event — the caller's drag tracking would stay on
  // and a later programmatic scroll would read as finger-driven.
  it("settles the caller's scroll tracking when the list empties", () => {
    const onMomentumScrollEnd = jest.fn();
    const emptyState = {
      icon: 'cube-outline' as const,
      title: 'No items',
      description: 'Add some items to get started',
    };

    const { rerender } = render(
      <ItemList
        {...defaultProps}
        emptyState={emptyState}
        onMomentumScrollEnd={onMomentumScrollEnd}
      />,
    );
    expect(onMomentumScrollEnd).not.toHaveBeenCalled();

    rerender(
      <ItemList
        items={[]}
        onItemPress={jest.fn()}
        emptyState={emptyState}
        onMomentumScrollEnd={onMomentumScrollEnd}
      />,
    );

    expect(onMomentumScrollEnd).toHaveBeenCalled();
  });

  const rows = () =>
    items.map(item =>
      screen.getByRole('button', { name: `${item.title}, ${item.subtitle}` }),
    );

  it('picks up swipe actions that appear after the first render', () => {
    const { rerender } = render(<ItemList {...defaultProps} />);
    for (const row of rows()) {
      expect(row).not.toHaveProp('accessibilityActions');
    }

    // The swipe-action factory travels on its own context, which each row
    // subscribes to directly. Context propagation does not go through the cells'
    // props, so encoding "rows HAVE swipe actions" into `extraData` to make
    // FlashList re-render its cells buys nothing.
    rerender(
      <ItemList
        {...defaultProps}
        itemSwipeActions={() => ({
          right: [
            {
              key: 'delete',
              icon: 'trash-outline',
              labelKey: 'labels.delete',
              onPress: jest.fn(),
            },
          ],
        })}
      />,
    );

    for (const row of rows()) {
      expect(row).toHaveProp('accessibilityActions', [
        { name: 'delete', label: t('labels.delete') },
      ]);
    }
  });
});
