import React from 'react';
import { screen } from '@testing-library/react-native';
import { useForm } from 'react-hook-form';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { addPantryItemDefaults } from '#features/pantry/components/modals/AddToPantrySheet/addPantryItemFormConfig';
import { DetailsPage } from '#features/pantry/components/modals/AddToPantrySheet/DetailsPage';
import { pantryTestIDs } from '#features/pantry/testIDs';

describe('DetailsPage', () => {
  const Page = ({ holdsContents }: { holdsContents: boolean }) => {
    const { control } = useForm({ defaultValues: addPantryItemDefaults('') });
    return (
      <DetailsPage
        control={control}
        unit=""
        unitInfo={null}
        isSized={false}
        setUnit={jest.fn()}
        handleUnitSelected={jest.fn()}
        holdsContents={holdsContents}
        sizeUnit=""
        setSizeUnit={jest.fn()}
        handleSizeUnitSelected={jest.fn()}
        insets={{ bottom: 0 }}
      />
    );
  };

  it('asks how many, and what each one holds', () => {
    renderOnDevice(<Page holdsContents />);

    expect(
      screen.getByTestId(pantryTestIDs.addDetailsQuantityInput),
    ).toHaveDisplayValue('1');
    expect(screen.getByText('Each holds')).toBeOnTheScreen();
  });

  it('asks nothing of the kind for a measure', () => {
    renderOnDevice(<Page holdsContents={false} />);

    expect(screen.queryByText('Each holds')).toBeNull();
  });
});
