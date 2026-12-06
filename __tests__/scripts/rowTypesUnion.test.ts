import { spawnSync } from 'child_process';
import path from 'path';

const ROOT = path.join(__dirname, '..', '..');

const SCHEMA = `
  type Query { notes: [Note!]! }
  type Note { id: ID! data: NoteData }
  union NoteData = Reminder | Digest | Plain
  type Reminder { at: String! }
  type Digest { count: Int! }
  type Plain { body: String }
`;

/** Renders `Note.data` as the generator would, or the error it throws. */
function renderData(document: string): { type?: string; error?: string } {
  const script = `
    import { buildSchema, parse, Kind } from 'graphql';
    import { rowTypeRenderer } from './scripts/lib/rowTypes.mjs';
    const schema = buildSchema(${JSON.stringify(SCHEMA)});
    const ast = parse(${JSON.stringify(document)});
    const fragments = new Map(
      ast.definitions
        .filter(d => d.kind === Kind.FRAGMENT_DEFINITION)
        .map(d => [d.name.value, d]),
    );
    const { fieldsOf, fieldType } = rowTypeRenderer(schema, fragments);
    const row = fragments.get('note_row');
    const merged = fieldsOf(row.selectionSet, 'Note');
    try {
      process.stdout.write(JSON.stringify({
        type: fieldType(schema.getType('Note'), 'data', merged.get('data')),
      }));
    } catch (error) {
      process.stdout.write(JSON.stringify({ error: error.message }));
    }
  `;
  const run = spawnSync(
    process.execPath,
    ['--input-type=module', '-e', script],
    { cwd: ROOT, encoding: 'utf8' },
  );
  if (run.status !== 0) throw new Error(run.stderr);
  return JSON.parse(run.stdout);
}

it('types a union field as its members, each named by __typename', () => {
  const { type } = renderData(`
    fragment note_row on Note {
      id
      data {
        __typename
        ... on Reminder { at }
        ...digest
      }
    }
    fragment digest on Digest { count }
  `);

  expect(type).toBe(
    [
      "{\n    __typename: 'Reminder';\n    at: string;\n  }",
      "{\n    __typename: 'Digest';\n    count: number;\n  }",
      "{\n    __typename: 'Plain';\n  }",
    ].join(' | ') + ' | null',
  );
});

it('fails a union selection without __typename, naming the field', () => {
  const { error } = renderData(`
    fragment note_row on Note {
      id
      data {
        ... on Reminder { at }
      }
    }
  `);

  expect(error).toBe(
    'Note.data selects the union NoteData without __typename on Reminder',
  );
});
