'use no memo';

import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { AnalyticsSummaryCard } from '#features/pantry/components/analytics/AnalyticsSummaryCard';

describe('AnalyticsSummaryCard', () => {
  it('renders title and value', () => {
    render(<AnalyticsSummaryCard title="Total Items" value={42} />);
    expect(screen.getByText('Total Items')).toBeTruthy();
    expect(screen.getByText('42')).toBeTruthy();
  });

  it('renders subtitle when provided', () => {
    render(
      <AnalyticsSummaryCard
        title="Total Items"
        value={42}
        subtitle="in pantry"
      />,
    );
    expect(screen.getByText('in pantry')).toBeTruthy();
  });

  it('renders string value', () => {
    render(<AnalyticsSummaryCard title="Status" value="Active" />);
    expect(screen.getByText('Active')).toBeTruthy();
  });

  it('renders without optional props', () => {
    render(<AnalyticsSummaryCard title="Count" value={0} />);
    expect(screen.getByText('Count')).toBeTruthy();
    expect(screen.getByText('0')).toBeTruthy();
  });
});
