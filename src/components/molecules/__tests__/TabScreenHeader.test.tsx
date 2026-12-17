import React from 'react';
import {
  fireEvent,
  render,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { measuresAt } from '#/test-utils/builders/layout';
import { TabScreenHeader } from '#components/molecules/TabScreenHeader';
import type { BarAction } from '#components/molecules/BarActions';

const RECT = { x: 16, y: 60, width: 140, height: 28 };

const action = (key: string): BarAction => ({
  icon: 'add',
  accessibilityLabel: key,
  onPress: jest.fn(),
  testID: key,
});

describe('TabScreenHeader', () => {
  it('shows its title, which opens nothing', () => {
    render(<TabScreenHeader title="Recipes" />);
    expect(screen.getByRole('header', { name: 'Recipes' })).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('holds two actions', () => {
    render(
      <TabScreenHeader title="Plan" actions={[action('a'), action('b')]} />,
    );
    expect(screen.getByTestId('a')).toBeTruthy();
    expect(screen.getByTestId('b')).toBeTruthy();
  });

  it('refuses a third action, which belongs in one of the two', () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(() =>
      render(
        <TabScreenHeader
          title="Plan"
          actions={[action('a'), action('b'), action('c')]}
        />,
      ),
    ).toThrow(/at most 2/);
    jest.restoreAllMocks();
  });

  it('opens the picker from a title that names a switchable thing', async () => {
    const user = userEvent.setup();
    const onPress = jest.fn();
    render(
      <TabScreenHeader
        title="Weekly"
        switchable={{
          onPress,
          testID: 'title-switch',
          accessibilityHint: 'Switch plan',
        }}
      />,
    );
    const title = screen.getByRole('button', { name: 'Weekly' });
    expect(screen.getByHintText('Switch plan')).toBe(title);
    await user.press(title);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('reports where a switchable title sits, for a spotlight', () => {
    const frame = jest
      .spyOn(global, 'requestAnimationFrame')
      .mockImplementation(callback => {
        callback(0);
        return 0;
      });
    const onMeasure = jest.fn();
    render(
      <TabScreenHeader
        title="Test Home"
        switchable={{ onPress: jest.fn(), testID: 'title-switch', onMeasure }}
      />,
    );
    measuresAt(RECT);

    // The title's row measures itself as it lays out.
    fireEvent(screen.getByText('Test Home'), 'layout');

    expect(onMeasure).toHaveBeenCalledWith(RECT);
    frame.mockRestore();
  });
});
