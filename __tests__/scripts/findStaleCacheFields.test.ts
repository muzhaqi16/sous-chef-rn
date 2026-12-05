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

/** What a screen reads: an item's name and photo. */
const ITEM_SCREEN = `
  query FixtureItem($id: ID!) {
    item(id: $id) {
      id
      name
      imageUrl
    }
  }
`;

/** What a screen reads of a home's invitations. */
const INVITES_SCREEN = `
  query FixtureInvites($id: ID!) {
    home(id: $id) {
      id
      invitesConnection(first: 20) {
        edges {
          node {
            id
            email
            role
          }
        }
      }
    }
  }
`;

const update = (selection: string) => `
  mutation FixtureUpdate($input: UpdateItemInput!) {
    updateItem(input: $input) {
      __typename
      ... on UpdateItemPayload {
        ${selection}
      }
    }
  }
`;

const remove = (selection: string) => `
  mutation FixtureRemove($input: DeleteHomeInviteInput!) {
    deleteHomeInvite(input: $input) {
      __typename
      ... on DeleteHomeInvitePayload {
        ${selection}
      }
    }
  }
`;

/** Runs the check over a tree holding the screen and `mutation`. */
function check(
  mutation: string,
  screen = ITEM_SCREEN,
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
    const { code, output } = check(update('item { id name imageUrl }'));

    expect(code).toBe(0);
    expect(output).toContain('Examined 2 operations · 0 gap(s)');
  });

  it('names the write and the field when a field the screen reads is not returned', () => {
    const { code, output } = check(update('item { id name }'));

    expect(code).toBe(1);
    expect(output).toMatch(/FixtureUpdate → Item\n\s+imageUrl/);
  });

  it('asks a removal for the key, nothing more', () => {
    expect(check(remove('homeInvite { id }'), INVITES_SCREEN).code).toBe(0);

    const returnsMore = check(remove('homeInvite { id email }'), INVITES_SCREEN);
    expect(returnsMore.code).toBe(1);
    expect(returnsMore.output).toMatch(
      /FixtureRemove → HomeInvite \(removal; returns more than the key\)\n\s+email/,
    );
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
