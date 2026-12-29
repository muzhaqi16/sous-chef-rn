import React from 'react';
import { screen, userEvent } from '@testing-library/react-native';
import { useForm } from 'react-hook-form';
import { aUnit } from '#/test-utils/builders/pantry';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { Text as SaveButton } from '#components/atoms/Text';
import { QuantitySection } from '../QuantitySection';
import type { PantryItemFormValues } from '../pantryItemFormConfig';

const OUNCE = aUnit({ symbol: 'oz', type: 'WEIGHT' });

// A save reports a refusal with `setError` while the submit runs: the resolver
// has just replaced `errors`, and `setError` then updates that object in
// place. Module scope, so the React Compiler memoizes it as it does the form.
function Reporting() {
  const { control, handleSubmit, setError } = useForm<PantryItemFormValues>({
    defaultValues: { quantityInput: '', unit: 'oz' },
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
      <QuantitySection
        control={control}
        pantryItemId="item-1"
        movesTo={OUNCE}
        onUnitSelected={jest.fn()}
      />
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
  it('shows an error a save reports on its field', async () => {
    renderOnDevice(<Reporting />);

    await userEvent.setup().press(screen.getByText('save'));

    expect(screen.getByText('Already tracked in carton.')).toBeTruthy();
    expect(screen.getByText('Enter how much you have.')).toBeTruthy();
  });
});
