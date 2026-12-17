import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { Avatar } from '#features/shoppingList/components/Avatar';

// Drawn, but hidden from a screen reader: its rows already name the person.
const drawn = { includeHiddenElements: true };

describe('Avatar', () => {
  it('renders initials when name is provided without uri', () => {
    render(<Avatar name="John Doe" />);
    // getInitials("John Doe") returns "J" (first letter of first name)
    expect(screen.getByText('J', drawn)).toBeOnTheScreen();
  });

  it('shows no initials with neither a photo nor a name', () => {
    render(<Avatar />);
    expect(screen.queryByText(/./, drawn)).toBeNull();
  });

  it('prefers uri over name when both are provided', () => {
    render(<Avatar uri="https://example.com/pic.jpg" name="John" />);
    expect(screen.queryByText('J', drawn)).toBeNull();
  });

  // The row beside it says the name; the initials would read as a stray letter.
  it('is passed by a screen reader as a photo, initials or a glyph', () => {
    const { rerender } = render(<Avatar uri="https://example.com/pic.jpg" />);
    expect(screen.root).not.toBeVisible();

    rerender(<Avatar name="John Doe" />);
    expect(screen.root).not.toBeVisible();
    expect(screen.queryByText('J')).toBeNull();

    rerender(<Avatar />);
    expect(screen.root).not.toBeVisible();
  });
});
