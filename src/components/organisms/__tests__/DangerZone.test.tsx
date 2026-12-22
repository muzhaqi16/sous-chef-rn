import React from 'react';
import { render, screen, userEvent } from '@testing-library/react-native';
import { DangerZone } from '../DangerZone';

describe('DangerZone', () => {
  const onPress = jest.fn();
  beforeEach(() => onPress.mockClear());

  const zone = {
    description: 'Its items go too',
    actionLabel: 'Delete pantry',
    onPress,
  };

  it('says what goes, under a heading, and runs the action', async () => {
    const user = userEvent.setup();
    render(<DangerZone heading="overline" {...zone} />);

    expect(screen.getByRole('header', { name: 'Danger Zone' })).toBeTruthy();
    expect(screen.getByText('Its items go too')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Delete pantry' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('leaves the heading to a page that draws its own', () => {
    render(<DangerZone {...zone} />);

    expect(screen.queryByRole('header')).toBeNull();
  });

  it('shows and reads why it is disabled, and runs nothing', async () => {
    const user = userEvent.setup();
    render(<DangerZone {...zone} disabledReason="Only the owner can" />);

    const button = screen.getByRole('button', {
      name: 'Delete pantry, Only the owner can',
      disabled: true,
    });
    expect(screen.getByText('Only the owner can')).toBeOnTheScreen();
    await user.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });
});
