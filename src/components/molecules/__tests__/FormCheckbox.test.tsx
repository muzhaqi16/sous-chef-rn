'use no memo';
import React from 'react';
import { render, screen, userEvent } from '@testing-library/react-native';
import { lightTheme } from '#theme/themes';
import { FormCheckbox } from '../FormCheckbox';

jest.mock('#components/atoms/Icon', () => ({
  Icon: 'Icon',
}));

describe('FormCheckbox', () => {
  const defaultProps = {
    label: 'Accept terms',
    checked: false,
    onPress: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders without crashing', () => {
    render(<FormCheckbox {...defaultProps} />);
    expect(screen.getByText('Accept terms')).toBeTruthy();
  });

  it('displays the label text', () => {
    render(<FormCheckbox {...defaultProps} label="Enable notifications" />);
    expect(screen.getByText('Enable notifications')).toBeTruthy();
  });

  it('calls onPress when pressed', async () => {
    const user = userEvent.setup();
    render(<FormCheckbox {...defaultProps} />);
    await user.press(screen.getByText('Accept terms'));
    expect(defaultProps.onPress).toHaveBeenCalledTimes(1);
  });

  it('displays error message when error prop is provided', () => {
    render(<FormCheckbox {...defaultProps} error="Must accept" />);
    expect(screen.getByText('Must accept')).toBeTruthy();
  });

  it('does not display error when no error prop', () => {
    render(<FormCheckbox {...defaultProps} />);
    expect(screen.queryByText('Must accept')).toBeNull();
  });

  it('does not call onPress when disabled', async () => {
    const user = userEvent.setup();
    render(<FormCheckbox {...defaultProps} disabled />);
    await user.press(screen.getByText('Accept terms'));
    expect(defaultProps.onPress).not.toHaveBeenCalled();
  });

  // The 24-point box is drawn at its size; what takes the touch is the floor,
  // pulled by its slack so the row takes no more room.
  it('takes a touch at the platform floor around its box', () => {
    render(<FormCheckbox {...defaultProps} />);
    const slack = (lightTheme.sizes.touchTarget.min - 24) / 2;

    expect(screen.getByRole('checkbox')).toHaveStyle({
      paddingVertical: slack,
      marginVertical: -slack,
    });
  });
});
