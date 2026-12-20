import { act } from '@testing-library/react-native';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import {
  EdgeServer,
  renderHookOnDevice,
  type AnswerOf,
} from '#/test-utils/builders/renderOnDevice';
import { ParsedIngredientLinesDocument } from '#features/recipes/hooks/useIngredientPaste.generated';
import { TopLevelErrorCode } from '#graphql/generated/schemaTypes';
import { toastService } from '#services/toastService';
import { useIngredientPaste } from '../useIngredientPaste';

jest.mock('#utils/deviceLocale', () => ({
  ...jest.requireActual('#utils/deviceLocale'),
  getDeviceLocale: () => 'en-AU',
}));

beforeEach(() => {
  jest.clearAllMocks();
});

/** What `parseLines` resolves to for `lines`, as `server` answers. */
async function parsedRows(server: EdgeServer, lines: string[]) {
  const { result } = renderHookOnDevice(() => useIngredientPaste(), {
    link: server.link,
  });
  let rows: Awaited<ReturnType<typeof result.current.parseLines>> = [];
  await act(async () => {
    rows = await result.current.parseLines(lines);
  });
  return rows;
}

const PARSED: AnswerOf<typeof ParsedIngredientLinesDocument> = {
  parsedIngredientLines: [
    { name: 'flour', originalText: '2 cups flour' },
    { name: 'salt', originalText: 'salt, to taste' },
  ],
};

describe('useIngredientPaste', () => {
  it('turns the lines into rows in the order sent, with the device language', async () => {
    const server = new EdgeServer().answers(
      ParsedIngredientLinesDocument,
      PARSED,
    );

    const rows = await parsedRows(server, ['2 cups flour', 'salt, to taste']);

    expect(server.requestsFor(ParsedIngredientLinesDocument)).toEqual([
      {
        input: {
          lineTexts: ['2 cups flour', 'salt, to taste'],
          language: 'en-AU',
        },
      },
    ]);
    expect(rows).toEqual([
      expect.objectContaining({
        name: 'flour',
        originalText: '2 cups flour',
      }),
      expect.objectContaining({
        name: 'salt',
        originalText: 'salt, to taste',
      }),
    ]);
  });

  it.each([
    {
      name: 'says it could not read them, and adds nothing, when the request fails',
      server: () =>
        new EdgeServer().fails(
          ParsedIngredientLinesDocument,
          new Error('network down'),
        ),
      copy: "Couldn't read those ingredients. Try again.",
    },
    {
      name: 'says a plan is needed, and adds nothing, when the server refuses for one',
      server: () =>
        new EdgeServer().fails(
          ParsedIngredientLinesDocument,
          aRefusal(TopLevelErrorCode.PremiumRequired, {
            feature: 'INGREDIENT_PASTE',
            plan: 'PREMIUM',
          }),
        ),
      copy: 'This needs a Premium plan.',
    },
  ])('$name', async ({ server, copy }) => {
    expect(await parsedRows(server(), ['2 cups flour'])).toBeNull();
    expect(toastService.error).toHaveBeenCalledWith(copy);
  });
});
