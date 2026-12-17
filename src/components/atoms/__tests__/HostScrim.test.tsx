import React from 'react';
import { StyleSheet } from 'react-native-unistyles';
import { render, screen, userEvent } from '@testing-library/react-native';
import { makeMutable } from 'react-native-reanimated';
import { kitTestIDs } from '#components/testIDs';
import { createHostScrim } from '../HostScrim';

const renderScrim = (onPress: () => void) => {
  const HostScrim = createHostScrim(
    makeMutable(0.5),
    makeMutable(true),
    onPress,
  );
  return render(
    <HostScrim
      animatedIndex={makeMutable(0)}
      animatedPosition={makeMutable(0)}
      style={StyleSheet.absoluteFill}
    />,
  );
};

describe('createHostScrim', () => {
  it('closes the pushed sheet when the dimmed host is tapped', async () => {
    const user = userEvent.setup();
    const onPress = jest.fn();
    renderScrim(onPress);

    await user.press(screen.getByTestId(kitTestIDs.hostScrim));

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('is no stop for a screen reader', () => {
    renderScrim(jest.fn());

    expect(screen.getByTestId(kitTestIDs.hostScrim)).toBeOnTheScreen();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
