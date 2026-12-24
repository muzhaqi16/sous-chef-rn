import React from 'react';
import { Text } from '#components/atoms/Text';
import { render, screen } from '@testing-library/react-native';
import { translateIn } from '#i18n';
import { ChartSection } from '../ChartSection';

const t = translateIn('pantry');

describe('ChartSection', () => {
  it('keeps a drawn chart on screen while a refetch is in flight', () => {
    render(
      <ChartSection title="Spend" loading isEmpty={false}>
        <Text role="body">chart</Text>
      </ChartSection>,
    );

    expect(screen.getByText('chart')).toBeTruthy();
  });

  it('shows the caption and the loading state when there is nothing to draw', () => {
    render(
      <ChartSection title="Spend" subtitle="Per day" loading isEmpty>
        <Text role="body">chart</Text>
      </ChartSection>,
    );

    expect(screen.queryByText('chart')).toBeNull();
    expect(screen.getByText('Per day')).toBeOnTheScreen();
    expect(
      screen.getByRole('progressbar', { name: t('labels.loading') }),
    ).toBeOnTheScreen();
  });
});
