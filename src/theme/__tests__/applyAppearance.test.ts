import chroma from 'chroma-js';
import { UnistylesRuntime } from 'react-native-unistyles';
import type { AppearanceSettings } from '#platform/ports';
import { FontScalePreference } from '#store/slices/preferenceTypes';
import { applyAppearanceToRuntime } from '../applyAppearance';
import { MAX_FONT_SCALE } from '../foundations/type';
import { darkTheme, lightTheme, type ThemeColors } from '../themes';

const runtime = jest.mocked(UnistylesRuntime);
const AA_BODY = 4.5;

/** The fills the Appearance screen offers as the brand; the first is the default `primary`. */
const BRAND_SWATCHES = [
  lightTheme.colors.primary,
  '#2563EB',
  '#16A34A',
  '#7C3AED',
  '#DC2626',
  '#f51aff',
];

const DEFAULTS: AppearanceSettings = {
  primaryColorOverride: null,
  densityPreference: null,
  fontScalePreference: null,
  highContrast: false,
};

/** The colours `applyAppearanceToRuntime` hands Unistyles for each theme. */
function built(settings: Partial<AppearanceSettings>) {
  runtime.updateTheme.mockClear();
  applyAppearanceToRuntime({ ...DEFAULTS, ...settings });
  const colors: Partial<Record<'light' | 'dark', ThemeColors>> = {};
  for (const [name, updater] of runtime.updateTheme.mock.calls) {
    if (name === 'light') colors.light = updater(lightTheme).colors;
    if (name === 'dark') colors.dark = updater(darkTheme).colors;
  }
  return colors;
}

/** The grounds `toneContrast.test.ts` reads the `accent` tone on. */
const pageGrounds = (c: ThemeColors) => [
  c.background,
  c.backgroundSecondary,
  c.surface,
];

describe('primaryText for a picked brand', () => {
  it('reads at AA on every page ground for every brand swatch in both themes', () => {
    const failing = BRAND_SWATCHES.flatMap(swatch => {
      const themes = built({ primaryColorOverride: swatch });
      return (['light', 'dark'] as const).flatMap(name => {
        const c = themes[name];
        if (!c) return [`${name}: not built`];
        return pageGrounds(c)
          .filter(ground => chroma.contrast(c.primaryText, ground) < AA_BODY)
          .map(ground => `${swatch} ${name} ${c.primaryText} on ${ground}`);
      });
    });

    expect(failing).toEqual([]);
  });
});

describe('a saved brand colour', () => {
  it('falls back to the default brand when no content reads on it at AA', () => {
    // Teal (#0D9488) tops out at 4.44:1, which is why Appearance stopped offering it.
    const themes = built({ primaryColorOverride: '#0D9488' });

    expect(themes.light?.primary).toBe(lightTheme.colors.primary);
    expect(themes.dark?.primary).toBe(darkTheme.colors.primary);
  });
});

describe('High Contrast with the default brand', () => {
  it('lifts every brand pairing the default keeps below AA', () => {
    const themes = built({ highContrast: true });
    const failing = (['light', 'dark'] as const).flatMap(name => {
      const c = themes[name];
      if (!c) return [`${name}: not built`];
      const pairs: [string, string, string][] = [
        ['onPrimary on primary', c.onPrimary, c.primary],
        ...pageGrounds(c).map((ground): [string, string, string] => [
          'primaryText on page',
          c.primaryText,
          ground,
        ]),
      ];
      for (const ground of [
        'inputBackground',
        'surface',
        'surfaceVariant',
      ] as const) {
        pairs.push([
          'inputPlaceholder on ' + ground,
          c.inputPlaceholder,
          c[ground],
        ]);
      }
      // The dark tints are translucent; `toneContrast.test.ts` holds them painted.
      if (name === 'light') {
        pairs.push([
          'onPrimaryLight on its tint',
          c.onPrimaryLight,
          c.primaryLight,
        ]);
      }
      return pairs
        .filter(([, fg, bg]) => chroma.contrast(fg, bg) < AA_BODY)
        .map(([what, fg, bg]) => `${name} ${what}: ${fg} on ${bg}`);
    });

    expect(failing).toEqual([]);
  });
});

/** The light theme `applyAppearanceToRuntime` hands Unistyles. */
function builtLight(settings: Partial<AppearanceSettings>) {
  runtime.updateTheme.mockClear();
  applyAppearanceToRuntime({ ...DEFAULTS, ...settings });
  const [, updater] =
    runtime.updateTheme.mock.calls.find(([name]) => name === 'light') ?? [];
  if (!updater) throw new Error('no light theme was applied');
  return updater(lightTheme);
}

/**
 * Body text's drawn size with the phone's text at `phoneScale`: React Native
 * multiplies by the phone's scale, up to the `Text` atom's
 * `maxFontSizeMultiplier`.
 */
const drawnBody = (theme: ReturnType<typeof builtLight>, phoneScale: number) =>
  theme.type.body.fontSize * Math.min(phoneScale, theme.maxFontScaleMultiplier);

const BODY = lightTheme.type.body.fontSize;

describe('the text size', () => {
  it("leaves the phone's text size as it is by default", () => {
    const theme = builtLight({});

    expect(drawnBody(theme, 1)).toBe(BODY);
    expect(drawnBody(theme, 1.5)).toBe(BODY * 1.5);
  });

  it("adjusts the phone's text size, up to the cap", () => {
    const smaller = builtLight({ fontScalePreference: FontScalePreference.SM });
    const largest = builtLight({ fontScalePreference: FontScalePreference.XL });

    // The app's size rounds to whole points; the phone's scale applies on top.
    expect(drawnBody(smaller, 1.5)).toBe(Math.round(BODY * 0.9) * 1.5);
    expect(drawnBody(largest, 1.2)).toBe(Math.round(BODY * 1.3) * 1.2);
    expect(drawnBody(largest, 2)).toBeCloseTo(BODY * MAX_FONT_SCALE, 0);
  });
});
