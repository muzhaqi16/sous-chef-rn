'use no memo';
import React from 'react';
import { render, screen, userEvent } from '@testing-library/react-native';
import { StorageLocationCard } from '#features/catalog/ui/StorageLocationCard';
import { StorageType } from '#graphql/generated/schemaTypes';
import { translateIn } from '#i18n';

const t = translateIn('catalog');

describe('StorageLocationCard', () => {
  const defaultLocation = {
    name: 'Kitchen Fridge',
    type: StorageType.Refrigerator,
    itemCount: 12,
    parentLocation: null,
  };

  const defaultProps = {
    location: defaultLocation,
    isDefault: false,
    onPress: jest.fn(),
    onEdit: jest.fn(),
    onDelete: jest.fn(),
    onSetDefault: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders location name', () => {
    render(<StorageLocationCard {...defaultProps} />);
    expect(screen.getByText('Kitchen Fridge')).toBeTruthy();
  });

  it('names its storage type', () => {
    render(<StorageLocationCard {...defaultProps} />);
    expect(
      screen.getByText(`${t('storageLocationForm.typeRefrigerator')} • `),
    ).toBeVisible();
  });

  it('renders item count with correct pluralization', () => {
    render(<StorageLocationCard {...defaultProps} />);
    expect(screen.getByText(/12 items/)).toBeTruthy();
  });

  it('renders singular item for count of 1', () => {
    render(
      <StorageLocationCard
        {...defaultProps}
        location={{ ...defaultLocation, itemCount: 1 }}
      />,
    );
    expect(screen.getByText(/1 item/)).toBeTruthy();
  });

  it('renders Default badge when isDefault is true', () => {
    render(<StorageLocationCard {...defaultProps} isDefault={true} />);
    expect(screen.getByText('Default')).toBeTruthy();
  });

  it('renders Set Default button when not default', () => {
    render(<StorageLocationCard {...defaultProps} />);
    expect(screen.getByText('Set default')).toBeTruthy();
  });

  it('hides Set Default button when isDefault', () => {
    render(<StorageLocationCard {...defaultProps} isDefault={true} />);
    expect(screen.queryByText('Set default')).toBeNull();
  });

  it('renders Edit and Delete buttons', () => {
    render(<StorageLocationCard {...defaultProps} />);
    expect(screen.getByText('Edit')).toBeTruthy();
    expect(screen.getByText('Delete')).toBeTruthy();
  });

  it('calls onEdit when Edit is pressed', async () => {
    const user = userEvent.setup();
    render(<StorageLocationCard {...defaultProps} />);
    await user.press(screen.getByText('Edit'));
    expect(defaultProps.onEdit).toHaveBeenCalled();
  });

  it('calls onDelete when Delete is pressed', async () => {
    const user = userEvent.setup();
    render(<StorageLocationCard {...defaultProps} />);
    await user.press(screen.getByText('Delete'));
    expect(defaultProps.onDelete).toHaveBeenCalled();
  });
});
