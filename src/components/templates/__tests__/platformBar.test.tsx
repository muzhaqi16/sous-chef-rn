import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { screen, userEvent } from '@testing-library/react-native';
import {
  renderOnDevice,
  renderScreenOnDevice,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { Text } from '#components/atoms/Text';
import { CollapsingHeroDetail } from '#components/templates/CollapsingHeroDetail';
import { kitTestIDs } from '#components/testIDs';
import { Screen, type ScreenHeaderConfig } from '#components/templates/Screen';
import { t } from '#i18n';
import { spacing } from '#theme/foundations/spacing';

type Rendered = ReturnType<typeof screen.getByTestId>;

/** The nearest drawn view around `element`. */
const viewAround = (element: Rendered): Rendered => {
  for (let node = element.parent; node; node = node.parent) {
    if (typeof node.type === 'string') return node;
  }
  throw new Error('nothing is drawn around it');
};

/** Opens `Detail` as its stack's only screen, so there is nothing to pop to. */
const openAlone = (Detail: React.FC) => renderOnDevice(<Detail />);

const withHeader = (header: ScreenHeaderConfig) => () =>
  (
    <Screen header={header}>
      <Text>Body</Text>
    </Screen>
  );

describe("a scaffold's header on the platform's bar", () => {
  it('puts the actions on the bar and draws no bar of its own', async () => {
    const onEdit = jest.fn();
    openAlone(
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

  it('keeps a title clear of the chips over a photo', () => {
    openAlone(() => (
      <CollapsingHeroDetail
        title="Nutella"
        onBack={jest.fn()}
        actions={[
          {
            icon: 'cart-outline',
            accessibilityLabel: 'Buy',
            onPress: jest.fn(),
          },
        ]}
        renderHero={() => null}
      >
        <Text>Body</Text>
      </CollapsingHeroDetail>
    ));

    const [before, after] = screen
      .getAllByTestId(kitTestIDs.barActions)
      .map(viewAround);
    expect(before).toHaveStyle({ paddingEnd: spacing.sm });
    expect(after).toHaveStyle({ paddingStart: spacing.sm });
  });

  it('gives a screen opened alone the back the platform leaves out', async () => {
    const back = jest.fn();
    openAlone(withHeader({ title: 'Homes', back }));

    await userEvent
      .setup()
      .press(screen.getByRole('button', { name: t('labels.goBack') }));

    expect(back).toHaveBeenCalledTimes(1);
  });

  it('gives the first screen of a nested stack a back that leaves it', async () => {
    const Nested = createNativeStackNavigator({
      screens: { Inbox: withHeader({ title: 'Inbox' }) },
    });
    renderScreenOnDevice(
      Nested,
      { name: 'Nested' },
      { from: { name: 'Home' } },
    );

    await userEvent
      .setup()
      .press(screen.getByRole('button', { name: t('labels.goBack') }));

    expect(screen.getByText(standInText('Home'))).toBeVisible();
    expect(screen.queryByText('Body')).toBeNull();
  });
});
