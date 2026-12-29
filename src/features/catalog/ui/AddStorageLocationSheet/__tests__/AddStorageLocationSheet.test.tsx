import React from 'react';
import {
  fireEvent,
  render,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { translateIn } from '#i18n';
import { StorageType } from '#graphql/generated/schemaTypes';
import { alertService } from '#services/alertService';
import { AddStorageLocationSheet } from '../AddStorageLocationSheet';

const t = translateIn('catalog');

const onClose = jest.fn();
const onCreateLocation = jest.fn(() => Promise.resolve());

const sheet = (visible = true) => (
  <AddStorageLocationSheet
    visible={visible}
    onClose={onClose}
    onCreateLocation={onCreateLocation}
    creating={false}
  />
);

const nameInput = () =>
  screen.getByPlaceholderText(t('addStorageLocation.namePlaceholder'));
const create = () =>
  userEvent.setup().press(screen.getByLabelText(t('labels.create')));

beforeEach(() => {
  jest.clearAllMocks();
});

describe('AddStorageLocationSheet', () => {
  it('names the sheet and the field', () => {
    render(sheet());
    expect(screen.getByText(t('labels.addLocation'))).toBeTruthy();
    expect(screen.getByText(t('addStorageLocation.locationName'))).toHaveProp(
      'nativeID',
      nameInput().props.accessibilityLabelledBy,
    );
    expect(screen.getByText(/You can edit details later/)).toBeTruthy();
  });

  it('asks before closing over a typed name, then closes without creating', async () => {
    render(sheet());
    await userEvent.setup().type(nameInput(), 'Kitchen');
    await userEvent.setup().press(screen.getByLabelText(t('labels.close')));

    expect(onClose).not.toHaveBeenCalled();
    const [title, , buttons] =
      jest.mocked(alertService.alert).mock.calls[0] ?? [];
    expect(title).toBe(t('confirmations.discardChangesTitle'));
    buttons?.[1]?.onPress?.();

    expect(onClose).toHaveBeenCalled();
    expect(onCreateLocation).not.toHaveBeenCalled();
  });

  it('creates the location under the name typed, trimmed, then closes', async () => {
    render(sheet());
    fireEvent.changeText(nameInput(), '  Kitchen  ');
    await create();
    expect(onCreateLocation).toHaveBeenCalledWith({
      name: 'Kitchen',
      type: StorageType.Custom,
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('asks for a name on the field when created without one', async () => {
    render(sheet());
    await create();
    expect(
      screen.getByText(t('addStorageLocation.nameRequired')),
    ).toBeOnTheScreen();
    expect(onCreateLocation).not.toHaveBeenCalled();
  });

  it('creates from the keyboard', async () => {
    render(sheet());
    await userEvent
      .setup()
      .type(nameInput(), 'Garage', { submitEditing: true });
    expect(onCreateLocation).toHaveBeenCalledWith({
      name: 'Garage',
      type: StorageType.Custom,
    });
  });

  it('offers Create for a name too long, and says why on the field', async () => {
    render(sheet());
    fireEvent.changeText(nameInput(), 'K'.repeat(256));
    expect(screen.getByLabelText(t('labels.create'))).toBeEnabled();
    await create();
    expect(
      screen.getByText(t('errors.textTooLong', { max: 255 })),
    ).toBeOnTheScreen();
    expect(onCreateLocation).not.toHaveBeenCalled();
  });

  it('stays open on a refused create, saying so on the field', async () => {
    onCreateLocation.mockRejectedValueOnce(new Error('refused'));
    render(sheet());
    fireEvent.changeText(nameInput(), 'Kitchen');
    await create();
    expect(
      screen.getByText(t('addStorageLocation.createFailed')),
    ).toBeOnTheScreen();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('opens fresh: the name and its error go with the closing', async () => {
    const view = render(sheet());
    await create();
    expect(
      screen.getByText(t('addStorageLocation.nameRequired')),
    ).toBeOnTheScreen();

    view.rerender(sheet(false));
    view.rerender(sheet());

    expect(nameInput()).toHaveDisplayValue('');
    expect(screen.queryByText(t('addStorageLocation.nameRequired'))).toBeNull();
  });
});
