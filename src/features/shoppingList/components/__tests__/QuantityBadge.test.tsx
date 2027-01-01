import React from 'react';
import { render, screen, userEvent } from '@testing-library/react-native';
import { toastService } from '#services/toastService';
import { QuantityBadge } from '#features/shoppingList/components/QuantityBadge';

describe('QuantityBadge', () => {
  const mockOnPress = jest.fn();

  beforeEach(() => {
    mockOnPress.mockClear();
  });

  it('renders formatted quantity', () => {
    render(<QuantityBadge quantity={3} onPress={mockOnPress} />);
    expect(screen.getByText('3')).toBeTruthy();
  });

  it('renders quantity with unit', () => {
    render(<QuantityBadge quantity={2} unit="lb" onPress={mockOnPress} />);
    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.getByText('lb')).toBeTruthy();
  });

  it('prefers quantityInput over formatted quantity', () => {
    render(
      <QuantityBadge
        quantity={0.25}
        quantityInput="1/4"
        onPress={mockOnPress}
      />,
    );
    expect(screen.getByText('1/4')).toBeTruthy();
  });

  // A reading in kilograms is written as the unit is: 0.5, never "1/2".
  it('writes the quantity in the notation it is given', () => {
    render(
      <QuantityBadge
        quantity={0.5}
        unit="kg"
        notation="decimal"
        onPress={mockOnPress}
      />,
    );
    expect(screen.getByText('0.5')).toBeTruthy();
  });

  it('calls onPress when pressed', async () => {
    const user = userEvent.setup();
    render(<QuantityBadge quantity={1} onPress={mockOnPress} />);
    await user.press(screen.getByRole('button'));
    expect(mockOnPress).toHaveBeenCalledTimes(1);
  });

  it('says why the amount can’t be changed', async () => {
    const user = userEvent.setup();
    render(
      <QuantityBadge
        quantity={1}
        onPress={mockOnPress}
        disabledReason="Restore it first"
      />,
    );
    const badge = screen.getByRole('button', { name: /Restore it first$/ });
    expect(badge).toBeDisabled();

    await user.press(badge);

    expect(toastService.info).toHaveBeenCalledWith('Restore it first');
    expect(mockOnPress).not.toHaveBeenCalled();
  });

  it('does not call onPress when disabled', async () => {
    const user = userEvent.setup();
    render(<QuantityBadge quantity={1} onPress={mockOnPress} disabled />);
    await user.press(screen.getByRole('button'));
    expect(mockOnPress).not.toHaveBeenCalled();
  });

  it('does not call onPress when isPurchased', async () => {
    const user = userEvent.setup();
    render(<QuantityBadge quantity={1} onPress={mockOnPress} isPurchased />);
    await user.press(screen.getByRole('button'));
    expect(mockOnPress).not.toHaveBeenCalled();
  });

  // What a tap does is the hint's to say, so the label is only the value.
  it('names the quantity, and leaves what a tap does to the hint', () => {
    render(<QuantityBadge quantity={5} unit="oz" onPress={mockOnPress} />);
    const badge = screen.getByLabelText('Quantity: 5 oz');
    expect(badge.props.accessibilityHint).toBe('Opens quantity editor');
  });

  it('has correct accessibility label without unit', () => {
    render(<QuantityBadge quantity={3} onPress={mockOnPress} />);
    expect(screen.getByLabelText('Quantity: 3')).toBeTruthy();
  });

  it.each([
    ['disabled', { disabled: true }],
    ['purchased', { isPurchased: true }],
  ])('does not offer an edit while %s', (_label, props) => {
    render(
      <QuantityBadge quantity={2} unit="pc" onPress={mockOnPress} {...props} />,
    );
    const badge = screen.getByRole('button');
    expect(badge.props.accessibilityLabel).toBe('Quantity: 2 pc');
    expect(badge.props.accessibilityHint).toBeUndefined();
    expect(badge.props.accessibilityState).toEqual({ disabled: true });
  });
});
