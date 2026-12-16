import React from 'react';
import { screen } from '@testing-library/react-native';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { lightTheme } from '#theme/themes';
import { BarActions } from '../BarActions';

// Android's floor: Jest runs as iOS, whose 44 pt floor is the bar's own box.
jest.mock('#theme/touchTarget', () => ({
  ...jest.requireActual('#theme/touchTarget'),
  TOUCH_TARGET_MIN: 48,
}));

const onPress = jest.fn();

it('takes a bar action at the platform floor', () => {
  renderOnDevice(
    <BarActions
      placement="bar"
      actions={[
        { icon: 'share-outline', accessibilityLabel: 'Share', onPress },
      ]}
    />,
  );

  expect(lightTheme.sizes.touchTarget.min).toBe(48);
  expect(screen.getByRole('button', { name: 'Share' })).toHaveStyle({
    minWidth: 48,
    minHeight: 48,
  });
});

it('opens a bar action’s menu from anywhere on the floor', () => {
  renderOnDevice(
    <BarActions
      placement="bar"
      actions={[
        {
          icon: 'ellipsis-horizontal',
          accessibilityLabel: 'More',
          menu: [{ label: 'Share', onPress }],
        },
      ]}
    />,
  );

  expect(screen.getByRole('button', { name: 'More' })).toHaveStyle({
    minWidth: 48,
    minHeight: 48,
  });
});
