import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { UnistylesRuntime } from 'react-native-unistyles';
import { applyAppearanceToRuntime } from '#theme/applyAppearance';
import { lightTheme, type Theme } from '#theme/themes';
import { DensityPreference } from '#store/slices/preferenceTypes';
import { Icon, type IconSizeName } from '../Icon';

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

const hidden = { includeHiddenElements: true };

// The glyph is a private-use character: in a pressable with no label of its
// own, iOS would join it into the derived label ("<glyph>, At Giant-Eagle").
describe('Icon', () => {
  it.each([
    ['a colour', { color: '#123456' }],
    ['a tone', { tone: 'primary' as const }],
    ['the default colour', {}],
    ['an app glyph', { name: 'sort' }],
  ])('stays out of the accessibility tree with %s', (_label, props) => {
    render(<Icon name="storefront-outline" testID="glyph" {...props} />);

    expect(screen.queryByTestId('glyph')).toBeNull();
    // Hidden on each platform: iOS reads the first, Android the second.
    const glyph = screen.getByTestId('glyph', hidden);
    expect(glyph).toHaveProp('accessibilityElementsHidden', true);
    expect(glyph).toHaveProp(
      'importantForAccessibility',
      'no-hide-descendants',
    );
  });

  // Spec app/controls, "Larger display density": every icon grows by the same
  // step, a row's small glyph as much as a header's.
  it('grows every icon by the same step at a larger density', () => {
    const steps: IconSizeName[] = ['xs', 'md'];
    render(
      <>
        {steps.map(step => (
          <Icon key={step} name="add" size={step} testID={`glyph-${step}`} />
        ))}
      </>,
    );
    // The Unistyles mock hands the glyph `uniProps` unapplied: the size
    // Unistyles would give it under `theme`.
    const sizeUnder = (step: IconSizeName, theme: Theme): number =>
      screen.getByTestId(`glyph-${step}`, hidden).props.uniProps(theme).size;
    const comfortable = themeAt(DensityPreference.COMFORTABLE);
    const spacious = themeAt(DensityPreference.SPACIOUS);

    const growth = steps.map(
      step => sizeUnder(step, spacious) / sizeUnder(step, comfortable),
    );

    for (const ratio of growth) expect(ratio).toBeCloseTo(1.15, 1);
  });
});
