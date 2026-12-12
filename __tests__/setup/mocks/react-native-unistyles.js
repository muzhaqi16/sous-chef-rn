'use no memo';
jest.mock('react-native-unistyles', () => {
  const { lightTheme } = require('../../../src/theme/themes');

  // The runtime, declared ONCE and handed to every consumer below.
  //
  // `StyleSheet.create(theme => ...)` is the common shape, but the real
  // signature is `(theme, rt)` and a stylesheet is entitled to read `rt` —
  // `rt.screen.height`, `rt.insets`, `rt.colorScheme`. Passing only the theme
  // made any such file throw while being IMPORTED, which surfaces as
  // "Test suite failed to run", not as a failing assertion, and takes down
  // every suite that transitively imports it. Note a stylesheet reads `rt`
  // once at evaluation, so these are constants here as they are in the app.
  const runtime = {
    colorScheme: 'light',
    themeName: 'light',
    contentSizeCategory: 'Medium',
    breakpoint: undefined,
    orientation: 'portrait',
    pixelRatio: 2,
    fontScale: 1,
    screen: { width: 390, height: 844 },
    insets: { top: 0, bottom: 0, left: 0, right: 0 },
    statusBar: { width: 390, height: 44 },
    navigationBar: { width: 390, height: 0 },
  };

  // `useVariants` resolves a style's `variants` as Unistyles' parser does
  // (`cxx/parser/Parser.cpp`): groups merge in declaration order, a group with
  // no selection takes `default`, and `compoundVariants` merge after them. The
  // tables stay on the style, where a test may read the declaration itself.
  const variantKey = value =>
    typeof value === 'boolean'
      ? String(value)
      : typeof value === 'string'
      ? value
      : typeof value === 'number'
      ? String(Math.trunc(value))
      : undefined;

  const resolveVariants = (style, selections) => {
    if (style == null || typeof style !== 'object' || !style.variants) {
      return style;
    }
    const { variants, compoundVariants } = style;
    const resolved = { ...style };
    const pairs = Object.entries(selections)
      .map(([group, value]) => [group, variantKey(value)])
      .filter(([, key]) => key !== undefined);
    for (const [group, options] of Object.entries(variants)) {
      const selected = pairs.find(([name]) => name === group);
      if (!selected) pairs.push([group, 'default']);
      Object.assign(resolved, options[selected ? selected[1] : 'default']);
    }
    for (const compound of compoundVariants ?? []) {
      const applies = pairs.every(
        ([name, key]) =>
          !(name in compound) ||
          (typeof compound[name] === 'boolean' ||
          typeof compound[name] === 'string'
            ? String(compound[name])
            : '') === key,
      );
      if (pairs.length > 0 && applies) Object.assign(resolved, compound.styles);
    }
    return resolved;
  };

  const withVariants = (sheet, selections) =>
    Object.fromEntries(
      Object.entries(sheet)
        .filter(([name]) => name !== 'useVariants')
        .map(([name, style]) => [
          name,
          typeof style === 'function'
            ? (...args) => resolveVariants(style(...args), selections)
            : resolveVariants(style, selections),
        ]),
    );

  return {
    StyleSheet: {
      create: styleFnOrObj => {
        const result =
          typeof styleFnOrObj === 'function'
            ? styleFnOrObj(lightTheme, runtime)
            : styleFnOrObj;
        result.useVariants = jest.fn(selections =>
          withVariants(result, selections ?? {}),
        );
        return result;
      },
      configure: jest.fn(),
      addChangeListener: jest.fn(() => () => {}),
      // Unistyles' StyleSheet is a superset of RN's — delegate the
      // original utilities so tests can flatten style arrays.
      flatten: style => require('react-native').StyleSheet.flatten(style),
    },
    useUnistyles: jest.fn(() => ({
      theme: lightTheme,
      styles: {},
      rt: runtime,
    })),
    useStyles: jest.fn(stylesheet => ({
      styles:
        typeof stylesheet === 'function'
          ? stylesheet(lightTheme, runtime)
          : stylesheet || {},
      theme: lightTheme,
    })),
    useInitialTheme: jest.fn(),
    withUnistyles: jest.fn(component => component),
    UnistyleDependency: {
      Theme: 0,
      ThemeName: 1,
      AdaptiveThemes: 2,
      Breakpoints: 3,
      Variants: 4,
      ColorScheme: 5,
      Dimensions: 6,
      Orientation: 7,
      ContentSizeCategory: 8,
      Insets: 9,
      PixelRatio: 10,
      FontScale: 11,
      StatusBar: 12,
      NavigationBar: 13,
      Ime: 14,
      Rtl: 15,
    },
    UnistylesRuntime: {
      setTheme: jest.fn(),
      setAdaptiveThemes: jest.fn(),
      updateTheme: jest.fn(),
      getTheme: jest.fn(() => lightTheme),
      setRootViewBackgroundColor: jest.fn(),
      ...runtime,
    },
  };
});

jest.mock('react-native-unistyles/reanimated', () => {
  const { lightTheme } = require('../../../src/theme/themes');

  return {
    useAnimatedTheme: jest.fn(() => ({ value: lightTheme })),
  };
});
