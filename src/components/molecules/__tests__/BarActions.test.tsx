import React from 'react';
import { screen } from '@testing-library/react-native';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { TOUCH_TARGET_MIN } from '#theme/touchTarget';
import { BarActions } from '../BarActions';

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

  expect(screen.getByRole('button', { name: 'Share' })).toHaveStyle({
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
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
    minWidth: TOUCH_TARGET_MIN,
    minHeight: TOUCH_TARGET_MIN,
  });
});
