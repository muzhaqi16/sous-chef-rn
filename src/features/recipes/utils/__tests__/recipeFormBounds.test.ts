import { ValidationError } from 'yup';
import { MAX_RECIPE_INGREDIENTS } from '#domain/recipeIngredientsPaging';
import { recipeFormSchema, recipeFormDefaults } from '../recipeFormConfig';

const base = () => ({
  ...recipeFormDefaults(),
  name: 'Soup',
  ingredients: [
    {
      id: 'i1',
      name: 'Water',
      quantity: 1,
      isOptional: false,
      sortOrder: 0,
    },
  ],
  steps: [{ id: 's1', instruction: 'Boil water', section: '', sortOrder: 0 }],
});

async function firstError(state: unknown): Promise<string | null> {
  try {
    await recipeFormSchema.validate(state, { abortEarly: true });
    return null;
  } catch (e) {
    return (e as { message: string }).message;
  }
}

/** The first refusal with the field it is reported on; null for a valid form. */
async function firstRefusal(
  state: unknown,
): Promise<{ path: string | undefined; message: string } | null> {
  try {
    await recipeFormSchema.validate(state, { abortEarly: true });
    return null;
  } catch (e) {
    if (!(e instanceof ValidationError)) throw e;
    return { path: e.path, message: e.message };
  }
}

describe('the recipe form bounds', () => {
  it('accepts a valid recipe', async () => {
    expect(await firstError(base())).toBeNull();
  });

  // A recipe holds at most 100 ingredients, which is one page of them.
  describe('the ingredient limit', () => {
    const ingredientsOf = (count: number) =>
      Array.from({ length: count }, (_, sortOrder) => ({
        id: `i${sortOrder}`,
        name: `Ingredient ${sortOrder}`,
        quantity: 1,
        isOptional: false,
        sortOrder,
      }));

    it('is 100', () => {
      expect(MAX_RECIPE_INGREDIENTS).toBe(100);
    });

    it('refuses a 101st ingredient on the ingredients field', async () => {
      expect(
        await firstRefusal({ ...base(), ingredients: ingredientsOf(101) }),
      ).toEqual({
        path: 'ingredients',
        message: 'A recipe can have at most 100 ingredients',
      });
    });

    it('accepts exactly 100', async () => {
      expect(
        await firstRefusal({ ...base(), ingredients: ingredientsOf(100) }),
      ).toBeNull();
    });
  });

  describe('videoUrl', () => {
    it.each([
      'https://example.com/a.mp4',
      'http://example.com/a.mp4',
      ' https://example.com/a.mp4 ',
      '',
    ])('accepts %p', async videoUrl => {
      expect(await firstError({ ...base(), videoUrl })).toBeNull();
    });

    // The API's URL scalar refuses these before any resolver runs.
    // Assembled, not written literally: `no-script-url` flags the literal even
    // in a test asserting that the schema refuses it.
    const scriptUrl = `${'java'}${'script'}:alert(1)`;
    it.each([
      'ftp://example.com/a.png',
      scriptUrl,
      'example.com',
      'https://',
      'https://exa mple.com/a.png',
      `https://example.com/${'a'.repeat(2048)}`,
    ])('refuses %p on the field', async videoUrl => {
      expect(await firstError({ ...base(), videoUrl })).toContain('http');
    });
  });

  // The API's recipe bounds, on create and update alike.
  const stepsOf = (count: number, length = 1) =>
    Array.from({ length: count }, (_, i) => ({
      id: `s${i}`,
      instruction: 'x'.repeat(length),
      section: '',
      sortOrder: i,
    }));
  it.each([
    ['name', 255, (n: number) => ({ name: 'x'.repeat(n) })],
    ['description', 2000, (n: number) => ({ description: 'x'.repeat(n) })],
    ['tips', 2000, (n: number) => ({ tips: 'x'.repeat(n) })],
    ['originalAuthor', 255, (n: number) => ({ originalAuthor: 'x'.repeat(n) })],
    ['steps', 100, (n: number) => ({ steps: stepsOf(n) })],
    ['steps[0].instruction', 4096, (n: number) => ({ steps: stepsOf(1, n) })],
    [
      'steps[0].section',
      255,
      (n: number) => ({
        steps: stepsOf(1).map(step => ({ ...step, section: 'x'.repeat(n) })),
      }),
    ],
  ])(
    'takes %s up to %i, and refuses it past that on the field',
    async (path, max, state) => {
      expect(await firstRefusal({ ...base(), ...state(max) })).toBeNull();
      expect(await firstRefusal({ ...base(), ...state(max + 1) })).toEqual({
        path,
        message: expect.stringContaining(String(max)),
      });
    },
  );

  it.each([
    ['servings', '0'],
    ['servings', '1.5'],
    ['prepTimeMinutes', '7.5'],
    ['cookTimeMinutes', '1/2'],
    ['caloriesPerServing', '420/'],
  ])(
    'refuses %s of %p on the field, and takes it blank',
    async (path, typed) => {
      expect(await firstRefusal({ ...base(), [path]: typed })).toMatchObject({
        path,
      });
      expect(await firstRefusal({ ...base(), [path]: '' })).toBeNull();
    },
  );

  // At most 10 tags of 1–50 characters after trimming.
  describe('tags', () => {
    const tagList = (count: number, length = 5) =>
      Array.from({ length: count }, (_, i) => `${i}`.padEnd(length, 'x')).join(
        ', ',
      );

    it('accepts 10 tags of 50 characters', async () => {
      expect(await firstError({ ...base(), tags: tagList(10, 50) })).toBeNull();
    });

    it('refuses an 11th tag', async () => {
      expect(await firstError({ ...base(), tags: tagList(11) })).toContain(
        '10',
      );
    });

    it('refuses a tag over 50 characters', async () => {
      expect(await firstError({ ...base(), tags: tagList(1, 51) })).toContain(
        '50',
      );
    });

    it('counts neither blank entries nor surrounding spaces', async () => {
      const tags = ` ${'x'.repeat(50)} ,, ${tagList(9)}, `;
      expect(await firstError({ ...base(), tags })).toBeNull();
    });
  });
});
