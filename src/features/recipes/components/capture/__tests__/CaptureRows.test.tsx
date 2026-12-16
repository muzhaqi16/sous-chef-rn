import React from 'react';
import { View } from 'react-native';
import { fireEvent, screen } from '@testing-library/react-native';
import {
  renderOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { useRecipeCaptureStore } from '#features/recipes/store/recipeCaptureStore';
import { CaptureRows } from '../CaptureRows';

const add = (id: string, source: 'url' | 'photo', label: string | null) =>
  useRecipeCaptureStore.getState().addReading({
    id,
    source,
    label,
    createdAt: new Date().toISOString(),
  });

/** The rows, in a host the test can look inside. */
const renderRows = () =>
  renderOnDevice(
    <View testID="capture-rows">
      <CaptureRows />
    </View>,
    { screens: { RecipeCreate: standIn } },
  );

/** A read from example-cooking.com that came back partial. */
const partialRead = () => {
  add('c-1', 'url', 'example-cooking.com');
  useRecipeCaptureStore.getState().markIncomplete('c-1');
};

beforeEach(() => {
  jest.clearAllMocks();
  useRecipeCaptureStore.getState().reset();
});

describe('CaptureRows', () => {
  it('renders nothing with nothing captured', () => {
    renderRows();
    expect(screen.getByTestId('capture-rows')).toBeEmptyElement();
  });

  it('names what each capture is reading', () => {
    add('c-1', 'url', 'example-cooking.com');
    add('c-2', 'photo', null);

    renderRows();

    expect(screen.getByText('Reading example-cooking.com…')).toBeTruthy();
    expect(screen.getByText('Reading your photos…')).toBeTruthy();
  });

  it('opens a partial read in the editor', () => {
    partialRead();
    renderRows();

    fireEvent.press(
      screen.getByText('Finish the recipe from example-cooking.com'),
    );

    expect(
      screen.getByText(standInText('RecipeCreate', { captureId: 'c-1' })),
    ).toBeVisible();
  });

  it('lets a partial read go', () => {
    partialRead();
    renderRows();

    fireEvent.press(screen.getByLabelText('Close'));

    expect(useRecipeCaptureStore.getState().entries).toEqual([]);
  });
});
