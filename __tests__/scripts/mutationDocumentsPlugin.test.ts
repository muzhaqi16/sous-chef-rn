/**
 * The codegen plugin behind `mutationDocuments.generated.ts`: the offline queue
 * sends a stored write as the document this table names for its operation, so
 * a mutation it leaves out is a queued write dropped at the next launch.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import {
  buildSchema,
  parse,
  type DocumentNode,
  type GraphQLSchema,
} from 'graphql';

const { plugin } = require('../../scripts/lib/mutationDocumentsPlugin.js') as {
  plugin: (
    schema: GraphQLSchema,
    documents: { location: string; document: DocumentNode }[],
    config: { offlineClasses?: string },
    info: { outputFile: string },
  ) => string;
};

const ROOT = path.join(__dirname, '..', '..');
const OUTPUT = path.join(
  ROOT,
  'src/graphql/generated/mutationDocuments.generated.ts',
);

const SCHEMA = buildSchema(`
  interface BatchElementOutcome { index: Int! }
  type LineResult implements BatchElementOutcome { index: Int! }
  type OtherResult { index: Int! }
  union EitherResult = LineResult | OtherResult
  type BatchPayload {
    results: [LineResult!]!
    itemResults: [LineResult]
    single: LineResult
    others: [OtherResult!]!
    either: [EitherResult!]!
  }
  type Thing { id: ID! }
  type Query { thing: Thing }
  type Mutation {
    addThing: BatchPayload!
    removeThing: Thing
    renameThing: Thing
  }
`);

const at = (file: string, source: string) => ({
  location: path.join(ROOT, file),
  document: parse(source),
});

const classesFile = (classes: Record<string, string>) => {
  const file = path.join(
    mkdtempSync(path.join(tmpdir(), 'offline-classes-')),
    'classes.json',
  );
  writeFileSync(file, JSON.stringify(classes));
  return file;
};

const CLASSES = classesFile({
  renameThing: 'ONLINE_ONLY',
  addThing: 'SAFE',
  removeThing: 'REVIEW',
});

const generate = (
  documents: ReturnType<typeof at>[],
  schema = SCHEMA,
  offlineClasses = CLASSES,
) => plugin(schema, documents, { offlineClasses }, { outputFile: OUTPUT });

/** The member lines of the generated declaration that `opening` starts. */
const blockOf = (output: string, opening: string): string[] => {
  const lines = output.split('\n');
  const start = lines.indexOf(opening);
  if (start === -1) throw new Error(`no ${opening}`);
  const end = lines.findIndex(
    (line, index) => index > start && !line.startsWith('  '),
  );
  return lines.slice(start + 1, end === -1 ? undefined : end);
};

const entriesOf = (output: string): [string, string][] =>
  [...output.matchAll(/^ {2}(\w+): \(\) => (\w+),$/gm)].map(
    ([, name = '', document = '']) => [name, document],
  );

const importsOf = (output: string): Map<string, string> =>
  new Map(
    [...output.matchAll(/^import \{ (.+) \} from '(.+)';$/gm)].flatMap(
      ([, names = '', module = '']) =>
        names.split(', ').map((name): [string, string] => [name, module]),
    ),
  );

