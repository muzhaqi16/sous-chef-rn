import React from 'react';
import { StyleSheet } from 'react-native-unistyles';
import { fireEvent, render } from '@testing-library/react-native';
import { makeMutable } from 'react-native-reanimated';
import { Pressable } from '#components/atoms/themedComponents';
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
  it('closes the pushed sheet when the dimmed host is tapped', () => {
    const onPress = jest.fn();
    const { UNSAFE_getByType } = renderScrim(onPress);

    fireEvent.press(UNSAFE_getByType(Pressable));

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('is no stop for a screen reader', () => {
    const { UNSAFE_getByType } = renderScrim(jest.fn());

    expect(UNSAFE_getByType(Pressable).props.accessible).toBe(false);
  });
});
