'use no memo';
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { lightTheme } from '#theme/themes';
import { FormInput } from '../FormInput';

describe('FormInput', () => {
  const defaultProps = {
    label: 'Name',
    value: '',
    onChangeText: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders without crashing', () => {
    render(<FormInput {...defaultProps} />);
    expect(screen.getByText('Name')).toBeTruthy();
  });

  it('displays the label', () => {
    render(<FormInput {...defaultProps} label="Email" />);
    expect(screen.getByText('Email')).toBeTruthy();
  });

  it('displays error message when error prop is provided', () => {
    render(<FormInput {...defaultProps} error="Required field" />);
    expect(screen.getByText('Required field')).toBeTruthy();
  });

  it('does not display error when no error prop', () => {
    render(<FormInput {...defaultProps} />);
    expect(screen.queryByText('Required field')).toBeNull();
  });

  it('shows required indicator when required is true', () => {
    render(<FormInput {...defaultProps} required />);
    expect(screen.getByText(' *')).toBeTruthy();
  });

  it('calls onChangeText when text is entered', () => {
    render(<FormInput {...defaultProps} testID="name-input" />);
    const input = screen.getByTestId('name-input');
    fireEvent.changeText(input, 'John');
    expect(defaultProps.onChangeText).toHaveBeenCalledWith('John');
  });

  it('is outlined in the brand colour while typed in, and in red for as long as it is in error', () => {
    const { controlBorder, primary, error } = lightTheme.colors;
    const onFocus = jest.fn();
    const onBlur = jest.fn();
    const props = { ...defaultProps, onFocus, onBlur, testID: 'name-input' };
    render(<FormInput {...props} />);
    const input = screen.getByTestId('name-input');
    expect(input).toHaveStyle({ borderColor: controlBorder });

    fireEvent(input, 'focus');
    expect(input).toHaveStyle({ borderColor: primary });
    screen.rerender(<FormInput {...props} error="Required field" />);
    expect(input).toHaveStyle({ borderColor: error });

    screen.rerender(<FormInput {...props} />);
    fireEvent(input, 'blur');
    expect(input).toHaveStyle({ borderColor: controlBorder });
    expect(onFocus).toHaveBeenCalledTimes(1);
    expect(onBlur).toHaveBeenCalledTimes(1);
  });
});
