import React from 'react';
import {
  fireEvent,
  render,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { makeMutable } from 'react-native-reanimated';
import { t } from '#i18n';
import { TabItem } from '../TabItem';

const tab = (): React.ComponentProps<typeof TabItem> => ({
  route: { key: 'pantry-key', name: 'Pantry' },
  isFocused: false,
  options: { tabBarAccessibilityLabel: 'Pantry tab' },
  titleKey: 'labels.pantry',
  onPress: jest.fn(),
  showLabel: true,
  labelScale: 1,
  onLabelRoom: jest.fn(),
  onLabelWidth: jest.fn(),
  activeTabIndex: makeMutable(0),
  tabIndex: 0,
});

describe('TabItem', () => {
  it('shows its label on one line', () => {
    render(<TabItem {...tab()} />);

    const label = screen.getByText(t('labels.pantry'));
    expect(label).toBeVisible();
    expect(label.props.numberOfLines).toBe(1);
  });

  it('labels the tab with its translated title key, else its route name', () => {
    const { rerender } = render(
      <TabItem {...tab()} titleKey="navigation.tabs.shoppingList" />,
    );
    expect(
      screen.getByText(t('navigation.tabs.shoppingList')),
    ).toBeOnTheScreen();

    rerender(
      <TabItem
        {...tab()}
        route={{ key: 'recipe-key', name: 'Recipe' }}
        titleKey={undefined}
      />,
    );
    expect(screen.getByText('Recipe')).toBeOnTheScreen();
  });

  // Measured at half its size, which Android never enlarges less than the rest.
  it("tells the bar the room its label has and the label's full width", () => {
    const onLabelRoom = jest.fn();
    const onLabelWidth = jest.fn();
    render(
      <TabItem
        {...tab()}
        onLabelRoom={onLabelRoom}
        onLabelWidth={onLabelWidth}
      />,
    );
    const shown = screen.getByText('Pantry');
    const fullWidth = screen
      .getAllByText('Pantry', { includeHiddenElements: true })
      .find(label => label !== shown);
    if (!fullWidth) throw new Error('no full-width label');

    fireEvent(shown, 'layout', { nativeEvent: { layout: { width: 64 } } });
    fireEvent(fullWidth, 'layout', { nativeEvent: { layout: { width: 40 } } });

    expect(onLabelRoom).toHaveBeenCalledWith(64);
    expect(onLabelWidth).toHaveBeenCalledWith(80);
  });

  it('hides its label until every tab has measured its own', () => {
    const { rerender } = render(<TabItem {...tab()} labelScale={null} />);
    expect(screen.getByText('Pantry')).not.toBeVisible();

    rerender(<TabItem {...tab()} labelScale={0.8} />);
    expect(screen.getByText('Pantry')).toBeVisible();
  });

  it('keeps its name, with no caption, when labels are off', () => {
    render(<TabItem {...tab()} options={{}} showLabel={false} />);

    expect(screen.getByRole('button', { name: 'Pantry' })).toBeOnTheScreen();
    expect(
      screen.queryByText('Pantry', { includeHiddenElements: true }),
    ).toBeNull();
  });

  it('prefers the route’s own accessibility label', () => {
    render(<TabItem {...tab()} showLabel={false} />);

    expect(
      screen.getByRole('button', { name: 'Pantry tab' }),
    ).toBeOnTheScreen();
  });

  it('is announced as selected while focused', () => {
    const { rerender } = render(<TabItem {...tab()} />);
    expect(
      screen.getByRole('button', { name: 'Pantry tab' }),
    ).not.toBeSelected();

    rerender(<TabItem {...tab()} isFocused />);
    expect(screen.getByRole('button', { name: 'Pantry tab' })).toBeSelected();
  });

  it('hands a press on', async () => {
    const onPress = jest.fn();
    render(<TabItem {...tab()} onPress={onPress} />);

    await userEvent
      .setup()
      .press(screen.getByRole('button', { name: 'Pantry tab' }));

    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
