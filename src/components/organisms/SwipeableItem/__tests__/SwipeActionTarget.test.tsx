import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { SwipeActions } from '#components/organisms/SwipeableItem/SwipeActions';
import { CIRCULAR_ACTION_SIZE } from '#components/organisms/SwipeableItem/styles';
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

  const { hitSlop } = screen.getByTestId('edit-action').props;
  expect(CIRCULAR_ACTION_SIZE + hitSlop.left + hitSlop.right).toBe(
    TOUCH_TARGET_MIN,
  );
  expect(CIRCULAR_ACTION_SIZE + hitSlop.top + hitSlop.bottom).toBe(
    TOUCH_TARGET_MIN,
  );
});
