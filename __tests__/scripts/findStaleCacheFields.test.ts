import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

/**
 * The stale-cache check can actually fail. CI only ever runs it over the app's
 * own documents, which proves the passing case; a regression that let every
 * gap through would read exactly like a clean tree. Each case here plants one
 * gap in a small documents tree, checked against the app's real schema.
 */

const ROOT = path.join(__dirname, '..', '..');
const CHECK = path.join(ROOT, 'scripts', 'find-stale-cache-fields.mjs');

/** What a screen reads: a recipe's name and save, and the person's notes on it. */
const RECIPE_SCREEN = `
  query FixtureRecipe($id: ID!) {
    recipe(id: $id) {
      id
      name
      isSaved
      savedDetails {
        id
        notes
        folder
      }
    }
  }
`;

// A saved recipe's edit, which also moves its recipe's save.
const update = (selection: string) => `
  mutation FixtureUpdate($input: UpdateFavoriteRecipeInput!) {
    updateFavoriteRecipe(input: $input) {
      __typename
      ... on UpdateFavoriteRecipePayload {
        ${selection}
      }
    }
  }
`;

const remove = (selection: string) => `
  mutation FixtureRemove($input: RemoveRecipeFromFavoritesInput!) {
    removeRecipeFromFavorites(input: $input) {
      __typename
      ... on RemoveRecipeFromFavoritesPayload {
        ${selection}
      }
    }
  }
`;

const SAVED = 'savedRecipe { id notes folder }';
const RECIPE = 'recipe { id name isSaved savedDetails { id } }';

/** Runs the check over a tree holding the screen and `mutation`. */
function check(
  mutation: string,
  screen = RECIPE_SCREEN,
): { code: number; output: string } {
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'stale-cache-fields-'));
  try {
    fs.writeFileSync(path.join(src, 'screen.graphql'), screen);
    fs.writeFileSync(path.join(src, 'write.graphql'), mutation);
    try {
      const output = execFileSync('node', [CHECK, '--src', src], {
        cwd: ROOT,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      return { code: 0, output };
    } catch (error) {
      const failure = error as {
        status?: number;
        stdout?: string;
        stderr?: string;
      };
      return {
        code: failure.status ?? 1,
        output: `${failure.stdout ?? ''}${failure.stderr ?? ''}`,
      };
    }
  } finally {
    fs.rmSync(src, { recursive: true, force: true });
  }
}

describe('find-stale-cache-fields', () => {
  it('passes a write that returns what the screen reads, and says what it examined', () => {
    const { code, output } = check(update(`${SAVED} ${RECIPE}`));

    expect(code).toBe(0);
    expect(output).toContain('Examined 2 operations · 0 gap(s)');
  });

  it('names the write and the field when a field the screen reads is not returned', () => {
    const { code, output } = check(
      update(`savedRecipe { id notes } ${RECIPE}`),
    );

    expect(code).toBe(1);
    expect(output).toMatch(/FixtureUpdate → SavedRecipe\n\s+folder/);
  });

  it('fails a member change that leaves its collection out', () => {
    const { code, output } = check(update(SAVED));

    expect(code).toBe(1);
    expect(output).toContain(
      'FixtureUpdate → Recipe (on the payload, not selected)',
    );
    expect(output).toContain(
      'FixtureUpdate → Recipe (parent of SavedRecipe, not returned)',
    );
  });

  it('asks a removal for the key and the collection it left, nothing more', () => {
    expect(check(remove(`savedRecipe { id } ${RECIPE}`)).code).toBe(0);

    const returnsMore = check(remove(`savedRecipe { id notes } ${RECIPE}`));
    expect(returnsMore.code).toBe(1);
    expect(returnsMore.output).toMatch(
      /FixtureRemove → SavedRecipe \(removal; returns more than the key\)\n\s+notes/,
    );

    const leavesRecipeOut = check(remove('savedRecipe { id }'));
    expect(leavesRecipeOut.code).toBe(1);
    expect(leavesRecipeOut.output).toContain('FixtureRemove → Recipe');
  });

  // `deleteHomeItemPhoto` clears a value and answers with the payload
  // `updateHomeItemPhoto` does: its item is written, so it owes it in full.
  it('checks a removal-named mutation that answers with a write’s payload as a write', () => {
    const itemScreen = `
      query FixtureItem($id: ID!) {
        item(id: $id) {
          id
          name
          imageUrl
        }
      }
    `;
    const clearPhoto = (item: string) => `
      mutation FixtureClearPhoto($input: DeleteHomeItemPhotoInput!) {
        deleteHomeItemPhoto(input: $input) {
          __typename
          ... on HomeItemPhotoPayload {
            item { ${item} }
          }
        }
      }
    `;

    expect(check(clearPhoto('id name imageUrl'), itemScreen).code).toBe(0);

    const leavesImageOut = check(clearPhoto('id name'), itemScreen);
    expect(leavesImageOut.code).toBe(1);
    expect(leavesImageOut.output).toMatch(
      /FixtureClearPhoto → Item\n\s+imageUrl/,
    );
  });
});
