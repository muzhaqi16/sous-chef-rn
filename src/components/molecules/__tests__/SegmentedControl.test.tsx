import React from 'react';
import { render, screen, userEvent } from '@testing-library/react-native';
import { lightTheme } from '#theme/themes';
import { SegmentedControl } from '../SegmentedControl';

describe('SegmentedControl', () => {
  const options = ['daily', 'weekly', 'monthly'];

  const defaultProps = {
    options,
    value: 'daily',
    onChange: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders all option labels', () => {
    render(<SegmentedControl {...defaultProps} />);
    expect(screen.getByText('daily')).toBeTruthy();
    expect(screen.getByText('weekly')).toBeTruthy();
    expect(screen.getByText('monthly')).toBeTruthy();
  });

  it('renders label when provided', () => {
    render(<SegmentedControl {...defaultProps} label="Frequency" />);
    expect(screen.getByText('Frequency')).toBeTruthy();
  });

  it('does not render label when not provided', () => {
    render(<SegmentedControl {...defaultProps} />);
    expect(screen.queryByText('Frequency')).toBeNull();
  });

  it('announces each option as a radio, the value checked', () => {
    render(<SegmentedControl {...defaultProps} label="Frequency" />);

    expect(
      screen.getByRole('radio', { name: 'daily', checked: true }),
    ).toBeTruthy();
    expect(
      screen.getByRole('radio', { name: 'weekly', checked: false }),
    ).toBeTruthy();
  });

  it('calls onChange with selected option when pressed', async () => {
    const user = userEvent.setup();
    render(<SegmentedControl {...defaultProps} />);
    await user.press(screen.getByText('weekly'));
    expect(defaultProps.onChange).toHaveBeenCalledWith('weekly');
  });

  it('uses formatLabel to display option text', () => {
    const formatLabel = (val: string) =>
      val.charAt(0).toUpperCase() + val.slice(1);
    render(<SegmentedControl {...defaultProps} formatLabel={formatLabel} />);
    expect(screen.getByText('Daily')).toBeTruthy();
    expect(screen.getByText('Weekly')).toBeTruthy();
    expect(screen.getByText('Monthly')).toBeTruthy();
  });

  it('applies testID to container', () => {
    render(<SegmentedControl {...defaultProps} testID="seg-control" />);
    expect(screen.getByTestId('seg-control')).toBeTruthy();
  });

  it('names each option after the control and its value', async () => {
    const user = userEvent.setup();
    render(<SegmentedControl {...defaultProps} testID="seg-control" />);

    const weekly = screen.getByTestId('seg-control-weekly');
    expect(weekly).toBe(
      screen.getByRole('radio', { name: 'weekly', checked: false }),
    );
    await user.press(weekly);
    expect(defaultProps.onChange).toHaveBeenCalledWith('weekly');
  });

  it('renders required indicator when label and required are set', () => {
    render(<SegmentedControl {...defaultProps} label="Type" required />);
    // Label component renders "Type" with nested " *" Text child
    expect(screen.getByText(/Type/)).toBeTruthy();
    expect(screen.getByText(/ \*/)).toBeTruthy();
  });

  // The control clips its segments, so even a compact one is drawn at the
  // platform floor rather than leaning on a slop that could not reach.
  it('takes a touch at the platform floor when compact', () => {
    render(<SegmentedControl {...defaultProps} size="compact" />);

    for (const segment of screen.getAllByRole('radio')) {
      expect(segment).toHaveStyle({
        minHeight: lightTheme.sizes.touchTarget.min,
      });
    }
  });
});
