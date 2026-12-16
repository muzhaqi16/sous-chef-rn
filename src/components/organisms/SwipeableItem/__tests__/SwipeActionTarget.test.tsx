import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { SwipeActions } from '#components/organisms/SwipeableItem/SwipeActions';
import type { SwipeAction } from '#components/organisms/SwipeableItem/types';
import { TOUCH_TARGET_MIN } from '#theme/touchTarget';

// A revealed action is drawn as a circle under the floor; its touch is not.
it('takes a revealed action’s touch at the platform floor', () => {
  const action: SwipeAction = {
    key: 'edit',
    icon: 'create-outline',
    labelKey: 'labels.edit',
    onPress: jest.fn(),
    testID: 'edit-action',
  };
  render(<SwipeActions actions={[action]} side="right" />);

  expect(screen.getByTestId('edit-action')).toHaveStyle({
    width: TOUCH_TARGET_MIN,
    height: TOUCH_TARGET_MIN,
  });
});
