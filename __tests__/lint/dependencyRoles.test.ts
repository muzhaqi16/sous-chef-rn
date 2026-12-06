import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * Every production file in `src/` has exactly one dependency-rule role, so a
 * new folder is placed the day it exists and no import rule skips it.
 */
type Role = { files: string[]; ignores?: string[] };

const { ROLES } = require('../../eslint/dependencyRoles') as {
  ROLES: Record<string, Role>;
};
// The layer map's matcher: `*`, `**` and `{a,b}` mean what they mean in ESLint.
const { isProductionFile, matchingEntries } =
  require('../../scripts/lib/layers.js') as {
    isProductionFile: (file: string) => boolean;
    matchingEntries: (
      file: string,
      entries: { patterns: string[] }[],
    ) => unknown[];
  };

const ROOT = path.join(__dirname, '..', '..');

const filesUnder = (dir: string): string[] =>
  fs
    .readdirSync(path.join(ROOT, dir), { withFileTypes: true })
    .flatMap(entry =>
      entry.isDirectory()
        ? filesUnder(`${dir}/${entry.name}`)
        : [`${dir}/${entry.name}`],
    );

const matches = (file: string, globs: string[] = []) =>
  matchingEntries(file, [{ patterns: globs }]).length > 0;

const rolesOf = (file: string, roles: Record<string, Role> = ROLES) =>
  Object.entries(roles)
    .filter(
      ([, role]) => matches(file, role.files) && !matches(file, role.ignores),
    )
    .map(([name]) => name);

const sources = filesUnder('src')
  .filter(isProductionFile)
  .filter(file => /\.[jt]sx?$/.test(file));

describe('dependency-rule roles', () => {
  it('reads a non-empty source tree', () => {
    expect(sources.length).toBeGreaterThan(1000);
  });

  it('gives every production file exactly one role', () => {
    const misplaced = sources
      .map(file => ({ file, roles: rolesOf(file) }))
      .filter(({ roles }) => roles.length !== 1);

    expect(misplaced).toEqual([]);
  });

  it('reports a file no role claims, and one two roles claim', () => {
    const overlapping = { ...ROLES, overlap: { files: ['src/apollo/**'] } };

    expect(rolesOf('src/unplaced/thing.ts', overlapping)).toEqual([]);
    expect(rolesOf('src/apollo/client.ts', overlapping)).toEqual([
      'dataLayer',
      'overlap',
    ]);
  });
});
