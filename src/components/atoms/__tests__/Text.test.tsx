import React from 'react';
import { act, render, renderHook, screen } from '@testing-library/react-native';
import { useThemePreferences } from '#store/displaySettings';
import { FontScalePreference } from '#store/slices/preferenceTypes';
import { MAX_FONT_SCALE } from '#theme/foundations/type';
import { FONT_SCALE_META } from '#theme/foundations/appearanceConfig';
import { AnimatedText, Text } from '../Text';

describe('Text', () => {
  it("leaves the phone's text size only what the app's own leaves of the ceiling", () => {
    const settings = renderHook(() => useThemePreferences());
    render(
      <>
        <Text>Milk</Text>
        <AnimatedText>Eggs</AnimatedText>
      </>,
    );

    for (const size of Object.values(FontScalePreference)) {
      act(() => settings.result.current.setFontScalePreference(size));

      for (const text of [screen.getByText('Milk'), screen.getByText('Eggs')]) {
        const { maxFontSizeMultiplier } = text.props;
        expect(
          maxFontSizeMultiplier * FONT_SCALE_META[size].multiplier,
        ).toBeCloseTo(MAX_FONT_SCALE);
      }
    }
  });
});
