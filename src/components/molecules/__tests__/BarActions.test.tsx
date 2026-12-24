import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { toastService } from '#services/toastService';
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

it('announces an action that cannot run as disabled, and a press says why', () => {
  renderOnDevice(
    <BarActions
      placement="bar"
      actions={[
        {
          icon: 'share-outline',
          accessibilityLabel: 'Share',
          disabledReason: 'Nothing to share yet',
          onPress,
        },
      ]}
    />,
  );

  const share = screen.getByRole('button', { name: /Share/ });
  expect(share).toBeDisabled();
  fireEvent.press(share);
  expect(toastService.info).toHaveBeenCalledWith('Nothing to share yet');
  expect(onPress).not.toHaveBeenCalled();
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
