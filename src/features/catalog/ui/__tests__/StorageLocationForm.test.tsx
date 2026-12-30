import React from 'react';
import {
  fireEvent,
  render,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { translateIn } from '#i18n';
import { StorageLocationSheet } from '#features/catalog/ui/StorageLocationSheet/StorageLocationSheet';
import type { StorageLocationInitialData } from '#features/catalog/ui/StorageLocationSheet/StorageLocationSheet';
import { StorageType } from '#graphql/generated/schemaTypes';
import { lightTheme } from '#theme/themes';

const t = translateIn('catalog');

const onSubmit = jest.fn(() => Promise.resolve(true));
const onClose = jest.fn();

/** The form as its sheet hosts it, with the sheet's bar and its confirm. */
const renderSheet = ({
  initialData,
  availableLocations = [],
}: {
  initialData?: StorageLocationInitialData;
  availableLocations?: Array<{ id: string; name: string; type: StorageType }>;
} = {}) =>
  render(
    <StorageLocationSheet
      visible
      onClose={onClose}
      onSubmit={onSubmit}
      initialData={initialData}
      availableLocations={availableLocations}
    />,
  );

const NAME_PLACEHOLDER = () => t('storageLocationForm.namePlaceholder');
const confirm = (label: string) =>
  userEvent.setup().press(screen.getByLabelText(label));
const cellar = (over: Partial<StorageLocationInitialData> = {}) => ({
  id: 'loc-9',
  name: 'Wine Cellar',
  type: StorageType.Refrigerator,
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
});

describe('StorageLocationForm', () => {
  it('names the field and offers the storage types', () => {
    renderSheet();
    expect(screen.getByPlaceholderText(NAME_PLACEHOLDER())).toBeTruthy();
    expect(screen.getByText(t('storageLocationForm.type'))).toBeTruthy();
    expect(screen.getByText('Refrigerator')).toBeTruthy();
    expect(screen.getByText('Pantry shelf')).toBeTruthy();
  });

  it('adds a new location, confirmed as Create', () => {
    renderSheet();
    expect(screen.getByText(t('storageLocationSheet.addTitle'))).toBeTruthy();
    expect(screen.getByLabelText(t('labels.create'))).toBeTruthy();
  });

  it('edits from the location it was given, confirmed as Update', () => {
    renderSheet({ initialData: cellar({ name: 'Kitchen Fridge' }) });
    expect(screen.getByText(t('storageLocationSheet.editTitle'))).toBeTruthy();
    expect(screen.getByDisplayValue('Kitchen Fridge')).toBeTruthy();
    expect(screen.getByLabelText(t('labels.update'))).toBeTruthy();
  });

  it('tells a screen reader which type and colour are picked', () => {
    renderSheet();
    const type = (name: string) => screen.getByRole('button', { name });
    const blue = () =>
      screen.getByRole('button', { name: t('storageLocationForm.colorBlue') });
    expect(type('Pantry shelf')).toBeSelected();
    expect(type('Refrigerator')).not.toBeSelected();
    expect(blue()).not.toBeSelected();

    fireEvent.press(type('Refrigerator'));
    fireEvent.press(blue());

    expect(type('Refrigerator')).toBeSelected();
    expect(type('Pantry shelf')).not.toBeSelected();
    expect(blue()).toBeSelected();
  });

  // A swatch is drawn smaller than the floor; what takes the touch is not.
  it('takes a colour pick at the platform floor', () => {
    renderSheet();

    expect(
      screen.getByRole('button', { name: t('storageLocationForm.colorBlue') }),
    ).toHaveStyle({
      width: lightTheme.sizes.touchTarget.min,
      height: lightTheme.sizes.touchTarget.min,
    });
  });

  it('offers a parent only when there are other locations', () => {
    renderSheet({
      availableLocations: [
        { id: 'loc-1', name: 'Main Fridge', type: StorageType.Refrigerator },
      ],
    });
    expect(screen.getByText('Parent location (optional)')).toBeTruthy();
    expect(screen.getByText('Main Fridge')).toBeTruthy();
  });

  it('sends the name typed, trimmed, with no temperature picked, then closes', async () => {
    renderSheet();
    fireEvent.changeText(
      screen.getByPlaceholderText(NAME_PLACEHOLDER()),
      '  Test Location  ',
    );
    await confirm(t('labels.create'));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Test Location',
        type: StorageType.PantryShelf,
        storageState: null,
      }),
    );
    expect(onClose).toHaveBeenCalled();
  });

  it('says on the field that a name is needed, and sends nothing', async () => {
    renderSheet();
    await confirm(t('labels.create'));

    expect(screen.getByText(t('addStorageLocation.nameRequired'))).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('holds a name and a description to the lengths the API keeps', async () => {
    renderSheet();
    fireEvent.changeText(
      screen.getByPlaceholderText(NAME_PLACEHOLDER()),
      'K'.repeat(256),
    );
    fireEvent.changeText(
      screen.getByPlaceholderText(
        t('storageLocationForm.descriptionPlaceholder'),
      ),
      'd'.repeat(1001),
    );
    await confirm(t('labels.create'));

    expect(
      screen.getByText(t('errors.textTooLong', { max: 255 })),
    ).toBeTruthy();
    expect(
      screen.getByText(t('errors.textTooLong', { max: 1000 })),
    ).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('opens its section on a capacity it cannot read, and stays open as that is fixed', async () => {
    const user = userEvent.setup();
    const capacity = () =>
      screen.getByPlaceholderText(t('storageLocationForm.capacityPlaceholder'));
    const advanced = () =>
      screen.getByText(t('storageLocationForm.advancedSettings'));
    renderSheet({ initialData: cellar() });
    await user.press(advanced());
    fireEvent.changeText(capacity(), 'lots');
    await user.press(advanced());
    await confirm(t('labels.update'));

    expect(screen.getByText(t('errors.invalidQuantity'))).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();

    await user.clear(capacity());
    await user.type(capacity(), '12');
    expect(screen.queryByText(t('errors.invalidQuantity'))).toBeNull();
    expect(capacity()).toHaveDisplayValue('12');
  });

  it('keeps the sheet open when the save is refused', async () => {
    onSubmit.mockResolvedValueOnce(false);
    renderSheet({ initialData: cellar() });
    await confirm(t('labels.update'));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('sends false for a flag the user unticks', async () => {
    const user = userEvent.setup();
    renderSheet({
      initialData: cellar({ isClimateControlled: true, isDefault: false }),
    });
    await user.press(screen.getByText('Advanced settings'));
    await user.press(screen.getByText('Climate controlled'));
    await confirm(t('labels.update'));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ isClimateControlled: false, isDefault: false }),
    );
  });

  it('turns the default on for a location that is not it', async () => {
    const user = userEvent.setup();
    renderSheet({ initialData: cellar({ isDefault: false }) });
    await user.press(screen.getByText('Advanced settings'));
    await user.press(screen.getByText('Set as default location'));
    await confirm(t('labels.update'));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ isDefault: true }),
    );
  });

  // The API refuses unsetting the current default: it moves only by another
  // location taking it.
  it('offers no default box and states no default when editing the current default', async () => {
    const user = userEvent.setup();
    renderSheet({ initialData: cellar({ isDefault: true }) });
    await user.press(screen.getByText('Advanced settings'));
    expect(screen.queryByText('Set as default location')).toBeNull();
    await confirm(t('labels.update'));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    const [[submitted]] = jest.mocked(onSubmit).mock.calls as unknown as [
      [object],
    ];
    expect(submitted).not.toHaveProperty('isDefault');
  });
});
