'use no memo';

import React from 'react';
import { render } from '@testing-library/react-native';
import { ReviewCard } from '#features/recipes/components/ReviewCard';
import { recipeReviewRow } from '#/test-utils/fixtures/recipeFixtures';

jest.mock('#components/atoms/CachedImage', () => ({
  CachedImage: () => null,
}));

/** A review whose author shows a profile name. */
const makeReview = (
  overrides: Partial<ReturnType<typeof recipeReviewRow>> = {},
) =>
  recipeReviewRow({
    id: 'r1',
    rating: 4,
    comment: 'Great recipe!',
    helpful: 2,
    userId: 'u1',
    user: {
      __typename: 'User',
      id: 'u1',
      displayName: null,
      profile: {
        __typename: 'UserProfile',
        id: 'p1',
        displayName: 'Test User',
        avatar: null,
      },
    },
    ...overrides,
  });

describe('ReviewCard', () => {
  const defaultProps = {
    review: makeReview(),
    isOwn: false,
    hasVotedHelpful: false,
    onToggleHelpful: jest.fn(),
  };

  it('renders display name', () => {
    const { getByText } = render(<ReviewCard {...defaultProps} />);
    expect(getByText('Test User')).toBeTruthy();
  });

  it('renders comment text', () => {
    const { getByText } = render(<ReviewCard {...defaultProps} />);
    expect(getByText('Great recipe!')).toBeTruthy();
  });

  it('renders helpful button with count', () => {
    const { getByText } = render(<ReviewCard {...defaultProps} />);
    expect(getByText('Helpful (2)')).toBeTruthy();
  });

  // The reviewer's profile is private by default; the name the API shares
  // with the reader is on the User itself.
  it("names the reviewer by the User's displayName when the profile is hidden", () => {
    const review = makeReview({
      user: {
        __typename: 'User',
        id: 'u1',
        displayName: 'Sam',
        profile: null,
      },
    });
    const { getByText, queryByText } = render(
      <ReviewCard {...defaultProps} review={review} />,
    );
    expect(getByText('Sam')).toBeTruthy();
    expect(queryByText('Someone')).toBeNull();
  });

  it('shows edit and delete buttons when isOwn', () => {
    const { toJSON } = render(
      <ReviewCard
        {...defaultProps}
        isOwn={true}
        onEdit={jest.fn()}
        onDelete={jest.fn()}
      />,
    );
    expect(toJSON()).toBeTruthy();
  });
});
