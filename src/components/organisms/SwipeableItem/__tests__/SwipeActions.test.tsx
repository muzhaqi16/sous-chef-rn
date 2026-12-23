import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';
import { makeMutable, useAnimatedStyle } from 'react-native-reanimated';
import {
  SwipeActions,
  swipeTrayWidth,
} from '#components/organisms/SwipeableItem/SwipeActions';
import { trigger as buzz } from 'react-native-haptic-feedback';
import type { SwipeAction } from '#components/organisms/SwipeableItem/types';

const action = (over: Partial<SwipeAction> = {}): SwipeAction => ({
  key: 'consume',
  icon: 'create-outline',
  label: 'Edit',
  onPress: jest.fn(),
  testID: 'action',
  ...over,
});

describe('SwipeActions haptics', () => {
  beforeEach(() => jest.clearAllMocks());

  it('buzzes for an action that does not opt out', () => {
    render(<SwipeActions actions={[action()]} side="left" />);
    fireEvent.press(screen.getByTestId('action'));
    expect(buzz).toHaveBeenCalledTimes(1);
    expect(buzz).toHaveBeenCalledWith('impactLight', expect.anything());
  });

  it('stays silent for an action that opts out', () => {
    render(<SwipeActions actions={[action({ haptic: false })]} side="left" />);
    fireEvent.press(screen.getByTestId('action'));
    expect(buzz).not.toHaveBeenCalled();
  });

  it('runs the action either way', () => {
    const onPress = jest.fn();
    render(
      <SwipeActions
        actions={[action({ haptic: false, onPress })]}
        side="left"
      />,
    );
    fireEvent.press(screen.getByTestId('action'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe('SwipeActions reveal', () => {
  beforeEach(() => jest.clearAllMocks());

  // Both trays mount once a swipe starts; the closed one sits under the card,
  // whose anti-aliased edges let anything it paints through as a hairline.
  const trayOpacity = (progress: number) => {
    render(
      <SwipeActions
        actions={[action()]}
        side="left"
        progress={makeMutable(progress)}
      />,
    );
    // The tray asks for its style before each of its buttons asks for theirs.
    const [trayStyle] = jest.mocked(useAnimatedStyle).mock.calls[0] ?? [];
    return trayStyle?.().opacity;
  };

  it('paints nothing while its side is closed', () => {
    expect(trayOpacity(0)).toBe(0);
  });

  it('paints as soon as its side starts to open', () => {
    expect(trayOpacity(0.05)).toBe(1);
  });
});

describe('SwipeActions width', () => {
  // A 40 circle and its 4 margin a side.
  const DRAWN = 48;

  it.each([1, 2, 3, 4])('holds %i buttons whole', count => {
    expect(swipeTrayWidth(count)).toBeGreaterThanOrEqual(count * DRAWN);
  });
});
