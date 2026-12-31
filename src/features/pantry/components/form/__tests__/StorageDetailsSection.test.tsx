import React from 'react';
import { screen } from '@testing-library/react-native';
import { useForm } from 'react-hook-form';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { FieldRendererProvider } from '#components/molecules/fieldRenderers';
import { catalogFieldRenderers } from '#features/catalog/ui/catalogFieldRenderers';
import { translateIn } from '#i18n';
import { StorageDetailsSection } from '../StorageDetailsSection';
import type { PantryItemFormValues } from '#features/pantry/utils/pantryItemFormConfig';
import { StorageState, ItemCondition } from '#graphql/generated/schemaTypes';

const t = translateIn('pantry');

function Wrapper(
  overrides: Partial<React.ComponentProps<typeof StorageDetailsSection>> = {},
) {
  const {
    control,
    formState: { errors },
  } = useForm<PantryItemFormValues>({
    defaultValues: {
      location: '',
      notes: '',
      storageState: StorageState.Ambient,
    },
  });

  return (
    <StorageDetailsSection
      control={control}
      errors={errors}
      storageState={StorageState.Ambient}
      condition={ItemCondition.Good}
      onStorageStateChange={jest.fn()}
      onConditionChange={jest.fn()}
      onDateChange={jest.fn()}
      {...overrides}
    />
  );
}

/** The section as the app mounts it, under its named field renderers. */
const renderSection = () =>
  renderOnDevice(
    <FieldRendererProvider renderers={catalogFieldRenderers}>
      <Wrapper />
    </FieldRendererProvider>,
  );

describe('StorageDetailsSection', () => {
  it('renders section title', () => {
    renderSection();
    expect(screen.getByText('Storage details')).toBeTruthy();
  });

  it('renders storage state options', () => {
    renderSection();
    expect(screen.getByText('Storage state')).toBeTruthy();
    // Each StorageState value renders as a selectable pill.
    expect(screen.getByText('Fridge')).toBeTruthy();
  });

  it('renders date picker', () => {
    renderSection();
    expect(screen.getByText('Expiration date')).toBeTruthy();
    expect(screen.getByText(t('labels.selectDate'))).toBeTruthy();
  });

  it('renders location field', () => {
    renderSection();
    expect(screen.getByText('Location')).toBeTruthy();
  });

  it('renders the notes field label', () => {
    renderSection();
    expect(screen.getByText('Storage notes')).toBeTruthy();
  });
});
