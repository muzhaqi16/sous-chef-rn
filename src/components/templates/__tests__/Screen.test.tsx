import React from 'react';
import { Keyboard, Platform } from 'react-native';
import { Text } from '#components/atoms/Text';
import { kitTestIDs } from '#components/testIDs';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  FLOATING_BUTTON_GAP,
  getTabBarBottomOffset,
  TAB_BAR_HEIGHT,
} from '#constants/layout';
import { focusedFieldClearance } from '#theme/focusedFieldClearance';
import { lightTheme } from '#theme/themes';
import { windowIs } from '#/test-utils/deviceWindow';
import {
  TabBarActionsProvider,
  useTabBarSetters,
} from '#context/TabBarActionsContext';
import { Screen } from '../Screen';

const NO_INSETS = { top: 0, bottom: 0, left: 0, right: 0 };
const PAGE = 'page';

const scrollContentBottom = () => {
  const host = screen.getByTestId(PAGE);
  const styles: unknown[] = [host.props.contentContainerStyle].flat(Infinity);
  const flat: { paddingBottom?: number } = Object.assign(
    {},
    ...styles.filter(Boolean),
  );
  return flat.paddingBottom;
};

/** Where the tab bar ends, up from the window's edge, and the `+` above it. */
const barTop = (height = TAB_BAR_HEIGHT) => getTabBarBottomOffset(0) + height;
const buttonTop = (height?: number) =>
  barTop(height) + FLOATING_BUTTON_GAP + lightTheme.sizes.fab.md;

/** The tab bar, reporting the height a wrapped label grew it to on a press. */
const GrownBar = () => {
  const { setTabBarHeight } = useTabBarSetters();
  return <Text onPress={() => setTabBarHeight(TAB_BAR_HEIGHT + 30)}>Grow</Text>;
};

