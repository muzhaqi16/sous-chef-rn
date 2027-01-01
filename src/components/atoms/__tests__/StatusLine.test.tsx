import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { StatusLine, type StatusTone } from '#components/atoms/StatusLine';
import { TONE_COLOR } from '#components/atoms/Text';
import { useDisplayStore } from '#store/displayStore';
import { FontScalePreference } from '#types/preferenceTypes';
import { lightTheme } from '#theme/themes';

const STATUS = 'Expires tomorrow';

/** The line as it renders; `toneContrast.test.ts` holds each tone's colour to AA. */
const lineOf = (tone: StatusTone) => {
  render(<StatusLine tone={tone}>{STATUS}</StatusLine>);
  return screen.getByText(STATUS);
};

describe('StatusLine', () => {
  it.each([
    ['error', 'error'],
    ['warning', 'warning'],
    ['info', 'info'],
    ['neutral', 'secondary'],
    ['pending', 'secondary'],
  ] as const)('paints a %s status in the %s tone', (status, tone) => {
    expect(lineOf(status)).toHaveStyle({
      color: lightTheme.colors[TONE_COLOR[tone]],
    });
  });

  it('sets an urgent status in bold and a neutral one in regular weight', () => {
    expect(lineOf('error')).toHaveStyle({
      fontWeight: lightTheme.type.footnoteStrong.fontWeight,
    });
    expect(lineOf('neutral')).toHaveStyle({
      fontWeight: lightTheme.type.footnote.fontWeight,
    });
  });

  it('italicizes a pending status so it reads as provisional', () => {
    expect(lineOf('pending')).toHaveStyle({ fontStyle: 'italic' });
    expect(lineOf('warning')).not.toHaveStyle({ fontStyle: 'italic' });
  });

  it('keeps to one line', () => {
    expect(lineOf('warning')).toHaveProp('numberOfLines', 1);
  });

  it('takes a second line rather than cutting the status when text is enlarged', () => {
    expect(lineOf('neutral')).toHaveProp('numberOfLines', 1);

    useDisplayStore.setState({ fontScalePreference: FontScalePreference.LG });
    expect(lineOf('neutral')).toHaveProp('numberOfLines', 2);
    useDisplayStore.setState({ fontScalePreference: FontScalePreference.MD });
  });
});
