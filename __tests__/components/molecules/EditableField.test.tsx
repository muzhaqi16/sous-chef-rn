'use no memo';

import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { EditableField } from '#features/home/components/EditableField';

jest.mock('../../../src/components/atoms/FormInput', () => ({
  FormInput: (props: {
    value?: string;
    onChangeText?: (text: string) => void;
  }) => {
    const { TextInput } = require('react-native');
    return (
      <TextInput
        testID="form-input"
        value={props.value}
        onChangeText={props.onChangeText}
      />
    );
  },
}));

describe('EditableField', () => {
  const defaultProps = {
    label: 'Display Name',
    value: 'John Doe',
    onSave: jest.fn(),
  };

  it('renders label and value in display mode', () => {
    render(<EditableField {...defaultProps} />);
    expect(screen.getByText('Display Name')).toBeTruthy();
    expect(screen.getByText('John Doe')).toBeTruthy();
  });
});
