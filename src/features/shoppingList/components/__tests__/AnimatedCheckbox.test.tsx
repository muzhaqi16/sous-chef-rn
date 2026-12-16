import React from 'react';
import { screen, userEvent } from '@testing-library/react-native';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { lightTheme } from '#theme/themes';
import { AnimatedCheckbox } from '../AnimatedCheckbox';

const onPress = jest.fn();

describe('AnimatedCheckbox', () => {
  beforeEach(() => {
    onPress.mockReset();
  });

  it('hands a tap to onPress', async () => {
    const user = userEvent.setup();
    renderOnDevice(
      <AnimatedCheckbox
        checked={false}
        accessibilityLabel="Milk"
        onPress={onPress}
      />,
    );

    await user.press(screen.getByRole('checkbox', { name: 'Milk' }));

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('takes no tap while disabled', async () => {
    const user = userEvent.setup();
    renderOnDevice(
      <AnimatedCheckbox
        checked={false}
        accessibilityLabel="Milk"
        onPress={onPress}
        disabled
      />,
    );

    await user.press(screen.getByRole('checkbox', { name: 'Milk' }));

    expect(onPress).not.toHaveBeenCalled();
  });

  it('tells a screen reader whether it is ticked', () => {
    const { rerender } = renderOnDevice(
      <AnimatedCheckbox checked accessibilityLabel="Milk" />,
    );
    expect(screen.getByRole('checkbox', { name: 'Milk' })).toBeChecked();

    rerender(<AnimatedCheckbox checked={false} accessibilityLabel="Milk" />);
    expect(screen.getByRole('checkbox', { name: 'Milk' })).not.toBeChecked();
  });

  // A touch never reaches past the parent's bounds on Android, so the target
  // is laid out at the floor rather than extended by a slop.
  it('takes a tap at the platform floor around its 28 dp box', () => {
    renderOnDevice(
      <AnimatedCheckbox
        checked={false}
        size={28}
        accessibilityLabel="Milk"
        onPress={onPress}
      />,
    );

    expect(screen.getByRole('checkbox', { name: 'Milk' })).toHaveStyle({
      minWidth: lightTheme.sizes.touchTarget.min,
      minHeight: lightTheme.sizes.touchTarget.min,
    });
  });
});
