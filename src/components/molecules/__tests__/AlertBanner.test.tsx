import React from 'react';
import { render, screen, userEvent } from '@testing-library/react-native';
import { t } from '#i18n';
import { AlertBanner } from '../AlertBanner';

describe('AlertBanner', () => {
  it('renders title text', () => {
    render(<AlertBanner title="3 items expired" />);
    expect(screen.getByText('3 items expired')).toBeTruthy();
  });

  it('renders subtitle when provided', () => {
    render(<AlertBanner title="Expired" subtitle="Tap to review and remove" />);
    expect(screen.getByText('Tap to review and remove')).toBeTruthy();
  });

  it('does not render subtitle when not provided', () => {
    render(<AlertBanner title="Expired" />);
    expect(screen.queryByText('Tap to review and remove')).toBeNull();
  });

  it('renders custom icon emoji', () => {
    render(<AlertBanner title="Success" icon="OK" />);
    expect(screen.getByText('OK')).toBeTruthy();
  });

  it('calls onPress when banner is pressed', async () => {
    const user = userEvent.setup();
    const onPress = jest.fn();
    render(<AlertBanner title="Action" onPress={onPress} />);
    await user.press(screen.getByText('Action'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('closes from a control beside its own press, only where it can be dismissed', async () => {
    const user = userEvent.setup();
    const onPress = jest.fn();
    const onDismiss = jest.fn();
    const close = { name: t('labels.close') };
    const { rerender } = render(
      <AlertBanner title="Action" onPress={onPress} onDismiss={onDismiss} />,
    );

    await user.press(screen.getByRole('button', close));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onPress).not.toHaveBeenCalled();

    await user.press(screen.getByRole('button', { name: 'Action' }));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);

    rerender(<AlertBanner title="Action" onPress={onPress} />);
    expect(screen.queryByRole('button', close)).toBeNull();
  });

  it('offers what to do about it, which waits while it cannot be done', async () => {
    const user = userEvent.setup();
    const onPress = jest.fn();
    const { rerender } = render(
      <AlertBanner title="Archived" action={{ label: 'Restore', onPress }} />,
    );
    const restore = () => screen.getByRole('button', { name: 'Restore' });

    await user.press(restore());
    expect(onPress).toHaveBeenCalledTimes(1);

    rerender(
      <AlertBanner
        title="Archived"
        action={{ label: 'Restore', onPress, disabled: true }}
      />,
    );
    expect(restore()).toBeDisabled();
  });

  it('applies testID to container', () => {
    render(<AlertBanner title="Test" testID="alert-banner" />);
    expect(screen.getByTestId('alert-banner')).toBeTruthy();
  });
});
