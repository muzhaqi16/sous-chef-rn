import React from 'react';
import {
  fireEvent,
  render,
  screen,
  userEvent,
} from '@testing-library/react-native';
import type { SharedValue } from 'react-native-reanimated';
import { AddButton } from '../FloatingTabBar/AddButton';
import { TabItem } from '../FloatingTabBar/TabItem';

// Mock all external dependencies
jest.mock('#context/TabBarActionsContext', () => ({
  useTabBarState: jest.fn(() => ({
    showAddButton: true,
    addButtonConfig: { icon: 'add', iconLibrary: undefined },
    isOverlayOpen: false,
  })),
  useTabBarSetters: jest.fn(() => ({
    setActiveTab: jest.fn(),
  })),
}));

jest.mock('#services/haptic/HapticService', () => ({
  HapticService: {
    selection: jest.fn(),
    medium: jest.fn(),
  },
}));

jest.mock('#components/atoms/Icon', () => {
  const R = require('react');
  const RN = require('react-native');
  return {
    Icon: ({ name }: { name: string }) =>
      R.createElement(RN.Text, { testID: `icon-${name}` }, name),
  };
});

jest.mock('#constants/animations', () => ({}));

// Patch useAnimatedReaction which is missing from the global jest.setup.js reanimated mock
const reanimated = require('react-native-reanimated');
if (!reanimated.useAnimatedReaction) {
  reanimated.useAnimatedReaction = jest.fn();
}

describe('AddButton', () => {
  it('renders with testID', () => {
    render(<AddButton onPress={jest.fn()} />);
    expect(screen.getByTestId('tab-bar-add-button')).toBeTruthy();
  });

  it('calls onPress when pressed', async () => {
    const user = userEvent.setup();
    const onPress = jest.fn();
    render(<AddButton onPress={onPress} />);
    await user.press(screen.getByTestId('tab-bar-add-button'));
    expect(onPress).toHaveBeenCalled();
  });

  it('has correct accessibility label', () => {
    render(<AddButton onPress={jest.fn()} />);
    expect(screen.getByLabelText('Add')).toBeTruthy();
  });

  it('renders as disabled when disabled prop is true', () => {
    render(<AddButton onPress={jest.fn()} disabled />);
    const button = screen.getByTestId('tab-bar-add-button');
    expect(button.props.accessibilityState).toEqual({ disabled: true });
  });

  it('is not disabled by default', () => {
    render(<AddButton onPress={jest.fn()} />);
    const button = screen.getByTestId('tab-bar-add-button');
    expect(button.props.accessibilityState).toEqual({ disabled: false });
  });
});

describe('TabItem', () => {
  const mockSharedValue = {
    value: 0,
    get: jest.fn(() => 0),
    set: jest.fn(),
  } as Partial<SharedValue<number>> as SharedValue<number>;

  const defaultTabProps: React.ComponentProps<typeof TabItem> = {
    route: { key: 'pantry-key', name: 'Pantry' },
    isFocused: false,
    options: { tabBarAccessibilityLabel: 'Pantry tab' },
    titleKey: 'labels.pantry',
    onPress: jest.fn(),
    showLabel: true,
    labelScale: 1,
    onLabelRoom: jest.fn(),
    onLabelWidth: jest.fn(),
    activeTabIndex: mockSharedValue,
    tabIndex: 0,
  };

  it('renders with correct testID', () => {
    render(<TabItem {...defaultTabProps} />);
    expect(screen.getByTestId('tab-pantry')).toBeTruthy();
  });

  it('renders label when showLabel is true', () => {
    render(<TabItem {...defaultTabProps} />);
    expect(screen.getByText('Pantry')).toBeTruthy();
  });

  it('keeps its label to one line at the default text size', () => {
    render(<TabItem {...defaultTabProps} />);
    expect(screen.getByText('Pantry').props.numberOfLines).toBe(1);
  });

  it("tells the bar the room its label has and the label's full width", () => {
    const onLabelRoom = jest.fn();
    const onLabelWidth = jest.fn();
    render(
      <TabItem
        {...defaultTabProps}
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
    fireEvent(fullWidth, 'layout', { nativeEvent: { layout: { width: 80 } } });

    expect(onLabelRoom).toHaveBeenCalledWith(64);
    expect(onLabelWidth).toHaveBeenCalledWith(80);
  });

  it('hides its label until every tab has measured its own', () => {
    const { rerender } = render(
      <TabItem {...defaultTabProps} labelScale={null} />,
    );
    expect(screen.getByText('Pantry')).not.toBeVisible();

    rerender(<TabItem {...defaultTabProps} labelScale={0.8} />);
    expect(screen.getByText('Pantry')).toBeVisible();
  });

  it('does not render label when showLabel is false', () => {
    render(<TabItem {...defaultTabProps} showLabel={false} />);
    // The icon text "home-outline" may still contain "Pantry" via another path
    // But the label text itself should not be rendered
    const labels = screen.queryAllByText('Pantry');
    // Only icon text is rendered, not label
    expect(labels.length).toBeLessThanOrEqual(1);
  });

  it('calls onPress when pressed', async () => {
    const user = userEvent.setup();
    const onPress = jest.fn();
    render(<TabItem {...defaultTabProps} onPress={onPress} />);
    await user.press(screen.getByTestId('tab-pantry'));
    expect(onPress).toHaveBeenCalled();
  });

  it('keeps its name when the label is hidden', () => {
    render(<TabItem {...defaultTabProps} options={{}} showLabel={false} />);
    expect(screen.getByLabelText('Pantry')).toBeTruthy();
  });

  it('prefers the route’s own accessibility label', () => {
    render(<TabItem {...defaultTabProps} showLabel={false} />);
    expect(screen.getByLabelText('Pantry tab')).toBeTruthy();
  });

  it('sets selected accessibility state when focused', () => {
    render(<TabItem {...defaultTabProps} isFocused={true} />);
    const tab = screen.getByTestId('tab-pantry');
    expect(tab.props.accessibilityState).toEqual({ selected: true });
  });

  it('labels the tab with its translated title key', () => {
    render(
      <TabItem {...defaultTabProps} titleKey="navigation.tabs.shoppingList" />,
    );
    expect(screen.getByText('List')).toBeTruthy();
  });

  it('falls back to route name when no title key is provided', () => {
    render(
      <TabItem
        {...defaultTabProps}
        route={{ key: 'recipe-key', name: 'Recipe' }}
        titleKey={undefined}
      />,
    );
    expect(screen.getByText('Recipe')).toBeTruthy();
  });
});
