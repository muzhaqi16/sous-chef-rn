import { Dimensions } from 'react-native';
import React from 'react';
import { StyleSheet } from 'react-native-unistyles';
import { render, screen } from '@testing-library/react-native';
import { StatusLine, type StatusTone } from '#components/atoms/StatusLine';
import { Text } from '#components/atoms/Text';
import { useDisplayStore } from '#store/displayStore';
import { FontScalePreference } from '#store/slices/preferenceTypes';

// The Unistyles mock does not resolve variants, so this reads what the line
// asks `Text` for; `toneContrast.test.ts` holds each tone's colour to AA.
const textOf = (tone: StatusTone) => {
  render(<StatusLine tone={tone}>Expires tomorrow</StatusLine>);
  return screen.UNSAFE_getByType(Text).props;
};

describe('StatusLine', () => {
  // Jest's window reports a font scale of 2: a phone at the default size is 1.
  beforeEach(() => {
    jest.spyOn(Dimensions, 'get').mockReturnValue({
      width: 390,
      height: 844,
      scale: 3,
      fontScale: 1,
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([
    ['error', 'error'],
    ['warning', 'warning'],
    ['info', 'info'],
    ['neutral', 'secondary'],
    ['pending', 'secondary'],
  ] as const)('paints a %s status in the %s tone', (status, tone) => {
    expect(textOf(status).tone).toBe(tone);
  });

  it('sets an urgent status in bold and a neutral one in regular weight', () => {
    expect(textOf('error').role).toBe('footnoteStrong');
    expect(textOf('neutral').role).toBe('footnote');
  });

  it('italicizes a pending status so it reads as provisional', () => {
    expect(StyleSheet.flatten(textOf('pending').style)).toMatchObject({
      fontStyle: 'italic',
    });
    expect(textOf('warning').style).toBeUndefined();
  });

  it('keeps to one line', () => {
    expect(textOf('warning').numberOfLines).toBe(1);
  });

  it('takes a second line rather than cutting the status when text is enlarged', () => {
    expect(textOf('neutral').numberOfLines).toBe(1);

    useDisplayStore.setState({ fontScalePreference: FontScalePreference.LG });
    expect(textOf('neutral').numberOfLines).toBe(2);
    useDisplayStore.setState({ fontScalePreference: FontScalePreference.MD });
  });
});
