import React from 'react';
import { fireEvent, screen, userEvent } from '@testing-library/react-native';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { useStore } from '#store';
import { translateIn } from '#i18n';
import { recipesTestIDs } from '#features/recipes/testIDs';
import { ParsedIngredientLinesDocument } from '#features/recipes/hooks/useIngredientPaste.generated';
import { pastedLines } from '#features/recipes/utils/pastedIngredients';
import { PasteIngredientsSheet } from '../PasteIngredientsSheet';

const t = translateIn('recipes');

beforeEach(() => {
  useStore.setState({ isOnline: true, apiReachable: null });
});

/** The server reads each pasted line back as written. */
function renderSheet(room: number) {
  const server = new EdgeServer().answersFrom(
    ParsedIngredientLinesDocument,
    vars => ({
      parsedIngredientLines: (
        vars.input as { lineTexts: string[] }
      ).lineTexts.map(line => ({ originalText: line })),
    }),
  );
  const onPasted = jest.fn();
  const onDismiss = jest.fn();
  renderOnDevice(
    <PasteIngredientsSheet
      visible
      room={room}
      onPasted={onPasted}
      onDismiss={onDismiss}
    />,
    { link: server.link },
  );
  return { server, onPasted, onDismiss };
}

const paste = (text: string) =>
  fireEvent.changeText(
    screen.getByTestId(recipesTestIDs.pasteIngredientsInput),
    text,
  );

const add = () =>
  userEvent
    .setup()
    .press(screen.getByTestId(recipesTestIDs.pasteIngredientsAdd));

describe('PasteIngredientsSheet', () => {
  it('adds a row per pasted line, keeping each line as written', async () => {
    const { server, onPasted, onDismiss } = renderSheet(10);

    paste('2 cups flour\n\nsalt, to taste');
    await add();
    await server.answered(ParsedIngredientLinesDocument);

    expect(server.requestsFor(ParsedIngredientLinesDocument)).toEqual([
      {
        input: {
          lineTexts: ['2 cups flour', 'salt, to taste'],
          language: 'en-US',
        },
      },
    ]);
    expect(onPasted).toHaveBeenCalledTimes(1);
    expect(onPasted.mock.calls[0][0]).toEqual([
      expect.objectContaining({ originalText: '2 cups flour' }),
      expect.objectContaining({ originalText: 'salt, to taste' }),
    ]);
    expect(onDismiss).toHaveBeenCalled();
  });

  it('holds only as many lines as the recipe has room for, and says so', () => {
    renderSheet(3);

    paste('a\nb\nc\nd\ne');

    const field = screen.getByTestId(recipesTestIDs.pasteIngredientsInput);
    expect(pastedLines(field.props.value as string)).toEqual(['a', 'b', 'c']);
    expect(
      screen.getByText('3 more ingredients fit in this recipe.'),
    ).toBeTruthy();
    expect(screen.getByLabelText('Add 3 ingredients')).toBeTruthy();
  });

  it('cannot read lines while the API is unavailable, and says why', () => {
    useStore.setState({ apiReachable: false });
    renderSheet(10);

    paste('2 cups flour');

    expect(
      screen.getByText('Reading pasted ingredients needs a connection.'),
    ).toBeTruthy();
    expect(
      screen.getByTestId(recipesTestIDs.pasteIngredientsAdd).props
        .accessibilityState,
    ).toMatchObject({ disabled: true });
  });

  it('says on the field that nothing was pasted, and reads nothing', async () => {
    const { server, onPasted } = renderSheet(5);

    await add();

    expect(
      screen.getByText(t('recipes.pasteIngredientsRequired')),
    ).toBeTruthy();
    expect(server.requestsFor(ParsedIngredientLinesDocument)).toEqual([]);
    expect(onPasted).not.toHaveBeenCalled();
  });

  it('says the recipe is full instead of offering a field', () => {
    renderSheet(0);

    expect(
      screen.getByText('This recipe holds as many ingredients as it can.'),
    ).toBeTruthy();
    expect(
      screen.queryByTestId(recipesTestIDs.pasteIngredientsInput),
    ).toBeNull();
  });
});
