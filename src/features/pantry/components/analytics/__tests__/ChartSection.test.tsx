import React from 'react';
import { Text } from '#components/atoms/Text';
import { render, screen } from '@testing-library/react-native';
import { ChartSection } from '../ChartSection';

describe('ChartSection', () => {
  it.each([
    ['is in flight', { loading: true }],
    ['failed', { error: 'Could not load' }],
  ])('keeps a drawn chart on screen when a refetch %s', (_, refetch) => {
    render(
      <ChartSection title="Spend" isEmpty={false} {...refetch}>
        <Text role="body">chart</Text>
      </ChartSection>,
    );

    expect(screen.getByText('chart')).toBeTruthy();
  });

  it('shows the loading state when there is nothing to draw', () => {
    render(
      <ChartSection title="Spend" loading isEmpty>
        <Text role="body">chart</Text>
      </ChartSection>,
    );

    expect(screen.queryByText('chart')).toBeNull();
  });

  it('says why there is nothing to draw when the read failed', () => {
    render(
      <ChartSection title="Spend" error="Could not load" isEmpty>
        <Text role="body">chart</Text>
      </ChartSection>,
    );

    expect(screen.getByText('Could not load')).toBeTruthy();
    expect(screen.queryByText('chart')).toBeNull();
  });
});
