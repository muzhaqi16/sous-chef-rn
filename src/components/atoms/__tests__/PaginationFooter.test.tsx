import React from 'react';
import { View } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { PaginationFooter } from '#components/atoms/PaginationFooter';
import { Text } from '#components/atoms/Text';
import { kitTestIDs } from '#components/testIDs';

const MockSkeleton: React.FC<{ animated?: boolean }> = ({ animated }) => (
  <View testID="skeleton-item">
    <Text>{animated ? 'animated' : 'static'}</Text>
  </View>
);

describe('PaginationFooter', () => {
  describe('with the network withheld', () => {
    it('says why the list stops instead of spinning', () => {
      render(
        <PaginationFooter networkWithheld hasMore={true} itemCount={10} />,
      );
      expect(screen.getByText(/nothing more to load/)).toBeTruthy();
      expect(screen.queryByTestId(kitTestIDs.paginationLoading)).toBeNull();
    });

    it('stays silent when there is no further page', () => {
      render(
        <PaginationFooter networkWithheld hasMore={false} itemCount={10} />,
      );
      expect(screen.toJSON()).toBeNull();
    });
  });

  describe('spinner fallback (no SkeletonComponent)', () => {
    it('shows spinner when hasMore is true', () => {
      render(
        <PaginationFooter
          networkWithheld={false}
          hasMore={true}
          itemCount={10}
        />,
      );
      expect(
        screen.getByTestId(kitTestIDs.paginationLoading),
      ).toBeOnTheScreen();
    });

    it('renders nothing when no more items', () => {
      render(
        <PaginationFooter
          networkWithheld={false}
          hasMore={false}
          itemCount={10}
        />,
      );
      expect(screen.toJSON()).toBeNull();
    });

    it('renders nothing when hasMore but no items yet', () => {
      render(
        <PaginationFooter
          networkWithheld={false}
          hasMore={true}
          itemCount={0}
        />,
      );
      expect(screen.toJSON()).toBeNull();
    });
  });

  describe('skeleton placeholders', () => {
    it('renders skeleton components when SkeletonComponent is provided', () => {
      render(
        <PaginationFooter
          networkWithheld={false}
          hasMore={true}
          itemCount={10}
          SkeletonComponent={MockSkeleton}
        />,
      );
      expect(screen.getAllByTestId('skeleton-item')).toHaveLength(3);
    });

    it('renders custom skeletonCount', () => {
      render(
        <PaginationFooter
          networkWithheld={false}
          hasMore={true}
          itemCount={10}
          SkeletonComponent={MockSkeleton}
          skeletonCount={5}
        />,
      );
      expect(screen.getAllByTestId('skeleton-item')).toHaveLength(5);
    });

    it('renders nothing when hasMore is false even with SkeletonComponent', () => {
      render(
        <PaginationFooter
          networkWithheld={false}
          hasMore={false}
          itemCount={10}
          SkeletonComponent={MockSkeleton}
        />,
      );
      expect(screen.toJSON()).toBeNull();
    });

    it('renders nothing when itemCount is 0 even with SkeletonComponent', () => {
      render(
        <PaginationFooter
          networkWithheld={false}
          hasMore={true}
          itemCount={0}
          SkeletonComponent={MockSkeleton}
        />,
      );
      expect(screen.toJSON()).toBeNull();
    });

    it('does not render spinner when SkeletonComponent is provided', () => {
      render(
        <PaginationFooter
          networkWithheld={false}
          hasMore={true}
          itemCount={10}
          SkeletonComponent={MockSkeleton}
        />,
      );
      expect(screen.queryByTestId(kitTestIDs.paginationLoading)).toBeNull();
    });
  });

  describe('isFetchingMore gating', () => {
    it('renders nothing when more pages exist but no fetch is in flight', () => {
      render(
        <PaginationFooter
          networkWithheld={false}
          hasMore={true}
          isFetchingMore={false}
          itemCount={10}
          SkeletonComponent={MockSkeleton}
        />,
      );
      expect(screen.toJSON()).toBeNull();
    });

    it('renders skeletons only while a fetch is in flight', () => {
      render(
        <PaginationFooter
          networkWithheld={false}
          hasMore={true}
          isFetchingMore={true}
          itemCount={10}
          SkeletonComponent={MockSkeleton}
        />,
      );
      expect(screen.getAllByTestId('skeleton-item')).toHaveLength(3);
    });

    it('isFetchingMore overrides hasMore=false for the indicator', () => {
      render(
        <PaginationFooter
          networkWithheld={false}
          hasMore={false}
          isFetchingMore={true}
          itemCount={10}
        />,
      );
      expect(
        screen.getByTestId(kitTestIDs.paginationLoading),
      ).toBeOnTheScreen();
    });
  });
});
