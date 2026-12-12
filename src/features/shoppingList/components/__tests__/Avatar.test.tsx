import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { Avatar } from '#features/shoppingList/components/Avatar';

// Mock CachedImage to a simple View
jest.mock('#components/atoms/CachedImage', () => {
  const { View } = require('react-native');
  return {
    CachedImage: (
      props: React.ComponentProps<
        typeof import('#components/atoms/CachedImage').CachedImage
      >,
    ) => <View testID="cached-image" {...props} />,
  };
});

// The glyph, by name: the real icon is decorative, hidden from queries.
jest.mock('#components/atoms/Icon', () => {
  const { Text } = require('react-native');
  return {
    ...jest.requireActual<typeof import('#components/atoms/Icon')>(
      '#components/atoms/Icon',
    ),
    Icon: ({ name }: { name: string }) => (
      <Text testID={`icon-${name}`}>{name}</Text>
    ),
  };
});

// Drawn, but hidden from a screen reader: its rows already name the person.
const drawn = { includeHiddenElements: true };

describe('Avatar', () => {
  it('renders CachedImage when uri is provided', () => {
    render(<Avatar uri="https://example.com/avatar.jpg" />);
    expect(screen.getByTestId('cached-image', drawn)).toBeOnTheScreen();
  });

  it('renders initials when name is provided without uri', () => {
    render(<Avatar name="John Doe" />);
    // getInitials("John Doe") returns "J" (first letter of first name)
    expect(screen.getByText('J', drawn)).toBeOnTheScreen();
  });

  it('shows a person glyph with neither a photo nor a name', () => {
    render(<Avatar />);
    expect(screen.getByTestId('icon-person', drawn)).toBeOnTheScreen();
    expect(screen.queryByTestId('cached-image', drawn)).toBeNull();
  });

  it('prefers uri over name when both are provided', () => {
    render(<Avatar uri="https://example.com/pic.jpg" name="John" />);
    expect(screen.getByTestId('cached-image', drawn)).toBeOnTheScreen();
    expect(screen.queryByText('J', drawn)).toBeNull();
  });

  // The row beside it says the name; the initials would read as a stray letter.
  it('is passed by a screen reader as a photo, initials or a glyph', () => {
    const { rerender } = render(<Avatar uri="https://example.com/pic.jpg" />);
    expect(screen.queryByTestId('cached-image')).toBeNull();

    rerender(<Avatar name="John Doe" />);
    expect(screen.queryByText('J')).toBeNull();

    rerender(<Avatar />);
    expect(screen.queryByTestId('icon-person')).toBeNull();
  });
});
