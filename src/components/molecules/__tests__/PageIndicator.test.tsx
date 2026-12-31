import React from 'react';
import { render, screen, userEvent } from '@testing-library/react-native';
import { lightTheme } from '#theme/themes';
import { translateIn } from '#i18n';
import { PageIndicator } from '../PageIndicator/PageIndicator';

const t = translateIn('common');

describe('PageIndicator', () => {
  it('opens the page pressed', async () => {
    const user = userEvent.setup();
    const onPagePress = jest.fn();
    render(
      <PageIndicator
        pages={['Basic', 'Details']}
        currentPage={0}
        onPagePress={onPagePress}
      />,
    );

    expect(screen.getByRole('tab', { name: 'Basic' })).toBeSelected();
    await user.press(screen.getByRole('tab', { name: 'Details' }));

    expect(onPagePress).toHaveBeenCalledWith(1);
  });

  it('says which page needs fixing', () => {
    render(
      <PageIndicator
        pages={['Basic', { label: 'Details', hasError: true }]}
        currentPage={0}
        onPagePress={jest.fn()}
      />,
    );

    expect(
      screen.getAllByRole('tab').map(tab => tab.props.accessibilityLabel),
    ).toEqual(['Basic', t('a11y.pageWithError', { label: 'Details' })]);
  });

  // A page's dot and label are drawn shorter than the floor; what takes the
  // touch reaches it, pulled by its slack so the strip keeps its height.
  it('takes a touch at the platform floor', () => {
    render(
      <PageIndicator
        pages={['Basic']}
        currentPage={0}
        onPagePress={jest.fn()}
      />,
    );
    const { sizes, spacing, type } = lightTheme;
    const slack =
      (sizes.touchTarget.min - (8 + spacing.xs + type.body.lineHeight)) / 2;

    expect(screen.getByRole('tab')).toHaveStyle({
      minWidth: sizes.touchTarget.min,
      paddingVertical: slack,
      marginVertical: -slack,
    });
  });
});
