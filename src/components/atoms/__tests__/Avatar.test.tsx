import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { Avatar } from '#components/atoms/Avatar';

// Drawn, but hidden from a screen reader: its rows already name the person.
const drawn = { includeHiddenElements: true };

describe('Avatar', () => {
  it('renders initials when name is provided without uri', () => {
    render(<Avatar size={40} name="John Doe" />);
    expect(screen.getByText('J', drawn)).toBeOnTheScreen();
  });

  it('shows no initials with neither a photo nor a name', () => {
    render(<Avatar size={40} />);
    expect(screen.queryByText(/./, drawn)).toBeNull();
  });

  it('prefers uri over name when both are provided', () => {
    render(<Avatar size={40} uri="https://example.com/pic.jpg" name="John" />);
    expect(screen.queryByText('J', drawn)).toBeNull();
  });

  // The row beside it says the name; the initials would read as a stray letter.
  it('is passed by a screen reader as a photo, initials or a glyph', () => {
    const { rerender } = render(
      <Avatar size={40} uri="https://example.com/pic.jpg" />,
    );
    expect(screen.root).not.toBeVisible();

    rerender(<Avatar size={40} name="John Doe" />);
    expect(screen.root).not.toBeVisible();
    expect(screen.queryByText('J')).toBeNull();

    rerender(<Avatar size={40} />);
    expect(screen.root).not.toBeVisible();
  });
});