describe('the mutation documents table', () => {
  const output = generate([
    at(
      'src/features/things/graphql/things.graphql',
      `
        mutation RemoveThing { removeThing { id } }
        mutation AddThing { addThing { results { index } } }
        query GetThing { thing { id } }
        fragment thing_row on Thing { id }
      `,
    ),
    at(
      'src/entities/thing/thingWrites.graphql',
      'mutation RenameThing { renameThing { id } }',
    ),
  ]);

  it('names every mutation under its operation, sorted, and nothing else', () => {
    expect(entriesOf(output)).toEqual([
      ['AddThing', 'AddThingDocument'],
      ['RemoveThing', 'RemoveThingDocument'],
      ['RenameThing', 'RenameThingDocument'],
    ]);
  });

  it("imports each document from the generated module beside its operation's file", () => {
    const imports = importsOf(output);
    expect(imports.get('AddThingDocument')).toBe(
      '../../features/things/graphql/things.generated',
    );
    expect(imports.get('RemoveThingDocument')).toBe(
      '../../features/things/graphql/things.generated',
    );
    expect(imports.get('RenameThingDocument')).toBe(
      '../../entities/thing/thingWrites.generated',
    );
    expect([...imports.keys()].sort()).toEqual([
      'AddThingDocument',
      'RemoveThingDocument',
      'RenameThingDocument',
    ]);
  });

  it('leaves out an anonymous mutation', () => {
    const anonymous = generate([
      at('src/a.graphql', 'mutation { removeThing { id } }'),
    ]);
    expect(entriesOf(anonymous)).toEqual([]);
  });

  it('lists an operation two files declare once, from the first by path', () => {
    const twice = generate([
      at('src/b/second.graphql', 'mutation RemoveThing { removeThing { id } }'),
      at('src/a/first.graphql', 'mutation RemoveThing { removeThing { id } }'),
    ]);
    expect(entriesOf(twice)).toEqual([['RemoveThing', 'RemoveThingDocument']]);
    expect(importsOf(twice).get('RemoveThingDocument')).toBe(
      '../../a/first.generated',
    );
  });
});

describe('the element result fields', () => {
  it('are the fields that list an object implementing BatchElementOutcome', () => {
    expect(generate([])).toContain(
      'export const ELEMENT_RESULT_FIELDS: readonly string[] = ["itemResults","results"];',
    );
  });

  it('need the interface in the schema', () => {
    expect(() => generate([], buildSchema('type Query { thing: ID }'))).toThrow(
      'BatchElementOutcome',
    );
  });
});

describe('the offline classes', () => {
  it("states each Mutation field's class as the classes file does, sorted", () => {
    expect(blockOf(generate([]), 'export type OfflineClassOf = {')).toEqual([
      "  addThing: 'SAFE';",
      "  removeThing: 'REVIEW';",
      "  renameThing: 'ONLINE_ONLY';",
    ]);
  });

  it('queues only the fields the API classes SAFE or REVIEW', () => {
    expect(generate([])).toContain(
      "[F in keyof OfflineClassOf]: OfflineClassOf[F] extends 'SAFE' | 'REVIEW' ? F : never;",
    );
  });

  it('asserts that every Mutation field of the schema is classed', () => {
    expect(generate([])).toContain(
      "[Exclude<keyof Mutation, '__typename'>] extends [keyof OfflineClassOf] ? true : false",
    );
  });

  it('refuses a class the API does not define', () => {
    expect(() =>
      generate([], SCHEMA, classesFile({ addThing: 'MAYBE' })),
    ).toThrow('classes addThing as MAYBE');
  });

  it("reads the installed API schema's classes by default", () => {
    const installed = JSON.parse(
      readFileSync(
        path.join(
          ROOT,
          'node_modules/@muzhaqi16/api-schema/offline-classes.json',
        ),
        'utf8',
      ),
    ) as Record<string, string>;
    const output = plugin(SCHEMA, [], {}, { outputFile: OUTPUT });
    expect(blockOf(output, 'export type OfflineClassOf = {')).toEqual(
      Object.keys(installed)
        .sort()
        .map(field => `  ${field}: '${installed[field] ?? ''}';`),
    );
  });
});

describe('the query names', () => {
  it('name every query once, sorted, and no mutation or fragment', () => {
    const output = generate([
      at(
        'src/b.graphql',
        `
          query ListThings { thing { id } }
          mutation RemoveThing { removeThing { id } }
          fragment thing_row on Thing { id }
        `,
      ),
      at(
        'src/a.graphql',
        'query GetThing { thing { id } }\nquery { thing { id } }',
      ),
      at('src/c.graphql', 'query GetThing { thing { id } }'),
    ]);
    expect(blockOf(output, 'export type QueryName =')).toEqual([
      "  | 'GetThing'",
      "  | 'ListThings';",
    ]);
  });

  it('are never when the build declares no query', () => {
    expect(generate([])).toContain('export type QueryName = never;');
  });
});
