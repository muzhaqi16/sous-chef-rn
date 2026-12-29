import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { Badge, BadgeStack } from '../Badge';

describe('Badge', () => {
  it('renders children text', () => {
    render(<Badge>New</Badge>);
    expect(screen.getByText('New')).toBeTruthy();
  });

  // One element: VoiceOver otherwise reads the label, then the text again.
  it('is one accessible text element', () => {
    render(<Badge>Status</Badge>);
    const badge = screen.getByLabelText('Status');
    expect(badge.props.accessible).toBe(true);
    expect(badge.props.accessibilityRole).toBe('text');
  });

  it('sets accessibilityLabel for string children', () => {
    render(<Badge>Active</Badge>);
    expect(screen.getByLabelText('Active')).toBeTruthy();
  });
});

describe('BadgeStack', () => {
  const lines = [
    { icon: 'checkmark-circle', text: '6', of: '10', variant: 'success' },
    { icon: 'cart-outline', text: '4', variant: 'warning' },
  ] as const;

  it('renders every line and is read aloud as one label', () => {
    render(<BadgeStack label="6 of 10, 4 to buy" lines={[...lines]} />);
    expect(screen.getByText('6/10')).toBeTruthy();
    expect(screen.getByText('4')).toBeTruthy();
    expect(screen.getByLabelText('6 of 10, 4 to buy')).toBeTruthy();
  });
});
