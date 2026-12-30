import { asc, eq } from 'drizzle-orm';
import type { Category } from '#entities/category/domain/category';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { heldIndex, kindRead, NOTHING_HELD } from '#replica/heldIndex';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import { useTableRead } from '#replica/useLiveRows';
import {
  CATEGORY_TABLE,
  categoryRows,
  type CategoryRow,
} from './categoryRows.generated';

/** The reference data's categories by id; empty until it is held. */
export type CategoryIndex = ReadonlyMap<string, Category>;

const categoryOf = (row: CategoryRow): Category => ({
  id: row.id,
  name: row.name,
  type: row.categoryType,
  icon: row.icon,
});

/** The categories by id, inside a read already open on the replica or with none. */
export const categoryIndexIn = heldIndex(
  SyncScopeKind.Reference,
  CATEGORY_TABLE.name,
  store => rowDb(store).select().from(categoryRows).all().map(categoryOf),
);

const categoriesIn = (store: RowStore): readonly Category[] | null =>
  kindRead(store, SyncScopeKind.Reference, CATEGORY_TABLE.name)
    ? rowDb(store)
        .select()
        .from(categoryRows)
        .where(eq(categoryRows.isActive, true))
        .orderBy(asc(categoryRows.sortOrder), asc(categoryRows.name))
        .all()
        .map(categoryOf)
    : null;

/** The categories by id, live; empty until the reference data is held. */
export const useCategoryIndex = (): CategoryIndex =>
  useTableRead(
    heldReplica(),
    CATEGORY_TABLE.name,
    'categoryIndex',
    categoryIndexIn,
    NOTHING_HELD,
  );

/** Every category in use, to pick from; null until the reference data is held. */
export const useCategories = (): readonly Category[] | null =>
  useTableRead(
    heldReplica(),
    CATEGORY_TABLE.name,
    'categories',
    categoriesIn,
    null,
  );
