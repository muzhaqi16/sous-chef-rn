import React from 'react';
import type { ViewStyle } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import {
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react-native';
import { Header } from '#components/organisms/Header';
import { UnistylesRuntime } from 'react-native-unistyles';
import {
  BarActions,
  gutterTargetGeometry,
  type BarAction,
} from '#components/molecules/BarActions';
import { applyAppearanceToRuntime } from '#theme/applyAppearance';
import { DensityPreference } from '#store/slices/preferenceTypes';
import { TabScreenHeader } from '#components/molecules/TabScreenHeader';
import { kitTestIDs } from '#components/testIDs';
import { Screen } from '#components/templates/Screen';
import { lightTheme, type Theme } from '#theme/themes';

/**
 * The kit's bar, a sheet's and a screen's outside a navigator, puts its back
 * glyph where the page content starts. The glyph sits centred in its touch
 * target, so the bar inset plus the target's slack must equal the gutter.
 */

const { layout, sizes } = lightTheme;
const GLYPH_SLACK = (sizes.touchTarget.md - sizes.icon.md) / 2;

const flat = (style: unknown): ViewStyle =>
  StyleSheet.flatten(style as ViewStyle) ?? {};

/** The style of `Header`'s bar, whose inset holds its targets' slack. */
const headerBar = () =>
  flat(screen.getByTestId(kitTestIDs.headerBar).props.style);

/** The group of bar actions that holds the action `testID`. */
const groupHolding = (testID: string) => {
  const group = screen
    .getAllByTestId(kitTestIDs.barActions)
    .find(candidate => within(candidate).queryByTestId(testID));
  if (!group) throw new Error(`no group of bar actions holds ${testID}`);
  return group;
};

describe('header bars put the back glyph on the page gutter', () => {
  it('Header', () => {
    render(<Header title="Title" onBack={jest.fn()} />);

    expect(screen.getByTestId(kitTestIDs.headerBackButton)).toHaveStyle({
      minWidth: sizes.touchTarget.md,
    });
    expect(Number(headerBar().paddingHorizontal) + GLYPH_SLACK).toBe(
      layout.pageGutter,
    );
  });
});

/**
 * A trailing action obeys the same rule as the back glyph, whether it is an
 * icon or a label. `Header` reserves the target's slack in its inset, so each
 * target is whole and a label is padded by the slack an icon has; a bar on a
 * content gutter has whole targets too, pulled out so the glyph takes the edge.
 */
describe('bar actions put their outermost glyph on the page gutter', () => {
  const ACTIONS: BarAction[] = [
    {
      icon: 'add',
      accessibilityLabel: 'Add',
      onPress: jest.fn(),
      testID: 'icon-action',
    },
    { label: 'Save', onPress: jest.fn(), testID: 'text-action' },
  ];

  it('Header: every target is whole, a label padded like an icon', () => {
    render(<Header title="Title" rightActions={ACTIONS} />);
    const text = screen.getByTestId('text-action');

    expect(screen.getByTestId('icon-action')).toHaveStyle({
      minWidth: sizes.touchTarget.md,
    });
    expect(text).toHaveStyle({ minHeight: sizes.touchTarget.md });
    expect(
      Number(headerBar().paddingHorizontal) +
        Number(flat(text.props.style).paddingHorizontal),
    ).toBe(layout.pageGutter);
  });

  // Hit slop past the bar's bounds is dead, so the target is a real box.
  it('a gutter bar: whole targets, pulled out so the glyph takes the edge', () => {
    render(<TabScreenHeader title="Title" actions={ACTIONS} />);
    const { pull } = gutterTargetGeometry(lightTheme);

    const icon = screen.getByTestId('icon-action');
    expect(icon).toHaveStyle({ minWidth: sizes.touchTarget.min });
    expect(icon.props.hitSlop).toBeUndefined();
    expect(groupHolding('icon-action')).toHaveStyle({
      marginHorizontal: -pull,
    });
    expect(screen.getByTestId('text-action')).toHaveStyle({
      paddingHorizontal: pull,
    });
  });

  // A sheet's title row holds one whether or not it has actions, and an empty
  // group pulled out hands its pull to the title, which overruns the gutter.
  it('a gutter bar with nothing in it takes no room from the title beside it', () => {
    render(<BarActions placement="gutter" />);

    expect(screen.getByTestId(kitTestIDs.barActions)).not.toHaveStyle({
      marginHorizontal: expect.anything(),
    });
  });

  it('glyphs sit the same distance apart in either bar', () => {
    const gapOf = () =>
      Number(flat(groupHolding('icon-action').props.style).gap);

    render(<Header title="Title" rightActions={ACTIONS} />);
    const barGap = gapOf();
    screen.unmount();
    render(<TabScreenHeader title="Title" actions={ACTIONS} />);

    expect(barGap + 2 * GLYPH_SLACK).toBe(
      gapOf() + 2 * gutterTargetGeometry(lightTheme).pull,
    );
  });
});

/** The light theme `applyAppearanceToRuntime` hands Unistyles at `density`. */
function themeAt(density: DensityPreference): Theme {
  const runtime = jest.mocked(UnistylesRuntime);
  runtime.updateTheme.mockClear();
  applyAppearanceToRuntime({
    primaryColorOverride: null,
    densityPreference: density,
    fontScalePreference: null,
    highContrast: false,
  });
  const light = runtime.updateTheme.mock.calls.find(
    ([name]) => name === 'light',
  );
  if (!light) throw new Error('no light theme was built');
  return light[1](lightTheme);
}

// The glyph grows with density; a gutter target measured 40/44/48 pt when its
// slack was fixed. It stays at the floor, with the glyph on the gutter.
describe('a gutter target at every density', () => {
  it.each([
    DensityPreference.COMPACT,
    DensityPreference.COMFORTABLE,
    DensityPreference.SPACIOUS,
  ])('stays at the floor with its glyph on the gutter: %s', density => {
    const theme = themeAt(density);
    const { box, pull } = gutterTargetGeometry(theme);

    expect(box).toBe(lightTheme.sizes.touchTarget.min);
    expect(theme.sizes.icon.md + 2 * pull).toBe(box);
  });
});

describe('standard header titles', () => {
  it('are always centred', () => {
    render(
      <Screen header={{ title: 'Appearance', back: jest.fn() }}>{null}</Screen>,
    );

    expect(screen.getByRole('header', { name: 'Appearance' })).toHaveStyle({
      textAlign: 'center',
    });
  });

  it('sit on the bar centre when only one side has actions', () => {
    render(<Header title="Home details" onBack={jest.fn()} centerTitle />);

    // One group of actions per side, each measured as it lays out.
    const groups = screen.getAllByTestId(kitTestIDs.barActions);
    expect(groups).toHaveLength(2);
    const [left, right] = groups;
    if (!left || !right) throw new Error('expected a group on each side');
    const layoutOfWidth = (width: number) => ({
      nativeEvent: { layout: { x: 0, y: 0, width, height: 44 } },
    });
    fireEvent(left, 'layout', layoutOfWidth(44));
    fireEvent(right, 'layout', layoutOfWidth(0));

    const { marginLeft, marginRight } = flat(
      screen.getByText('Home details').props.style,
    );
    expect(44 + Number(marginLeft)).toBe(0 + Number(marginRight));
  });
});
