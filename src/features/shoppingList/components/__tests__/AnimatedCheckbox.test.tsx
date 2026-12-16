import React from 'react';
import { screen } from '@testing-library/react-native';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { lightTheme } from '#theme/themes';
import { AnimatedCheckbox } from '../AnimatedCheckbox';

const onPress = jest.fn();

describe('AnimatedCheckbox', () => {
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
