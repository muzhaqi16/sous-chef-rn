import React from 'react';
import { createStaticNavigation } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { act, render, screen, userEvent } from '@testing-library/react-native';
import { Text } from '#components/atoms/Text';
import { Screen, type ScreenHeaderConfig } from '#components/templates/Screen';
import { t } from '#i18n';

// The bar is the navigator's, so each screen renders in a real stack, whose
// header reads a real safe-area context.
jest.unmock('@react-navigation/native');
jest.mock(
  'react-native-safe-area-context',
  () => require('react-native-safe-area-context/jest/mock').default,
);

/** Opens `Detail` as a stack's only screen, so there is nothing to pop to. */
const openAlone = async (Detail: React.FC) => {
  const Navigation = createStaticNavigation(
    createNativeStackNavigator({ screens: { Detail } }),
  );
  render(<Navigation />);
  // The container mounts its navigator a promise turn after its first render.
  await act(() => Promise.resolve());
};

const withHeader = (header: ScreenHeaderConfig) => () =>
  (
    <Screen header={header}>
      <Text>Body</Text>
    </Screen>
  );

describe("a scaffold's header on the platform's bar", () => {
  it('puts the actions on the bar and draws no bar of its own', async () => {
    const onEdit = jest.fn();
    await openAlone(
      withHeader({
        title: 'Homes',
        actions: [
          {
            icon: 'create-outline',
            accessibilityLabel: 'Edit',
            onPress: onEdit,
          },
        ],
      }),
    );

    expect(screen.queryByRole('header')).not.toBeOnTheScreen();
    await userEvent.setup().press(screen.getByRole('button', { name: 'Edit' }));

    expect(onEdit).toHaveBeenCalledTimes(1);
  });

  it('gives a screen opened alone the back the platform leaves out', async () => {
    const back = jest.fn();
    await openAlone(withHeader({ title: 'Homes', back }));

    await userEvent
      .setup()
      .press(screen.getByRole('button', { name: t('labels.goBack') }));

    expect(back).toHaveBeenCalledTimes(1);
  });

  it('gives the first screen of a nested stack a back that leaves it', async () => {
    const Nested = createNativeStackNavigator({
      screens: { Inbox: withHeader({ title: 'Inbox' }) },
    });
    const Navigation = createStaticNavigation(
      createNativeStackNavigator({ screens: { Home: () => null, Nested } }),
    );
    render(
      <Navigation
        initialState={{ routes: [{ name: 'Home' }, { name: 'Nested' }] }}
      />,
    );
    await act(() => Promise.resolve());

    await userEvent
      .setup()
      .press(screen.getByRole('button', { name: t('labels.goBack') }));

    expect(screen.queryByText('Body')).not.toBeOnTheScreen();
  });
});
