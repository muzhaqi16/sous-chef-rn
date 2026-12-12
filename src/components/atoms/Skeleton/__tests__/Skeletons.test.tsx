import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { Text } from '#components/atoms/Text';
import { SkeletonList } from '#features/shoppingList/components/SkeletonList';

const PlaceholderRow = () => <Text role="body">Loading row</Text>;

describe('SkeletonList', () => {
  it('draws the placeholder row as many times as asked, six by default', () => {
    const { rerender } = render(
      <SkeletonList SkeletonComponent={PlaceholderRow} />,
    );
    expect(screen.getAllByText('Loading row')).toHaveLength(6);

    rerender(<SkeletonList SkeletonComponent={PlaceholderRow} count={3} />);
    expect(screen.getAllByText('Loading row')).toHaveLength(3);
  });
});
