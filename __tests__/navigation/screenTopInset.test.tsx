import React from 'react';
import { View } from 'react-native';
import { barTitle, renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  topInsetScreenLayout,
  topInsetWith,
  edgeToEdgeScreenLayout,
  navigatorScreenLayout,
} from '#navigation/layouts/TopInsetLayout';
import { Screen, type ScreenProps } from '#components/templates/Screen';
import { Text } from '#components/atoms/Text';

/**
 * The top inset is applied by the NAVIGATOR, once per screen, and `Screen`
 * never applies it. Two writers are one status bar of dead space that only
 * shows on a device with a notch — invisible to typecheck, lint and every
 * other test. A layout and a template can each apply the inset correctly on
 * their own and twice together, so the COMPOSITION is what renders here.
 */

jest.mock('#components/organisms/Header', () => {
  const { View: RNView } = require('react-native');
  return { Header: () => <RNView testID="header" /> };
});

const STATUS_BAR = 47;

/** Every `paddingTop` in the tree that equals the mocked inset. */
const insetPaddings = (json: unknown): number[] => {
  const found: number[] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (!node || typeof node !== 'object') return;
    const el = node as { props?: Record<string, unknown>; children?: unknown };
    const style = el.props?.style;
    for (const entry of [style].flat(3)) {
      const pt = (entry as { paddingTop?: unknown } | undefined)?.paddingTop;
      if (pt === STATUS_BAR) found.push(pt);
    }
    walk(el.children);
  };
  walk(json);
  return found;
};

describe('the top inset is applied exactly once', () => {
  beforeEach(() => {
    (useSafeAreaInsets as jest.Mock).mockReturnValue({
      top: STATUS_BAR,
      bottom: 0,
      left: 0,
      right: 0,
    });
  });

  afterAll(() => {
    (useSafeAreaInsets as jest.Mock).mockReturnValue({
      top: 0,
      bottom: 0,
      left: 0,
      right: 0,
    });
  });

  it('reads the inset at all, so the counts below are not vacuous', () => {
    const tree = renderOnDevice(
      topInsetScreenLayout({ children: <View /> }),
    ).toJSON();
    expect(insetPaddings(tree)).toHaveLength(1);
  });

  it('leaves the inset to the platform bar for a Screen with a standard header', () => {
    const tree = renderOnDevice(
      topInsetScreenLayout({
        children: (
          <Screen header={{ variant: 'standard', title: 'T' }}>
            <Text role="body">content</Text>
          </Screen>
        ),
      }),
    ).toJSON();

    expect(barTitle()).toBe('T');
    expect(insetPaddings(tree)).toHaveLength(0);
  });

  const cases: Array<[string, ScreenProps]> = [
    [
      'a tab header',
      { children: null, header: { variant: 'tab', title: 'T' } },
    ],
    ['no header', { children: null, header: { variant: 'none' } }],
    ['scroll="scroll"', { children: null, scroll: 'scroll' }],
    ['scroll="none"', { children: null, scroll: 'none' }],
    ['scroll="list"', { children: null, scroll: 'list' }],
  ];

  it.each(cases)(
    'adds no second inset for a Screen with %s',
    (_label, props) => {
      const tree = renderOnDevice(
        topInsetScreenLayout({
          children: (
            <Screen {...props}>
              <Text role="body">content</Text>
            </Screen>
          ),
        }),
      ).toJSON();

      expect(insetPaddings(tree)).toHaveLength(1);
    },
  );

  it('applies it once through a boundary-wrapping layout', () => {
    const Boundary = ({ children }: { children: React.ReactNode }) => (
      <View>{children}</View>
    );
    const tree = renderOnDevice(
      topInsetWith(Boundary)({
        children: (
          <Screen header={{ variant: 'none' }}>
            <Text role="body">content</Text>
          </Screen>
        ),
      }),
    ).toJSON();

    expect(insetPaddings(tree)).toHaveLength(1);
  });

  it.each([
    ['an edge-to-edge screen', edgeToEdgeScreenLayout],
    ['a nested navigator', navigatorScreenLayout],
  ])('applies none for %s', (_label, layout) => {
    const tree = renderOnDevice(
      <>
        {layout({
          children: (
            <Screen header={{ variant: 'none' }}>
              <Text role="body">content</Text>
            </Screen>
          ),
        })}
      </>,
    ).toJSON();

    expect(insetPaddings(tree)).toHaveLength(0);
  });
});

// In landscape a cutout or rounded corner sits at a side; the same layout
// keeps every screen clear of it, once.
describe('the side insets are applied exactly once', () => {
  const CUTOUT = 48;
  const leftPaddings = (json: unknown): number[] => {
    const found: number[] = [];
    const walk = (node: unknown): void => {
      if (Array.isArray(node)) {
        node.forEach(walk);
        return;
      }
      if (!node || typeof node !== 'object') return;
      const el = node as {
        props?: Record<string, unknown>;
        children?: unknown;
      };
      for (const entry of [el.props?.style].flat(3)) {
        const pl = (entry as { paddingLeft?: unknown } | undefined)
          ?.paddingLeft;
        if (pl === CUTOUT) found.push(pl);
      }
      walk(el.children);
    };
    walk(json);
    return found;
  };

  beforeEach(() => {
    (useSafeAreaInsets as jest.Mock).mockReturnValue({
      top: 0,
      bottom: 0,
      left: CUTOUT,
      right: 0,
    });
  });

  afterAll(() => {
    (useSafeAreaInsets as jest.Mock).mockReturnValue({
      top: 0,
      bottom: 0,
      left: 0,
      right: 0,
    });
  });

  it('insets a Screen inside the layout once', () => {
    const tree = renderOnDevice(
      topInsetScreenLayout({
        children: (
          <Screen header={{ variant: 'tab', title: 'T' }}>
            <Text role="body">content</Text>
          </Screen>
        ),
      }),
    ).toJSON();

    expect(leftPaddings(tree)).toHaveLength(1);
  });
});
