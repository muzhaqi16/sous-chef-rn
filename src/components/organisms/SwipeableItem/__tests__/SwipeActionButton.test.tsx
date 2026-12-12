import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { t } from '#i18n';
import { SwipeActions } from '#components/organisms/SwipeableItem/SwipeActions';
import type { SwipeAction } from '#components/organisms/SwipeableItem/types';

// Each revealed button shows only an icon, so its action's label is its name.
describe('the revealed tray', () => {
  it('names each button by its action', () => {
    const onEdit = jest.fn();
    const actions: SwipeAction[] = [
      {
        key: 'edit',
        icon: 'create-outline',
        labelKey: 'labels.edit',
        onPress: onEdit,
        haptic: false,
      },
      {
        key: 'delete',
        icon: 'trash-outline',
        labelKey: 'labels.delete',
        onPress: jest.fn(),
        haptic: false,
      },
    ];
    render(<SwipeActions actions={actions} side="right" />);

    expect(
      screen.getByRole('button', { name: t('labels.delete') }),
    ).toBeOnTheScreen();
    fireEvent.press(screen.getByRole('button', { name: t('labels.edit') }));
    expect(onEdit).toHaveBeenCalledTimes(1);
  });
});
