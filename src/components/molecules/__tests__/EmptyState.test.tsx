import React from 'react';
import { Keyboard } from 'react-native';
import { render, screen, userEvent } from '@testing-library/react-native';
import { EmptyState } from '../EmptyState';

describe('EmptyState', () => {
  it('renders title text', () => {
    render(<EmptyState title="No items found" />);
    expect(screen.getByText('No items found')).toBeTruthy();
  });

  it('renders description when provided', () => {
    render(<EmptyState title="Empty" description="Try adding some items" />);
    expect(screen.getByText('Try adding some items')).toBeTruthy();
  });

  it('renders hint when provided', () => {
    render(<EmptyState title="Empty" hint="Tip: tap the plus button" />);
    expect(screen.getByText('Tip: tap the plus button')).toBeTruthy();
  });

  it('renders emoji icon', () => {
    render(<EmptyState title="Empty" icon="📦" />);
    expect(screen.getByText('📦')).toBeTruthy();
  });

  it('renders action button and handles press', async () => {
    const user = userEvent.setup();
    const mockPress = jest.fn();
    render(
      <EmptyState
        title="Empty"
        action={{ label: 'Add item', onPress: mockPress }}
      />,
    );
    expect(screen.getByText('Add item')).toBeTruthy();
    await user.press(screen.getByText('Add item'));
    expect(mockPress).toHaveBeenCalledTimes(1);
  });

  it('closes an open keyboard on a tap on the page, never on its button', async () => {
    const user = userEvent.setup();
    jest.spyOn(Keyboard, 'isVisible').mockReturnValue(true);
    const dismiss = jest.spyOn(Keyboard, 'dismiss').mockClear();
    render(
      <EmptyState
        title="Empty"
        action={{ label: 'Add item', onPress: jest.fn() }}
      />,
    );

    await user.press(screen.getByText('Add item'));
    expect(dismiss).not.toHaveBeenCalled();
    await user.press(screen.getByText('Empty'));
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  it('renders secondary action button', () => {
    const mockPress = jest.fn();
    render(
      <EmptyState
        title="Empty"
        secondaryAction={{ label: 'Go back', onPress: mockPress }}
      />,
    );
    expect(screen.getByText('Go back')).toBeTruthy();
  });

  it('sets accessibilityRole to summary', () => {
    render(<EmptyState title="Nothing here" testID="empty" />);
    const container = screen.getByTestId('empty');
    expect(container.props.accessibilityRole).toBe('summary');
  });

  it('renders with testID', () => {
    render(<EmptyState title="Empty" testID="empty-state" />);
    expect(screen.getByTestId('empty-state')).toBeTruthy();
  });
});
