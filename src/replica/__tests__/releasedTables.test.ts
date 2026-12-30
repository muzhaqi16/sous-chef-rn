import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import type { SqlRow, SqlValue } from '#platform/ports';
import { isRecord } from '#utils/isRecord';
import { COLUMN_MOVES } from '../columnMoves';
import { schemaOf } from '../rowTables';
import {
  TABLE_SHAPES,
  type ShapedColumn,
  type TableShape,
} from '../tableShapes.generated';

const heldTables = new Map(
  REPLICA_SCOPES.flatMap(({ tables }) => tables).map(table => [
    table.name,
    table,
  ]),
);
const current = new Map(TABLE_SHAPES.map(shape => [shape.table, shape]));

type ReleasedTable = Pick<TableShape, 'table' | 'columns'>;

const RELEASES = join(__dirname, '..', 'releasedTables');
/** Each version's tables whose rows the phone makes. */
const releases = readdirSync(RELEASES).map(
  (file): [string, readonly ReleasedTable[]] => [
    basename(file, '.json'),
    JSON.parse(readFileSync(join(RELEASES, file), 'utf8')),
  ],
);
const { version }: { version: string } = JSON.parse(
  readFileSync('package.json', 'utf8'),
);

/**
 * The column of `shape` a released column's value is carried into, through the
 * moves; null when a move drops it by name.
 */
function landsIn(
  shape: TableShape,
  from: string,
  seen = new Set<string>(),
): ShapedColumn | null | undefined {
  const column = shape.columns.find(({ name }) => name === from);
  if (column) return column;
  seen.add(from);
  for (const move of COLUMN_MOVES) {
    if (move.table !== shape.table || move.from !== from) continue;
    if (move.to === null) return null;
    if (seen.has(move.to)) continue;
    const moved = landsIn(shape, move.to, seen);
    if (moved !== undefined) return moved;
  }
  return undefined;
}

/** A nested path's steps, `[]` for a list's entry: `a[].b` is `a`, `[]`, `b`. */
const stepsOf = (path: string): string[] =>
  path.split('.').flatMap(key => {
    const name = key.replace('[]', '');
    return key.endsWith('[]') ? [...(name ? [name] : []), '[]'] : [name];
  });

/** A value stating each of `paths`, with one entry in every list. */
function stating(paths: readonly string[][]): unknown {
  const heads = new Set(paths.flatMap(([head]) => (head ? [head] : [])));
  if (heads.size === 0) return 'stated';
  const under = (head: string) =>
    stating(paths.flatMap(([at, ...rest]) => (at === head ? [rest] : [])));
  if (heads.has('[]')) return [under('[]')];
  return Object.fromEntries([...heads].map(head => [head, under(head)]));
}

function storedValue({ kind, nested = [] }: ShapedColumn): SqlValue {
  if (kind === 'json') return JSON.stringify(stating(nested.map(stepsOf)));
  return kind === 'text' ? 'stated' : 1;
}

/** A row a release stored, stating everything its columns could. */
const storedRow = ({ columns }: ReleasedTable): SqlRow => ({
  ...Object.fromEntries(
    columns.map(column => [column.name, storedValue(column)]),
  ),
  id: 'row-1',
});

/** Whether `value` leaves the field at `steps` out of a record that is there. */
function lacks(value: unknown, [step, ...rest]: string[]): boolean {
  if (value === undefined) return true;
  if (step === undefined || value === null) return false;
  if (step === '[]') {
    return !Array.isArray(value) || value.some(each => lacks(each, rest));
  }
  return !isRecord(value) || lacks(value[step], rest);
}

it('records the tables this version ships', () => {
  expect(Object.fromEntries(releases)[version]).toEqual(
    TABLE_SHAPES.filter(shape => shape.phoneMade).map(({ table, columns }) => ({
      table,
      columns,
    })),
  );
});

it('opens every table it compares with its defaults', () => {
  const unmatched = TABLE_SHAPES.filter(
    shape => shape.phoneMade !== !!heldTables.get(shape.table)?.defaults,
  ).map(({ table }) => table);

  expect(unmatched).toEqual([]);
});

describe.each(releases)(
  'an update from %s carries every row',
  (_, phoneMade) => {
    it('holds every table the release held', () => {
      const gone = phoneMade
        .map(({ table }) => table)
        .filter(table => !current.has(table));

      expect(gone).toEqual([]);
    });

    it('carries each released column into a column of the same kind', () => {
      const lost = phoneMade.flatMap(shape => {
        const now = current.get(shape.table);
        if (!now) return [];
        return shape.columns.flatMap(column => {
          const into = landsIn(now, column.name);
          if (into === null) return [];
          if (!into)
            return [`${shape.table}.${column.name}: no column or move`];
          const kept =
            into.kind === column.kind ||
            (column.kind === 'integer' && into.kind === 'real');
          return kept
            ? []
            : [`${shape.table}.${column.name}: ${column.kind} → ${into.kind}`];
        });
      });

      expect(lost).toEqual([]);
    });

    it('states every field each row now holds, once an update has carried it', () => {
      const unfilled = phoneMade.flatMap(shape => {
        const now = current.get(shape.table);
        const table = heldTables.get(shape.table);
        if (!now || !table) return [];
        const [schema] = schemaOf([table], COLUMN_MOVES).tables;
        const carried = schema!.carry(storedRow(shape));
        return now.columns.flatMap(({ name, nested }) => {
          if (!nested) return [];
          const value: unknown = JSON.parse(String(carried[name] ?? null));
          return nested
            .filter(path => lacks(value, stepsOf(path)))
            .map(path => `${shape.table}.${name}.${path}`);
        });
      });

      expect(unfilled).toEqual([]);
    });
  },
);
