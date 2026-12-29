import React from 'react';
import { Dimensions } from 'react-native';
import { render, screen, userEvent } from '@testing-library/react-native';
import { StatCard } from '../StatCard';

const renderCard = (count: number, onPress = jest.fn()) => {
  render(
    <StatCard
      count={count}
      label="Expired"
      tone="error"
      onPress={onPress}
      accessibilityLabel={`${count} expired`}
      testID="stat"
    />,
  );
  return onPress;
};

describe('StatCard', () => {
  it('shows the count over its label and opens what it counts', async () => {
    const user = userEvent.setup();
    const onPress = renderCard(6);

    expect(screen.getByText('6')).toBeTruthy();
    expect(screen.getByText('Expired')).toBeTruthy();
    await user.press(screen.getByLabelText('6 expired'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('takes a line of its own once text is enlarged', () => {
    const cardAt = (fontScale: number) => {
      jest
        .spyOn(Dimensions, 'get')
        .mockReturnValue({ width: 390, height: 844, scale: 3, fontScale });
      renderCard(6);
      return screen.getByTestId('stat');
    };

    expect(cardAt(1)).toHaveStyle({ width: '30%' });
    screen.unmount();
    expect(cardAt(2)).toHaveStyle({ width: '100%' });
    jest.restoreAllMocks();
  });

  // A word wider than the card would otherwise break between any two letters.
  it('breaks a label word too wide for the card at a hyphen', () => {
    renderCard(6);
    expect(screen.getByText('Expired').props.android_hyphenationFrequency).toBe(
      'normal',
    );
  });

  it('shows 0 and opens nothing at zero', async () => {
    const user = userEvent.setup();
    const onPress = renderCard(0);

    expect(screen.getByText('0')).toBeTruthy();
    expect(screen.getByTestId('stat')).toBeDisabled();
    await user.press(screen.getByTestId('stat'));
    expect(onPress).not.toHaveBeenCalled();
  });

  it('is a button named by its phrase', () => {
    renderCard(3);
    expect(screen.getByRole('button', { name: '3 expired' })).toBeTruthy();
  });
});
