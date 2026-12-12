'use no memo';

import React from 'react';
import { Dimensions } from 'react-native';
import { render, userEvent, screen } from '@testing-library/react-native';
import { Text } from '#components/atoms/Text';
import { CardContent } from '#features/pantry/components/BaseItemCard/CardContent';
import { CardRightSlot } from '#features/pantry/components/BaseItemCard/CardRightSlot';
import { BaseItemCard } from '#features/pantry/components/BaseItemCard/BaseItemCard';

// The swipe hands the row its press, as `SwipeableItem` does.
jest.mock('#components/organisms/SwipeableItem/SwipeableItem', () => ({
  SwipeableItem: ({
    children,
    accessibilityLabel,
  }: {
    children: (press: object) => React.ReactNode;
    accessibilityLabel: string;
  }) =>
    children({
      accessibilityLabel,
      accessibilityHint: '',
      accessibilityActions: [],
      onAccessibilityAction: () => undefined,
    }),
}));

describe('BaseItemCard', () => {
  it('renders children content', () => {
    render(
      <BaseItemCard accessibilityLabel="Row">
        <Text role="body">Item Content</Text>
      </BaseItemCard>,
    );
    expect(screen.getByText('Item Content')).toBeTruthy();
  });

  it('renders left and right elements', () => {
    render(
      <BaseItemCard
        accessibilityLabel="Row"
        leftElement={<Text role="body">Left</Text>}
        rightElement={<Text role="body">Right</Text>}
      >
        <Text role="body">Content</Text>
      </BaseItemCard>,
    );
    expect(screen.getByText('Left')).toBeTruthy();
    expect(screen.getByText('Right')).toBeTruthy();
    expect(screen.getByText('Content')).toBeTruthy();
  });

  it('wraps in Pressable when onPress provided without swipe actions', async () => {
    const user = userEvent.setup();
    const onPress = jest.fn();
    render(
      <BaseItemCard accessibilityLabel="Row" onPress={onPress}>
        <Text role="body">Pressable</Text>
      </BaseItemCard>,
    );
    await user.press(screen.getByText('Pressable'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  // The row centres its slots, text columns included: pinned to the top, a
  // one-line row sat over an empty band, and the trailing meta sits level with
  // the text beside it, as a list's trailing detail does.
  it('centres the title and the meta in the row, subtitle or not', () => {
    type Node = ReturnType<ReturnType<typeof render>['getByText']>;
    // The nearest host View above a text: the column it sits in.
    const columnOf = (text: Node) => {
      let node = text.parent;
      while (node && typeof node.type !== 'string') node = node.parent;
      return node;
    };
    render(
      <BaseItemCard
        accessibilityLabel="Row"
        rightElement={<CardRightSlot primary="1 g" />}
      >
        <CardContent title="Feta Cheese" />
      </BaseItemCard>,
    );

    expect(columnOf(screen.getByText('Feta Cheese'))).not.toHaveStyle({
      alignSelf: 'stretch',
    });
    expect(columnOf(screen.getByText('1 g'))).not.toHaveStyle({
      alignSelf: 'stretch',
    });
  });

  it('uses SwipeableItem when swipe actions provided', () => {
    render(
      <BaseItemCard
        accessibilityLabel="Row"
        rightActions={[
          {
            key: 'edit',
            icon: 'create-outline',
            labelKey: 'labels.edit',
            onPress: jest.fn(),
          },
          {
            key: 'delete',
            icon: 'trash-outline',
            labelKey: 'labels.delete',
            onPress: jest.fn(),
          },
        ]}
      >
        <Text role="body">Swipeable</Text>
      </BaseItemCard>,
    );
    expect(screen.getByText('Swipeable')).toBeTruthy();
  });
});

describe('CardContent', () => {
  const atFontScale = (fontScale: number) =>
    jest
      .spyOn(Dimensions, 'get')
      .mockReturnValue({ width: 390, height: 844, scale: 3, fontScale });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('keeps the name and its detail to one line at the default text size', () => {
    atFontScale(1);
    render(<CardContent title="Chicken Thigh" subtitle="Expired" />);

    expect(screen.getByText('Chicken Thigh').props.numberOfLines).toBe(1);
    expect(screen.getByText('Expired').props.numberOfLines).toBe(1);
  });

  it('gives the name and its detail a second line when text is enlarged', () => {
    atFontScale(2);
    render(
      <CardContent
        title="Boneless Skinless Chicken Thighs"
        subtitle="Expired 12 days ago"
      />,
    );

    expect(
      screen.getByText('Boneless Skinless Chicken Thighs').props.numberOfLines,
    ).toBe(2);
    expect(screen.getByText('Expired 12 days ago').props.numberOfLines).toBe(2);
  });
});
