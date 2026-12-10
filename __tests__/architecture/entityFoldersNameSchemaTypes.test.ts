import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildSchema, isObjectType, type GraphQLSchema } from 'graphql';

/**
 * An entity folder holds what 2+ features write about ONE schema type, so its
 * name is that type's: a grab-bag folder (`catalog`) hides which entity a
 * writer belongs to and collects unrelated ones. A folder may take the app's
 * name for its type where its own row table, as `replicaScopes.mjs` declares
 * it, holds that type (`account` holds `User`).
 */

const ENTITIES = path.join(__dirname, '../../src/entities');

const schema = buildSchema(
  fs.readFileSync(
    path.join(__dirname, '../../src/graphql/generated/schema.graphql'),
    'utf8',
  ),
);

interface DeclaredScope {
  out: string[];
  tables: { table: string; typename: string }[];
}

const DECLARED = JSON.parse(
  execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      "import { REPLICA_SCOPES } from './scripts/lib/replicaScopes.mjs'; process.stdout.write(JSON.stringify(REPLICA_SCOPES));",
    ],
    { encoding: 'utf8', cwd: path.join(__dirname, '../..') },
  ),
) as DeclaredScope[];

/** The type each entity folder's own row table holds, by the folder's name. */
function typesHeldUnderAppNames(
  scopes: readonly DeclaredScope[],
): ReadonlyMap<string, string> {
  return new Map(
    scopes.flatMap(({ out: [, root, folder], tables }) =>
      root === 'entities'
        ? tables
            .filter(({ table }) => table === folder)
            .map(({ table, typename }): [string, string] => [table, typename])
        : [],
    ),
  );
}

/** Each folder whose name is not a schema object type, camelCased. */
function foldersNamingNoType(
  folders: readonly string[],
  against: GraphQLSchema,
  appNames: ReadonlyMap<string, string>,
): string[] {
  return folders.filter(folder => {
    const typeName =
      appNames.get(folder) ?? folder.charAt(0).toUpperCase() + folder.slice(1);
    return !isObjectType(against.getType(typeName));
  });
}

describe('an entity folder names one schema type', () => {
  it('catches a folder named for no type', () => {
    expect(
      foldersNamingNoType(['catalog', 'storageLocation'], schema, new Map()),
    ).toEqual(['catalog']);
  });

  it("takes the app's name where the folder's own row table holds the type", () => {
    const appNames = typesHeldUnderAppNames([
      {
        out: ['src', 'entities', 'account', 'accountRows.generated.ts'],
        tables: [
          { table: 'account', typename: 'User' },
          { table: 'saved_recipe', typename: 'SavedRecipe' },
        ],
      },
    ]);

    expect(appNames).toEqual(new Map([['account', 'User']]));
    expect(foldersNamingNoType(['account'], schema, appNames)).toEqual([]);
  });

  it('holds for every folder', () => {
    const folders = fs
      .readdirSync(ENTITIES, { withFileTypes: true })
      .filter(entry => entry.isDirectory())
      .map(entry => entry.name);
    expect(folders.length).toBeGreaterThan(3);

    expect(
      foldersNamingNoType(folders, schema, typesHeldUnderAppNames(DECLARED)),
    ).toEqual([]);
  });
});
