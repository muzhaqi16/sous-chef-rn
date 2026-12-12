'use no memo';

import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { useForm } from 'react-hook-form';
import type { FieldDef } from '../../../src/components/molecules/DynamicFormFields';
import { DynamicFormFields } from '../../../src/components/molecules/DynamicFormFields';

jest.mock('../../../src/components/atoms/FormInput', () => ({
  FormInput: (props: { label: string }) => {
    const { Text } = require('react-native');
    return <Text>{props.label}</Text>;
  },
}));

type TestForm = { name: string };

function Wrapper({ fields }: { fields: FieldDef<TestForm>[] }) {
  const {
    control,
    formState: { errors },
  } = useForm<TestForm>({
    defaultValues: { name: '' },
  });
  return (
    <DynamicFormFields fields={fields} control={control} errors={errors} />
  );
}

describe('DynamicFormFields', () => {
  it('draws nothing for a field that names no component', () => {
    const CustomInput = (props: { label: string }) => {
      const { Text } = require('react-native');
      return <Text>{props.label}</Text>;
    };
    const fields: FieldDef<TestForm>[] = [
      { name: 'name', label: 'Name', placeholder: 'Enter name' },
      { name: 'name', label: 'Custom Field', component: CustomInput },
    ];
    render(<Wrapper fields={fields} />);
    expect(screen.queryByText('Name')).toBeNull();
    expect(screen.queryByPlaceholderText('Enter name')).toBeNull();
    expect(screen.getByText('Custom Field')).toBeOnTheScreen();
  });

  it('renders field with custom component', () => {
    const CustomInput = (props: { label: string }) => {
      const { Text } = require('react-native');
      return <Text testID="custom">{props.label}</Text>;
    };
    const fields: FieldDef<TestForm>[] = [
      { name: 'name', label: 'Custom Field', component: CustomInput },
    ];
    render(<Wrapper fields={fields} />);
    expect(screen.getByText('Custom Field')).toBeTruthy();
  });
});
