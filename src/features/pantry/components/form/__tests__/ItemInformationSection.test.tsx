import React from 'react';
import { screen, userEvent } from '@testing-library/react-native';
import { useForm } from 'react-hook-form';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { FieldRendererProvider } from '#components/molecules/fieldRenderers';
import { catalogFieldRenderers } from '#features/catalog/ui/catalogFieldRenderers';
import { translateIn } from '#i18n';
import { ItemInformationSection } from '../ItemInformationSection';
import type { PantryItemFormValues } from '#features/pantry/utils/pantryItemFormConfig';

const t = translateIn('pantry');

// Helper wrapper to provide react-hook-form control
function Wrapper(
  overrides: Partial<React.ComponentProps<typeof ItemInformationSection>> = {},
) {
  const {
    control,
    formState: { errors },
  } = useForm<PantryItemFormValues>({
    defaultValues: {
      itemName: '',
      brand: '',
    },
  });

  return (
    <ItemInformationSection control={control} errors={errors} {...overrides} />
  );
}

/** The section as the app mounts it, under its named field renderers. */
const renderSection = (
  overrides: Partial<React.ComponentProps<typeof ItemInformationSection>> = {},
) =>
  renderOnDevice(
    <FieldRendererProvider renderers={catalogFieldRenderers}>
      <Wrapper {...overrides} />
    </FieldRendererProvider>,
  );

describe('ItemInformationSection', () => {
  it('renders section title', () => {
    renderSection();
    expect(screen.getByText('Item information')).toBeTruthy();
  });

  it('renders the edit fields', () => {
    // There is no `add` variant: the form this section belongs to is
    // edit-only.
    renderSection();
    expect(screen.getByText('Item name')).toBeTruthy();
    expect(screen.getByText('Brand (optional)')).toBeTruthy();
    // A category is the catalog item's: a stack's edit cannot write one.
    expect(screen.queryByText('Category')).toBeNull();
  });

  it('offers the suggested brands as the brand is typed', async () => {
    const suggestedBrands = [
      { id: 'b1', name: 'Brand A' },
      { id: 'b2', name: 'Brand B' },
    ];
    renderSection({ suggestedBrands });

    await userEvent
      .setup()
      .type(screen.getByPlaceholderText(t('itemForm.placeholderBrand')), 'B');

    expect(screen.getByText('Brand A')).toBeVisible();
    expect(screen.getByText('Brand B')).toBeVisible();
  });
});