describe('Screen', () => {
  afterEach(() => jest.restoreAllMocks());

  // The floating tab bar and its + overlay a tab root: without the clearance
  // its last rows sit under them, and a short overflow cannot scroll at all.
  // Where the + sits in the bar's row, its own row would be left empty.
  it.each([
    { on: 'an upright phone', width: 390, height: 844, above: 'button' },
    { on: 'a phone on its side', width: 844, height: 390, above: 'bar' },
    { on: 'an upright tablet', width: 834, height: 1194, above: 'bar' },
    { on: 'a tablet on its side', width: 1194, height: 834, above: 'bar' },
  ] as const)(
    "scrolls a tab root's content just clear of the $above, on $on",
    ({ width, height, above }) => {
      windowIs({ width, height });
      render(
        <Screen
          header={{ variant: 'tab', title: 'Today' }}
          scroll="scroll"
          scrollTestID={PAGE}
        >
          <Text>Shopping list</Text>
        </Screen>,
      );

      const clears = above === 'button' ? buttonTop() : barTop();
      expect(scrollContentBottom()).toBeGreaterThanOrEqual(clears);
      expect(scrollContentBottom()).toBeLessThan(
        clears + lightTheme.sizes.fab.md,
      );
    },
  );

  it.each([
    { on: 'the page itself', platform: 'android', depth: 0, closes: 1 },
    {
      on: 'the space around its content',
      platform: 'android',
      depth: 1,
      closes: 1,
    },
    {
      on: 'something in its content',
      platform: 'android',
      depth: 2,
      closes: 0,
    },
    // iOS closes it for the page. (react-native's ScrollView)
    { on: 'the page itself', platform: 'ios', depth: 0, closes: 0 },
  ] satisfies { platform: typeof Platform.OS; [key: string]: unknown }[])(
    'closes the keyboard $closes times for a tap on $on, on $platform',
    ({ platform, depth, closes }) => {
      jest.replaceProperty(Platform, 'OS', platform);
      const dismiss = jest.spyOn(Keyboard, 'dismiss').mockClear();
      render(
        <Screen
          header={{ variant: 'tab', title: 'Today' }}
          scroll="scroll"
          scrollTestID={PAGE}
        >
          <Text>Shopping list</Text>
        </Screen>,
      );

      const page = { parentElement: null };
      const content = { parentElement: page };
      fireEvent(screen.getByTestId(PAGE), 'touchEnd', {
        currentTarget: page,
        target: [page, content, { parentElement: content }][depth],
      });

      expect(dismiss).toHaveBeenCalledTimes(closes);
    },
  );

  it('clears a tab bar a wrapped label grew, by the height it reports', () => {
    render(
      <TabBarActionsProvider>
        <GrownBar />
        <Screen
          header={{ variant: 'tab', title: 'Today' }}
          scroll="scroll"
          scrollTestID={PAGE}
        >
          <Text>Shopping list</Text>
        </Screen>
      </TabBarActionsProvider>,
    );
    fireEvent.press(screen.getByText('Grow'));

    expect(scrollContentBottom()).toBeGreaterThanOrEqual(
      buttonTop(TAB_BAR_HEIGHT + 30),
    );
  });

  it('pads a pushed screen only for its own trailing space', () => {
    render(
      <Screen
        header={{ title: 'Details', back: jest.fn() }}
        scroll="scroll"
        scrollTestID={PAGE}
      >
        <Text>Body</Text>
      </Screen>,
    );

    expect(scrollContentBottom()).toBeLessThan(barTop());
  });

  describe('a footer on a scrolling page', () => {
    const layOutFooter = (height: number) => {
      fireEvent(screen.getByTestId(kitTestIDs.screenFooter), 'layout', {
        nativeEvent: { layout: { x: 0, y: 0, width: 390, height } },
      });
    };

    const UPRIGHT = { fontScale: 1, screen: { width: 390, height: 844 } };
    const ON_ITS_SIDE = { fontScale: 1, screen: { width: 844, height: 390 } };

    // The Unistyles mock hands `uniProps` to the host unapplied.
    const fieldClearance = (rt = UPRIGHT): unknown => {
      const props: {
        uniProps?: (theme: typeof lightTheme, rt: typeof UPRIGHT) => unknown;
      } = screen.getByTestId(PAGE).props;
      return props.uniProps?.(lightTheme, rt);
    };

    afterEach(() => {
      jest.mocked(useSafeAreaInsets).mockReturnValue(NO_INSETS);
    });

    it('rides above the keyboard, and a focused field clears it', () => {
      render(
        <Screen footer={<Text>Continue</Text>} scrollTestID={PAGE}>
          <Text>Body</Text>
        </Screen>,
      );

      // The keyboard-controller mock renders KeyboardStickyView as a View.
      const sticky = screen.getByTestId(kitTestIDs.screenStickyFooter);
      expect(sticky).toHaveProp('offset', { closed: 0, opened: 0 });
      expect(sticky).toContainElement(screen.getByText('Continue'));
      layOutFooter(120);
      expect(fieldClearance()).toEqual({
        bottomOffset: 120 + focusedFieldClearance(lightTheme, UPRIGHT),
      });
      // A phone on its side has no room above the keyboard for an error line.
      expect(fieldClearance(ON_ITS_SIDE)).toEqual({
        bottomOffset: 120 + lightTheme.spacing.sm,
      });
    });

    // The footer's padding holds the home indicator, which the open keyboard covers.
    it('clears only the part of the footer the keyboard leaves showing', () => {
      jest
        .mocked(useSafeAreaInsets)
        .mockReturnValue({ ...NO_INSETS, top: 47, bottom: 34 });
      render(
        <Screen footer={<Text>Continue</Text>} scrollTestID={PAGE}>
          <Text>Body</Text>
        </Screen>,
      );

      layOutFooter(120);
      expect(fieldClearance()).toEqual({
        bottomOffset: 120 - 34 + focusedFieldClearance(lightTheme, UPRIGHT),
      });
    });

    it('stays put on a page that does not scroll', () => {
      render(
        <Screen scroll="none" footer={<Text>Continue</Text>}>
          <Text>Body</Text>
        </Screen>,
      );

      expect(screen.getByText('Continue')).toBeVisible();
      expect(screen.queryByTestId(kitTestIDs.screenStickyFooter)).toBeNull();
    });
  });
});
