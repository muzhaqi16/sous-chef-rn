import React from 'react';
import { screen, userEvent } from '@testing-library/react-native';
import { useForm } from 'react-hook-form';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { Text as SaveButton } from '#components/atoms/Text';
import { QuantitySection } from '../QuantitySection';
import type { PantryItemFormValues } from '../pantryItemFormConfig';

function Wrapper(
  overrides: Partial<React.ComponentProps<typeof QuantitySection>>,
) {
  const { control } = useForm<PantryItemFormValues>({
    defaultValues: {
      quantityInput: '1',
      unit: '',
      minQuantity: '',
      restockQuantity: '',
    },
  });

  return <QuantitySection control={control} {...overrides} />;
}

// A save reports a refusal with `setError` while the submit runs: the resolver
// has just replaced `errors`, and `setError` then updates that object in
// place. Module scope, so the React Compiler memoizes it as it does the form.
function Reporting() {
  const { control, handleSubmit, setError } = useForm<PantryItemFormValues>({
    defaultValues: { quantityInput: '1', unit: 'pc' },
    resolver: values => Promise.resolve({ values, errors: {} }),
    mode: 'onChange',
  });
  const save = handleSubmit(async () => {
    await Promise.resolve();
    setError(
      'unit',
      { type: 'server', message: 'Already tracked in carton.' },
      { shouldFocus: false },
    );
    setError(
      'quantityInput',
      { type: 'server', message: 'Enter how much you have.' },
      { shouldFocus: false },
    );
  });
  return (
    <>
      <QuantitySection control={control} />
      <SaveButton
        onPress={() => {
          void save();
        }}
      >
        save
      </SaveButton>
    </>
  );
}

describe('QuantitySection', () => {
  it('asks for the amount, its unit and the low-stock settings', () => {
    renderOnDevice(<Wrapper testID="qty-input" unitTestID="unit-picker" />);

    expect(screen.getByText('Quantity & Stock')).toBeTruthy();
    expect(screen.getByText('Current Quantity')).toBeTruthy();
    expect(screen.getByText('Unit')).toBeTruthy();
    expect(screen.getByText('Alert When Below')).toBeTruthy();
    expect(screen.getByText('Restock To')).toBeTruthy();
    expect(screen.getByTestId('qty-input')).toBeTruthy();
    expect(screen.getByTestId('unit-picker')).toBeTruthy();
  });

  it('shows an error a save reports on its field', async () => {
    renderOnDevice(<Reporting />);

    await userEvent.setup().press(screen.getByText('save'));

    expect(screen.getByText('Already tracked in carton.')).toBeTruthy();
    expect(screen.getByText('Enter how much you have.')).toBeTruthy();
  });
});
