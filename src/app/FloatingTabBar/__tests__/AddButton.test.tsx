import React from 'react';
import { render, screen, userEvent } from '@testing-library/react-native';
import { t } from '#i18n';
import { kitTestIDs } from '#components/testIDs';
import { AddButton } from '../AddButton';

describe('AddButton', () => {
  it('is named for adding and hands a press on', async () => {
    const onPress = jest.fn();
    const user = userEvent.setup();
    render(<AddButton onPress={onPress} />);

    const button = screen.getByRole('button', { name: t('labels.add') });
    expect(button).toBeEnabled();
    await user.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  // A lone action that cannot run says why on the press, so it must arrive.
  it('is announced as disabled with its reason, and still takes the press', async () => {
    const onPress = jest.fn();
    const user = userEvent.setup();
    render(<AddButton onPress={onPress} disabledReason="View only" />);

    const button = screen.getByTestId(kitTestIDs.tabBarAddButton);
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleName(`${t('labels.add')}, View only`);
    await user.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
