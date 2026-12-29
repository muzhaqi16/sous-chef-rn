import React from 'react';
import { Text } from '#components/atoms/Text';
import { kitTestIDs } from '#components/testIDs';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getScrollClearancePadding, TAB_BAR_HEIGHT } from '#constants/layout';
import { focusedFieldClearance } from '#theme/focusedFieldClearance';
import { lightTheme } from '#theme/themes';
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

/** The tab bar, reporting the height a wrapped label grew it to on a press. */
const GrownBar = () => {
  const { setTabBarHeight } = useTabBarSetters();
  return <Text onPress={() => setTabBarHeight(TAB_BAR_HEIGHT + 30)}>Grow</Text>;
};

describe('Screen', () => {
  // The floating tab bar and its + overlay a tab root: without the clearance
  // its last rows sit under them, and a short overflow cannot scroll at all.
  it("scrolls a tab root's content out from under the floating tab bar", () => {
    render(
      <Screen
        header={{ variant: 'tab', title: 'Today' }}
        scroll="scroll"
        scrollTestID={PAGE}
      >
        <Text>Shopping list</Text>
      </Screen>,
    );

    expect(scrollContentBottom()).toBeGreaterThanOrEqual(
      getScrollClearancePadding(0, TAB_BAR_HEIGHT),
    );
  });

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
      getScrollClearancePadding(0, TAB_BAR_HEIGHT + 30),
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

    expect(scrollContentBottom()).toBeLessThan(
      getScrollClearancePadding(0, TAB_BAR_HEIGHT),
    );
  });

  describe('a footer on a scrolling page', () => {
    const layOutFooter = (height: number) => {
      fireEvent(screen.getByTestId(kitTestIDs.screenFooter), 'layout', {
        nativeEvent: { layout: { x: 0, y: 0, width: 390, height } },
      });
    };

    // The Unistyles mock hands `uniProps` to the host unapplied.
    const fieldClearance = (): unknown => {
      const props: {
        uniProps?: (
          theme: typeof lightTheme,
          rt: { fontScale: number },
        ) => unknown;
      } = screen.getByTestId(PAGE).props;
      return props.uniProps?.(lightTheme, { fontScale: 1 });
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
        bottomOffset: 120 + focusedFieldClearance(lightTheme, 1),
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
        bottomOffset: 120 - 34 + focusedFieldClearance(lightTheme, 1),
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
