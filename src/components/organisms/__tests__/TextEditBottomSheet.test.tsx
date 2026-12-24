import React from 'react';
import { render, screen, userEvent } from '@testing-library/react-native';
import { TextEditBottomSheet } from '../TextEditBottomSheet/TextEditBottomSheet';

describe('TextEditBottomSheet', () => {
  const defaultProps = {
    visible: true,
    title: 'Edit Name',
    initialValue: 'Test Value',
    fieldKey: 'name',
    onSave: jest.fn(),
    onClose: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders with the provided title', () => {
    render(<TextEditBottomSheet {...defaultProps} />);
    expect(screen.getByText('Edit Name')).toBeTruthy();
  });

  // The sheet's one header: close leading, save as its confirm.
  it('saves what was typed from its header', async () => {
    const user = userEvent.setup();
    render(<TextEditBottomSheet {...defaultProps} />);
    const field = screen.getByDisplayValue('Test Value');
    await user.clear(field);
    await user.type(field, 'New');
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(defaultProps.onSave).toHaveBeenCalledWith('New');
  });

  it('renders with initial value in the input', () => {
    render(<TextEditBottomSheet {...defaultProps} />);
    expect(screen.getByDisplayValue('Test Value')).toBeTruthy();
  });

  it('closes from its header', async () => {
    const user = userEvent.setup();
    render(<TextEditBottomSheet {...defaultProps} />);
    await user.press(screen.getByRole('button', { name: 'Close' }));
    expect(defaultProps.onClose).toHaveBeenCalled();
  });

  it('shows its label, which names the field', () => {
    render(<TextEditBottomSheet {...defaultProps} label="Your Name" />);
    expect(screen.getByText('Your Name')).toHaveProp(
      'nativeID',
      screen.getByDisplayValue('Test Value').props.accessibilityLabelledBy,
    );
    expect(screen.getByDisplayValue('Test Value')).toHaveProp(
      'accessibilityLabel',
      'Your Name',
    );
  });

  it('names the field by its title without a label', () => {
    render(<TextEditBottomSheet {...defaultProps} />);
    expect(screen.queryByText('Your Name')).toBeNull();
    expect(screen.getByDisplayValue('Test Value')).toHaveProp(
      'accessibilityLabel',
      'Edit Name',
    );
  });

  it('renders with placeholder text', () => {
    render(
      <TextEditBottomSheet {...defaultProps} placeholder="Enter a name..." />,
    );
    expect(screen.getByPlaceholderText('Enter a name...')).toBeTruthy();
  });

  it('names its header controls', () => {
    render(<TextEditBottomSheet {...defaultProps} />);
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
  });

  it('shows nothing while closed', () => {
    render(<TextEditBottomSheet {...defaultProps} visible={false} />);
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });
});
