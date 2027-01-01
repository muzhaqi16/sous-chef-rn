import React from 'react';
import { render, screen, userEvent } from '@testing-library/react-native';
import { lightTheme } from '#theme/themes';
import { toastService } from '#services/toastService';
import { IconButton, iconTargetSlack } from '../IconButton';

describe('IconButton', () => {
  const mockOnPress = jest.fn();

  beforeEach(() => {
    mockOnPress.mockClear();
  });

  it('calls onPress when pressed', async () => {
    const user = userEvent.setup();
    render(
      <IconButton
        name="close"
        onPress={mockOnPress}
        accessibilityLabel="Close"
        testID="icon-btn"
      />,
    );
    await user.press(screen.getByTestId('icon-btn'));
    expect(mockOnPress).toHaveBeenCalledTimes(1);
  });

  it('does not call onPress when disabled', async () => {
    const user = userEvent.setup();
    render(
      <IconButton
        name="close"
        onPress={mockOnPress}
        accessibilityLabel="Close"
        disabled
        testID="icon-btn"
      />,
    );
    await user.press(screen.getByTestId('icon-btn'));
    expect(mockOnPress).not.toHaveBeenCalled();
  });

  it('says why it can’t run, with its name and when pressed', async () => {
    render(
      <IconButton
        name="cart-outline"
        onPress={mockOnPress}
        accessibilityLabel="Add"
        disabledReason="Ask the owner first"
      />,
    );

    const button = screen.getByLabelText('Add, Ask the owner first');
    expect(button).toBeDisabled();
    await userEvent.setup().press(button);

    expect(toastService.info).toHaveBeenCalledWith('Ask the owner first');
    expect(mockOnPress).not.toHaveBeenCalled();
  });

  it('has correct accessibility label', () => {
    render(
      <IconButton
        name="settings"
        onPress={mockOnPress}
        accessibilityLabel="Open settings"
      />,
    );
    expect(screen.getByLabelText('Open settings')).toBeTruthy();
  });

  it('has accessibilityRole button by default', () => {
    render(
      <IconButton
        name="edit"
        onPress={mockOnPress}
        accessibilityLabel="Edit"
      />,
    );
    expect(screen.getByRole('button')).toBeTruthy();
  });

  it('sets disabled accessibility state', () => {
    render(
      <IconButton
        name="delete"
        onPress={mockOnPress}
        accessibilityLabel="Delete"
        disabled
        testID="icon-btn"
      />,
    );
    expect(screen.getByTestId('icon-btn')).toBeDisabled();
  });

  it('renders with testID', () => {
    render(
      <IconButton
        name="menu"
        onPress={mockOnPress}
        accessibilityLabel="Menu"
        testID="menu-btn"
      />,
    );
    expect(screen.getByTestId('menu-btn')).toBeTruthy();
  });

  // The fill is drawn at its own size; the target stays the platform floor.
  it('draws a fill at its size inside a floor-sized target', () => {
    render(
      <IconButton
        name="add"
        onPress={mockOnPress}
        accessibilityLabel="Add"
        filled={{ size: 'sm', tone: 'primaryLight' }}
        testID="add-btn"
      />,
    );

    expect(screen.getByTestId('add-btn')).toHaveStyle({
      minWidth: lightTheme.sizes.touchTarget.min,
      minHeight: lightTheme.sizes.touchTarget.min,
    });
    // The first host view inside the target.
    let [fill] = screen.getByTestId('add-btn').children;
    while (fill && typeof fill !== 'string' && typeof fill.type !== 'string') {
      [fill] = fill.children;
    }
    expect(fill).toHaveStyle({
      width: lightTheme.sizes.iconFill.sm,
      height: lightTheme.sizes.iconFill.sm,
    });
  });

  // A pulled button lays out at what it draws; its target overhangs by the
  // slack, so the padding and gap around it space the glyph.
  describe('pulled', () => {
    const glyphSlack =
      (lightTheme.sizes.touchTarget.min - lightTheme.sizes.icon.sm) / 2;
    const renderPulled = (
      pulled: boolean | 'start' | 'end',
      filled?: { size: 'md'; tone: 'primaryLight' },
    ) =>
      render(
        <IconButton
          name="add"
          size="sm"
          onPress={mockOnPress}
          accessibilityLabel="Add"
          pulled={pulled}
          testID="add-btn"
          {...(filled ? { filled } : {})}
        />,
      );

    it('reaches past its glyph by the slack on every side', () => {
      renderPulled(true);
      expect(iconTargetSlack(lightTheme, 'sm')).toBe(glyphSlack);
      expect(screen.getByTestId('add-btn')).toHaveStyle({
        minWidth: lightTheme.sizes.touchTarget.min,
        marginVertical: -glyphSlack,
        marginStart: -glyphSlack,
        marginEnd: -glyphSlack,
      });
    });

    it('keeps the side beside another target whole', () => {
      renderPulled('end');
      const button = screen.getByTestId('add-btn');
      expect(button).toHaveStyle({
        marginVertical: -glyphSlack,
        marginEnd: -glyphSlack,
      });
      expect(button).not.toHaveStyle({ marginStart: -glyphSlack });
    });

    it('measures a filled button to its fill', () => {
      renderPulled(true, { size: 'md', tone: 'primaryLight' });
      const fillSlack =
        (lightTheme.sizes.touchTarget.min - lightTheme.sizes.iconFill.md) / 2;
      expect(iconTargetSlack(lightTheme, 'sm', 'md')).toBe(fillSlack);
      expect(screen.getByTestId('add-btn')).toHaveStyle({
        marginStart: -fillSlack,
        marginEnd: -fillSlack,
      });
    });
  });

  it('waits while loading, and says so', async () => {
    render(
      <IconButton
        name="send"
        onPress={mockOnPress}
        accessibilityLabel="Send"
        filled={{ size: 'xl', tone: 'primary' }}
        loading
      />,
    );

    const button = screen.getByRole('button', { name: 'Send' });
    expect(button).toBeDisabled();
    expect(button).toBeBusy();
    await userEvent.setup().press(button);
    expect(mockOnPress).not.toHaveBeenCalled();
  });
});
