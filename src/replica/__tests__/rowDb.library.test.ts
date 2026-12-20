import { and, asc, count, desc, eq } from 'drizzle-orm';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { RowStore } from '../rowStore';
import { rowDb } from '../rowDb';
import { absentFieldsOf } from '../rowTables';

/**
 * Probe for `drizzle-orm` below 1.0: the row store's session builds on its
 * `sqlite-core` driver classes, which 1.0 reworks. Run against the installed
 * package, over the same SQLite the tests use.
 */

const meals = sqliteTable('meal', {
  id: text('id').primaryKey(),
  planId: text('planId').notNull(),
  date: text('date').notNull(),
  done: integer('done', { mode: 'boolean' }).notNull(),
  recipe: text('recipe', { mode: 'json' }).$type<{
    __typename: 'Recipe';
    id: string;
  }>(),
  servings: integer('servings'),
});

let opened = 0;

function openStore(): RowStore {
  opened += 1;
  const store = RowStore.open(`row-db-test-${opened}`, {
    tables: [
      {
        name: 'meal',
        shape: 'meal-1',
        columns: [
          { name: 'planId', type: 'TEXT' },
          { name: 'date', type: 'TEXT' },
          { name: 'done', type: 'INTEGER' },
          { name: 'recipe', type: 'TEXT' },
          { name: 'servings', type: 'INTEGER' },
        ],
        indexes: [],
        carry: ({ id, ...row }) => ({ ...row, id: String(id) }),
      },
    ],
  });
  store.transaction(writer => {
    writer.put('meal', {
      id: 'm2',
      planId: 'p1',
      date: '2026-12-05',
      done: 0,
      recipe: JSON.stringify({ __typename: 'Recipe', id: 'r1' }),
      servings: 2,
    });
    writer.put('meal', {
      id: 'm1',
      planId: 'p1',
      date: '2026-12-04',
      done: 1,
      recipe: null,
      servings: null,
    });
    writer.put('meal', {
      id: 'm3',
      planId: 'p2',
      date: '2026-12-04',
      done: 0,
      recipe: null,
      servings: 4,
    });
  });
  return store;
}

describe('rowDb', () => {
  it('reads whole rows by a condition, in order, each column decoded', () => {
    const rows = rowDb(openStore())
      .select()
      .from(meals)
      .where(eq(meals.planId, 'p1'))
      .orderBy(asc(meals.date))
      .all();

    expect(rows).toEqual([
      {
        id: 'm1',
        planId: 'p1',
        date: '2026-12-04',
        done: true,
        recipe: null,
        servings: null,
      },
      {
        id: 'm2',
        planId: 'p1',
        date: '2026-12-05',
        done: false,
        recipe: { __typename: 'Recipe', id: 'r1' },
        servings: 2,
      },
    ]);
  });

  it('binds a boolean condition and reads some columns', () => {
    const rows = rowDb(openStore())
      .select({ id: meals.id, servings: meals.servings })
      .from(meals)
      .where(and(eq(meals.done, false), eq(meals.date, '2026-12-04')))
      .all();

    expect(rows).toEqual([{ id: 'm3', servings: 4 }]);
  });

  it('reads one row, and none', () => {
    const db = rowDb(openStore());

    expect(db.select().from(meals).orderBy(desc(meals.id)).get()?.id).toBe(
      'm3',
    );
    expect(
      db.select().from(meals).where(eq(meals.id, 'gone')).get(),
    ).toBeUndefined();
  });

  it('reads a computed column as the driver gives it', () => {
    const [counted] = rowDb(openStore())
      .select({ n: count() })
      .from(meals)
      .where(eq(meals.planId, 'p1'))
      .all();

    expect(counted).toEqual({ n: 2 });
  });

  it('sees inside a transaction what the transaction wrote', () => {
    const store = openStore();
    let seen: string[] = [];
    store.transaction(writer => {
      writer.remove('meal', 'm1');
      seen = rowDb(store)
        .select({ id: meals.id })
        .from(meals)
        .where(eq(meals.planId, 'p1'))
        .all()
        .map(row => row.id);
    });

    expect(seen).toEqual(['m2']);
  });

  it('reads a non-null column the store holds nothing for as decodeRow does', () => {
    const store = openStore();
    store.transaction(writer => {
      writer.put('meal', {
        id: 'm4',
        planId: 'p3',
        date: null,
        done: null,
        recipe: null,
        servings: null,
      });
    });
    const row = rowDb(store)
      .select()
      .from(meals)
      .where(eq(meals.id, 'm4'))
      .get();

    expect(row).toEqual({
      id: 'm4',
      planId: 'p3',
      date: '',
      done: false,
      recipe: null,
      servings: null,
    });
    expect(row && [...absentFieldsOf(row)].sort()).toEqual(['date', 'done']);
  });

  it('is one database per store', () => {
    const store = openStore();

    expect(rowDb(store)).toBe(rowDb(store));
  });
});
