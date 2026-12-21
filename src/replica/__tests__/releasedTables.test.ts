import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import { isRecord } from '#utils/isRecord';
import { COLUMN_MOVES } from '../columnMoves';
import released from '../releasedTables.json';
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
const phoneMade: readonly TableShape[] = released.tables.filter(
  shape => shape.phoneMade,
);

/** The column of `shape` a released column's value is carried into, through the moves. */
function landsIn(
  shape: TableShape,
  from: string,
  seen = new Set<string>(),
): ShapedColumn | undefined {
  const column = shape.columns.find(({ name }) => name === from);
  if (column) return column;
  seen.add(from);
  for (const move of COLUMN_MOVES) {
    if (move.table !== shape.table || move.from !== from || seen.has(move.to))
      continue;
    const moved = landsIn(shape, move.to, seen);
    if (moved) return moved;
  }
  return undefined;
}

/**
 * Whether carrying a stored value fills `path`, as `carriedRow` completes it:
 * from the column's resting value, or its record where that rests at null and
 * for a list's entries; a nested list's entries stay as stored.
 */
function filled(
  resting: unknown,
  record: unknown,
  path: string,
  isNew: (prefix: string) => boolean,
): boolean {
  const [head = '', ...rest] = path.split('.');
  const keys = head === '[]' ? rest : [head, ...rest];
  let at: unknown = head === '[]' || !isRecord(resting) ? record : resting;
  const walked: string[] = head === '[]' ? ['[]'] : [];
  for (const [index, key] of keys.entries()) {
    const name = key.endsWith('[]') ? key.slice(0, -2) : key;
    if (!isRecord(at) || !(name in at)) return false;
    if (key.endsWith('[]') && index < keys.length - 1) return false;
    walked.push(name);
    at = at[name];
    // A value new in this release rests at null: no stored row holds it.
    if (at === null) return isNew(walked.join('.'));
  }
  return true;
}

describe('an app update carries every row a released build made on the phone', () => {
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
        if (!into) return [`${shape.table}.${column.name}: no column or move`];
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

  it('fills each field newly nested in a released column from the table’s defaults', () => {
    const unfilled = phoneMade.flatMap(shape => {
      const now = current.get(shape.table);
      const table = heldTables.get(shape.table);
      if (!now || !table) return [];
      const { fields, records }: { fields?: unknown; records?: object } =
        table.defaults ?? {};
      return shape.columns.flatMap(column => {
        const into = landsIn(now, column.name);
        if (!into?.nested) return [];
        const before = new Set(column.nested);
        const isNew = (path: string) => !before.has(path);
        const resting = isRecord(fields) ? fields[into.name] : undefined;
        const record: unknown = records && Reflect.get(records, into.name);
        return into.nested
          .filter(path => isNew(path) && !filled(resting, record, path, isNew))
          .map(path => `${shape.table}.${into.name}.${path}`);
      });
    });

    expect(unfilled).toEqual([]);
  });

  it('opens every table it compares with its defaults', () => {
    const unmatched = TABLE_SHAPES.filter(
      shape => shape.phoneMade !== !!heldTables.get(shape.table)?.defaults,
    ).map(({ table }) => table);

    expect(unmatched).toEqual([]);
  });
});
