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
  it('renders without crashing with empty fields', () => {
    render(<Wrapper fields={[]} />);
    expect(screen.toJSON()).toBeTruthy();
  });

  it('renders a field with no component (empty fragment)', () => {
    const fields: FieldDef<TestForm>[] = [
      { name: 'name', label: 'Name', placeholder: 'Enter name' },
    ];
    render(<Wrapper fields={fields} />);
    expect(screen.toJSON()).toBeTruthy();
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
