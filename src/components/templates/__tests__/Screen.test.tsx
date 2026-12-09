import React from 'react';
import { ScrollView } from 'react-native';
import { Text } from '#components/atoms/Text';
import {
  fireEvent,
  render,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { HeaderShownContext } from '@react-navigation/elements';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { kitTestIDs } from '#components/testIDs';
import { getScrollClearancePadding } from '#constants/layout';
import { t } from '#i18n';
import { lightTheme } from '#theme/themes';
import { Screen, type ScreenHeaderConfig } from '../Screen';

jest.mock('#hooks/navigation/useAppNavigation');

const mockNav = jest
  .requireMock('#hooks/navigation/useAppNavigation')
  .useAppNavigation();

const NO_INSETS = { top: 0, bottom: 0, left: 0, right: 0 };

const scrollContentBottom = () => {
  const host = screen.UNSAFE_getByType(ScrollView);
  const styles: unknown[] = [host.props.contentContainerStyle].flat(Infinity);
  const flat: { paddingBottom?: number } = Object.assign(
    {},
    ...styles.filter(Boolean),
  );
  return flat.paddingBottom;
};

describe('Screen', () => {
  // The floating tab bar and its + overlay a tab root: without the clearance
  // its last rows sit under them, and a short overflow cannot scroll at all.
  it("scrolls a tab root's content out from under the floating tab bar", () => {
    render(
      <Screen header={{ variant: 'tab', title: 'Today' }} scroll="scroll">
        <Text>Shopping List</Text>
      </Screen>,
    );

    expect(scrollContentBottom()).toBeGreaterThanOrEqual(
      getScrollClearancePadding(0),
    );
  });

  it('pads a pushed screen only for its own trailing space', () => {
    render(
      <Screen header={{ title: 'Details', back: jest.fn() }} scroll="scroll">
        <Text>Body</Text>
      </Screen>,
    );

    expect(scrollContentBottom()).toBeLessThan(getScrollClearancePadding(0));
  });

  describe('a footer on a scrolling page', () => {
    // The keyboard-controller mock renders KeyboardStickyView as a View with its props.
    const stickyHosts = () =>
      screen.UNSAFE_root.findAll(
        node =>
          node.props.offset?.closed === 0 && node.props.offset?.opened === 0,
      );

    const layOutFooter = (height: number) => {
      const footer = screen.getByText('Continue').parent?.parent;
      if (!footer) throw new Error('no footer view');
      fireEvent(footer, 'layout', {
        nativeEvent: { layout: { x: 0, y: 0, width: 390, height } },
      });
    };

    // The Unistyles mock passes `uniProps` through unapplied.
    const fieldClearance = (): unknown => {
      const props: { uniProps?: (theme: typeof lightTheme) => unknown } =
        screen.UNSAFE_getByType(ScrollView).props;
      return props.uniProps?.(lightTheme);
    };

    afterEach(() => {
      jest.mocked(useSafeAreaInsets).mockReturnValue(NO_INSETS);
    });

    it('rides above the keyboard, and a focused field clears it', () => {
      render(
        <Screen footer={<Text>Continue</Text>}>
          <Text>Body</Text>
        </Screen>,
      );

      expect(stickyHosts().length).toBeGreaterThan(0);
      layOutFooter(120);
      expect(fieldClearance()).toEqual({
        bottomOffset: 120 + lightTheme.spacing.md,
      });
    });

    // The footer's padding holds the home indicator, which the open keyboard covers.
    it('clears only the part of the footer the keyboard leaves showing', () => {
      jest
        .mocked(useSafeAreaInsets)
        .mockReturnValue({ ...NO_INSETS, top: 47, bottom: 34 });
      render(
        <Screen footer={<Text>Continue</Text>}>
          <Text>Body</Text>
        </Screen>,
      );

      layOutFooter(120);
      expect(fieldClearance()).toEqual({
        bottomOffset: 120 - 34 + lightTheme.spacing.md,
      });
    });

    it('stays put on a page that does not scroll', () => {
      render(
        <Screen scroll="none" footer={<Text>Continue</Text>}>
          <Text>Body</Text>
        </Screen>,
      );

      expect(stickyHosts()).toHaveLength(0);
    });
  });

  describe("under the platform's header", () => {
    const underPlatformHeader = (header: ScreenHeaderConfig) =>
      render(
        <HeaderShownContext.Provider value>
          <Screen header={header}>
            <Text>Body</Text>
          </Screen>
        </HeaderShownContext.Provider>,
      );

    /** What the screen last handed the platform's header. */
    const handedOptions = () =>
      jest.mocked(mockNav.setHeaderOptions).mock.lastCall[0];

    beforeEach(() => jest.clearAllMocks());

    it('hands it the title and actions and draws no bar of its own', async () => {
      const user = userEvent.setup();
      const onEdit = jest.fn();
      underPlatformHeader({
        title: 'Homes',
        back: jest.fn(),
        actions: [
          {
            icon: 'create-outline',
            accessibilityLabel: 'Edit',
            onPress: onEdit,
          },
        ],
      });

      expect(screen.queryByRole('header')).not.toBeOnTheScreen();
      expect(
        screen.queryByTestId(kitTestIDs.headerBackButton),
      ).not.toBeOnTheScreen();
      expect(handedOptions()).toMatchObject({
        title: 'Homes',
        headerLeft: undefined,
      });

      render(handedOptions().headerRight({}));
      await user.press(screen.getByRole('button', { name: 'Edit' }));

      expect(onEdit).toHaveBeenCalledTimes(1);
    });

    it('gives a screen opened alone the back the platform leaves out', async () => {
      const user = userEvent.setup();
      const back = jest.fn();
      mockNav.navigation.canGoBack.mockReturnValueOnce(false);
      underPlatformHeader({ title: 'Homes', back });

      render(handedOptions().headerLeft({}));
      await user.press(
        screen.getByRole('button', { name: t('labels.goBack') }),
      );

      expect(back).toHaveBeenCalledTimes(1);
    });
  });
});
